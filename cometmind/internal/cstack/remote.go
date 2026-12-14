package cstack

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

// packManifestURL, packTimeout, and packDeadline are vars so tests can shrink them.
var (
	packManifestURL = "https://raw.githubusercontent.com/Cometline/cometline-cstack/main/manifest.json"
	packTimeout     = 15 * time.Second // one request
	packDeadline    = time.Minute      // one whole fetch: manifest and every file
	packClient      = &http.Client{}
)

// PackStatus is what the settings row shows: where the installed files came
// from, the bundled snapshot, and how the last remote fetch went.
type PackStatus struct {
	InstalledVersion string   `json:"installed_version"`
	RemoteVersion    string   `json:"remote_version"`
	UpdateAvailable  bool     `json:"update_available"`
	Source           string   `json:"source"`
	BundledVersion   string   `json:"bundled_version"`
	BundledCommit    string   `json:"bundled_commit"`
	BundledDate      string   `json:"bundled_date"`
	LastFetchAt      string   `json:"last_fetch_at"`
	LastFetchError   string   `json:"last_fetch_error"`
	KeptEdits        []string `json:"kept_edits"`
	LastInstallError string   `json:"last_install_error"`
}

type packManifest struct {
	Version string     `json:"version"`
	Files   []packFile `json:"files"`
}

type packFile struct {
	Path string `json:"path"`
	URL  string `json:"url"`
}

// Status reports the installed pack. When check is true it also reads the
// remote manifest and records whether that read failed.
func Status(ctx context.Context, check bool) (PackStatus, error) {
	root, err := Root()
	if err != nil {
		return PackStatus{}, err
	}
	if !check {
		stateMu.Lock()
		defer stateMu.Unlock()
		return statusFrom(readState(root), ""), nil
	}
	ctx, cancel := context.WithTimeout(ctx, packDeadline)
	defer cancel()
	manifest, fetchErr := fetchManifest(ctx, packManifestURL)
	stateMu.Lock()
	defer stateMu.Unlock()
	state := readState(root)
	recordFetch(&state, fetchErr)
	if err := writeState(root, state); err != nil {
		return PackStatus{}, err
	}
	return statusFrom(state, manifest.Version), nil
}

// EnsurePack runs once in the background at startup. Offline, on any fetch
// error, or when ctx ends, the installed files stay, which is at least the
// bundled snapshot, and the error is recorded for Status. There is no retry;
// Update retries on demand.
func EnsurePack(ctx context.Context) (PackStatus, error) {
	status, err := Update(ctx)
	if err != nil {
		return Status(ctx, false)
	}
	return status, nil
}

// Update fetches the remote pack and installs it only when its version is
// newer than the installed one. Every body is downloaded before the install
// starts, and the install swaps the whole dir, so a failure changes nothing
// but the recorded error. Files the user changed are kept.
func Update(ctx context.Context) (PackStatus, error) {
	root, err := Root()
	if err != nil {
		return PackStatus{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, packDeadline)
	defer cancel()
	manifest, fetchErr := fetchManifest(ctx, packManifestURL)
	stateMu.Lock()
	installed := readState(root).Version
	stateMu.Unlock()
	var remote pack
	if fetchErr == nil {
		var newer bool
		newer, fetchErr = newerVersion(manifest.Version, installed)
		if fetchErr == nil && newer {
			remote, fetchErr = downloadPack(ctx, manifest)
		}
	}
	stateMu.Lock()
	defer stateMu.Unlock()
	state := readState(root)
	recordFetch(&state, fetchErr)
	if remote.files != nil && isNewer(remote.version, state.Version) {
		next, err := installPack(root, remote, sourceRemote, state)
		if err != nil {
			fetchErr = fmt.Errorf("cstack pack install: %w", err)
			recordFetch(&state, fetchErr)
		} else {
			state = next
		}
	}
	if err := writeState(root, state); err != nil {
		return PackStatus{}, err
	}
	if fetchErr != nil {
		return statusFrom(state, manifest.Version), fetchErr
	}
	return statusFrom(state, manifest.Version), nil
}

func downloadPack(ctx context.Context, manifest packManifest) (pack, error) {
	p := pack{version: manifest.Version, files: map[string][]byte{}}
	for _, file := range manifest.Files {
		rel, ok := packPath(file.Path)
		if !ok {
			continue
		}
		body, err := get(ctx, file.URL)
		if err != nil {
			return pack{}, err
		}
		p.files[rel] = body
	}
	return p, nil
}

func recordFetch(state *packState, err error) {
	state.LastFetchAt = time.Now().UTC().Format(time.RFC3339)
	state.LastFetchError = ""
	if err != nil {
		state.LastFetchError = err.Error()
	}
}

func statusFrom(state packState, remoteVersion string) PackStatus {
	snap, _ := bundled()
	src := bundledSource()
	kept := state.Kept
	if kept == nil {
		kept = []string{}
	}
	return PackStatus{
		InstalledVersion: state.Version,
		RemoteVersion:    remoteVersion,
		UpdateAvailable:  isNewer(remoteVersion, state.Version),
		Source:           state.Source,
		BundledVersion:   snap.version,
		BundledCommit:    src.Commit,
		BundledDate:      src.Date,
		LastFetchAt:      state.LastFetchAt,
		LastFetchError:   state.LastFetchError,
		KeptEdits:        kept,
		LastInstallError: state.LastInstallError,
	}
}

func fetchManifest(ctx context.Context, manifestURL string) (packManifest, error) {
	body, err := get(ctx, manifestURL)
	if err != nil {
		return packManifest{}, err
	}
	return parseManifest(body)
}

func parseManifest(raw []byte) (packManifest, error) {
	var manifest packManifest
	if err := json.Unmarshal(raw, &manifest); err != nil {
		return packManifest{}, fmt.Errorf("cstack pack manifest: %w", err)
	}
	if manifest.Version == "" || len(manifest.Files) == 0 {
		return packManifest{}, fmt.Errorf("cstack pack manifest is empty")
	}
	return manifest, nil
}

func get(ctx context.Context, rawURL string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, packTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	res, err := packClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("cstack pack request failed: %s", res.Status)
	}
	return io.ReadAll(io.LimitReader(res.Body, 1<<20))
}
