package spaces

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/paths"
	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

type SavePersona struct {
	Sessions  Reader
	SessionID string
	// wait overrides how long Execute waits for the desktop app.
	wait time.Duration
}

func (SavePersona) Spec() toolkit.ToolSpec {
	return toolkit.ToolSpec{
		Name: "save_persona",
		Description: "Create or edit another persona. Only Orb may call this. " +
			"Rejects a target id of orb. Does not delete a persona. " +
			"Writes SOUL.md through the Cometline desktop app, which must be running. " +
			"Omit job to keep it or pass an empty string to clear it.",
		Parameters: json.RawMessage(`{"type":"object","properties":{
			"id":{"type":"string"},
			"name":{"type":"string","minLength":1},
			"job":{"type":"string"},
			"soul_markdown":{"type":"string","minLength":1}
		},"required":["name","soul_markdown"],"additionalProperties":false}`),
	}
}

func (t SavePersona) Execute(ctx context.Context, input json.RawMessage) (toolkit.Result, error) {
	var args struct {
		ID           string  `json:"id"`
		Name         string  `json:"name"`
		Job          *string `json:"job"`
		SoulMarkdown string  `json:"soul_markdown"`
	}
	if err := decode(ctx, t.SessionID, input, &args); err != nil {
		return toolkit.InvalidToolInputResult("save_persona", input, err), nil
	}
	if t.Sessions == nil {
		return toolkit.Result{Output: "session is required"}, nil
	}
	caller, err := t.Sessions.GetSession(ctx, t.SessionID)
	if err != nil {
		return toolkit.Result{Output: err.Error()}, nil
	}
	if caller.Persona() != "orb" {
		return toolkit.Result{Output: "only orb can save a persona"}, nil
	}
	name := strings.TrimSpace(args.Name)
	soul := strings.TrimSpace(args.SoulMarkdown)
	if name == "" || soul == "" {
		return toolkit.Result{Output: "name and soul_markdown are required"}, nil
	}
	id := slug(args.ID)
	if id == "" {
		id = slug(name)
	}
	if id == "" || id == "orb" {
		return toolkit.Result{Output: "orb cannot be edited"}, nil
	}
	card, err := submitPersonaChange(ctx, personaChange{ID: id, Name: name, Job: args.Job, SoulMarkdown: soul}, t.wait)
	return result(card, err)
}

func slug(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	var b strings.Builder
	dash := false
	for _, r := range value {
		ok := (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9')
		if ok {
			b.WriteRune(r)
			dash = false
			continue
		}
		if b.Len() > 0 && !dash {
			b.WriteByte('-')
			dash = true
		}
	}
	out := strings.Trim(b.String(), "-")
	if len(out) > 48 {
		out = strings.Trim(out[:48], "-")
	}
	return out
}

type personaCard struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Job  string `json:"job"`
}

// Electron owns persona state. The tool leaves a change request in a mailbox
// inside the write-guarded personas tree and waits for Electron's outcome.
// File names must match cometline/electron/src/domains/persona-change-requests.ts.
const (
	changeRequestDir    = ".requests"
	changeDesktopPID    = "desktop.pid"
	changeRequestSuffix = ".request.json"
	changeResultSuffix  = ".result.json"
	changeWait          = 10 * time.Second
	changePoll          = 25 * time.Millisecond
	maxChangeBytes      = 1 << 20
)

var (
	errNoDesktop     = errors.New("the Cometline desktop app is not running; open Cometline and try again, because only the desktop app can save personas")
	errChangeTimeout = errors.New("the Cometline desktop app did not pick up the persona change in time; nothing was saved")
	errChangeUnknown = errors.New("the Cometline desktop app started applying the persona change but did not confirm it; check Settings before retrying")
)

type personaChange struct {
	ID           string  `json:"id"`
	Name         string  `json:"name"`
	Job          *string `json:"job,omitempty"`
	SoulMarkdown string  `json:"soul_markdown"`
}

type personaChangeResult struct {
	OK      bool        `json:"ok"`
	Persona personaCard `json:"persona"`
	Error   string      `json:"error"`
}

func submitPersonaChange(ctx context.Context, change personaChange, wait time.Duration) (personaCard, error) {
	data, err := paths.DataDir()
	if err != nil {
		return personaCard{}, err
	}
	dir := filepath.Join(data, "personas", changeRequestDir)
	if !desktopAlive(dir) {
		return personaCard{}, errNoDesktop
	}
	raw, err := json.Marshal(change)
	if err != nil {
		return personaCard{}, fmt.Errorf("encode persona change: %w", err)
	}
	if len(raw) > maxChangeBytes {
		return personaCard{}, errors.New("persona change exceeds the 1 MiB limit")
	}
	base := filepath.Join(dir, rand.Text())
	request, resultPath := base+changeRequestSuffix, base+changeResultSuffix
	if err := publishChange(base+".tmp", request, raw); err != nil {
		return personaCard{}, fmt.Errorf("submit persona change: %w", err)
	}
	if wait <= 0 {
		wait = changeWait
	}
	outcome, err := awaitChange(ctx, resultPath, wait)
	if err == nil {
		return outcome.card()
	}
	// Electron claims a request by renaming it, so removing it here withdraws it.
	if os.Remove(request) == nil {
		return personaCard{}, err
	}
	if ctx.Err() != nil {
		return personaCard{}, errChangeUnknown
	}
	if outcome, err = awaitChange(ctx, resultPath, wait); err != nil {
		return personaCard{}, errChangeUnknown
	}
	return outcome.card()
}

func (r personaChangeResult) card() (personaCard, error) {
	if r.OK {
		return r.Persona, nil
	}
	if r.Error == "" {
		return personaCard{}, errors.New("the Cometline desktop app rejected the persona change")
	}
	return personaCard{}, errors.New(r.Error)
}

func desktopAlive(dir string) bool {
	if info, err := os.Lstat(dir); err != nil || !info.IsDir() {
		return false
	}
	raw, err := os.ReadFile(filepath.Join(dir, changeDesktopPID))
	if err != nil {
		return false
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(raw)))
	if err != nil || pid <= 0 {
		return false
	}
	proc, err := os.FindProcess(pid)
	if err != nil {
		return false
	}
	defer func() { _ = proc.Release() }()
	err = proc.Signal(syscall.Signal(0))
	return err == nil || errors.Is(err, os.ErrPermission)
}

func publishChange(tmp, path string, raw []byte) error {
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

func awaitChange(ctx context.Context, path string, wait time.Duration) (personaChangeResult, error) {
	deadline := time.NewTimer(wait)
	defer deadline.Stop()
	tick := time.NewTicker(changePoll)
	defer tick.Stop()
	for {
		raw, err := os.ReadFile(path)
		if err == nil {
			_ = os.Remove(path)
			var outcome personaChangeResult
			if err := json.Unmarshal(raw, &outcome); err != nil {
				return personaChangeResult{Error: "could not read the desktop app's reply: " + err.Error()}, nil
			}
			return outcome, nil
		}
		select {
		case <-ctx.Done():
			return personaChangeResult{}, fmt.Errorf("persona change cancelled: %w", ctx.Err())
		case <-deadline.C:
			return personaChangeResult{}, errChangeTimeout
		case <-tick.C:
		}
	}
}
