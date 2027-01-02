package session

import (
	"context"
	"slices"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/db"
)

// Reply is what the assistant answered to one user message.
type Reply struct {
	// Text is the last visible assistant text before the next user message.
	// Empty means there is no answer.
	Text string
	// Followed reports that a later user message closed this exchange.
	Followed bool
}

// ReplyTo finds the answer to the message questionID. Earlier steps and the
// answers to other messages in the same chat are never part of it. An unknown
// question has an empty Reply.
func (s *Service) ReplyTo(ctx context.Context, sessionID, questionID string) (Reply, error) {
	rows, err := s.ListMessageRows(ctx, sessionID)
	if err != nil {
		return Reply{}, err
	}
	var reply Reply
	start := slices.IndexFunc(rows, func(row db.Message) bool { return row.ID == questionID })
	if start < 0 {
		return reply, nil
	}
	for _, row := range rows[start+1:] {
		switch row.Role {
		case "user":
			reply.Followed = true
			return reply, nil
		case "assistant":
			if text := strings.TrimSpace(DisplayTextFromStoredContent(row.Content)); text != "" {
				reply.Text = text
			}
		}
	}
	return reply, nil
}
