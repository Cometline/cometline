package server

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/persona"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/handoff"
	"github.com/Cometline/cometline/cometmind/internal/interact"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/Cometline/cometline/cometmind/internal/turn"
	"github.com/gin-gonic/gin"
)

// Runner and RunnerFactory keep the shape the existing test fakes were written for.
type Runner = agent.TurnExecutor

type RunnerFactory func(sess session.Session, workspacePath string, mode session.AgentMode) (Runner, error)

func newTestTurns(ctx context.Context, db *sql.DB, deps turn.Deps, newRunner RunnerFactory) *turn.Service {
	deps.Leases = runstate.New(db)
	deps.NewRunner = func(spec turn.RunnerSpec) (agent.TurnExecutor, error) {
		return newRunner(spec.Session, spec.WorkspacePath, spec.Mode)
	}
	return turn.New(ctx, deps)
}

// newTestServer builds a server whose turns run on newRunner.
func newTestServer(db *sql.DB, deps Deps, newRunner RunnerFactory) (*gin.Engine, error) {
	deps.Turns = newTestTurns(context.Background(), db, turn.Deps{
		Sessions: deps.Sessions,
		Jobs:     deps.Jobs,
		Events:   deps.Events,
		Config:   deps.Config,
	}, newRunner)
	if deps.Personas == nil {
		deps.Personas = persona.New(persona.NewSQLiteStore(db))
		if dir := os.Getenv("COMETMIND_DATA_DIR"); dir != "" {
			if err := deps.Personas.ImportLegacy(context.Background(), persona.LegacySource{DataDir: dir, Home: dir}); err != nil {
				return nil, err
			}
		}
	}
	if deps.Handoffs == nil {
		deps.Handoffs = handoff.New(handoff.Deps{Sessions: deps.Sessions, Turns: deps.Turns, People: deps.Personas.People})
	}
	if deps.Auth == nil {
		deps.Auth = trustAll{}
	}
	return New(deps)
}

type fakeRunner func(context.Context, session.AgentTurn, chan<- event.Event) error

func (f fakeRunner) Run(ctx context.Context, turn session.AgentTurn, ch chan<- event.Event) error {
	return f(ctx, turn, ch)
}

type flushObserverRecorder struct {
	*httptest.ResponseRecorder
	onFlush func(body string)
}

func (r *flushObserverRecorder) Flush() {
	r.ResponseRecorder.Flush()
	if r.onFlush != nil {
		r.onFlush(r.Body.String())
	}
}

func newTestEngine(t *testing.T, newRunner RunnerFactory) (*gin.Engine, *session.Service, func()) {
	t.Helper()
	return newTestEngineWithQuestions(t, newRunner, nil)
}

func newTestEngineWithQuestions(t *testing.T, newRunner RunnerFactory, questions *interact.Gate) (*gin.Engine, *session.Service, func()) {
	t.Helper()

	gin.SetMode(gin.TestMode)

	dbPath := filepath.Join(t.TempDir(), "cometmind-test.db")
	sqlDB, err := sqlite.Open(context.Background(), dbPath)
	if err != nil {
		t.Fatalf("sqlite.Open() error = %v", err)
	}

	svc := session.New(sqlDB)
	engine, err := newTestServer(sqlDB, Deps{
		Config: &config.Config{
			DefaultProviderID: "test-provider",
			DefaultModelID:    "test-model",
			MaxSteps:          8,
			Skills: config.SkillsConfig{
				Enabled:         true,
				IncludeOpenCode: false,
				IncludeClaude:   false,
			},
		},
		Sessions:  svc,
		Questions: questions,
	}, newRunner)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}

	return engine, svc, func() {
		_ = sqlDB.Close()
	}
}

func decodeJSON(t *testing.T, raw []byte, dst any) {
	t.Helper()
	if err := json.Unmarshal(raw, dst); err != nil {
		t.Fatalf("json.Unmarshal(%s) error = %v", string(raw), err)
	}
}

func mustJSON(s string) string {
	raw, _ := json.Marshal(s)
	return string(raw)
}

func parseSSEDataFrames(body string) [][]byte {
	var frames [][]byte
	for _, line := range strings.Split(body, "\n") {
		trimmed := strings.TrimSpace(line)
		if !strings.HasPrefix(trimmed, "data:") {
			continue
		}
		payload := strings.TrimSpace(strings.TrimPrefix(trimmed, "data:"))
		if payload == "" || payload == "[DONE]" {
			continue
		}
		frames = append(frames, []byte(payload))
	}
	return frames
}
