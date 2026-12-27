package runtime

import (
	"context"
	"os"
	"strings"

	cometsdk "github.com/Cometline/cometline/comet-sdk"
	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/generation"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/provider"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/skills"
	"github.com/Cometline/cometline/cometmind/internal/subagent"
	"github.com/Cometline/cometline/cometmind/internal/tools"
	"go.uber.org/zap"
)

// RunnerOptions controls how a runner is assembled. Most callers should use
// RunnerFor, RunnerForMode, SubagentRunnerFor, or RunnerForGateway instead.
type RunnerOptions struct {
	MaxSteps        int
	Platform        string
	SourceChannelID string
	Subagent        bool
	SubagentMode    tools.SubagentMode
	AgentMode       session.AgentMode
}

// RunnerFor returns an agent runner wired for a specific session and workspace
// using the session's persisted agent mode.
func (r *Runtime) RunnerFor(sess session.Session, workspacePath string) (*agent.Runner, error) {
	mode, err := session.ParseAgentMode(sess.AgentMode)
	if err != nil {
		return nil, err
	}
	return r.runnerFor(sess, workspacePath, RunnerOptions{AgentMode: mode})
}

// RunnerForMode returns an agent runner wired for a specific session, workspace,
// and explicit per-turn agent mode.
func (r *Runtime) RunnerForMode(sess session.Session, workspacePath string, mode session.AgentMode) (*agent.Runner, error) {
	return r.runnerFor(sess, workspacePath, RunnerOptions{AgentMode: mode})
}

// SubagentRunnerFor returns a runner for an in-process subagent child session.
// mode selects research (no file edits or commands) vs coding (edit/write/run) tool surface.
func (r *Runtime) SubagentRunnerFor(child session.Session, workspacePath string, maxSteps int, mode tools.SubagentMode) (*agent.Runner, error) {
	return r.runnerFor(child, workspacePath, RunnerOptions{
		MaxSteps:     maxSteps,
		Subagent:     true,
		SubagentMode: mode,
	})
}

// RunnerForGateway is like RunnerFor but tags job tool metadata for a gateway channel.
func (r *Runtime) RunnerForGateway(sess session.Session, workspacePath, platform, sourceChannelID string) (*agent.Runner, error) {
	return r.runnerFor(sess, workspacePath, RunnerOptions{Platform: platform, SourceChannelID: sourceChannelID})
}

// RunnerForGatewayMode is RunnerForGateway with an explicit turn mode.
func (r *Runtime) RunnerForGatewayMode(sess session.Session, workspacePath, platform, sourceChannelID string, mode session.AgentMode) (*agent.Runner, error) {
	return r.runnerFor(sess, workspacePath, RunnerOptions{Platform: platform, SourceChannelID: sourceChannelID, AgentMode: mode})
}

func (r *Runtime) sessionPrompt(sess session.Session, instructions string) (string, error) {
	path, err := r.Config.SystemPromptPathForSpace(sess.PersonaID)
	if err != nil {
		return "", err
	}
	soul, err := loadSystemPrompt(path)
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(soul + "\n\n" + instructions), nil
}

