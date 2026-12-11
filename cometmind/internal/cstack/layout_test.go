package cstack

import (
	"os"
	"path/filepath"
	"testing"
)

func TestRootCreatesEmptyFolders(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)

	root, err := Root()
	if err != nil {
		t.Fatalf("Root() error = %v", err)
	}
	want := filepath.Join(home, ".cometmind", "cstack")
	if root != want {
		t.Fatalf("Root() = %q, want %q", root, want)
	}
	for _, dir := range Dirs {
		info, err := os.Stat(filepath.Join(root, dir))
		if err != nil {
			t.Fatalf("missing %s: %v", dir, err)
		}
		if !info.IsDir() {
			t.Fatalf("%s is not a directory", dir)
		}
	}
}

func TestListSkipsReadme(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	root, err := Root()
	if err != nil {
		t.Fatalf("Root() error = %v", err)
	}
	playbooks := filepath.Join(root, "playbooks")
	if err := os.WriteFile(filepath.Join(playbooks, "README.md"), []byte("# x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(playbooks, "bug-fix.md"), []byte("# bug"), 0o644); err != nil {
		t.Fatal(err)
	}
	names, err := List("playbooks")
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(names) != 1 || names[0] != "bug-fix" {
		t.Fatalf("List() = %v, want [bug-fix]", names)
	}
}
