package cstack

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestRootInstallsBundledFilesWithoutOverwrite(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)

	root, err := Root()
	if err != nil {
		t.Fatalf("Root() error = %v", err)
	}
	bug := filepath.Join(root, "playbooks", "bug-fix.md")
	bundled, err := os.ReadFile(bug)
	if err != nil {
		t.Fatalf("bundled playbook missing: %v", err)
	}
	if len(bundled) == 0 {
		t.Fatal("bundled playbook is empty")
	}
	edited := []byte("# user edit\n")
	if err := os.WriteFile(bug, edited, 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := Root(); err != nil {
		t.Fatalf("Root() second error = %v", err)
	}
	got, err := os.ReadFile(bug)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(edited) {
		t.Fatalf("user edit overwritten: %q", got)
	}
	names, err := List("playbooks")
	if err != nil {
		t.Fatalf("List() error = %v", err)
	}
	if len(names) < 2 {
		t.Fatalf("List() = %v, want bundled playbooks", names)
	}
	for _, name := range names {
		if name == "README" {
			t.Fatal("README was installed")
		}
	}
}

func TestPlaybooksNameBundledSkills(t *testing.T) {
	raw, err := seedFS.ReadFile("playbooks/bug-fix.md")
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"show-me-your-work", "how", "tdd", "architect", "fix-root-causes"} {
		if !strings.Contains(string(raw), "`"+name+"`") {
			t.Fatalf("bug-fix.md does not name %s", name)
		}
	}
}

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
	var found bool
	for _, name := range names {
		if name == "README" {
			t.Fatal("README was listed")
		}
		if name == "bug-fix" {
			found = true
		}
	}
	if !found {
		t.Fatalf("List() = %v, want bug-fix", names)
	}
}
