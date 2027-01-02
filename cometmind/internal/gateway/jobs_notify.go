package gateway

import (
	"context"
	"fmt"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/jobs"
)

// DiscordJobNotifier delivers one persona's job lifecycle messages to Discord channels.
type DiscordJobNotifier struct {
	// PersonaID is the owner whose jobs are reported. Empty means the default
	// persona, matching Router.PersonaID.
	PersonaID string
	Reply     func(context.Context, OutboundMessage) error
}

func jobOwner(personaID string) string {
	if personaID = strings.TrimSpace(personaID); personaID == "" {
		return "minako"
	}
	return personaID
}

func (n DiscordJobNotifier) OnJobEvent(ctx context.Context, job jobs.Job, action, detail string) {
	if n.Reply == nil || job.SourceChannelID == "" || jobOwner(job.PersonaID) != jobOwner(n.PersonaID) {
		return
	}
	var text string
	switch action {
	case jobs.EventClaimed:
		text = fmt.Sprintf("Job claimed: %s.", job.Description)
	case jobs.EventCompleted:
		text = fmt.Sprintf("Job completed: %s.", job.Description)
		if strings.TrimSpace(detail) != "" {
			text += "\n" + detail
		}
	case jobs.EventReleased, jobs.EventLeaseExpired:
		text = fmt.Sprintf("Job released: %s (%s).", job.Description, detail)
	default:
		return
	}
	_ = n.Reply(ctx, OutboundMessage{
		Platform:  "discord",
		ChannelID: job.SourceChannelID,
		Text:      text,
	})
}
