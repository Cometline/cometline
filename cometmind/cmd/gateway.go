package cmd

import (
	"context"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/cstack"
	"github.com/Cometline/cometline/cometmind/internal/gateway"
	discordgw "github.com/Cometline/cometline/cometmind/internal/gateway/discord"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/paths"
	"github.com/Cometline/cometline/cometmind/internal/processctl"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/runtime"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/spf13/cobra"
	"go.uber.org/zap"
)

var (
	gatewayPlatform    string
	gatewayPersona     string
	gatewayWatchParent bool
	gatewayDesktop     bool
	gatewayServeURL    string
)

var gatewayCmd = &cobra.Command{
	Use:   "gateway",
	Short: "Run the messaging gateway (Discord, etc.)",
}

var gatewayRunCmd = &cobra.Command{
	Use:   "run",
	Short: "Start the messaging gateway",
	RunE:  runGateway,
}

func init() {
	gatewayRunCmd.Flags().StringVar(&gatewayPlatform, "platform", "discord", "Platform adapter to start")
	gatewayRunCmd.Flags().StringVar(&gatewayPersona, "persona", "", "Persona whose Discord config this process serves")
	gatewayRunCmd.Flags().BoolVar(&gatewayWatchParent, "watch-parent", false, "Shut down automatically when the launching parent process exits (for gateways supervised by serve)")
	gatewayRunCmd.Flags().StringVar(&gatewayServeURL, "serve-url", gateway.DefaultServeURL, "CometMind serve base URL for event forwarding")
	gatewayRunCmd.Flags().BoolVar(&gatewayDesktop, "desktop", false, "Run as part of the desktop app (set by a supervising serve)")
	_ = gatewayRunCmd.Flags().MarkHidden("desktop")
	gatewayCmd.AddCommand(gatewayRunCmd)
	rootCmd.AddCommand(gatewayCmd)
}

func runGateway(_ *cobra.Command, _ []string) error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	hupCh := make(chan os.Signal, 1)
	signal.Notify(hupCh, syscall.SIGHUP)
	defer signal.Stop(hupCh)

	if gatewayWatchParent {
		watchCtx, cancel := context.WithCancel(ctx)
		defer cancel()
		watchParent(watchCtx, cancel)
		ctx = watchCtx
	}

	// Claim the Discord gateway slot before opening SQLite so a previous
	// orphaned/recycled gateway releases the DB and Websocket first.
	gatewayMode := processctl.ModeGatewayDiscord
	if gatewayPlatform == "discord" && strings.TrimSpace(gatewayPersona) != "" {
		gatewayMode = processctl.PersonaGatewayMode(strings.TrimSpace(gatewayPersona))
	}
	if gatewayPlatform == "discord" {
		if err := processctl.ClaimExclusive(gatewayMode, 6*time.Second); err != nil {
			return err
		}
		defer processctl.RemoveMetadata(gatewayMode)
	}

	rt, err := runtime.NewWithOptions(ctx, runtime.Options{Desktop: gatewayDesktop})
	if err != nil {
		return err
	}
	defer rt.Close()
	go handleReloadSignal(ctx, hupCh, gatewayMode, func(reloadCtx context.Context) error {
		return rt.Reload(reloadCtx)
	})

	runState := runstate.New(rt.DB)
	turns := gateway.NewTurnRunTracker(runState)
	rt.SetSessionRunningChecker(turns.Running)
	rt.StartJobsMaintenance(ctx)
	rt.StartRetentionMaintenance(ctx)

	router := newGatewayRouter(rt, turns)
	if id := strings.TrimSpace(gatewayPersona); id != "" {
		if err := scopeGatewayToPersona(ctx, rt, router, id); err != nil {
			return err
		}
	}
	switch gatewayPlatform {
	case "discord":
		return runDiscordGateway(ctx, rt, router)
	default:
		return fmt.Errorf("unsupported platform %q", gatewayPlatform)
	}
}

func newGatewayRouter(rt *runtime.Runtime, turns *gateway.TurnRunTracker) *gateway.Router {
	var router *gateway.Router
	router = &gateway.Router{
		Sessions:     rt.Sessions,
		Config:       rt.Config,
		Jobs:         rt.Jobs,
		Turns:        turns,
		Events:       &gateway.EventBridge{BaseURL: strings.TrimRight(gatewayServeURL, "/")},
		Subagents:    rt.SubagentOrchestrator(),
		JobProposals: gateway.NewJobProposalStore(),
		Runner: gateway.AgentRunner{
			NewRunner: func(sess session.Session, workspacePath string, msg gateway.InboundMessage) (gateway.TurnRunner, error) {
				mode, _ := session.ParseAgentMode(sess.AgentMode)
				if _, ok := cstack.ParseSlash(msg.Text); ok {
					mode = session.AgentModeCstack
				}
				channelID := msg.ChannelID
				if msg.ThreadID != "" {
					channelID = msg.ThreadID
				}
				return rt.RunnerForGatewayMode(sess, workspacePath, jobs.PlatformDiscord, channelID, mode, router.Allowlisted(msg))
			},
		},
	}
	return router
}

