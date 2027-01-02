// Package runtimesettings owns the runtime settings document: providers, the
// default model, and cometmind.*. It serves a redacted copy to clients,
// merges their patches, and decides and performs how the runtime applies
// each change. Writes and applies run one at a time.
package runtimesettings

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/settingsapply"
)

// Doc is a settings document in its stored JSON shape.
type Doc = map[string]any

var (
	// ErrInvalid rejects a change the caller can correct.
	ErrInvalid = errors.New("invalid settings")
	// ErrConflict rejects a change based on an outdated revision.
	ErrConflict = errors.New("settings changed since they were read")
)

func invalidf(format string, args ...any) error {
	return &invalidError{fmt.Sprintf(format, args...)}
}

type invalidError struct{ msg string }

func (e *invalidError) Error() string { return e.msg }
func (e *invalidError) Unwrap() error { return ErrInvalid }

// Store persists the settings document. Load may run during a Save.
type Store interface {
	// Load returns the stored document, or an empty one when none exists.
	Load() (Doc, error)
	Save(Doc) error
}

// Applier performs what a settings change needs.
type Applier interface {
	Reload(ctx context.Context) error
	RestartGateways(ctx context.Context) error
	// Restart schedules a restart of the serve process after the current
	// request is answered.
	Restart()
}

// ExceptionSetupWizard marks the first-run save, which always restarts.
const ExceptionSetupWizard = "setup-wizard"

const applyTimeout = 30 * time.Second

// Snapshot is the document clients see.
type Snapshot struct {
	Settings Doc    `json:"settings"`
	Revision string `json:"revision"`
}

// Outcome reports how an apply went.
type Outcome struct {
	Action  string `json:"action"`
	Healthy bool   `json:"healthy"`
	Error   string `json:"error,omitempty"`
}

// Result is the outcome of one client write.
type Result struct {
	Snapshot
	Action settingsapply.ApplyAction `json:"action"`
	Reload *Outcome                  `json:"reload,omitempty"`
}

// PatchRequest is one client change.
type PatchRequest struct {
	Patch Doc `json:"patch"`
	// BaseRevision optionally rejects the change if settings moved on.
	BaseRevision string `json:"base_revision,omitempty"`
	Exception    string `json:"exception,omitempty"`
}

// Deps are the collaborators of a Service.
type Deps struct {
	Store   Store
	Applier Applier
	// Changed runs after each write that altered the document.
	Changed func(revision string)
	// DefaultWorkspace fills an unset shared gateway workspace.
	DefaultWorkspace string
	// CursorConfig is the path of Cursor's mcp.json, for imports.
	CursorConfig string
}

// Service serializes settings writes and applies.
type Service struct {
	deps Deps

	mu sync.Mutex
}

// New returns a Service.
func New(deps Deps) *Service {
	if deps.Changed == nil {
		deps.Changed = func(string) {}
	}
	return &Service{deps: deps}
}

func revision(doc Doc) string {
	raw, _ := json.Marshal(doc)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:8])
}

func snapshot(doc Doc) Snapshot {
	return Snapshot{Settings: settingsapply.RedactForClient(doc), Revision: revision(doc)}
}

// load returns the stored document completed with defaults, and the
// client-only keys an old combined file may still carry.
func (s *Service) load() (doc, legacy Doc, err error) {
	raw, err := s.deps.Store.Load()
	if err != nil {
		return nil, nil, err
	}
	legacy = Doc{}
	for _, key := range settingsapply.DesktopKeysInPatch(raw) {
		legacy[key] = raw[key]
	}
	if v, ok := obj(raw["cometmind"])[promptKey]; ok {
		legacy[promptKey] = v
	}
	return s.complete(settingsapply.StripDesktopKeys(raw)), legacy, nil
}

// promptKey is set by hand in the settings file. Clients neither see nor
// change it, and their writes keep it.
const promptKey = "systemPromptPath"

