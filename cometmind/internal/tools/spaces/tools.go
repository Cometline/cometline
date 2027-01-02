package spaces

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

type SearchSpace struct {
	Sessions  Reader
	SessionID string
}

func (SearchSpace) Spec() toolkit.ToolSpec {
	return toolkit.ToolSpec{
		Name: "search_space",
		Description: "Search other chats in your own space by title or message. Returns titles and matching excerpts. " +
			"Call this when the task needs an earlier chat. Reply with chat titles, not ids. " +
			"Pass session_id and pattern to grep one chat; each hit includes a 1-based offset for read_space_session.",
		Parameters: json.RawMessage(`{"type":"object","properties":{
			"query":{"type":"string","minLength":1,"description":"Space-wide title or message search"},
			"session_id":{"type":"string","description":"Limit the search to one chat returned earlier"},
			"pattern":{"type":"string","description":"Pattern to grep inside session_id"},
			"literal_text":{"type":"boolean","description":"Treat pattern as literal text, not regex"}
		},"additionalProperties":false}`),
	}
}

func (t SearchSpace) Execute(ctx context.Context, input json.RawMessage) (toolkit.Result, error) {
	var args struct {
		Query       string `json:"query"`
		SessionID   string `json:"session_id"`
		Pattern     string `json:"pattern"`
		LiteralText bool   `json:"literal_text"`
	}
	if err := decode(ctx, t.SessionID, input, &args); err != nil {
		return toolkit.InvalidToolInputResult("search_space", input, err), nil
	}
	if t.Sessions == nil {
		return toolkit.Result{Output: "a session is required"}, nil
	}
	sessionID := strings.TrimSpace(args.SessionID)
	pattern := strings.TrimSpace(args.Pattern)
	query := strings.TrimSpace(args.Query)
	if sessionID != "" {
		if pattern == "" {
			pattern = query
		}
		if pattern == "" {
			return toolkit.Result{Output: "pattern is required when session_id is set"}, nil
		}
		hits, err := GrepSession(ctx, t.Sessions, t.SessionID, sessionID, pattern, args.LiteralText)
		return result(map[string]any{"hits": hits}, err)
	}
	if query == "" {
		return toolkit.Result{Output: "query is required"}, nil
	}
	hits, err := session.SearchSpace(ctx, t.Sessions, t.SessionID, "", query)
	return result(map[string]any{"hits": hits}, err)
}

type ReadSpaceSession struct {
	Sessions  Reader
	SessionID string
}

func (ReadSpaceSession) Spec() toolkit.ToolSpec {
	return toolkit.ToolSpec{
		Name: "read_space_session",
		Description: "Read one page of another chat returned by search_space. Does not run the chat. " +
			"offset is a 1-based message index. Omit offset to read the latest window. " +
			"If has_more is true, call again with offset to continue. Reply with the chat title, not the id.",
		Parameters: json.RawMessage(`{"type":"object","properties":{
			"session_id":{"type":"string","minLength":1},
			"offset":{"type":"integer","description":"1-based message index to start from. Omit to read the latest window."},
			"limit":{"type":"integer","description":"Maximum number of messages to return"}
		},"required":["session_id"],"additionalProperties":false}`),
	}
}

func (t ReadSpaceSession) Execute(ctx context.Context, input json.RawMessage) (toolkit.Result, error) {
	var args struct {
		SessionID string `json:"session_id"`
		Offset    int    `json:"offset"`
		Limit     int    `json:"limit"`
	}
	if err := decode(ctx, t.SessionID, input, &args); err != nil {
		return toolkit.InvalidToolInputResult("read_space_session", input, err), nil
	}
	id := strings.TrimSpace(args.SessionID)
	if id == "" || t.Sessions == nil {
		return toolkit.Result{Output: "session_id and a session are required"}, nil
	}
	page, err := ReadPage(ctx, t.Sessions, t.SessionID, id, args.Offset, args.Limit)
	return result(page, err)
}

type HandoffSpace struct {
	SessionID string
	Handoff   HandoffFunc
}

func (HandoffSpace) Spec() toolkit.ToolSpec {
	return toolkit.ToolSpec{
		Name: "handoff_space",
		Description: "Ask another persona on this runtime. A turn may hand off more than once, including asking back. " +
			"Omit target_session_id to continue the existing handoff chat for that persona. Set new_session to open another chat. " +
			"Optionally share only explicitly selected owned file IDs. " +
			"Returns when that persona has the question, not when they have answered. Do not poll. " +
			"A later run brings session_id, status, and reply. Do not treat the handoff as accepted work until that run has seen the result. " +
			"Reply to the user with the persona name, not the id.",
		Parameters: json.RawMessage(`{"type":"object","properties":{
			"to_persona_id":{"type":"string","minLength":1},
			"text":{"type":"string","minLength":1},
			"target_session_id":{"type":"string"},
			"new_session":{"type":"boolean"},
			"file_ids":{"type":"array","items":{"type":"string","minLength":1}}
		},"required":["to_persona_id","text"],"additionalProperties":false}`),
	}
}

func (t HandoffSpace) Execute(ctx context.Context, input json.RawMessage) (toolkit.Result, error) {
	var req HandoffRequest
	if err := decode(ctx, t.SessionID, input, &req); err != nil {
		return toolkit.InvalidToolInputResult("handoff_space", input, err), nil
	}
	if err := req.Validate(); err != nil {
		return toolkit.Result{Output: err.Error()}, nil
	}
	if t.Handoff == nil {
		return toolkit.Result{Output: "handoff unavailable"}, nil
	}
	card, err := t.Handoff(ctx, t.SessionID, req)
	return result(card, err)
}

func decode(ctx context.Context, caller string, raw json.RawMessage, dst any) error {
	if active := toolkit.ToolSessionFrom(ctx); caller == "" || (active != "" && active != caller) {
		return errors.New("missing or mismatched calling session")
	}
	if !toolkit.IsCompleteJSONObject(raw) {
		return errors.New("expected a JSON object")
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	return d.Decode(dst)
}

func result(value any, err error) (toolkit.Result, error) {
	if err != nil {
		return toolkit.Result{Output: err.Error()}, nil
	}
	raw, err := json.Marshal(value)
	return toolkit.Result{OK: err == nil, Output: string(raw)}, err
}
