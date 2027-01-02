package paths

import (
	"path/filepath"
	"strings"
)

// ProtectedPersonaPaths lists the files that hold persona state, or held it
// before CometMind owned it. Agent file and shell tools must not write them.
// The first entry is a directory tree; the rest are files.
func ProtectedPersonaPaths() ([]string, error) {
	dir, err := DataDir()
	if err != nil {
		return nil, err
	}
	if dir, err = filepath.Abs(dir); err != nil {
		return nil, err
	}
	db := filepath.Join(dir, "cometmind.db")
	return []string{
		filepath.Join(dir, "personas"),
		filepath.Join(dir, "cometline-desktop.json"),
		db, db + "-wal", db + "-shm", db + "-journal",
	}, nil
}

// IsProtectedPersonaPath reports whether abs is inside a protected path.
// Comparison ignores case because common desktop filesystems do.
func IsProtectedPersonaPath(abs string) bool {
	protected, err := ProtectedPersonaPaths()
	if err != nil {
		return false
	}
	abs = strings.ToLower(filepath.Clean(abs))
	for _, p := range protected {
		dir := filepath.Dir(p)
		if resolved, err := filepath.EvalSymlinks(dir); err == nil {
			dir = resolved
		}
		p = strings.ToLower(filepath.Join(dir, filepath.Base(p)))
		if abs == p || strings.HasPrefix(abs, p+string(filepath.Separator)) {
			return true
		}
	}
	return false
}
