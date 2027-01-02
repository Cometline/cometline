package cmd

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/providerauth"

	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/processctl"
	"github.com/Cometline/cometline/cometmind/internal/runtime"
	"github.com/Cometline/cometline/cometmind/internal/server"
	"github.com/spf13/cobra"
	"go.uber.org/zap"
)

var (
	servePort        int
	serveWatchParent bool
	serveNewDesktop  bool
)

var errPortInUse = errors.New("port is in use")

// exitPortInUse tells the desktop app that another process holds the port.
// Keep it in step with cometmind-lifecycle.ts.
const exitPortInUse = 98

// ExitCode maps an error from Execute to a process exit code.
func ExitCode(err error) int {
	if errors.Is(err, errPortInUse) {
		return exitPortInUse
	}
	return 1
}

var serveCmd = &cobra.Command{
	Use:   "serve",
	Short: "Start the local HTTP + SSE server",
	RunE:  runServe,
}

func init() {
	serveCmd.Flags().IntVar(&servePort, "port", 7700, "Port to bind on 127.0.0.1")
	serveCmd.Flags().BoolVar(&serveWatchParent, "watch-parent", false, "Shut down automatically when the launching parent process exits (for sidecar use)")
	serveCmd.Flags().BoolVar(&serveNewDesktop, "created-desktop-settings", false, "The desktop app created its settings file during this launch")
	_ = serveCmd.Flags().MarkHidden("created-desktop-settings")
	rootCmd.AddCommand(serveCmd)
}

func runServe(_ *cobra.Command, _ []string) error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	parentPID := originalParentPID()
	if serveWatchParent {
		watchCtx, cancel := context.WithCancel(ctx)
		defer cancel()
		watchParentPID(watchCtx, parentPID, cancel)
		ctx = watchCtx
	} else {
		parentPID = 0
	}
	token, supplied, err := loadClientToken()
	if err != nil {
		return err
	}
	serveDesktop = supplied
	restart, err := serveOnce(ctx, server.BearerToken{Token: token})
	if err != nil || !restart || ctx.Err() != nil {
		return err
	}
	carried := ""
	if supplied {
		carried = token.Reveal()
	}
	return reexec(parentPID, carried)
}

// serveOnce runs the server until ctx ends or a settings change asks for a
// restart. Everything is released when it returns.
func serveOnce(parent context.Context, auth server.Authenticator) (restart bool, err error) {
	ctx, stop := context.WithCancel(parent)
	defer stop()
	hupCh := make(chan os.Signal, 1)
	signal.Notify(hupCh, syscall.SIGHUP)
	defer signal.Stop(hupCh)

	// Claim the port first, so a second serve touches nothing the first owns.
	listener, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", servePort))
	if err != nil {
		// 10048 is WSAEADDRINUSE.
		if errors.Is(err, syscall.EADDRINUSE) || errors.Is(err, syscall.Errno(10048)) {
			return false, fmt.Errorf("%w: %w", errPortInUse, err)
		}
		return false, err
	}
	defer listener.Close()

	if err := runtime.SeedSettings(); err != nil {
		return false, err
	}
	rt, err := runtime.NewWithOptions(ctx, runtime.Options{Desktop: serveDesktop})
	if err != nil {
		return false, err
	}
	defer rt.Close()
	defer stop()
	rt.InstallStarterPersonas(ctx, serveNewDesktop)
	var restarting atomic.Bool
	rt.OnRestartRequest(func() {
		if restarting.CompareAndSwap(false, true) {
			// Let the response that announced the restart reach the client.
			time.AfterFunc(300*time.Millisecond, stop)
		}
	})
	if err := processctl.WriteMetadata(processctl.ModeServe); err != nil {
		return false, err
	}
	defer processctl.RemoveMetadata(processctl.ModeServe)
	go handleReloadSignal(ctx, hupCh, processctl.ModeServe, func(reloadCtx context.Context) error {
		defer rt.Settings.NotifyExternal()
		return rt.Reload(reloadCtx)
	})

	cleanupStartupSessions(ctx, rt)

	gateways, err := rt.StartGateways(ctx, "http://"+listener.Addr().String())
	if err != nil {
		return false, err
	}
	engine, err := newServeEngine(ctx, rt, gateways, auth)
	if err != nil {
		return false, err
	}

	startServeWorkers(ctx, rt)

	err = serveHTTP(ctx, listener, engine)
	if restarting.Load() {
		return true, nil
	}
	return false, err
}

