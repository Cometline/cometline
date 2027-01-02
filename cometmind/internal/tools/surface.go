package tools

import (
	childagent "github.com/Cometline/cometline/cometmind/internal/tools/subagent"
)

// ToolSurface is the capability policy for a registry: which tool families
// are exposed. Parent, research, and coding registries share this module so
// mode is not duplicated as stringly agentName / registry lists.
type ToolSurface struct {
	Artifact   bool // interactive inline previews in parent chats
	Read       bool // read_file, list, glob, grep, web
	Edit       bool // edit_file, write_file
	Run        bool // run_command
	Skills     bool // load/read skill (+ drafts on parent)
	Spawn      bool // spawn_general_agent, wait_subagents
	Delegate   bool // delegate_coding_task (external harness)
	Jobs       bool
	Memory     bool
	Spaces     bool // session history and hosted handoffs
	MCP        bool
	Settings   bool // list/get/patch_settings (parent only)
	SkillDraft bool // list/read/write skill drafts without promoting them
	SkillMut   bool // write/promote live skills (parent only)
	Inbox      bool // leave_inbox_message (parent / autonomy)
	Generate   bool // generate_image / generate_video (parent auto only)
}

// ParentSurface is the full parent-agent tool surface.
func ParentSurface(delegateEnabled bool) ToolSurface {
	return ToolSurface{
		Read: true, Edit: true, Run: true, Skills: true, SkillDraft: true, SkillMut: true,
		Spawn: true, Delegate: delegateEnabled, Artifact: true,
		Jobs: true, Memory: true, Spaces: true, MCP: true, Settings: true, Inbox: true, Generate: true,
	}
}

// ResearchSurface is in-process research subagent tools (no file edits or commands).
func ResearchSurface() ToolSurface {
	return ToolSurface{Read: true, Skills: true, MCP: true}
}

// CodingSurface is in-process coding subagent tools (no spawn/delegate).
func CodingSurface() ToolSurface {
	return ToolSurface{Read: true, Edit: true, Run: true, Skills: true, MCP: true}
}

// InboxProcessSurface is the unattended inbox-reply surface. It matches the
// parent agent except for capabilities that need a watched session: spawning
// children, delegating to an external harness, and writing or promoting live
// skills. Drafts stay pending human review.
func InboxProcessSurface() ToolSurface {
	surface := ParentSurface(false)
	surface.Artifact = false
	surface.Spawn = false
	surface.Delegate = false
	surface.SkillMut = false
	surface.Spaces = false
	return surface
}

// WikiReviewSurface is the hidden wiki compile fork: read tools, web_fetch,
// and file writes. The registry enforces the wiki-root write guard itself.
func WikiReviewSurface() ToolSurface {
	return ToolSurface{Read: true, Edit: true}
}

// SkillReviewSurface is the hidden skill-review fork: read tools, skill
// load/read, and the guarded write_skill. It has no shell, file writes, web,
// spawn, drafts, or promote.
func SkillReviewSurface() ToolSurface {
	return ToolSurface{Read: true, Skills: true, SkillMut: true}
}

// SurfaceForMode maps SubagentMode to a ToolSurface.
func SurfaceForMode(mode SubagentMode) ToolSurface {
	if mode == SubagentModeCoding {
		return CodingSurface()
	}
	return ResearchSurface()
}

// Session kind + display label constants (persist kind; labels are derived).
const (
	SessionKindResearch = childagent.SessionKindResearch
	SessionKindCoding   = childagent.SessionKindCoding
	SessionKindACP      = childagent.SessionKindACP

	AgentLabelResearch = childagent.AgentLabelResearch
	AgentLabelCoding   = childagent.AgentLabelCoding
)

// SessionKindForMode is the persisted subagent_kind value.
func SessionKindForMode(mode SubagentMode) string {
	return childagent.SessionKindForMode(mode)
}

// AgentLabelForMode is the SSE/display agent name for in-process children.
func AgentLabelForMode(mode SubagentMode) string {
	return childagent.AgentLabelForMode(mode)
}

// AgentLabelForSessionKind maps persisted kind → display label.
func AgentLabelForSessionKind(kind string) string {
	return childagent.AgentLabelForSessionKind(kind)
}
