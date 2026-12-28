//go:build linux

package process

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"unsafe"

	"golang.org/x/sys/unix"
)

func applyRunCommandWriteGuard() error {
	protected, err := ProtectedPersonaPaths()
	if err != nil {
		return err
	}
	return landlockDenyWrites(protected)
}

func wrapRunCommand(command, workspace string, env []string) (string, []string, []string) {
	exe, err := os.Executable()
	if err != nil {
		return "/bin/sh", []string{"-c", command}, env
	}
	return exe, nil, guardedEnv(env, command, workspace)
}

func landlockABI() int {
	r, _, errno := unix.Syscall(unix.SYS_LANDLOCK_CREATE_RULESET, 0, 0, uintptr(unix.LANDLOCK_CREATE_RULESET_VERSION))
	if errno != 0 {
		return 0
	}
	return int(r)
}

func landlockHandled(abi int) uint64 {
	handled := uint64(unix.LANDLOCK_ACCESS_FS_WRITE_FILE |
		unix.LANDLOCK_ACCESS_FS_REMOVE_DIR |
		unix.LANDLOCK_ACCESS_FS_REMOVE_FILE |
		unix.LANDLOCK_ACCESS_FS_MAKE_CHAR |
		unix.LANDLOCK_ACCESS_FS_MAKE_DIR |
		unix.LANDLOCK_ACCESS_FS_MAKE_REG |
		unix.LANDLOCK_ACCESS_FS_MAKE_SOCK |
		unix.LANDLOCK_ACCESS_FS_MAKE_FIFO |
		unix.LANDLOCK_ACCESS_FS_MAKE_BLOCK |
		unix.LANDLOCK_ACCESS_FS_MAKE_SYM)
	if abi >= 2 {
		handled |= unix.LANDLOCK_ACCESS_FS_REFER
	}
	if abi >= 3 {
		handled |= unix.LANDLOCK_ACCESS_FS_TRUNCATE
	}
	return handled
}

func landlockAttrSize(abi int) uintptr {
	switch {
	case abi >= 10:
		return 48
	case abi >= 6:
		return 24
	case abi >= 4:
		return 16
	default:
		return 8
	}
}

func landlockDenyWrites(protected []string) error {
	abi := landlockABI()
	if abi < 1 {
		return fmt.Errorf("landlock unavailable")
	}
	cleaned := make([]string, 0, len(protected))
	for _, p := range protected {
		cleaned = append(cleaned, cleanGuardPath(p))
	}
	handled := landlockHandled(abi)
	attr := unix.LandlockRulesetAttr{Handled_access_fs: handled}
	fd, _, errno := unix.Syscall(unix.SYS_LANDLOCK_CREATE_RULESET, uintptr(unsafe.Pointer(&attr)), landlockAttrSize(abi), 0)
	if errno != 0 {
		return errno
	}
	ruleset := int(fd)
	defer func() { _ = unix.Close(ruleset) }()

	if err := landlockAllowWritesExcept(ruleset, "/", cleaned, handled); err != nil {
		return err
	}
	if err := unix.Prctl(unix.PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0); err != nil {
		return err
	}
	_, _, errno = unix.Syscall(unix.SYS_LANDLOCK_RESTRICT_SELF, uintptr(ruleset), 0, 0)
	if errno != 0 {
		return errno
	}
	return nil
}

func landlockAllowWritesExcept(ruleset int, dir string, protected []string, handled uint64) error {
	dir = cleanGuardPath(dir)
	for _, p := range protected {
		if pathIsInside(p, dir) {
			return nil
		}
	}
	contains := false
	for _, p := range protected {
		if dir != p && pathIsInside(dir, p) {
			contains = true
			break
		}
	}
	if !contains {
		return landlockAllowPath(ruleset, dir, handled)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	for _, entry := range entries {
		child := filepath.Join(dir, entry.Name())
		info, err := os.Lstat(child)
		if err != nil {
			continue
		}
		if info.Mode()&os.ModeSymlink != 0 {
			resolved, err := filepath.EvalSymlinks(child)
			if err != nil {
				continue
			}
			if err := landlockAllowResolved(ruleset, resolved, protected, handled); err != nil {
				return err
			}
			continue
		}
		if info.IsDir() {
			if err := landlockAllowWritesExcept(ruleset, child, protected, handled); err != nil {
				return err
			}
			continue
		}
		if pathIsProtected(child, protected) {
			continue
		}
		if err := landlockAllowPath(ruleset, child, handled); err != nil {
			return err
		}
	}
	return nil
}

func landlockAllowResolved(ruleset int, resolved string, protected []string, handled uint64) error {
	resolved = cleanGuardPath(resolved)
	if pathIsProtected(resolved, protected) {
		return nil
	}
	info, err := os.Lstat(resolved)
	if err != nil {
		return nil
	}
	if info.IsDir() {
		return landlockAllowWritesExcept(ruleset, resolved, protected, handled)
	}
	return landlockAllowPath(ruleset, resolved, handled)
}

func landlockAllowPath(ruleset int, path string, handled uint64) error {
	fd, err := unix.Open(path, unix.O_PATH|unix.O_CLOEXEC, 0)
	if err != nil {
		return nil
	}
	defer func() { _ = unix.Close(fd) }()
	var st unix.Stat_t
	if err := unix.Fstat(fd, &st); err != nil {
		return nil
	}
	access := handled
	if st.Mode&unix.S_IFMT != unix.S_IFDIR {
		access &= unix.LANDLOCK_ACCESS_FS_WRITE_FILE | unix.LANDLOCK_ACCESS_FS_TRUNCATE
	}
	if access == 0 {
		return nil
	}
	attr := unix.LandlockPathBeneathAttr{Allowed_access: access, Parent_fd: int32(fd)}
	_, _, errno := unix.Syscall6(unix.SYS_LANDLOCK_ADD_RULE, uintptr(ruleset), uintptr(unix.LANDLOCK_RULE_PATH_BENEATH), uintptr(unsafe.Pointer(&attr)), 0, 0, 0)
	if errno != 0 {
		return fmt.Errorf("landlock add %s: %w", path, errno)
	}
	return nil
}

func cleanGuardPath(path string) string {
	path = filepath.Clean(path)
	if resolved, err := filepath.EvalSymlinks(path); err == nil {
		return resolved
	}
	return path
}

func pathIsInside(root, path string) bool {
	rel, err := filepath.Rel(root, path)
	if err != nil {
		return false
	}
	return rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)))
}

func pathIsProtected(path string, protected []string) bool {
	path = cleanGuardPath(path)
	for _, p := range protected {
		if pathIsInside(p, path) {
			return true
		}
	}
	return false
}

// WriteGuardEnforced reports whether this kernel can deny run_command writes to persona files.
func WriteGuardEnforced() bool {
	return landlockABI() >= 1
}
