package cstack

import (
	"embed"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

const rootAlias = "~/.cometmind/cstack"

//go:embed playbooks/*.md principles/*.md
var seedFS embed.FS

// Dirs are the workflow folders the router reads.
var Dirs = []string{"playbooks", "principles", "skills", "agents"}

// Root returns the workflow directory. It creates missing folders and copies
// bundled playbooks and principles that the user does not already have.
func Root() (string, error) {
	root, err := expand(rootAlias)
	if err != nil {
		return "", err
	}
	for _, dir := range Dirs {
		if err := os.MkdirAll(filepath.Join(root, dir), 0o700); err != nil {
			return "", err
		}
	}
	if err := installSeed(root); err != nil {
		return "", err
	}
	return root, nil
}

// installSeed copies bundled markdown into the runtime dir. A file the user
// already has is left alone, including a later edit of a shipped playbook.
func installSeed(root string) error {
	return fs.WalkDir(seedFS, ".", func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if d.IsDir() || !strings.EqualFold(filepath.Ext(path), ".md") {
			return nil
		}
		if strings.EqualFold(filepath.Base(path), "README.md") {
			return nil
		}
		target := filepath.Join(root, filepath.FromSlash(path))
		if _, err := os.Stat(target); err == nil {
			return nil
		} else if !os.IsNotExist(err) {
			return err
		}
		raw, err := seedFS.ReadFile(path)
		if err != nil {
			return err
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
			return err
		}
		return os.WriteFile(target, raw, 0o644)
	})
}

// List returns markdown basenames in one workflow folder, without reading bodies.
func List(dir string) ([]string, error) {
	root, err := Root()
	if err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(filepath.Join(root, dir))
	if err != nil {
		return nil, err
	}
	var names []string
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if strings.EqualFold(filepath.Ext(name), ".md") && !strings.EqualFold(name, "README.md") {
			names = append(names, strings.TrimSuffix(name, filepath.Ext(name)))
		}
	}
	return names, nil
}

func expand(p string) (string, error) {
	if p == "~" || strings.HasPrefix(p, "~/") {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", err
		}
		if p == "~" {
			p = home
		} else {
			p = filepath.Join(home, strings.TrimPrefix(p, "~/"))
		}
	}
	return filepath.Abs(p)
}
