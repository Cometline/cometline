package cstack

import (
	"strings"
	"testing"
)

func TestExpandSlashKeepsTheTask(t *testing.T) {
	got, ok := ExpandSlash("/cstack-mode fix the badge")
	if !ok {
		t.Fatal("expected a slash command")
	}
	if !strings.Contains(got, "load_skill") || !strings.Contains(got, "fix the badge") {
		t.Fatalf("expand = %q", got)
	}
}

func TestParseSlashRejectsOtherCommands(t *testing.T) {
	if _, ok := ParseSlash("/create-skill helper"); ok {
		t.Fatal("create-skill matched cstack")
	}
}
