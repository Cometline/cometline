package turnreview

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/db"
	"github.com/Cometline/cometline/cometmind/internal/session"
)

func rowsSinceLastUser(rows []db.Message) []db.Message {
	start := 0
	for i, row := range rows {
		if row.Role == "user" {
			start = i
		}
	}
	if len(rows) == 0 {
		return nil
	}
	return rows[start:]
}

func callsInRows(calls []db.ToolCall, rows []db.Message) []db.ToolCall {
	if len(rows) == 0 || len(calls) == 0 {
		return nil
	}
	ids := map[string]bool{}
	for _, row := range rows {
		ids[row.ID] = true
	}
	kept := make([]db.ToolCall, 0, len(calls))
	for _, call := range calls {
		if ids[call.MessageID] {
			kept = append(kept, call)
		}
	}
	return kept
}

// toolCallingIterations counts assistant steps that issued at least one tool call.
// A final text-only step does not count. One step with several calls counts once.
func toolCallingIterations(calls []db.ToolCall, rows []db.Message) int {
	if len(calls) == 0 {
		return 0
	}
	withCalls := map[string]bool{}
	for _, call := range calls {
		withCalls[call.MessageID] = true
	}
	role := map[string]string{}
	for _, row := range rows {
		role[row.ID] = row.Role
	}
	n := 0
	for id := range withCalls {
		if role[id] == "assistant" || role[id] == "" {
			n++
		}
	}
	return n
}

func formatTurnTranscript(rows []db.Message, calls []db.ToolCall) string {
	userIdx := -1
	for i, row := range rows {
		if row.Role == "user" {
			userIdx = i
		}
	}
	if userIdx < 0 {
		return ""
	}
	return formatTranscriptRows(rows[userIdx:], calls)
}

func formatTranscriptSince(rows []db.Message, calls []db.ToolCall, since int64) string {
	if since <= 0 {
		return formatTranscriptRows(rows, calls)
	}
	start := len(rows)
	for i, row := range rows {
		if row.CreatedAt > since {
			start = i
			break
		}
	}
	return formatTranscriptRows(rows[start:], calls)
}

func formatTranscriptRows(rows []db.Message, calls []db.ToolCall) string {
	byMessage := map[string][]db.ToolCall{}
	for _, call := range calls {
		byMessage[call.MessageID] = append(byMessage[call.MessageID], call)
	}
	var b strings.Builder
	for _, row := range rows {
		switch row.Role {
		case "user":
			fmt.Fprintf(&b, "User: %s\n", session.DisplayTextFromStoredContent(row.Content))
		case "assistant":
			text := strings.TrimSpace(session.DisplayTextFromStoredContent(row.Content))
			if text != "" {
				fmt.Fprintf(&b, "Assistant: %s\n", text)
			}
			for _, call := range byMessage[row.ID] {
				fmt.Fprintf(&b, "Tool %s %s\n", call.ToolName, strings.TrimSpace(call.Arguments))
				if strings.TrimSpace(call.Result) != "" {
					fmt.Fprintf(&b, "Result: %s\n", strings.TrimSpace(call.Result))
				}
			}
		case "tool_result":
			var payload struct {
				ToolCallID string `json:"tool_call_id"`
				Content    string `json:"content"`
				IsError    bool   `json:"is_error"`
			}
			if err := json.Unmarshal([]byte(row.Content), &payload); err != nil {
				continue
			}
			label := "ok"
			if payload.IsError {
				label = "error"
			}
			fmt.Fprintf(&b, "Tool result %s (%s): %s\n", payload.ToolCallID, label, strings.TrimSpace(payload.Content))
		}
	}
	return b.String()
}
