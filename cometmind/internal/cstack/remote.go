package cstack

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

// packManifestURL is a var so tests can point it at a local server.
var packManifestURL = "https://raw.githubusercontent.com/Cometline/cometline-cstack/main/manifest.json"

var packClient = &http.Client{Timeout: 15 * time.Second}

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
func Status(check bool) (PackStatus, error) {
	root, err := Root()
	if err != nil {
		return PackStatus{}, err
	}
	if !check {
		stateMu.Lock()
		defer stateMu.Unlock()
		return statusFrom(readState(root), ""), nil
	}
	manifest, fetchErr := fetchManifest(packManifestURL)
	stateMu.Lock()
	defer stateMu.Unlock()
	state := readState(root)
	recordFetch(&state, fetchErr)
	if err := writeState(root, state); err != nil {
		return PackStatus{}, err
	}
	return statusFrom(state, manifest.Version), nil
}

// EnsurePack runs once in the background at startup. Offline or on any fetch
// error the installed files stay, which is at least the bundled snapshot, and
// the error is recorded for Status. There is no retry; Update retries on demand.
func EnsurePack() (PackStatus, error) {
	status, err := Update()
	if err != nil {
		return Status(false)
	}
	return status, nil
}

// Update fetches the remote pack and installs it. Every body is downloaded
// before any file is written, so a failed fetch changes nothing but the
// recorded fetch error. Files the user changed are kept.
func Update() (PackStatus, error) {
	root, err := Root()
	if err != nil {
		return PackStatus{}, err
	}
	manifest, fetchErr := fetchManifest(packManifestURL)
	var remote pack
	if fetchErr == nil {
		remote, fetchErr = downloadPack(root, manifest)
	}
	stateMu.Lock()
	defer stateMu.Unlock()
	state := readState(root)
	recordFetch(&state, fetchErr)
	if fetchErr == nil && remote.files != nil {
		if err := installPack(root, remote, sourceRemote, &state); err != nil {
			return PackStatus{}, err
		}
	}
	if err := writeState(root, state); err != nil {
		return PackStatus{}, err
	}
	if fetchErr != nil {
		return statusFrom(state, ""), fetchErr
	}
	return statusFrom(state, manifest.Version), nil
}

// downloadPack returns the remote bodies, or an empty pack when the installed
// version already matches and nothing needs downloading.
func downloadPack(root string, manifest packManifest) (pack, error) {
	stateMu.Lock()
	installed := readState(root).Version
	stateMu.Unlock()
	if manifest.Version == installed {
		return pack{version: manifest.Version}, nil
	}
	p := pack{version: manifest.Version, files: map[string][]byte{}}
	for _, file := range manifest.Files {
		rel, ok := packPath(file.Path)
		if !ok {
			continue
		}
		body, err := get(file.URL)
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
		UpdateAvailable:  newerVersion(remoteVersion, state.Version),
		Source:           state.Source,
		BundledVersion:   snap.version,
		BundledCommit:    src.Commit,
		BundledDate:      src.Date,
		LastFetchAt:      state.LastFetchAt,
		LastFetchError:   state.LastFetchError,
		KeptEdits:        kept,
	}
}

func fetchManifest(manifestURL string) (packManifest, error) {
	body, err := get(manifestURL)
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

func get(rawURL string) ([]byte, error) {
	res, err := packClient.Get(rawURL)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("cstack pack request failed: %s", res.Status)
	}
	return io.ReadAll(io.LimitReader(res.Body, 1<<20))
}
