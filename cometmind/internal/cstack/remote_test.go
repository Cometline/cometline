package cstack

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
)

// usePackServer points the manifest URL at h for one test.
func usePackServer(t *testing.T, h http.HandlerFunc) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	old := packManifestURL
	packManifestURL = srv.URL + "/manifest.json"
	t.Cleanup(func() { packManifestURL = old })
	return srv
}

func useOffline(t *testing.T) {
	t.Helper()
	srv := httptest.NewServer(http.NotFoundHandler())
	url := srv.URL + "/manifest.json"
	srv.Close() // connection refused, like no network
	old := packManifestURL
	packManifestURL = url
	t.Cleanup(func() { packManifestURL = old })
}

func readFile(t *testing.T, path string) string {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestOfflineStartupUsesBundledSnapshotAndKeepsEdits(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	useOffline(t)
	root, err := Root()
	if err != nil {
		t.Fatal(err)
	}
	edited := filepath.Join(root, "playbooks", "bug-fix.md")
	if err := os.WriteFile(edited, []byte("# user edit\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	status, err := EnsurePack()
	if err != nil {
		t.Fatalf("EnsurePack() error = %v, want the bundled pack", err)
	}
	snap, _ := bundled()
	if status.Source != sourceBundled || status.InstalledVersion != snap.version {
		t.Fatalf("status = %+v, want bundled %s", status, snap.version)
	}
	if status.LastFetchError == "" || status.LastFetchAt == "" {
		t.Fatalf("status hides the failed fetch: %+v", status)
	}
	if status.BundledCommit == "" || status.BundledDate == "" {
		t.Fatalf("status has no snapshot source: %+v", status)
	}
	for rel, body := range snap.files {
		if rel == "playbooks/bug-fix.md" {
			continue
		}
		if got := readFile(t, filepath.Join(root, filepath.FromSlash(rel))); got != string(body) {
			t.Fatalf("%s differs from the snapshot", rel)
		}
	}
	if got := readFile(t, edited); got != "# user edit\n" {
		t.Fatalf("user edit overwritten: %q", got)
	}
	again, err := Status(false)
	if err != nil {
		t.Fatal(err)
	}
	if again.LastFetchError == "" {
		t.Fatal("the failed fetch was not recorded for later Status calls")
	}
}

func TestFailedFetchIsNotRetried(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	var hits atomic.Int32
	usePackServer(t, func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		http.Error(w, "down", http.StatusServiceUnavailable)
	})
	if _, err := EnsurePack(); err != nil {
		t.Fatal(err)
	}
	if n := hits.Load(); n != 1 {
		t.Fatalf("manifest requested %d times, want 1", n)
	}
	if _, err := Update(); err == nil {
		t.Fatal("Update() hid the failed fetch")
	}
}

func TestFailedDownloadWritesNothing(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	var srv *httptest.Server
	srv = usePackServer(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/manifest.json":
			_, _ = w.Write([]byte(`{"version":"999","files":[{"path":"playbooks/bug-fix.md","url":"` + srv.URL + `/bug.md"},{"path":"playbooks/gone.md","url":"` + srv.URL + `/gone.md"}]}`))
		case "/bug.md":
			_, _ = w.Write([]byte("# remote bug\n"))
		default:
			http.NotFound(w, r)
		}
	})
	root, err := Root()
	if err != nil {
		t.Fatal(err)
	}
	before := readFile(t, filepath.Join(root, "playbooks", "bug-fix.md"))
	status, err := Update()
	if err == nil {
		t.Fatal("Update() succeeded with a missing file")
	}
	if status.Source != sourceBundled || status.LastFetchError == "" {
		t.Fatalf("status = %+v, want bundled with the fetch error", status)
	}
	if got := readFile(t, filepath.Join(root, "playbooks", "bug-fix.md")); got != before {
		t.Fatalf("half a pack was written: %q", got)
	}
}

func TestUpdateReplacesUntouchedFilesAndKeepsEdits(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	var srv *httptest.Server
	srv = usePackServer(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/manifest.json":
			_, _ = w.Write([]byte(`{"version":"999","files":[
				{"path":"playbooks/bug-fix.md","url":"` + srv.URL + `/bug.md"},
				{"path":"playbooks/feature.md","url":"` + srv.URL + `/feature.md"},
				{"path":"skills/new-skill/SKILL.md","url":"` + srv.URL + `/skill.md"},
				{"path":"../secret.md","url":"` + srv.URL + `/secret.md"}]}`))
		case "/bug.md":
			_, _ = w.Write([]byte("# remote bug\n"))
		case "/feature.md":
			_, _ = w.Write([]byte("# remote feature\n"))
		case "/skill.md":
			_, _ = w.Write([]byte("# new skill\n"))
		default:
			http.NotFound(w, r)
		}
	})
	root, err := Root()
	if err != nil {
		t.Fatal(err)
	}
	edited := filepath.Join(root, "playbooks", "bug-fix.md")
	if err := os.WriteFile(edited, []byte("# user edit\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	status, err := Update()
	if err != nil {
		t.Fatal(err)
	}
	if status.Source != sourceRemote || status.InstalledVersion != "999" || status.LastFetchError != "" {
		t.Fatalf("status = %+v, want remote 999", status)
	}
	if !slices.Equal(status.KeptEdits, []string{"playbooks/bug-fix.md"}) {
		t.Fatalf("KeptEdits = %v", status.KeptEdits)
	}
	if got := readFile(t, edited); got != "# user edit\n" {
		t.Fatalf("user edit overwritten: %q", got)
	}
	if got := readFile(t, filepath.Join(root, "playbooks", "feature.md")); got != "# remote feature\n" {
		t.Fatalf("untouched file not updated: %q", got)
	}
	if got := readFile(t, filepath.Join(root, "skills", "new-skill", "SKILL.md")); !strings.Contains(got, "new skill") {
		t.Fatalf("new skill not installed: %q", got)
	}
	if _, err := os.Stat(filepath.Join(root, "..", "secret.md")); !os.IsNotExist(err) {
		t.Fatal("pack path escaped the workflow dir")
	}

	// Offline after a remote install: the remote files stay and the older
	// bundled snapshot does not replace them.
	useOffline(t)
	status, err = EnsurePack()
	if err != nil {
		t.Fatal(err)
	}
	if status.Source != sourceRemote || status.LastFetchError == "" {
		t.Fatalf("status = %+v, want remote with the fetch error", status)
	}
	if got := readFile(t, filepath.Join(root, "playbooks", "feature.md")); got != "# remote feature\n" {
		t.Fatalf("bundled copy replaced a newer remote file: %q", got)
	}
}

func TestNewerSnapshotUpgradesOlderInstall(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	root, err := Root()
	if err != nil {
		t.Fatal(err)
	}
	feature := filepath.Join(root, "playbooks", "feature.md")
	// Pretend an older app installed version 0 and the user never touched it.
	if err := os.WriteFile(feature, []byte("# old\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	state := readState(root)
	state.Version = "0"
	state.Files["playbooks/feature.md"] = hash([]byte("# old\n"))
	if err := writeState(root, state); err != nil {
		t.Fatal(err)
	}
	if _, err := Root(); err != nil {
		t.Fatal(err)
	}
	snap, _ := bundled()
	if got := readFile(t, feature); got != string(snap.files["playbooks/feature.md"]) {
		t.Fatalf("untouched old file was not upgraded: %q", got)
	}
}
