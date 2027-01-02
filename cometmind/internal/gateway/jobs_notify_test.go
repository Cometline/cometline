package gateway

import (
	"context"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/jobs"
)

func TestDiscordJobNotifierOnlyReportsItsPersona(t *testing.T) {
	for _, tc := range []struct{ persona, want string }{
		{"kitty", "kitty"},
		{"", "minako"},
	} {
		var sent []string
		n := DiscordJobNotifier{PersonaID: tc.persona, Reply: func(_ context.Context, msg OutboundMessage) error {
			sent = append(sent, msg.Text)
			return nil
		}}
		for _, owner := range []string{"minako", "kitty", "orb"} {
			n.OnJobEvent(context.Background(), jobs.Job{PersonaID: owner, Description: owner, SourceChannelID: "c"}, jobs.EventClaimed, "")
		}
		if len(sent) != 1 || !strings.Contains(sent[0], tc.want) {
			t.Fatalf("notifier for %q sent %v, want only %s", tc.persona, sent, tc.want)
		}
	}
}
