package cstack

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestRootInstallsBundledFilesWithoutOverwrite(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	root, err := Root()
	if err != nil {
		t.Fatalf("Root() error = %v", err)
	}
	bug := filepath.Join(root, "playbooks", "bug-fix.md")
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
}

func TestBundledSnapshotIsTheWholePack(t *testing.T) {
	snap, err := bundled()
	if err != nil {
		t.Fatal(err)
	}
	if snap.version == "" || bundledSource().Commit == "" || bundledSource().Date == "" {
		t.Fatalf("snapshot is missing its version or source: %q %+v", snap.version, bundledSource())
	}
	for _, dir := range []string{"playbooks", "principles", "skills"} {
		var found bool
		for rel := range snap.files {
			found = found || strings.HasPrefix(rel, dir+"/")
		}
		if !found {
			t.Fatalf("snapshot has no %s", dir)
		}
	}
	// Every markdown file in the snapshot tree is listed, so the manifest and the
	// copied files cannot drift.
	for _, dir := range Dirs {
		entries, _ := snapshotFS.ReadDir("snapshot/" + dir)
		for _, entry := range entries {
			rel := dir + "/" + entry.Name()
			if entry.IsDir() {
				rel += "/SKILL.md"
			}
			if _, ok := snap.files[rel]; !ok {
				t.Fatalf("%s is in the snapshot but not in its manifest", rel)
			}
		}
	}
}

func TestPlaybooksNameBundledSkills(t *testing.T) {
	snap, err := bundled()
	if err != nil {
		t.Fatal(err)
	}
	raw := string(snap.files["playbooks/bug-fix.md"])
	for _, name := range []string{"show-me-your-work", "how", "tdd", "architect", "fix-root-causes"} {
		if !strings.Contains(raw, "`"+name+"`") {
			t.Fatalf("bug-fix.md does not name %s", name)
		}
	}
}

func TestRootCreatesFolders(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	root, err := Root()
	if err != nil {
		t.Fatalf("Root() error = %v", err)
	}
	if want := filepath.Join(home, ".cometmind", "cstack"); root != want {
		t.Fatalf("Root() = %q, want %q", root, want)
	}
	for _, dir := range Dirs {
		info, err := os.Stat(filepath.Join(root, dir))
		if err != nil || !info.IsDir() {
			t.Fatalf("missing folder %s: %v", dir, err)
		}
	}
}

func TestListNamesFilesAndSkillFolders(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	root, err := Root()
	if err != nil {
		t.Fatalf("Root() error = %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, "playbooks", "README.md"), []byte("# x"), 0o644); err != nil {
		t.Fatal(err)
	}
	playbooks, err := List("playbooks")
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(playbooks, "bug-fix") || slices.Contains(playbooks, "README") {
		t.Fatalf("List(playbooks) = %v", playbooks)
	}
	skills, err := List("skills")
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(skills, "architect") || slices.Contains(skills, "README") {
		t.Fatalf("List(skills) = %v, want bundled skill folders", skills)
	}
}

func TestFirstInstallUpgradesFilesFromOlderPacks(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	root := filepath.Join(home, ".cometmind", "cstack")
	if err := os.MkdirAll(filepath.Join(root, "playbooks"), 0o700); err != nil {
		t.Fatal(err)
	}
	// The previous app fetched remote pack v4 and wrote .pack-version. The user
	// edited one other playbook.
	v4, err := os.ReadFile(filepath.Join("testdata", "feature-v4.md"))
	if err != nil {
		t.Fatal(err)
	}
	feature := filepath.Join(root, "playbooks", "feature.md")
	edited := filepath.Join(root, "playbooks", "bug-fix.md")
	for path, body := range map[string][]byte{feature: v4, edited: []byte("# user edit\n")} {
		if err := os.WriteFile(path, body, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(root, legacyVersionFile), []byte("4\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	if _, err := Root(); err != nil {
		t.Fatal(err)
	}
	snap, _ := bundled()
	if got, _ := os.ReadFile(feature); string(got) != string(snap.files["playbooks/feature.md"]) {
		t.Fatalf("v4 feature.md was not upgraded: %q", got)
	}
	if got, _ := os.ReadFile(edited); string(got) != "# user edit\n" {
		t.Fatalf("user edit overwritten: %q", got)
	}
	if kept := readState(root).Kept; !slices.Equal(kept, []string{"playbooks/bug-fix.md"}) {
		t.Fatalf("Kept = %v", kept)
	}
	if _, err := os.Stat(filepath.Join(root, legacyVersionFile)); !os.IsNotExist(err) {
		t.Fatal(".pack-version was not removed")
	}
}

func TestSnapshotHistoryCoversEveryPackFile(t *testing.T) {
	snap, err := bundled()
	if err != nil {
		t.Fatal(err)
	}
	for rel, body := range snap.files {
		if !slices.Contains(shipped()[rel], hash(body)) {
			t.Fatalf("history.json has no entry for the current %s", rel)
		}
	}
	if len(shipped()["playbooks/feature.md"]) < 3 {
		t.Fatalf("history for feature.md = %v, want every past version", shipped()["playbooks/feature.md"])
	}
}

func TestBundledInstallFailureDoesNotStopStartup(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root can read and write anything")
	}
	for _, tc := range []struct {
		name  string
		setup func(t *testing.T, home, root string)
	}{
		{"unreadable file", func(t *testing.T, home, root string) {
			bad := filepath.Join(root, "playbooks", "bug-fix.md")
			if err := os.Chmod(bad, 0o000); err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = os.Chmod(bad, 0o644) })
		}},
		{"staging dir cannot be created", func(t *testing.T, home, root string) {
			parent := filepath.Dir(root)
			if err := os.Chmod(parent, 0o500); err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = os.Chmod(parent, 0o700) })
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			home := t.TempDir()
			t.Setenv("HOME", home)
			root, err := Root()
			if err != nil {
				t.Fatal(err)
			}
			// An older install makes the next Root try the bundled install.
			state := readState(root)
			state.Version = "0"
			if err := writeState(root, state); err != nil {
				t.Fatal(err)
			}
			tc.setup(t, home, root)

			got, err := Root()
			if err != nil || got != root {
				t.Fatalf("Root() = %q, %v, want the existing dir and no error", got, err)
			}
			status, err := Status(context.Background(), false)
			if err != nil {
				t.Fatal(err)
			}
			if status.LastInstallError == "" || status.InstalledVersion != "0" {
				t.Fatalf("status = %+v, want the install error and version 0", status)
			}
			if prompt := Prompt(); !strings.Contains(prompt, root) || !strings.Contains(prompt, "bug-fix") {
				t.Fatalf("Prompt() lost the workflow dir: %q", prompt)
			}
		})
	}
}

func TestUnusableRootStillFails(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	if err := os.MkdirAll(filepath.Join(home, ".cometmind"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, ".cometmind", "cstack"), []byte("file"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := Root(); err == nil {
		t.Fatal("Root() succeeded with a file where the workflow dir belongs")
	}
}
