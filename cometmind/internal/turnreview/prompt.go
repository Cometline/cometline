package turnreview

import (
	"fmt"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/skills"
)

func systemPrompt(reviewSkills, reviewWiki bool) string {
	var b strings.Builder
	b.WriteString("You review the parent transcript since the last review. The two jobs below are separate. Do not save the same takeaway in both places.\n")
	if reviewSkills {
		b.WriteString(strings.TrimSpace(`
Skill job: update the self-improvement skill library. Be active. Save a reusable class-level lesson. Doing nothing is correct only when this window has no correction, no working technique, and no self-improvement skill that is now wrong.
Use write_skill. Prefer overwriting the self-improvement skill that already covers the class, with overwrite=true, and preserve its origin. Create a new skill only when no self-improvement skill covers that class. Name it for the class of task, not today's incident.
A skill is the procedure a future session can follow: steps in order, the commands and tool calls that worked, and each pitfall as a general rule plus why. Do not store issue numbers, dates, quoted chat, or a log of this session.
Act when any of these is in the transcript:
- the user corrected the workflow, format, or approach for a class of task
- a non-trivial technique, fix, or debugging path actually worked
- an existing self-improvement skill that covers this work is missing a step or is outdated
Do not call write_skill for a one-off narrative, a guess, an environment-only failure such as a missing binary or unconfigured credential, a claim that a tool is broken, or a sequence that never found a working method. If retrying worked, save the retry pattern, not the dead end.
Never edit a skill whose origin is not self-improvement. If the overlap is any other skill, stop that write.
`) + "\n")
	}
	if reviewWiki {
		b.WriteString(strings.TrimSpace(`
Wiki job: save a conclusion only when it is useful again and grounded in a tool result from this turn.
Write it under @runtime/wiki/ only. Preferences and personal facts belong to memory. Procedures belong to the skill job.
Update an existing page when the conclusion belongs there. If the page is a dated or commit-stamped snapshot and this turn has a newer source, update it.
If no existing page fits and the conclusion is narrow, do not create a page.
Follow llm-wiki capture-then-compile when a source is worth keeping. Never edit an existing file under raw/.
Read @runtime/wiki/index.md before writing.
`) + "\n")
	}
	b.WriteString("If neither job applies, stop without writing.\n")
	return strings.TrimSpace(b.String())
}

func userPrompt(transcript string, catalog skills.Registry) string {
	var b strings.Builder
	b.WriteString("Parent turn transcript:\n\n")
	if strings.TrimSpace(transcript) == "" {
		b.WriteString("(empty)\n")
	} else {
		b.WriteString(transcript)
		if !strings.HasSuffix(transcript, "\n") {
			b.WriteByte('\n')
		}
	}
	b.WriteString("\nCurrent skills:\n")
	listed := 0
	for _, skill := range catalog.Skills {
		if skill.Internal {
			continue
		}
		origin := skill.Origin
		if origin == "" {
			origin = "other"
		}
		fmt.Fprintf(&b, "- %s (%s): %s\n", skill.Name, origin, skill.Description)
		listed++
	}
	if listed == 0 {
		b.WriteString("(none)\n")
	}
	return b.String()
}
