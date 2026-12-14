package cstack

import (
	"context"
	"errors"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"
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

// remotePack serves a manifest with version and the given bodies.
func remotePack(t *testing.T, version string, bodies map[string]string) {
	t.Helper()
	var srv *httptest.Server
	srv = usePackServer(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/manifest.json" {
			var files []string
			for _, rel := range sortedKeys(toBytes(bodies)) {
				files = append(files, `{"path":"`+rel+`","url":"`+srv.URL+"/"+rel+`"}`)
			}
			_, _ = w.Write([]byte(`{"version":"` + version + `","files":[` + strings.Join(files, ",") + `]}`))
			return
		}
		body, ok := bodies[strings.TrimPrefix(r.URL.Path, "/")]
		if !ok {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write([]byte(body))
	})
}

func toBytes(m map[string]string) map[string][]byte {
	out := make(map[string][]byte, len(m))
	for k, v := range m {
		out[k] = []byte(v)
	}
	return out
}

func readFile(t *testing.T, path string) string {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func write(t *testing.T, path, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

// snapshotTree reads every file under root, so a test can prove nothing moved.
func snapshotTree(t *testing.T, root string) map[string]string {
	t.Helper()
	tree := map[string]string{}
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		raw, err := os.ReadFile(p)
		tree[strings.TrimPrefix(p, root)] = string(raw)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return tree
}

func TestOfflineStartupUsesBundledSnapshotAndKeepsEdits(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	useOffline(t)
	root, err := Root()
	if err != nil {
		t.Fatal(err)
	}
	edited := filepath.Join(root, "playbooks", "bug-fix.md")
	write(t, edited, "# user edit\n")

	status, err := EnsurePack(context.Background())
	if err != nil {
		t.Fatalf("EnsurePack() error = %v, want the bundled pack", err)
	}
	snap, _ := bundled()
	if status.Source != sourceBundled || status.InstalledVersion != snap.version {
		t.Fatalf("status = %+v, want bundled %s", status, snap.version)
	}
	if status.LastFetchError == "" || status.LastFetchAt == "" || status.BundledCommit == "" || status.BundledDate == "" {
		t.Fatalf("status hides the failed fetch or the snapshot source: %+v", status)
	}
	for rel, body := range snap.files {
		if rel != "playbooks/bug-fix.md" && readFile(t, filepath.Join(root, filepath.FromSlash(rel))) != string(body) {
			t.Fatalf("%s differs from the snapshot", rel)
		}
	}
	if got := readFile(t, edited); got != "# user edit\n" {
		t.Fatalf("user edit overwritten: %q", got)
	}
	again, err := Status(context.Background(), false)
	if err != nil || again.LastFetchError == "" {
		t.Fatalf("the failed fetch was not recorded for later Status calls: %+v %v", again, err)
	}
}

func TestFailedFetchIsNotRetried(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	var hits atomic.Int32
	usePackServer(t, func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		http.Error(w, "down", http.StatusServiceUnavailable)
	})
	if _, err := EnsurePack(context.Background()); err != nil {
		t.Fatal(err)
	}
	if n := hits.Load(); n != 1 {
		t.Fatalf("manifest requested %d times, want 1", n)
	}
	if _, err := Update(context.Background()); err == nil {
		t.Fatal("Update() hid the failed fetch")
	}
}

func TestOlderRemoteIsNotInstalled(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	root, err := Root()
	if err != nil {
		t.Fatal(err)
	}
	before := snapshotTree(t, filepath.Join(root, "playbooks"))
	remotePack(t, "4", map[string]string{"playbooks/bug-fix.md": "# old remote\n"})
	for range 2 { // two restarts: no flip-flop
		status, err := EnsurePack(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		snap, _ := bundled()
		if status.Source != sourceBundled || status.InstalledVersion != snap.version ||
			status.RemoteVersion != "4" || status.UpdateAvailable || status.LastFetchError != "" {
			t.Fatalf("status = %+v, want bundled %s and no update", status, snap.version)
		}
	}
	if after := snapshotTree(t, filepath.Join(root, "playbooks")); !mapsEqual(before, after) {
		t.Fatal("an older remote pack changed the installed files")
	}
}

func mapsEqual(a, b map[string]string) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		if b[k] != v {
			return false
		}
	}
	return true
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
	before := snapshotTree(t, filepath.Join(root, "playbooks"))
	status, err := Update(context.Background())
	if err == nil {
		t.Fatal("Update() succeeded with a missing file")
	}
	if status.Source != sourceBundled || status.LastFetchError == "" {
		t.Fatalf("status = %+v, want bundled with the fetch error", status)
	}
	if after := snapshotTree(t, filepath.Join(root, "playbooks")); !mapsEqual(before, after) {
		t.Fatal("half a pack was written")
	}
}

