package repoinvariants

import (
	"os"
	"path/filepath"
)

// Root walks up from cwd until it finds the monorepo root (Makefile + comet-sdk).
func Root() (string, error) {
	dir, err := os.Getwd()
	if err != nil {
		return "", err
	}
	for {
		if isRepoRoot(dir) {
			return dir, nil
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "", os.ErrNotExist
		}
		dir = parent
	}
}

func isRepoRoot(dir string) bool {
	if _, err := os.Stat(filepath.Join(dir, "Makefile")); err != nil {
		return false
	}
	if _, err := os.Stat(filepath.Join(dir, "comet-sdk")); err != nil {
		return false
	}
	if _, err := os.Stat(filepath.Join(dir, "cometmind")); err != nil {
		return false
	}
	return true
}
