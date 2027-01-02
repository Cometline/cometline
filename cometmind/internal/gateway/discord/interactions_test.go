package discord

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/gateway"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/bwmarrin/discordgo"
)

type interactionReply struct {
	Type discordgo.InteractionResponseType `json:"type"`
	Data struct {
		Content string                 `json:"content"`
		Flags   discordgo.MessageFlags `json:"flags"`
		Choices []json.RawMessage      `json:"choices"`
	} `json:"data"`
}

// fakeDiscord answers REST calls in memory and records interaction replies.
type fakeDiscord struct {
	mu      sync.Mutex
	replies []interactionReply
	threads int
}

func (f *fakeDiscord) RoundTrip(r *http.Request) (*http.Response, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	body := `{"id":"channel-1","type":0}`
	switch {
	case strings.HasSuffix(r.URL.Path, "/callback"):
		var reply interactionReply
		if err := json.NewDecoder(r.Body).Decode(&reply); err != nil {
			return nil, err
		}
		f.replies = append(f.replies, reply)
	case strings.HasSuffix(r.URL.Path, "/threads"):
		f.threads++
		body = `{"id":"thread-1","type":11,"parent_id":"channel-1"}`
	}
	return &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": {"application/json"}}, Body: io.NopCloser(strings.NewReader(body)), Request: r}, nil
}

func recordingAdapter(t *testing.T, allow bool) (*Adapter, *fakeDiscord, *[]string) {
	t.Helper()
	session, err := discordgo.New("Bot test-token")
	if err != nil {
		t.Fatal(err)
	}
	fake := &fakeDiscord{}
	session.Client = &http.Client{Transport: fake}
	a := &Adapter{Session: session}
	a.SetAuthorizer(func(msg gateway.InboundMessage) bool {
		if msg.UserID != "user-1" || msg.ChannelID != "channel-1" || msg.GuildID != "guild-1" {
			t.Errorf("authorizer got %+v", msg)
		}
		return allow
	})
	var calls []string
	record := func(name string) (string, error) {
		calls = append(calls, name)
		return "ok", nil
	}
	simple := func(name string) func(context.Context, gateway.InboundMessage) (string, error) {
		return func(context.Context, gateway.InboundMessage) (string, error) { return record(name) }
	}
	a.SetInboundHandler(func(context.Context, gateway.InboundMessage) { calls = append(calls, "create-skill") })
	a.SetThreadCreatedHandler(func(context.Context, string, string, string) error { _, err := record("thread"); return err })
	a.SetChangeWorkspaceHandler(func(context.Context, gateway.InboundMessage, string) (string, error) { return record("change") })
	a.SetClearHandler(simple("clear"))
	a.SetCompactHandler(simple("compact"))
	a.SetStopHandler(simple("stop"))
	a.SetWorkspaceSuggestHandler(func(context.Context, string) ([]string, error) {
		calls = append(calls, "suggest")
		return []string{"/ws"}, nil
	})
	a.SetJobsHandler(func(context.Context, gateway.InboundMessage, string) (string, string, error) {
		reply, err := record("jobs")
		return reply, "", err
	})
	a.SetJobSuggestHandler(func(context.Context, string) ([]jobs.Job, error) {
		calls = append(calls, "job-suggest")
		return []jobs.Job{{ID: "j", Description: "job"}}, nil
	})
	a.SetCreateJobHandler(func(context.Context, gateway.InboundMessage, string, string, string) (string, error) {
		return record("create-job")
	})
	a.SetJobProposalHandlers(
		func(string, string) (string, error) { return record("select") },
		func(context.Context, gateway.InboundMessage, string) (string, error) { return record("confirm") },
		func(string) error { _, err := record("cancel"); return err },
	)
	return a, fake, &calls
}

func TestOnInteractionCreateEnforcesAuthorizer(t *testing.T) {
	type testCase struct {
		name, handler string
		kind          discordgo.InteractionType
		data          discordgo.InteractionData
	}
	command := func(name string) discordgo.ApplicationCommandInteractionData {
		return discordgo.ApplicationCommandInteractionData{Name: name, Options: []*discordgo.ApplicationCommandInteractionDataOption{
			{Name: "path", Type: discordgo.ApplicationCommandOptionString, Value: "/ws"},
		}}
	}
	component := func(id string) discordgo.MessageComponentInteractionData {
		return discordgo.MessageComponentInteractionData{CustomID: id, Values: []string{"/ws"}}
	}
	cases := []testCase{
		{"change autocomplete", "suggest", discordgo.InteractionApplicationCommandAutocomplete, command("change")},
		{"jobs autocomplete", "job-suggest", discordgo.InteractionApplicationCommandAutocomplete, command("jobs")},
		{"create-job autocomplete", "suggest", discordgo.InteractionApplicationCommandAutocomplete, command("create-job")},
		{"select", "select", discordgo.InteractionMessageComponent, component(gateway.JobProposalSelectCustomID("p1"))},
		{"confirm", "confirm", discordgo.InteractionMessageComponent, component(gateway.JobProposalConfirmCustomID("p1"))},
		{"cancel", "cancel", discordgo.InteractionMessageComponent, component(gateway.JobProposalCancelCustomID("p1"))},
	}
	for _, name := range []string{"thread", "create-skill", "clear", "compact", "stop", "change", "jobs", "create-job"} {
		cases = append(cases, testCase{name, name, discordgo.InteractionApplicationCommand, command(name)})
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			interaction := func() *discordgo.InteractionCreate {
				return &discordgo.InteractionCreate{Interaction: &discordgo.Interaction{
					ID: "i1", AppID: "app", Token: "tok", Type: tc.kind, Data: tc.data,
					GuildID: "guild-1", ChannelID: "channel-1",
					Member: &discordgo.Member{User: &discordgo.User{ID: "user-1"}},
				}}
			}

			a, fake, calls := recordingAdapter(t, false)
			a.onInteractionCreate(a.Session, interaction())
			if len(*calls) != 0 || fake.threads != 0 {
				t.Fatalf("rejected interaction ran %v and created %d threads", *calls, fake.threads)
			}
			if len(fake.replies) != 1 {
				t.Fatalf("got %d replies, want 1", len(fake.replies))
			}
			reply := fake.replies[0]
			if tc.kind == discordgo.InteractionApplicationCommandAutocomplete {
				if reply.Type != discordgo.InteractionApplicationCommandAutocompleteResult || len(reply.Data.Choices) != 0 {
					t.Fatalf("autocomplete reply = %+v", reply)
				}
			} else if reply.Type != discordgo.InteractionResponseChannelMessageWithSource ||
				reply.Data.Flags&discordgo.MessageFlagsEphemeral == 0 || !strings.Contains(reply.Data.Content, "not allowed") {
				t.Fatalf("refusal reply = %+v", reply)
			}

			// The same interaction must reach its handler when allowed.
			a, _, calls = recordingAdapter(t, true)
			a.onInteractionCreate(a.Session, interaction())
			if len(*calls) != 1 || (*calls)[0] != tc.handler {
				t.Fatalf("allowed interaction ran %v, want %s", *calls, tc.handler)
			}
		})
	}
}