func (s *Service) save(doc, legacy Doc) error {
	out := make(Doc, len(doc)+len(legacy))
	for k, v := range doc {
		out[k] = v
	}
	for k, v := range legacy {
		if k != promptKey {
			out[k] = v
			continue
		}
		cm := Doc{promptKey: v}
		for ck, cv := range obj(doc["cometmind"]) {
			cm[ck] = cv
		}
		out["cometmind"] = cm
	}
	return s.deps.Store.Save(out)
}

// Get returns the redacted settings.
func (s *Service) Get() (Snapshot, error) {
	doc, _, err := s.load()
	if err != nil {
		return Snapshot{}, err
	}
	return snapshot(doc), nil
}

// Patch merges a client patch and applies the result.
func (s *Service) Patch(ctx context.Context, req PatchRequest) (Result, error) {
	if req.Patch == nil {
		return Result{}, invalidf("patch is required")
	}
	if req.Exception != "" && req.Exception != ExceptionSetupWizard {
		return Result{}, invalidf("unknown settings apply exception")
	}
	if err := checkClientDoc(req.Patch); err != nil {
		return Result{}, err
	}
	return s.write(ctx, req.BaseRevision, req.Exception, func(before Doc) (Doc, error) {
		after, err := settingsapply.MergeClientPatch(before, req.Patch, s.importSource())
		if err != nil {
			return nil, invalidf("%v", err)
		}
		return after, nil
	})
}

// Import replaces the document. Secrets the import omits or redacts keep
// their stored values, and client-only keys in it are ignored.
func (s *Service) Import(ctx context.Context, doc Doc) (Result, error) {
	if doc == nil {
		return Result{}, invalidf("settings is required")
	}
	doc = settingsapply.StripDesktopKeys(doc)
	if cm, ok := doc["cometmind"].(Doc); ok {
		delete(cm, "systemPromptPath")
	}
	return s.write(ctx, "", "", func(before Doc) (Doc, error) {
		return settingsapply.ReplaceClientDocument(before, doc), nil
	})
}

func checkClientDoc(doc Doc) error {
	if keys := settingsapply.DesktopKeysInPatch(doc); len(keys) > 0 {
		return invalidf("%s belongs to the client, not the runtime", keys[0])
	}
	if _, ok := doc["personas"]; ok {
		return invalidf("personas change through /api/v1/personas")
	}
	if cm, ok := doc["cometmind"].(Doc); ok {
		if _, ok := cm["systemPromptPath"]; ok {
			return invalidf("cometmind.systemPromptPath can only be set in the settings file on the host")
		}
	}
	return nil
}

func validate(doc Doc) error {
	raw, err := json.Marshal(doc)
	if err != nil {
		return invalidf("invalid settings: %v", err)
	}
	if err := config.ValidateCometlineSettingsJSON(raw); err != nil {
		return invalidf("invalid settings: %v", err)
	}
	return nil
}

func (s *Service) write(ctx context.Context, base, exception string, change func(Doc) (Doc, error)) (Result, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	before, legacy, err := s.load()
	if err != nil {
		return Result{}, err
	}
	if base != "" && base != revision(before) {
		return Result{}, ErrConflict
	}
	merged, err := change(before)
	if err != nil {
		return Result{}, err
	}
	after := s.complete(merged)
	if revision(after) != revision(before) {
		normalizeProviders(after, before)
	}
	if err := validate(after); err != nil {
		return Result{}, err
	}
	plan, err := settingsapply.ClassifyClient(before, after)
	if err != nil {
		return Result{}, err
	}
	if plan.Action == settingsapply.ApplyUnsupported {
		return Result{}, invalidf("%s", settingsapply.FormatUnsupported(plan.Unsupported))
	}
	changed := plan.Action != settingsapply.ApplyNone
	if changed {
		if err := s.save(after, legacy); err != nil {
			return Result{}, err
		}
	}
	if exception == ExceptionSetupWizard {
		plan.Action = settingsapply.ApplyRestart
	}
	// A client that hangs up must not leave saved settings half applied.
	applyCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), applyTimeout)
	defer cancel()
	res := Result{Snapshot: snapshot(after), Action: plan.Action, Reload: s.apply(applyCtx, plan)}
	if changed {
		s.deps.Changed(res.Revision)
	}
	return res, nil
}

