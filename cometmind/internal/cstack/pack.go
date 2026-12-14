package cstack

import (
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
)

// snapshotFS is a copy of Cometline/cometline-cstack. Refresh it with
// scripts/refresh-cstack-snapshot.sh; source.json records the commit.
//
//go:embed snapshot
var snapshotFS embed.FS

const (
	stateFile         = ".pack-state.json"
	legacyVersionFile = ".pack-version"

	sourceBundled = "bundled"
	sourceRemote  = "remote"
)

// pack is one version of the workflow files, keyed by slash path under the
// workflow dir. Bundled and remote packs install through the same path.
type pack struct {
	version string
	files   map[string][]byte
}

// packState is what the last install wrote. Files holds the hash of each body
// the app wrote, so a later install can tell an untouched file from a user edit.
type packState struct {
	Version        string            `json:"version"`
	Source         string            `json:"source"`
	Files          map[string]string `json:"files"`
	Kept           []string          `json:"kept,omitempty"`
	LastFetchAt    string            `json:"last_fetch_at,omitempty"`
	LastFetchError string            `json:"last_fetch_error,omitempty"`
}

type snapshotSource struct {
	Commit string `json:"commit"`
	Date   string `json:"date"`
}

// stateMu serializes installs and state writes. Root runs on every prompt
// while the startup fetch may still be installing.
var stateMu sync.Mutex

var bundled = sync.OnceValues(func() (pack, error) {
	raw, err := snapshotFS.ReadFile("snapshot/manifest.json")
	if err != nil {
		return pack{}, err
	}
	manifest, err := parseManifest(raw)
	if err != nil {
		return pack{}, err
	}
	p := pack{version: manifest.Version, files: map[string][]byte{}}
	for _, file := range manifest.Files {
		rel, ok := packPath(file.Path)
		if !ok {
			continue
		}
		body, err := snapshotFS.ReadFile(path.Join("snapshot", rel))
		if err != nil {
			return pack{}, fmt.Errorf("cstack snapshot is missing %s: %w", rel, err)
		}
		p.files[rel] = body
	}
	return p, nil
})

var bundledSource = sync.OnceValue(func() snapshotSource {
	var src snapshotSource
	raw, err := snapshotFS.ReadFile("snapshot/source.json")
	if err == nil {
		_ = json.Unmarshal(raw, &src)
	}
	return src
})

// installBundled installs the snapshot when no pack is recorded, or when the
// snapshot is newer than the installed pack, such as after an app upgrade.
func installBundled(root string) error {
	snap, err := bundled()
	if err != nil {
		return err
	}
	stateMu.Lock()
	defer stateMu.Unlock()
	state := readState(root)
	if state.Version != "" && !newerVersion(snap.version, state.Version) {
		return nil
	}
	if state.Version == "" {
		state.Files = previousSeed
	}
	if err := installPack(root, snap, sourceBundled, &state); err != nil {
		return err
	}
	if err := writeState(root, state); err != nil {
		return err
	}
	_ = os.Remove(filepath.Join(root, legacyVersionFile))
	return nil
}

// installPack writes each pack file the user has not changed, then records the
// new version in state. The caller holds stateMu and writes state afterwards.
// A file is replaced only when it is missing, already equal to the new body,
// or still equal to the body the app last wrote.
func installPack(root string, p pack, source string, state *packState) error {
	files := make(map[string]string, len(p.files))
	var kept []string
	for rel, body := range p.files {
		target := filepath.Join(root, filepath.FromSlash(rel))
		want := hash(body)
		current, err := os.ReadFile(target)
		switch {
		case os.IsNotExist(err):
		case err != nil:
			return err
		case hash(current) == want:
			files[rel] = want
			continue
		case state.Files[rel] != hash(current):
			kept = append(kept, rel)
			continue
		}
		if err := writeFileAtomic(target, body); err != nil {
			return err
		}
		files[rel] = want
	}
	sort.Strings(kept)
	state.Version = p.version
	state.Source = source
	state.Files = files
	state.Kept = kept
	return nil
}

func readState(root string) packState {
	var state packState
	raw, err := os.ReadFile(filepath.Join(root, stateFile))
	if err != nil {
		return state
	}
	if json.Unmarshal(raw, &state) != nil {
		return packState{}
	}
	return state
}

func writeState(root string, state packState) error {
	raw, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(filepath.Join(root, stateFile), append(raw, '\n'))
}

// writeFileAtomic replaces target in one rename, so a crash leaves either the
// old body or the new one.
func writeFileAtomic(target string, body []byte) error {
	if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(target), ".cstack-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(body); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Chmod(tmp.Name(), 0o644); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), target)
}

// packPath returns a clean slash path for a manifest entry, or false when the
// entry is not a markdown file under one of the workflow folders.
func packPath(p string) (string, bool) {
	if p == "" || strings.HasPrefix(p, "/") || filepath.IsAbs(p) || strings.Contains(p, "..") {
		return "", false
	}
	clean := path.Clean(filepath.ToSlash(p))
	dir, _, _ := strings.Cut(clean, "/")
	for _, allowed := range Dirs {
		if dir == allowed && strings.EqualFold(path.Ext(clean), ".md") {
			return clean, true
		}
	}
	return "", false
}

// newerVersion reports whether a is newer than b. Pack versions are integers;
// anything else is never treated as newer.
func newerVersion(a, b string) bool {
	x, errA := strconv.Atoi(a)
	y, errB := strconv.Atoi(b)
	return errA == nil && errB == nil && x > y
}

func hash(body []byte) string {
	sum := sha256.Sum256(body)
	return hex.EncodeToString(sum[:])
}

// previousSeed holds the hashes of the playbooks the app shipped before the
// snapshot, where they differ from it. A first install treats a file with one
// of these bodies as untouched, so it is upgraded instead of kept as an edit.
var previousSeed = map[string]string{
	"playbooks/author-a-skill.md": "4c98bcc9e43c3f3c03bc54b126cf9ac0f0117222f1f52c79189c542bc770ac99",
	"playbooks/bug-fix.md":        "b4d51809b9c44c833c41b3b56cdc2d19f7415f4bdcdd19f354038b674069cb9f",
	"playbooks/feature.md":        "617bb4196946dc49f019566926af7969896d8a3000457121ff36e2ab335621f3",
	"playbooks/open-a-pr.md":      "0ef759f3ccfc8db260714b642fdf6bec001ddbfb34ffe6965b784158f545669c",
	"playbooks/perf-issue.md":     "4ee4d06f1e0600259f0e53d1ca8513b0eef2a6673423a088d9a1a1b702ddc4bd",
	"playbooks/refactor.md":       "2cd414df068d11c01e3ac09888a260c684244725d66c0f3c34779d2f51d548f5",
	"playbooks/visual-check.md":   "ae287bf1cbc41eda354360655cf9ba05f1e20e95fba022316f164dfffd7c4b97",
}
