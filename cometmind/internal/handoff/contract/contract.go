// Package contract holds the request and card of a persona handoff. It has no
// dependencies, so the handoff_space tool can share these types with
// internal/handoff, which sits above the tool registry.
package contract

// Request asks another persona one question.
type Request struct {
	ToPersonaID string `json:"to_persona_id"`
	// TargetSessionID continues this chat in the target space. Empty continues
	// the chat remembered for that persona, or opens one.
	TargetSessionID string `json:"target_session_id,omitempty"`
	// NewSession opens another chat and takes precedence over TargetSessionID.
	NewSession bool   `json:"new_session,omitempty"`
	Text       string `json:"text"`
	// FileIDs are files owned by the caller that the target may read.
	FileIDs []string `json:"file_ids,omitempty"`
}

// Card acknowledges that the target persona has the question. The answer
// arrives later in the caller's session.
type Card struct {
	HandoffID string `json:"handoff_id"`
	SessionID string `json:"session_id"`
	Status    string `json:"status"`
}
