package cstack

import (
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

// snapshotFS is a copy of Cometline/cometline-cstack: manifest.json, the files
// it lists, source.json (commit and date), and history.json (every body each
// path has had). Refresh it with scripts/refresh-cstack-snapshot.sh.
//
// seed-history.json holds the playbooks and principles this repo embedded
// before the snapshot existed. It does not change.
//
//go:embed snapshot seed-history.json
var snapshotFS embed.FS

const (
	stateFile         = ".pack-state.json"
	legacyVersionFile = ".pack-version"
	upstreamSuffix    = ".new"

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
	// LastInstallError is the last failed bundled install or recovery. A
	// successful install clears it.
	LastInstallError string `json:"last_install_error,omitempty"`
}

type snapshotSource struct {
	Commit string `json:"commit"`
	Date   string `json:"date"`
}

// stateMu serializes swap recovery, installs, and state writes. Root runs on
// every prompt while the startup fetch may still be installing.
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
	if raw, err := snapshotFS.ReadFile("snapshot/source.json"); err == nil {
		_ = json.Unmarshal(raw, &src)
	}
	return src
})

// shipped maps each pack path to the hash of every body the app or the pack
// repo has ever shipped for it. A file with one of these bodies is untouched,
// whichever version put it there.
var shipped = sync.OnceValue(func() map[string][]string {
	all := map[string][]string{}
	for _, name := range []string{"snapshot/history.json", "seed-history.json"} {
		raw, err := snapshotFS.ReadFile(name)
		if err != nil {
			continue
		}
		var part map[string][]string
		if json.Unmarshal(raw, &part) != nil {
			continue
		}
		for rel, sums := range part {
			all[rel] = append(all[rel], sums...)
		}
	}
	return all
})

// installBundled installs the snapshot when no pack is recorded, or when the
// snapshot is newer than the installed pack, such as after an app upgrade.
// The caller holds stateMu.
func installBundled(root string) error {
	snap, err := bundled()
	if err != nil {
		return err
	}
	state := readState(root)
	if state.Version != "" && !isNewer(snap.version, state.Version) {
		return nil
	}
	_, err = installPack(root, snap, sourceBundled, state)
	return err
}

// installPack builds the next workflow dir in a staging copy and swaps it in,
// so an error or crash leaves the old dir and state, never a mix. The caller
// holds stateMu.
//
// A pack file is written when it is missing or untouched. A file the user
// changed is kept, listed in Kept, and gets the pack body next to it as
// <name>.new. Files that are not in the pack are left alone.
func installPack(root string, p pack, source string, state packState) (packState, error) {
	stage := root + ".staging"
	if err := os.RemoveAll(stage); err != nil {
		return state, err
	}
	defer os.RemoveAll(stage)
	if err := copyTree(root, stage); err != nil {
		return state, err
	}
	next := state
	next.LastInstallError = ""
	next.Version = p.version
	next.Source = source
	next.Files = make(map[string]string, len(p.files))
	next.Kept = nil
	for _, rel := range sortedKeys(p.files) {
		body := p.files[rel]
		target := filepath.Join(stage, filepath.FromSlash(rel))
		upstream := target + upstreamSuffix
		want := hash(body)
		current, err := paths.ReadFile(target)
		switch {
		case errors.Is(err, fs.ErrNotExist):
		case err != nil:
			return state, err
		case hash(current) == want:
		case !untouched(state, rel, hash(current)):
			next.Kept = append(next.Kept, rel)
			if err := os.WriteFile(upstream, body, 0o644); err != nil {
				return state, err
			}
			continue
		}
		if err := writeFile(target, body); err != nil {
			return state, err
		}
		if err := os.Remove(upstream); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return state, err
		}
		next.Files[rel] = want
	}
	if err := removeDroppedUpstream(stage, p); err != nil {
		return state, err
	}
	if err := os.Remove(filepath.Join(stage, legacyVersionFile)); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return state, err
	}
	if err := writeState(stage, next); err != nil {
		return state, err
	}
	if err := swapDir(root, stage); err != nil {
		return state, err
	}
	return next, nil
}

func untouched(state packState, rel, sum string) bool {
	return state.Files[rel] == sum || slices.Contains(shipped()[rel], sum)
}

