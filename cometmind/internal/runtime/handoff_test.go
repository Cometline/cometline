package runtime

import (
	"context"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/handoff"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/turn"
)

func TestOnlyHostedTurnsOfferHandoff(t *testing.T) {
	rt, ws := modelRuntime(t, func(*http.Request, string) string { return stopStream })
	sess := dueSession(t, rt, ws, "seed")
	rt.StartTurns(t.Context())
	hosted := func(kind turn.Kind) *agent.Runner {
		exec, err := rt.turnRunner(turn.RunnerSpec{Session: sess, WorkspacePath: ws.Path, Mode: session.AgentModeAuto, Kind: kind})
		if err != nil {
			t.Fatal(err)
		}
		return exec.(*agent.Runner)
	}
	if hosted(turn.Chat).Registry.Has("handoff_space") {
		t.Fatal("handoff_space offered before handoffs were enabled")
	}
	svc := rt.EnableHandoffs(t.Context())
	if rt.EnableHandoffs(t.Context()) != svc {
		t.Fatal("EnableHandoffs() created a second service")
	}
	for _, kind := range []turn.Kind{turn.Chat, turn.Delegated, turn.Autonomy} {
		if !hosted(kind).Registry.Has("handoff_space") {
			t.Fatalf("hosted turn kind %d is missing handoff_space", kind)
		}
	}
	cli, err := rt.RunnerFor(sess, ws.Path)
	if err != nil {
		t.Fatal(err)
	}
	gateway, err := rt.RunnerForGatewayMode(sess, ws.Path, "discord", "c1", session.AgentModeAuto, false)
	if err != nil {
		t.Fatal(err)
	}
	for name, r := range map[string]*agent.Runner{"cli": cli, "gateway": gateway, "inbox": hosted(turn.Inbox)} {
		if r.Registry.Has("handoff_space") {
			t.Fatalf("%s runner offers handoff_space", name)
		}
	}
}

func TestGatewayOffersSavePersonaOnlyWithAllowlist(t *testing.T) {
	rt, ws := modelRuntime(t, func(*http.Request, string) string { return stopStream })
	sess := dueSession(t, rt, ws, "seed")
	if _, err := rt.Personas.Install(t.Context(), sess.Persona()); err != nil {
		t.Fatal(err)
	}
	for _, allowlisted := range []bool{false, true} {
		r, err := rt.RunnerForGatewayMode(sess, ws.Path, "discord", "c1", session.AgentModeAuto, allowlisted)
		if err != nil {
			t.Fatal(err)
		}
		if r.Registry.Has("save_persona") != allowlisted {
			t.Errorf("allowlisted=%v: save_persona = %v", allowlisted, !allowlisted)
		}
	}
}

func TestHandoffResultReachesTheModelOnce(t *testing.T) {
	const preamble = "A persona handoff finished."
	for _, midTurn := range []bool{false, true} {
		name := "follow-up"
		if midTurn {
			name = "mid-turn"
		}
		t.Run(name, func(t *testing.T) {
			ctx := context.Background()
			release := make(chan struct{})
			delivered := make(chan string, 4)
			var callerSteps atomic.Int32
			var turns *turn.Service
			var callerID string
			rt, ws := modelRuntime(t, func(r *http.Request, body string) string {
				switch {
				case strings.Contains(body, preamble):
					delivered <- body
					return stopStream
				case strings.Contains(body, "asks: ping"):
					select {
					case <-release:
					case <-r.Context().Done():
					}
					return strings.Replace(stopStream, `"ok"`, `"pong-answer"`, 1)
				case strings.Contains(body, "start-handoff") && strings.Contains(body, `"tools"`):
					if callerSteps.Add(1) == 1 {
						return toolCallChunk(0, "handoff_space", map[string]string{"to_persona_id": "orb", "text": "ping"}) +
							"data: {\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"tool_calls\"}]}\n\ndata: [DONE]\n\n"
					}
					if midTurn {
						close(release)
						for deadline := time.Now().Add(10 * time.Second); !turns.HasQueued(callerID) && time.Now().Before(deadline); {
							time.Sleep(5 * time.Millisecond)
						}
					}
				}
				return stopStream
			})
			turns = rt.StartTurns(ctx)
			rt.EnableHandoffs(ctx)
			sess := dueSession(t, rt, ws, "seed")
			callerID = sess.ID
			if err := rt.Sessions.SetSkillReviewCounter(ctx, sess.ID, 0, 0); err != nil {
				t.Fatal(err)
			}

			if err := turns.Run(ctx, turn.Request{Session: sess, Message: turn.Message{Text: "start-handoff"}}); err != nil {
				t.Fatal(err)
			}
			if midTurn && len(delivered) != 1 {
				t.Fatal("result was not delivered during the turn")
			}
			if !midTurn {
				close(release)
			}
			select {
			case body := <-delivered:
				if strings.Count(body, preamble) != 1 || !strings.Contains(body, "status: completed") || !strings.Contains(body, "reply: pong-answer") {
					t.Fatalf("model request = %s", body)
				}
			case <-time.After(10 * time.Second):
				t.Fatal("result never reached the model")
			}
		})
	}
}

func TestCloseStopsHandoffDelivery(t *testing.T) {
	ctx := context.Background()
	started := make(chan struct{}, 1)
	rt, ws := modelRuntime(t, func(r *http.Request, body string) string {
		if strings.Contains(body, "asks: block") {
			started <- struct{}{}
			<-r.Context().Done()
		}
		return stopStream
	})
	svc := rt.EnableHandoffs(ctx)
	sess := dueSession(t, rt, ws, "seed")
	if _, err := svc.Ask(ctx, sess.ID, handoff.Request{ToPersonaID: "orb", Text: "block"}); err != nil {
		t.Fatal(err)
	}
	select {
	case <-started:
	case <-time.After(10 * time.Second):
		t.Fatal("handoff did not start")
	}
	closed := make(chan error, 1)
	go func() { closed <- rt.Close() }()
	select {
	case err := <-closed:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("Close() did not stop the handoff")
	}
}
