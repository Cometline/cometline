package cstack

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	packManifestURL = "https://raw.githubusercontent.com/Cometline/cometline-cstack/main/manifest.json"
	versionFile     = ".pack-version"
)

// PackStatus is what the settings row shows. Update stays false until a check
// finds a newer remote manifest.
type PackStatus struct {
	InstalledVersion string `json:"installed_version"`
	RemoteVersion    string `json:"remote_version"`
	UpdateAvailable  bool   `json:"update_available"`
	Source           string `json:"source"`
}

type packManifest struct {
	Version string     `json:"version"`
	Files   []packFile `json:"files"`
}

type packFile struct {
	Path string `json:"path"`
	URL  string `json:"url"`
}

// Status reads the installed pack version and, when check is true, compares it
// with the remote manifest. A failed check does not hide the installed version.
func Status(check bool) (PackStatus, error) {
	root, err := Root()
	if err != nil {
		return PackStatus{}, err
	}
	status := PackStatus{
		InstalledVersion: installedVersion(root),
		Source:           "bundled",
	}
	if status.InstalledVersion != "" {
		status.Source = "pack"
	}
	if !check {
		return status, nil
	}
	manifest, err := fetchManifest(http.DefaultClient, packManifestURL)
	if err != nil {
		return status, nil
	}
	status.RemoteVersion = manifest.Version
	status.UpdateAvailable = manifest.Version != "" && manifest.Version != status.InstalledVersion
	return status, nil
}

// EnsurePack fetches the remote pack on startup. A failed fetch leaves the
// last installed files in place. A local edit of a pack file is replaced on
// the next successful fetch, so the installed pack matches the remote one.
func EnsurePack() (PackStatus, error) {
	root, err := Root()
	if err != nil {
		return PackStatus{}, err
	}
	if installedVersion(root) == "" {
		status, err := Update()
		if err != nil {
			return Status(false)
		}
		return status, nil
	}
	status, err := Status(true)
	if err != nil || !status.UpdateAvailable {
		return status, err
	}
	return Update()
}

// Update fetches the remote pack and replaces installed pack files. A file
// that is not in the manifest is left alone. A local edit of a listed file
// is replaced.
func Update() (PackStatus, error) {
	root, err := Root()
	if err != nil {
		return PackStatus{}, err
	}
	client := http.DefaultClient
	manifest, err := fetchManifest(client, packManifestURL)
	if err != nil {
		return PackStatus{}, err
	}
	if err := installManifest(root, client, manifest, installedVersion(root)); err != nil {
		return PackStatus{}, err
	}
	if err := os.WriteFile(filepath.Join(root, versionFile), []byte(manifest.Version+"\n"), 0o644); err != nil {
		return PackStatus{}, err
	}
	return PackStatus{
		InstalledVersion: manifest.Version,
		RemoteVersion:    manifest.Version,
		Source:           "pack",
	}, nil
}

func installedVersion(root string) string {
	raw, err := os.ReadFile(filepath.Join(root, versionFile))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(raw))
}

func fetchManifest(client *http.Client, manifestURL string) (packManifest, error) {
	body, err := get(client, manifestURL)
	if err != nil {
		return packManifest{}, err
	}
	var manifest packManifest
	if err := json.Unmarshal(body, &manifest); err != nil {
		return packManifest{}, err
	}
	if manifest.Version == "" || len(manifest.Files) == 0 {
		return packManifest{}, fmt.Errorf("cstack pack manifest is empty")
	}
	return manifest, nil
}

func installManifest(root string, client *http.Client, manifest packManifest, previous string) error {
	for _, file := range manifest.Files {
		rel, err := cleanPackPath(file.Path)
		if err != nil || !allowedPackPath(rel) {
			continue
		}
		target := filepath.Join(root, rel)
		if !shouldReplace(target, previous) {
			continue
		}
		body, err := get(client, file.URL)
		if err != nil {
			return err
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
			return err
		}
		if err := os.WriteFile(target, body, 0o644); err != nil {
			return err
		}
	}
	return nil
}

func shouldReplace(target, previous string) bool {
	_, err := os.Stat(target)
	if os.IsNotExist(err) {
		return true
	}
	if err != nil {
		return false
	}
	return previous != ""
}

func cleanPackPath(path string) (string, error) {
	if path == "" || filepath.IsAbs(path) || strings.Contains(path, "..") {
		return "", fmt.Errorf("cstack pack path %q is outside the workflow dir", path)
	}
	return filepath.Clean(path), nil
}

func allowedPackPath(path string) bool {
	dir := strings.SplitN(filepath.ToSlash(path), "/", 2)[0]
	if dir != "playbooks" && dir != "principles" && dir != "skills" && dir != "agents" {
		return false
	}
	return strings.EqualFold(filepath.Ext(path), ".md")
}

func get(client *http.Client, rawURL string) ([]byte, error) {
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	if client.Timeout == 0 {
		client.Timeout = 15 * time.Second
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("cstack pack request failed: %s", res.Status)
	}
	return io.ReadAll(io.LimitReader(res.Body, 1<<20))
}
