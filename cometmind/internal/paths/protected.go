package paths

import (
	"os"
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
// Comparison ignores case because common desktop filesystems do, and also
// uses file identity to catch aliases.
func IsProtectedPersonaPath(abs string) bool {
	protected, err := ProtectedPersonaPaths()
	if err != nil {
		return false
	}
	for _, p := range protected {
		if insideFold(p, abs) || sameOrInside(p, abs) {
			return true
		}
	}
	return false
}

// sameOrInside reports whether abs, or an ancestor of it, is root.
func sameOrInside(root, abs string) bool {
	info, err := os.Stat(root)
	if err != nil {
		return false
	}
	target, err := filepath.Abs(abs)
	if err != nil {
		return false
	}
	if resolved, err := filepath.EvalSymlinks(target); err == nil {
		target = resolved
	}
	for p := target; ; p = filepath.Dir(p) {
		if st, err := os.Stat(p); err == nil && os.SameFile(st, info) {
			return true
		}
		if !info.IsDir() || p == filepath.Dir(p) {
			return false
		}
	}
}

// PrivateDirName holds credentials of the local API inside the data dir.
const PrivateDirName = ".private"

// PrivateDir returns the directory agent tools may neither read nor write.
func PrivateDir() (string, error) {
	dir, err := DataDir()
	if err != nil {
		return "", err
	}
	return filepath.Abs(filepath.Join(dir, PrivateDirName))
}

// IsPrivatePath reports whether agent tools must not read abs.
func IsPrivatePath(abs string) bool {
	return IsTerminalEnvPath(abs) || IsSecretPath(abs)
}

// InPrivateDir reports whether abs is inside PrivateDir. It also compares
// file identity, which catches aliases such as macOS firmlinks and /.vol.
func InPrivateDir(abs string) bool {
	if abs == "" {
		return false
	}
	dir := privateDirPath()
	if dir == "" {
		return false
	}
	if _, err := os.Stat(dir); err != nil {
		return insideFold(dir, abs)
	}
	if insideFold(dir, abs) {
		return true
	}
	target, err := filepath.Abs(abs)
	if err != nil {
		return false
	}
	if resolved, err := filepath.EvalSymlinks(target); err == nil {
		target = resolved
	}
	if st, err := os.Stat(target); err == nil && isPrivateFile(dir, st) {
		return true
	}
	return sameOrInside(dir, target)
}

// HasPrivateDir reports whether a private directory exists.
func HasPrivateDir() bool {
	dir := privateDirPath()
	if dir == "" {
		return false
	}
	_, err := os.Stat(dir)
	return err == nil
}

// privateDirPath is PrivateDir without creating the data directory.
func privateDirPath() string {
	dir := strings.TrimSpace(os.Getenv(dataDirEnv))
	if dir == "" {
		home, err := Home()
		if err != nil {
			return ""
		}
		dir = filepath.Join(home, ".cometmind")
	}
	abs, err := filepath.Abs(filepath.Join(dir, PrivateDirName))
	if err != nil {
		return ""
	}
	return abs
}

// insideFold is pathWithin ignoring case, also for paths that do not exist.
func insideFold(root, abs string) bool {
	resolve := func(p string) string {
		if a, err := filepath.Abs(p); err == nil {
			p = a
		}
		p = filepath.Clean(p)
		if r, err := filepath.EvalSymlinks(p); err == nil {
			return strings.ToLower(r)
		}
		if r, err := filepath.EvalSymlinks(filepath.Dir(p)); err == nil {
			return strings.ToLower(filepath.Join(r, filepath.Base(p)))
		}
		return strings.ToLower(p)
	}
	root, abs = resolve(root), resolve(abs)
	return abs == root || strings.HasPrefix(abs, root+string(filepath.Separator))
}