func (r *Runtime) runnerFor(sess session.Session, workspacePath string, opts RunnerOptions) (*agent.Runner, error) {
	p, err := r.ProviderForSession(sess)
	if err != nil {
		return nil, err
	}
	prompt, err := r.sessionPrompt(sess, "")
	if err != nil {
		return nil, err
	}
	skillRegistry := r.SkillsForWorkspace(workspacePath)

	maxSteps := opts.MaxSteps
	if maxSteps == 0 {
		maxSteps = r.Config.MaxSteps
	}
	platform := opts.Platform
	if platform == "" {
		platform = jobs.PlatformDesktop
	}

	var registry *tools.Registry
	var agentMode session.AgentMode
	if opts.Subagent {
		mode := opts.SubagentMode
		if mode == "" {
			mode = tools.SubagentModeResearch
		}
		registry = tools.NewSubagentRegistry(workspacePath, &skillRegistry, r.mcpMgr, mode)
	} else {
		agentMode = opts.AgentMode
		if agentMode == "" {
			var err error
			agentMode, err = session.ParseAgentMode(sess.AgentMode)
			if err != nil {
				return nil, err
			}
		}
		registry = r.toolRegistryWithJobMeta(workspacePath, skillRegistry, sess.ID, platform, opts.SourceChannelID, agentMode)
	}

	runner := &agent.Runner{
		Config:               r.Config,
		Provider:             p,
		Sessions:             r.Sessions,
		Memory:               r.Memory,
		Registry:             registry,
		Jobs:                 r.Jobs,
		MaxSteps:             maxSteps,
		SystemPrompt:         prompt,
		AgentMode:            agentMode,
		SkillIndex:           skillIndexForMode(skillRegistry, agentMode),
		SubagentOrchestrator: r.subagentOrchestratorForRunner(opts.Subagent),
		MemorySem:            r.memorySem,
		Compatibility:        r.Compatibility,
		CompatibilityScope: cometsdk.CapabilityScope{
			ProviderID: sess.ProviderID,
			Endpoint:   provider.CompatibilityEndpoint(r.Config, sess.ProviderID),
			ModelID:    sess.ModelID,
		},
		Events:         r.Events,
		HandoffResults: r.TakeHandoffResults,
		ConsumeSteer:   r.ConsumeSteer,
		HasSteer:       r.HasSteer,
		ReviewChild:    r.runSkillReviewChild,
		SkillUsed: func(name string) {
			if r.Curator == nil {
				return
			}
			if err := r.Curator.NoteUse(context.Background(), name); err != nil {
				logging.L().Warn("skills.curator.use_failed", zap.String("skill", name), zap.Error(err))
			}
		},
	}
	if !opts.Subagent {
		runner.JobIndex = tools.JobPromptIndex(workspacePath, platform)
		runner.Compactor = &agent.ContextCompactor{Sessions: r.Sessions, Config: r.Config}
	}
	return runner, nil
}

func (r *Runtime) subagentOrchestratorForRunner(isSubagent bool) *subagent.Orchestrator {
	if isSubagent {
		return nil
	}
	return r.SubagentOrchestrator()
}

func skillIndexForMode(reg skills.Registry, mode session.AgentMode) string {
	index := reg.PromptIndex()
	if mode != session.AgentModeCstack {
		return index
	}
	return index + reg.UserInvokedIndex()
}

func (r *Runtime) toolRegistryWithJobMeta(workspacePath string, skillRegistry skills.Registry, sessionID, platform, sourceChannelID string, mode session.AgentMode) *tools.Registry {
	return tools.NewRegistry(workspacePath, r.toolRegistryOptions(skillRegistry, sessionID, platform, sourceChannelID, mode))
}

