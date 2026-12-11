package cstack

import "strings"

const slashName = "cstack-mode"

// SlashCommand is the one-turn entry. It does not change the session default.
type SlashCommand struct {
	Task string
	Rest string
}

// ParseSlash reports whether text starts /cstack-mode.
func ParseSlash(text string) (SlashCommand, bool) {
	trimmed := strings.TrimSpace(text)
	if !strings.HasPrefix(strings.ToLower(trimmed), "/"+slashName) {
		return SlashCommand{}, false
	}
	rest := strings.TrimSpace(trimmed[len(slashName)+1:])
	task := rest
	if task == "" {
		task = "Continue the current task in cstack."
	}
	return SlashCommand{Task: task, Rest: rest}, true
}

// ExpandSlash turns /cstack-mode into a load of the root skill plus the task.
func ExpandSlash(text string) (string, bool) {
	cmd, ok := ParseSlash(text)
	if !ok {
		return "", false
	}
	return "Load the `cstack` skill with load_skill before any other tool. Follow it for this turn only.\n\nTask:\n" + cmd.Task, true
}