func (s *Service) apply(ctx context.Context, plan settingsapply.ClassifyResult) *Outcome {
	switch plan.Action {
	case settingsapply.ApplyRestart:
		s.deps.Applier.Restart()
		return &Outcome{Action: "restart", Healthy: true}
	case settingsapply.ApplyReload:
		if err := s.deps.Applier.Reload(ctx); err != nil {
			s.deps.Applier.Restart()
			return &Outcome{Action: "restart-fallback", Healthy: true, Error: err.Error()}
		}
		if plan.Gateway {
			if err := s.deps.Applier.RestartGateways(ctx); err != nil {
				return &Outcome{Action: "reload", Healthy: false, Error: err.Error()}
			}
		}
		return &Outcome{Action: "reload", Healthy: true}
	case settingsapply.ApplyGateway:
		if err := s.deps.Applier.RestartGateways(ctx); err != nil {
			return &Outcome{Action: "gateway", Healthy: false, Error: err.Error()}
		}
		return &Outcome{Action: "gateway", Healthy: true}
	}
	return nil
}

// AgentPatch applies a patch from the patch_settings tool under the same
// lock as client writes. It never restarts the serve process.
func (s *Service) AgentPatch(ctx context.Context, patch Doc) ([]string, error) {
	if keys := settingsapply.DesktopKeysInPatch(patch); len(keys) > 0 {
		return nil, errors.New(settingsapply.FormatUnsupported(keys))
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, err := s.deps.Store.Load()
	if err != nil {
		return nil, err
	}
	legacy := Doc{}
	for _, key := range settingsapply.DesktopKeysInPatch(raw) {
		legacy[key] = raw[key]
	}
	before := settingsapply.StripDesktopKeys(raw)
	merged := settingsapply.MergePatch(before, patch)
	settingsapply.RestoreSecretsInProviders(merged, before)
	merged = settingsapply.StripDesktopKeys(merged)
	plan, err := settingsapply.Classify(before, merged)
	if err != nil {
		return nil, err
	}
	if plan.Action == settingsapply.ApplyUnsupported {
		return nil, errors.New(settingsapply.FormatUnsupported(plan.Unsupported))
	}
	if err := validate(merged); err != nil {
		return nil, fmt.Errorf("settings after patch: %w", err)
	}
	if err := s.save(merged, legacy); err != nil {
		return nil, fmt.Errorf("write settings: %w", err)
	}
	if plan.Action != settingsapply.ApplyNone {
		defer s.deps.Changed(revision(s.complete(settingsapply.StripDesktopKeys(merged))))
	}
	applied := []string{}
	if plan.Action == settingsapply.ApplyNone && !plan.Gateway {
		applied = append(applied, "none")
	}
	if plan.Action == settingsapply.ApplyReload {
		if err := s.deps.Applier.Reload(ctx); err != nil {
			return nil, fmt.Errorf("settings written but reload failed: %w", err)
		}
		applied = append(applied, "reload")
	}
	if plan.Gateway || plan.Action == settingsapply.ApplyGateway {
		if err := s.deps.Applier.RestartGateways(ctx); err != nil {
			return nil, fmt.Errorf("settings written but gateway restart failed: %w", err)
		}
		applied = append(applied, "gateway")
	}
	return applied, nil
}

// NotifyExternal tells clients the document changed outside this service.
func (s *Service) NotifyExternal() {
	if snap, err := s.Get(); err == nil {
		s.deps.Changed(snap.Revision)
	}
}

// ProviderKey returns the stored API key of a provider, for use inside the
// runtime only. It refuses to hand the key to a different endpoint than the
// one it was stored for.
func (s *Service) ProviderKey(id, method, baseURL string) (string, error) {
	doc, _, err := s.load()
	if err != nil {
		return "", err
	}
	for _, p := range objects(doc["providers"]) {
		if str(p["id"]) != id {
			continue
		}
		if str(p["method"]) != method || trimURL(str(p["baseURL"])) != trimURL(baseURL) {
			return "", invalidf("Enter the API key again to use it with a different endpoint")
		}
		return str(p["apiKey"]), nil
	}
	return "", nil
}