// scopeGatewayToPersona gives the router one persona's Discord settings. Only
// an unset workspace falls back to the shared default; allowlists never do.
func scopeGatewayToPersona(ctx context.Context, rt *runtime.Runtime, router *gateway.Router, personaID string) error {
	cfg, err := rt.DiscordConfigForPersona(ctx, personaID)
	if err != nil {
		return fmt.Errorf("load discord config for persona %q: %w", personaID, err)
	}
	if cfg.WorkspacePath == "" {
		cfg.WorkspacePath = router.Config.Gateway.Discord.WorkspacePath
	}
	if cfg.WorkspacePath == "" {
		home, err := paths.Home()
		if err != nil {
			return fmt.Errorf("default discord workspace: %w", err)
		}
		cfg.WorkspacePath = filepath.Join(home, "Cometline")
		if err := os.MkdirAll(cfg.WorkspacePath, 0o755); err != nil {
			return fmt.Errorf("default discord workspace: %w", err)
		}
	}
	router.PersonaID = personaID
	router.PersonaConfig = &cfg
	return nil
}

func runDiscordGateway(ctx context.Context, rt *runtime.Runtime, router *gateway.Router) error {
	cfg := router.DiscordConfig()
	adapter, err := discordgw.New(cfg)
	if err != nil {
		return err
	}
	wireDiscordAdapter(rt, router, adapter)
	if err := adapter.Start(ctx); err != nil {
		return err
	}
	fmt.Printf("cometmind gateway: discord connected (workspace %q)\n", cfg.WorkspacePath)
	<-ctx.Done()
	return adapter.Stop(context.Background())
}

// wireDiscordAdapter connects the adapter's slash commands, job notifications,
// and inbound messages to the router.
func wireDiscordAdapter(rt *runtime.Runtime, router *gateway.Router, adapter *discordgw.Adapter) {
	if n := rt.Jobs.Notifier(); n != nil {
		n.Register(gateway.DiscordJobNotifier{PersonaID: router.PersonaID, Reply: func(ctx context.Context, msg gateway.OutboundMessage) error {
			return adapter.Deliver(ctx, msg)
		}})
	}
	router.SetReplyHandler(func(ctx context.Context, msg gateway.OutboundMessage) error {
		return adapter.Deliver(ctx, msg)
	})
	router.Typing = adapter
	adapter.SetAuthorizer(router.Allowed)
	adapter.SetThreadCreatedHandler(func(ctx context.Context, userID, parentChannelID, threadID string) error {
		return router.EnsureThreadSession(ctx, discordgw.PlatformName, userID, parentChannelID, threadID)
	})
	adapter.SetChangeWorkspaceHandler(func(ctx context.Context, msg gateway.InboundMessage, path string) (string, error) {
		return router.ChangeWorkspace(ctx, msg, path)
	})
	adapter.SetClearHandler(func(ctx context.Context, msg gateway.InboundMessage) (string, error) {
		return router.HandleClearSlash(ctx, msg)
	})
	adapter.SetCompactHandler(func(ctx context.Context, msg gateway.InboundMessage) (string, error) {
		return router.HandleCompactSlash(ctx, msg)
	})
	adapter.SetStopHandler(func(ctx context.Context, msg gateway.InboundMessage) (string, error) {
		return router.HandleStopSlash(ctx, msg)
	})
	adapter.SetWorkspaceSuggestHandler(func(ctx context.Context, query string) ([]string, error) {
		return router.SuggestWorkspacePaths(ctx, query, 25)
	})
	adapter.SetJobsHandler(func(ctx context.Context, msg gateway.InboundMessage, jobID string) (string, string, error) {
		return router.HandleJobsSlash(ctx, msg, jobID)
	})
	adapter.SetJobSuggestHandler(func(ctx context.Context, query string) ([]jobs.Job, error) {
		items, err := router.ListReadyJobs(ctx)
		if err != nil {
			return nil, err
		}
		return filterJobsByQuery(items, query), nil
	})
	router.DeliverJobProposal = adapter.DeliverJobProposal
	adapter.SetCreateJobHandler(func(ctx context.Context, msg gateway.InboundMessage, description, dod, workspace string) (string, error) {
		return router.HandleCreateJobSlash(ctx, msg, description, dod, workspace)
	})
	adapter.SetJobProposalHandlers(
		router.HandleJobProposalSelect,
		router.HandleJobProposalConfirm,
		router.HandleJobProposalCancel,
	)
	adapter.SetInboundHandler(func(ctx context.Context, msg gateway.InboundMessage) {
		if err := router.HandleInbound(ctx, msg); err != nil {
			logging.L().Error("discord.handle_inbound.failed", zap.Error(err))
		}
	})
}

// filterJobsByQuery keeps jobs whose ID or description contains query,
// case-insensitively. An empty query keeps every job.
func filterJobsByQuery(items []jobs.Job, query string) []jobs.Job {
	query = strings.ToLower(strings.TrimSpace(query))
	if query == "" {
		return items
	}
	filtered := make([]jobs.Job, 0, len(items))
	for _, job := range items {
		if strings.Contains(strings.ToLower(job.ID), query) || strings.Contains(strings.ToLower(job.Description), query) {
			filtered = append(filtered, job)
		}
	}
	return filtered
}
