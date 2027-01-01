package spaces

import (
	"context"
	"errors"
	"strings"
)

type HandoffRequest struct {
	ToPersonaID     string   `json:"to_persona_id"`
	TargetSessionID string   `json:"target_session_id,omitempty"`
	NewSession      bool     `json:"new_session,omitempty"`
	Text            string   `json:"text"`
	FileIDs         []string `json:"file_ids,omitempty"`
}

type Card struct {
	HandoffID string `json:"handoff_id"`
	SessionID string `json:"session_id"`
	Status    string `json:"status"`
}

type HandoffFunc func(context.Context, string, HandoffRequest) (Card, error)

func (req *HandoffRequest) Validate() error {
	req.ToPersonaID = strings.TrimSpace(req.ToPersonaID)
	req.TargetSessionID = strings.TrimSpace(req.TargetSessionID)
	req.Text = strings.TrimSpace(req.Text)
	if req.ToPersonaID == "" {
		return errors.New("to_persona_id is required")
	}
	if req.Text == "" {
		return errors.New("text is required")
	}
	for i, id := range req.FileIDs {
		req.FileIDs[i] = strings.TrimSpace(id)
		if req.FileIDs[i] == "" {
			return errors.New("file id is required")
		}
	}
	return nil
}