func TestInstallFailingPartwayLeavesTheOldPack(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	root, err := Root()
	if err != nil {
		t.Fatal(err)
	}
	// feature.md sorts after author-a-skill.md and bug-fix.md, so two files are
	// written into the staging copy before this one fails.
	feature := filepath.Join(root, "playbooks", "feature.md")
	if err := os.Remove(feature); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(feature, "blocker"), 0o700); err != nil {
		t.Fatal(err)
	}
	before := snapshotTree(t, root)
	remotePack(t, "999", map[string]string{
		"playbooks/author-a-skill.md": "# remote author\n",
		"playbooks/bug-fix.md":        "# remote bug\n",
		"playbooks/feature.md":        "# remote feature\n",
		"playbooks/prototype.md":      "# remote prototype\n",
	})
	status, err := Update(context.Background())
	if err == nil || !strings.Contains(status.LastFetchError, "install") {
		t.Fatalf("Update() = %+v, %v, want an install error", status, err)
	}
	after := snapshotTree(t, root)
	delete(before, "/"+stateFile)
	delete(after, "/"+stateFile)
	if !mapsEqual(before, after) {
		t.Fatal("a failed install changed the workflow dir")
	}
	if got := readState(root); got.Source != sourceBundled || len(got.Kept) != 0 {
		t.Fatalf("state = %+v, want the bundled install and no fake edits", got)
	}
	for _, leftover := range []string{root + ".staging", root + ".old"} {
		if _, err := os.Stat(leftover); !os.IsNotExist(err) {
			t.Fatalf("%s left behind", leftover)
		}
	}
}

func TestSwapFailureAndCrashKeepTheOldPack(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	root, err := Root()
	if err != nil {
		t.Fatal(err)
	}
	before := snapshotTree(t, root)
	remotePack(t, "999", map[string]string{"playbooks/bug-fix.md": "# remote bug\n"})

	// The second rename fails: the old dir must come back.
	calls := 0
	renameDir = func(from, to string) error {
		calls++
		if calls == 2 {
			return errors.New("injected rename failure")
		}
		return os.Rename(from, to)
	}
	t.Cleanup(func() { renameDir = os.Rename })
	if _, err := Update(context.Background()); err == nil {
		t.Fatal("Update() hid the swap failure")
	}
	renameDir = os.Rename
	after := snapshotTree(t, root)
	delete(before, "/"+stateFile)
	delete(after, "/"+stateFile)
	if !mapsEqual(before, after) {
		t.Fatal("a failed swap changed the workflow dir")
	}

	// A crash between the two renames leaves only root.old and the staging dir.
	if err := os.Rename(root, root+".old"); err != nil {
		t.Fatal(err)
	}
	write(t, filepath.Join(root+".staging", "playbooks", "bug-fix.md"), "# half\n")
	if _, err := Root(); err != nil {
		t.Fatal(err)
	}
	if got := snapshotTree(t, root); got["/playbooks/bug-fix.md"] != before["/playbooks/bug-fix.md"] {
		t.Fatal("recovery did not restore the old dir")
	}
	for _, leftover := range []string{root + ".staging", root + ".old"} {
		if _, err := os.Stat(leftover); !os.IsNotExist(err) {
			t.Fatalf("%s left behind", leftover)
		}
	}
}