// cleanupStartupSessions prunes sessions and workspaces that should not show
// up in the initial session list.
func cleanupStartupSessions(ctx context.Context, rt *runtime.Runtime) {
	// Remove unused New Chat rows before serving requests so the initial session
	// list cannot include a conversation that was never started.
	if pruned, err := rt.Sessions.PruneUnusedUserSessions(ctx); err != nil {
		logging.L().Warn("session.unused_prune_failed", zap.Error(err))
	} else if pruned > 0 {
		logging.L().Info("session.unused_pruned", zap.Int("count", pruned))
	}
	if discarded, err := rt.Sessions.DiscardFinishedEphemeralSessions(ctx, nil); err != nil {
		logging.L().Warn("session.ephemeral_discard_failed", zap.Error(err))
	} else if discarded > 0 {
		logging.L().Info("session.ephemeral_discarded", zap.Int("count", discarded))
	}

	// Prune workspaces whose filesystem path no longer exists. This stats every
	// workspace path (slow on network mounts), so run it in the background to
	// keep it off the startup critical path.
	go func() {
		if pruned, err := rt.Sessions.PruneMissingWorkspaces(ctx); err != nil {
			logging.L().Warn("workspace.prune_failed", zap.Error(err))
		} else if pruned > 0 {
			logging.L().Info("workspace.pruned", zap.Int("count", pruned))
		}
	}()
}

func newServeEngine(ctx context.Context, rt *runtime.Runtime, gateways server.Gateways, auth server.Authenticator) (http.Handler, error) {
	engine, err := server.New(server.Deps{
		Config:    rt.Config,
		Sessions:  rt.Sessions,
		Memory:    rt.Memory,
		Events:    rt.Events,
		Jobs:      rt.Jobs,
		Inbox:     rt.Inbox,
		Usage:     rt.Usage,
		Scheduler: rt.Scheduler,
		RunRetention: func(ctx context.Context) (server.RetentionResult, error) {
			return rt.RunRetention(ctx)
		},
		RunBackup: func(ctx context.Context) (server.BackupResult, error) {
			return rt.RunBackup(ctx)
		},
		SetJobSettings: func(s jobs.Settings) {
			rt.SetJobSettings(s)
		},
		Turns:        rt.StartTurns(ctx),
		Handoffs:     rt.EnableHandoffs(ctx),
		ACPMgr:       rt.ACPManager(),
		MCPMgr:       rt.MCPManager(),
		SubagentOrch: rt.SubagentOrchestrator(),
		Curator:      rt.Curator,
		Questions:    rt.Questions(),
		Todos:        rt.Todos(),
		Personas:     rt.Personas,
		Settings:     rt.Settings,
		Gateways:     gateways,
		Auth:         auth,
		ProviderAuth: providerauth.New(ctx, providerauth.Config{}),
	})
	if err != nil {
		return nil, err
	}
	return engine, nil
}

func startServeWorkers(ctx context.Context, rt *runtime.Runtime) {
	rt.StartJobsMaintenance(ctx)
	rt.StartRetentionMaintenance(ctx)
	rt.StartBackupMaintenance(ctx)
	rt.StartScheduler(ctx)
	rt.StartSkillCurator(ctx)
	rt.StartAutonomousJobWorker(ctx)
	rt.StartInboxWorker(ctx)
}

func serveHTTP(ctx context.Context, listener net.Listener, handler http.Handler) error {
	// Event streams never end on their own; closing them lets shutdown finish.
	streams, endStreams := context.WithCancel(context.Background())
	defer endStreams()
	httpServer := &http.Server{
		Handler:           endStreamsOn(streams, handler),
		ReadHeaderTimeout: 5 * time.Second,
	}
	httpServer.RegisterOnShutdown(endStreams)

	errCh := make(chan error, 1)
	go func() {
		errCh <- httpServer.Serve(listener)
	}()

	select {
	case err := <-errCh:
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		return nil
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := httpServer.Shutdown(shutdownCtx); err != nil {
			return err
		}
		err := <-errCh
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		return nil
	}
}

func endStreamsOn(streams context.Context, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/events") {
			ctx, cancel := context.WithCancel(r.Context())
			defer cancel()
			defer context.AfterFunc(streams, cancel)()
			r = r.WithContext(ctx)
		}
		next.ServeHTTP(w, r)
	})
}