func (r *Runtime) toolRegistryOptions(skillRegistry skills.Registry, sessionID, platform, sourceChannelID string, mode session.AgentMode) tools.RegistryOptions {
	sub := r.Config.EffectiveSubagentSettings()
	return tools.RegistryOptions{
		Sessions:       r.Sessions,
		AssistantMedia: r.Sessions,
		ReadyMedia:     r.Sessions,
		GenerationResolver: func(kind string) generation.Binding {
			if r.Config == nil {
				return generation.Binding{}
			}
			return r.Config.GenerationBinding(kind)
		},
		ACP:    r.Config.ACPSettings(),
		ACPMgr: r.ACPManager(),
		Skills: &skillRegistry,
		SkillUsed: func(name string) {
			if r.Curator == nil {
				return
			}
			if err := r.Curator.NoteUse(context.Background(), name); err != nil {
				logging.L().Warn("skills.curator.use_failed", zap.String("skill", name), zap.Error(err))
			}
		},
		MCP:                r.mcpMgr,
		Orchestrator:       r.SubagentOrchestrator(),
		Jobs:               r.Jobs,
		Scheduler:          r.Scheduler,
		Inbox:              r.Inbox,
		Memory:             r.Memory,
		MemoryEvents:       r.Events,
		SessionID:          sessionID,
		SpaceSessions:      r.Sessions,
		Handoff:            r.Handoff,
		JobPlatform:        platform,
		JobSourceChannelID: sourceChannelID,
		AgentMode:          mode,
		BrowserSearchURL:   os.Getenv("COMETLINE_BROWSER_SEARCH_URL"),
		BrowserSearchToken: os.Getenv("COMETLINE_BROWSER_SEARCH_TOKEN"),
		ScreenCaptureURL:   os.Getenv("COMETLINE_SCREEN_CAPTURE_URL"),
		ScreenCaptureToken: os.Getenv("COMETLINE_SCREEN_CAPTURE_TOKEN"),
		SettingsRuntime:    r,
		RunnerFactory: func(child session.Session, workspaceRoot string, maxSteps int, mode tools.SubagentMode) (tools.AgentLoopRunner, error) {
			return r.SubagentRunnerFor(child, workspaceRoot, maxSteps, mode)
		},
		SubagentConfig: tools.SubagentToolConfig{
			GeneralMaxSteps: sub.GeneralMaxSteps,
		},
		Todos:     r.todos,
		Questions: r.questions,
	}
}

func (r *Runtime) runSkillReviewChild(ctx context.Context, child session.Session, registry *tools.Registry, maxSteps int, systemPrompt string) error {
	return r.runHiddenChild(ctx, child, registry, maxSteps, systemPrompt)
}

func (r *Runtime) runHiddenChild(ctx context.Context, child session.Session, registry *tools.Registry, maxSteps int, systemPrompt string) error {
	p, err := provider.NewForModel(r.Config, child.ProviderID, child.ModelID)
	if err != nil {
		return err
	}
	prompt, err := r.sessionPrompt(child, systemPrompt)
	if err != nil {
		return err
	}
	runner := &agent.Runner{
		Config:       r.Config,
		Provider:     p,
		Sessions:     r.Sessions,
		Registry:     registry,
		MaxSteps:     maxSteps,
		SystemPrompt: prompt,
	}
	return runRunnerQuiet(ctx, runner, session.AgentTurnFromSession(child))
}

func runRunnerQuiet(ctx context.Context, runner *agent.Runner, turn session.AgentTurn) error {
	evCh := make(chan event.Event, 64)
	var runErr error
	go func() {
		runErr = runner.Run(ctx, turn, evCh)
		close(evCh)
	}()
	for range evCh {
	}
	return runErr
}

// RunnerForInbox builds a runner for an inbox internalization session.
// The caller supplies the registry; it is the parent surface, not a reduced tool list.
func (r *Runtime) RunnerForInbox(sess session.Session, workspacePath string, registry *tools.Registry, maxSteps int) (*agent.Runner, error) {
	p, err := r.ProviderForSession(sess)
	if err != nil {
		return nil, err
	}
	if maxSteps <= 0 {
		maxSteps = 8
	}
	prompt, err := r.sessionPrompt(sess, "You process a user reply to an inbox note. Save durable memory when the reply states a lasting preference or fact. Do real work the reply asks for with the tools you have. Draft reusable workflows with write_skill_draft and leave them for human review. This session cannot spawn subagents or write or promote live skills. Prefer no-op over noisy memories or invented work.")
	if err != nil {
		return nil, err
	}
	return &agent.Runner{
		Config:       r.Config,
		Provider:     p,
		Sessions:     r.Sessions,
		Memory:       r.Memory,
		Registry:     registry,
		Jobs:         r.Jobs,
		MaxSteps:     maxSteps,
		SystemPrompt: prompt,
		SkillIndex:   r.SkillsForWorkspace(workspacePath).PromptIndex(),
		JobIndex:     tools.JobPromptIndex(workspacePath, jobs.PlatformDesktop),
		MemorySem:    r.memorySem,
	}, nil
}