// swapDir replaces root with stage. Between the two renames root is missing
// and root.old holds it; recoverSwap puts it back after a crash there.
func swapDir(root, stage string) error {
	old := root + ".old"
	if err := os.RemoveAll(old); err != nil {
		return err
	}
	if err := renameDir(root, old); err != nil {
		return err
	}
	if err := renameDir(stage, root); err != nil {
		_ = os.Rename(old, root)
		return err
	}
	_ = os.RemoveAll(old)
	return nil
}

// renameDir is os.Rename; tests swap it to fail at a chosen step.
var renameDir = os.Rename

// recoverSwap finishes or undoes an install a crash interrupted and returns
// the first problem it met. The caller holds stateMu.
func recoverSwap(root string) error {
	old := root + ".old"
	if _, err := os.Stat(root); errors.Is(err, fs.ErrNotExist) {
		if _, err := os.Stat(old); err == nil {
			if err := os.Rename(old, root); err != nil {
				return err
			}
		}
	}
	problem := os.RemoveAll(old)
	if err := os.RemoveAll(root + ".staging"); err != nil && problem == nil {
		problem = err
	}
	return problem
}

// removeDroppedUpstream deletes <name>.new files whose pack file is no longer
// in the pack, such as a kept edit of a file the pack dropped.
func removeDroppedUpstream(stage string, p pack) error {
	for _, dir := range Dirs {
		err := filepath.WalkDir(filepath.Join(stage, dir), func(pth string, d fs.DirEntry, walkErr error) error {
			if walkErr != nil || d.IsDir() || !strings.HasSuffix(pth, upstreamSuffix) {
				return nil
			}
			rel, err := filepath.Rel(stage, strings.TrimSuffix(pth, upstreamSuffix))
			if err != nil {
				return nil
			}
			if _, ok := p.files[filepath.ToSlash(rel)]; ok {
				return nil
			}
			return os.Remove(pth)
		})
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	return nil
}

func copyTree(src, dst string) error {
	return filepath.WalkDir(src, func(p string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		rel, err := filepath.Rel(src, p)
		if err != nil {
			return err
		}
		target := filepath.Join(dst, rel)
		info, err := d.Info()
		if err != nil {
			return err
		}
		switch {
		case d.IsDir():
			return os.MkdirAll(target, info.Mode().Perm()|0o700)
		case info.Mode()&fs.ModeSymlink != 0:
			link, err := os.Readlink(p)
			if err != nil {
				return err
			}
			return os.Symlink(link, target)
		case info.Mode().IsRegular():
			raw, err := paths.ReadFileNoFollow(p)
			if err != nil {
				return err
			}
			return os.WriteFile(target, raw, info.Mode().Perm())
		}
		return nil
	})
}

func readState(root string) packState {
	var state packState
	raw, err := paths.ReadFile(filepath.Join(root, stateFile))
	if err != nil {
		return state
	}
	if json.Unmarshal(raw, &state) != nil {
		return packState{}
	}
	return state
}

// writeState writes the state file in one rename.
func writeState(root string, state packState) error {
	raw, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(root, ".pack-state-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(append(raw, '\n')); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), filepath.Join(root, stateFile))
}

func writeFile(target string, body []byte) error {
	if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
		return err
	}
	return os.WriteFile(target, body, 0o644)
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

// isNewer reports whether version a is newer than b. An empty b is older
// than anything. A version that does not parse is never newer.
func isNewer(a, b string) bool {
	newer, _ := newerVersion(a, b)
	return newer
}

// newerVersion reports whether a is newer than b, and an error when either
// version is not a plain integer. An empty b counts as older than a.
func newerVersion(a, b string) (bool, error) {
	x, err := strconv.Atoi(a)
	if err != nil {
		return false, fmt.Errorf("cstack pack version %q is not a number", a)
	}
	if b == "" {
		return true, nil
	}
	y, err := strconv.Atoi(b)
	if err != nil {
		return false, fmt.Errorf("installed cstack pack version %q is not a number", b)
	}
	return x > y, nil
}

func sortedKeys(m map[string][]byte) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func hash(body []byte) string {
	sum := sha256.Sum256(body)
	return hex.EncodeToString(sum[:])
}
