package agent

import (
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/persona"
	toolmcp "github.com/Cometline/cometline/cometmind/internal/tools/mcp"
)

func (r *Runner) systemPrompt() string {
	base := strings.TrimSpace(r.SystemPrompt)
	if base == "" {
		base = DefaultSystemPrompt()
	} else if !strings.Contains(base, "Context sources:") {
		base += "\n\n" + ContextSourcePrompt()
	}
	if strings.TrimSpace(r.SkillIndex) == "" && strings.TrimSpace(r.JobIndex) == "" {
		return base
	}
	return base + r.SkillIndex + r.JobIndex
}

func (r *Runner) buildSystemPrompt(s *turnState, contextSummary string, maxTokens int) string {
	base := r.systemPrompt()
	var parts []string
	if block := FormatSummaryPromptBlock(contextSummary); block != "" {
		parts = append(parts, block)
	}
	if block := FormatOutputBudgetPromptBlock(maxTokens); block != "" {
		parts = append(parts, block)
	}
	if block := FormatPeoplePrompt(s, r.people()); block != "" {
		if r.Registry != nil && !r.Registry.Has("handoff_space") {
			block = strings.Replace(block, "search_space, read_space_session, and handoff_space", "search_space and read_space_session", 1)
		}
		if r.Registry != nil && r.Registry.Has("save_persona") {
			block += " When the user asks, use save_persona to create a persona or edit yourself or another persona."
		}
		parts = append(parts, block)
	}
	if block := FormatAgentModePrompt(r.AgentMode); block != "" {
		parts = append(parts, block)
	}
	if block := r.mcpServerPrompt(s); block != "" {
		parts = append(parts, block)
	}
	if len(parts) == 0 {
		return base
	}
	return base + "\n\n" + strings.Join(parts, "\n\n")
}

// mcpServerPrompt tells the model which MCP servers are connected without
// putting their schemas on the tool list. Unchanged catalogs return nothing.
func (r *Runner) mcpServerPrompt(s *turnState) string {
	if r == nil || r.Registry == nil || s == nil {
		return ""
	}
	mgr := r.Registry.MCP()
	if mgr == nil {
		return ""
	}
	reminder := toolmcp.ServerReminder(mgr.Catalog(), s.mcpCatalogFingerprint)
	s.mcpCatalogFingerprint = reminder.Fingerprint
	if !reminder.Changed {
		return ""
	}
	return reminder.Text
}

func (r *Runner) people() []persona.Person {
	if r.People == nil {
		return persona.DefaultPeople()
	}
	return r.People()
}

// FormatPeoplePrompt lists persona ids and display names for this turn.
func FormatPeoplePrompt(s *turnState, people []persona.Person) string {
	you := "minako"
	if s != nil && strings.TrimSpace(s.sess.PersonaID) != "" {
		you = strings.TrimSpace(s.sess.PersonaID)
	}
	var b strings.Builder
	b.WriteString("People:\n")
	for _, person := range people {
		b.WriteString("- ")
		b.WriteString(person.Name)
		b.WriteString(" (")
		b.WriteString(person.ID)
		b.WriteString(")")
		if job := strings.TrimSpace(person.Job); job != "" {
			b.WriteString(": ")
			b.WriteString(job)
		}
		if person.ID == you {
			b.WriteString(" — you")
		}
		b.WriteByte('\n')
	}
	b.WriteString("Orb hands work out by job. Other personas hand work they cannot do back to Orb. ")
	b.WriteString("Use search_space, read_space_session, and handoff_space when the task needs them. Reply with names and chat titles, not ids. A finished handoff is not a user prompt. Do not show its session_id, status, or reply block.")
	return b.String()
}
