package cstack

import (
	"fmt"
	"strings"
)

// Prompt is the cstack mode block. It names the workflow files already in the
// runtime dir and the two tools that make a step visible. It does not invent playbooks.
func Prompt() string {
	root, err := Root()
	if err != nil {
		root = rootAlias
	}
	playbooks, _ := List("playbooks")
	principles, _ := List("principles")
	skills, _ := List("skills")
	agents, _ := List("agents")
	return fmt.Sprintf(`Cstack mode is active. Load the cstack skill with load_skill before other tools, then follow it. You keep the full tool surface.

Workflow files live at %s. Read a file only when the task matches its name. Do not paste the catalog into the reply.
- Playbooks: %s
- Principles: %s
- Functional skills: %s
- Agent kickoffs: %s

If a list says none, there is no matching file. Do the task. Do not invent a playbook, principle, or agent kickoff.

When a playbook matches, copy its steps into update_todos before other work. Keep one item in_progress. Mark an item completed only after that step is done.
Use ask_user when the user must pick among real options. Do not add an Other option yourself. The UI adds it.
Implementation may use spawn_general_agent. You keep the todo and the verification. Do not wait for a named subagent type. There is none yet.
Cite a principle only after you read its file in this session, and name the choice it changed.
Cstack skills are listed separately. Load one only when the user names it or a playbook step names it. Do not invent a skill that is not in that list.`,
		root,
		formatNames(playbooks),
		formatNames(principles),
		formatNames(skills),
		formatNames(agents),
	)
}

func formatNames(names []string) string {
	if len(names) == 0 {
		return "none"
	}
	return strings.Join(names, ", ")
}
