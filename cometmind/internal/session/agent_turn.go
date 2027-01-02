package session

// AgentTurn identifies which persisted session and model the agent runner should use.
type AgentTurn struct {
	ID         string
	PersonaID  string
	ModelID    string
	ProviderID string
	// ReasoningEffort is an optional per-turn reasoning effort override
	// using a value advertised by the selected model. Empty means the provider default.
	ReasoningEffort string
	// OpensWithSteer means the turn was started for queued input whose model
	// context the runner takes from the steer queue before its first step.
	OpensWithSteer bool
}

// AgentTurnFromSession builds a turn handle from a loaded session row.
func AgentTurnFromSession(sess Session) AgentTurn {
	return AgentTurn{
		ID:         sess.ID,
		PersonaID:  sess.PersonaID,
		ModelID:    sess.ModelID,
		ProviderID: sess.ProviderID,
	}
}
