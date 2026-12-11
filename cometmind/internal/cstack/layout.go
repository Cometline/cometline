package cstack

import (
	"os"
	"path/filepath"
	"strings"
)

const rootAlias = "~/.cometmind/cstack"

// Dirs are the workflow folders the router reads. They start empty.
var Dirs = []string{"playbooks", "principles", "skills", "agents"}

// Root returns the workflow directory, creating the empty folders when missing.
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
	return root, nil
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