func TestUpdateReplacesUntouchedFilesKeepsEditsAndRestoresDeleted(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	root, err := Root()
	if err != nil {
		t.Fatal(err)
	}
	edited := filepath.Join(root, "playbooks", "bug-fix.md")
	write(t, edited, "# user edit\n")
	deleted := filepath.Join(root, "playbooks", "prototype.md")
	if err := os.Remove(deleted); err != nil {
		t.Fatal(err)
	}
	mine := filepath.Join(root, "playbooks", "my-own.md")
	write(t, mine, "# mine\n")
	remotePack(t, "999", map[string]string{
		"playbooks/bug-fix.md":      "# remote bug\n",
		"playbooks/feature.md":      "# remote feature\n",
		"playbooks/prototype.md":    "# remote prototype\n",
		"skills/new-skill/SKILL.md": "# new skill\n",
		"../secret.md":              "# secret\n",
	})

	status, err := Update(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if status.Source != sourceRemote || status.InstalledVersion != "999" || status.LastFetchError != "" {
		t.Fatalf("status = %+v, want remote 999", status)
	}
	if !slices.Equal(status.KeptEdits, []string{"playbooks/bug-fix.md"}) {
		t.Fatalf("KeptEdits = %v", status.KeptEdits)
	}
	checks := map[string]string{
		edited:                  "# user edit\n",
		edited + upstreamSuffix: "# remote bug\n",
		deleted:                 "# remote prototype\n",
		mine:                    "# mine\n",
		filepath.Join(root, "playbooks", "feature.md"):         "# remote feature\n",
		filepath.Join(root, "skills", "new-skill", "SKILL.md"): "# new skill\n",
	}
	for path, want := range checks {
		if got := readFile(t, path); got != want {
			t.Fatalf("%s = %q, want %q", path, got, want)
		}
	}
	if _, err := os.Stat(filepath.Join(root, "..", "secret.md")); !os.IsNotExist(err) {
		t.Fatal("pack path escaped the workflow dir")
	}

	// Offline after a remote install: the remote files stay and the older
	// bundled snapshot does not replace them.
	useOffline(t)
	status, err = EnsurePack(context.Background())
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
	write(t, feature, "# old\n")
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

func TestFetchStopsAtShutdownAndDeadline(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	usePackServer(t, func(w http.ResponseWriter, r *http.Request) {
		<-r.Context().Done() // hang until the client gives up
	})
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(100*time.Millisecond, cancel)
	start := time.Now()
	if _, err := EnsurePack(ctx); err != nil {
		t.Fatal(err)
	}
	if took := time.Since(start); took > 3*time.Second {
		t.Fatalf("EnsurePack took %s after shutdown", took)
	}

	old := packDeadline
	packDeadline = 100 * time.Millisecond
	t.Cleanup(func() { packDeadline = old })
	start = time.Now()
	status, err := Update(context.Background())
	if err == nil || status.LastFetchError == "" {
		t.Fatalf("Update() = %+v, %v, want a deadline error", status, err)
	}
	if took := time.Since(start); took > 3*time.Second {
		t.Fatalf("Update took %s past its deadline", took)
	}
}

func TestUnparsableRemoteVersionIsReported(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	root, err := Root()
	if err != nil {
		t.Fatal(err)
	}
	before := snapshotTree(t, root)
	remotePack(t, "v7", map[string]string{"playbooks/bug-fix.md": "# v7\n"})
	status, err := Update(context.Background())
	if err == nil || !strings.Contains(status.LastFetchError, `"v7" is not a number`) {
		t.Fatalf("Update() = %+v, %v, want a version error", status, err)
	}
	snap, _ := bundled()
	if status.InstalledVersion != snap.version || status.UpdateAvailable {
		t.Fatalf("status = %+v, want the bundled version and no update", status)
	}
	after := snapshotTree(t, root)
	delete(before, "/"+stateFile)
	delete(after, "/"+stateFile)
	if !mapsEqual(before, after) {
		t.Fatal("an unparsable version changed the workflow dir")
	}
}

func TestDroppedPackFileRemovesItsNewCopy(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	root, err := Root()
	if err != nil {
		t.Fatal(err)
	}
	edited := filepath.Join(root, "playbooks", "prototype.md")
	write(t, edited, "# my prototype\n")
	remotePack(t, "998", map[string]string{
		"playbooks/prototype.md": "# remote prototype\n",
		"playbooks/feature.md":   "# remote feature\n",
	})
	if _, err := Update(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := readFile(t, edited+upstreamSuffix); got != "# remote prototype\n" {
		t.Fatalf(".new = %q", got)
	}
	remotePack(t, "999", map[string]string{"playbooks/feature.md": "# remote feature 2\n"})
	status, err := Update(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(edited + upstreamSuffix); !os.IsNotExist(err) {
		t.Fatal(".new of a dropped file stayed behind")
	}
	if got := readFile(t, edited); got != "# my prototype\n" {
		t.Fatalf("user file changed: %q", got)
	}
	if len(status.KeptEdits) != 0 {
		t.Fatalf("KeptEdits = %v", status.KeptEdits)
	}
}
