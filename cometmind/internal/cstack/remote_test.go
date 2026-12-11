package cstack

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestInstalledPackInstallsNewSkill(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	root, err := Root()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, versionFile), []byte("1\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("# new skill\n"))
	}))
	defer srv.Close()
	manifest := packManifest{Version: "1", Files: []packFile{{
		Path: "skills/new-skill/SKILL.md",
		URL:  srv.URL + "/SKILL.md",
	}}}
	if err := installManifest(root, srv.Client(), manifest, installedVersion(root)); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(root, "skills", "new-skill", "SKILL.md"))
	if err != nil {
		t.Fatal(err)
	}
	if string(raw) != "# new skill\n" {
		t.Fatalf("new skill = %q", raw)
	}
}

func TestUpdateInstallsMissingAndKeepsUserEdits(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	root, err := Root()
	if err != nil {
		t.Fatal(err)
	}
	edited := filepath.Join(root, "playbooks", "bug-fix.md")
	if err := os.WriteFile(edited, []byte("# user edit\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	var hits int
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		switch r.URL.Path {
		case "/manifest.json":
			_, _ = w.Write([]byte(`{"version":"2","files":[{"path":"playbooks/bug-fix.md","url":"` + srv.URL + `/bug.md"},{"path":"playbooks/new-playbook.md","url":"` + srv.URL + `/feature.md"},{"path":"../secret.md","url":"` + srv.URL + `/secret.md"}]}`))
		case "/bug.md":
			_, _ = w.Write([]byte("# remote bug\n"))
		case "/feature.md":
			_, _ = w.Write([]byte("# remote feature\n"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	manifest, err := fetchManifest(srv.Client(), srv.URL+"/manifest.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := installManifest(root, srv.Client(), manifest, ""); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(edited)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "# user edit\n" {
		t.Fatalf("edit overwritten before a pack version exists: %q", got)
	}
	if err := os.WriteFile(filepath.Join(root, versionFile), []byte("1\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := installManifest(root, srv.Client(), manifest, "1"); err != nil {
		t.Fatal(err)
	}
	replaced, err := os.ReadFile(edited)
	if err != nil {
		t.Fatal(err)
	}
	if string(replaced) != "# remote bug\n" {
		t.Fatalf("installed pack file kept a local edit: %q", replaced)
	}
	feature, err := os.ReadFile(filepath.Join(root, "playbooks", "new-playbook.md"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(feature), "remote feature") {
		t.Fatalf("missing file not installed: %q", feature)
	}
	if _, err := os.Stat(filepath.Join(root, "secret.md")); !os.IsNotExist(err) {
		t.Fatal("pack path escaped the workflow dir")
	}
	if hits < 2 {
		t.Fatalf("hits = %d, want manifest and feature", hits)
	}
}
