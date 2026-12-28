package process

import (
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

const (
	runCommandGuardEnv     = "COMETMIND_RUNCMD_GUARD"
	runCommandCommandEnv   = "COMETMIND_RUNCMD_COMMAND"
	runCommandWorkspaceEnv = "COMETMIND_RUNCMD_WORKSPACE"
)

func init() {
	enterRunCommandGuard()
}

// enterRunCommandGuard is the re-exec entry for a guarded run_command child.
// The parent starts this same binary with guard env set; the child applies
// the OS write restriction, then execs the shell command.
func enterRunCommandGuard() {
	if os.Getenv(runCommandGuardEnv) != "1" {
		return
	}
	command := os.Getenv(runCommandCommandEnv)
	workspace := os.Getenv(runCommandWorkspaceEnv)
	if strings.TrimSpace(command) == "" {
		fmt.Fprintln(os.Stderr, "run_command guard: missing command")
		os.Exit(127)
	}
	if workspace != "" {
		_ = os.Chdir(workspace)
	}
	if err := applyRunCommandWriteGuard(); err != nil {
		// Snapshot restore in the parent still undoes persona writes.
		_ = err
	}
	env := stripGuardEnv(os.Environ())
	if err := execShell(command, env); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(127)
	}
}

func stripGuardEnv(env []string) []string {
	out := make([]string, 0, len(env))
	for _, kv := range env {
		if strings.HasPrefix(kv, runCommandGuardEnv+"=") ||
			strings.HasPrefix(kv, runCommandCommandEnv+"=") ||
			strings.HasPrefix(kv, runCommandWorkspaceEnv+"=") {
			continue
		}
		out = append(out, kv)
	}
	return out
}

func guardedEnv(base []string, command, workspace string) []string {
	env := stripGuardEnv(base)
	return append(env,
		runCommandGuardEnv+"=1",
		runCommandCommandEnv+"="+command,
		runCommandWorkspaceEnv+"="+workspace,
	)
}

// ProtectedPersonaPaths returns the persona tree and desktop settings file
// that run_command children must not rewrite.
func ProtectedPersonaPaths() ([]string, error) {
	dataDir, err := paths.DataDir()
	if err != nil {
		return nil, err
	}
	return []string{
		filepath.Join(dataDir, "personas"),
		filepath.Join(dataDir, "cometline-desktop.json"),
	}, nil
}

type personaSnapshot struct {
	personasDir    string
	personasExist  bool
	personasBackup string
	desktopPath    string
	desktopExist   bool
	desktopData    []byte
	desktopMode    fs.FileMode
}

func snapshotPersonaFiles() (*personaSnapshot, error) {
	protected, err := ProtectedPersonaPaths()
	if err != nil {
		return nil, err
	}
	snap := &personaSnapshot{
		personasDir: protected[0],
		desktopPath: protected[1],
	}
	info, err := os.Lstat(snap.personasDir)
	if err == nil && info.IsDir() {
		backup, err := os.MkdirTemp("", "cometmind-persona-snap-")
		if err != nil {
			return nil, err
		}
		if err := copyTree(snap.personasDir, backup); err != nil {
			_ = os.RemoveAll(backup)
			return nil, err
		}
		snap.personasExist = true
		snap.personasBackup = backup
	} else if err != nil && !os.IsNotExist(err) {
		return nil, err
	}

	raw, err := os.ReadFile(snap.desktopPath)
	if err == nil {
		snap.desktopExist = true
		snap.desktopData = raw
		if st, statErr := os.Stat(snap.desktopPath); statErr == nil {
			snap.desktopMode = st.Mode()
		} else {
			snap.desktopMode = 0o600
		}
	} else if !os.IsNotExist(err) {
		snap.cleanup()
		return nil, err
	}
	return snap, nil
}

func (s *personaSnapshot) restore() error {
	if s == nil {
		return nil
	}
	defer s.cleanup()
	if s.personasExist {
		if err := os.RemoveAll(s.personasDir); err != nil {
			return err
		}
		if err := copyTree(s.personasBackup, s.personasDir); err != nil {
			return err
		}
	} else if err := os.RemoveAll(s.personasDir); err != nil && !os.IsNotExist(err) {
		return err
	}

	if s.desktopExist {
		if err := writeFileDetached(s.desktopPath, s.desktopData, s.desktopMode); err != nil {
			return err
		}
		return nil
	}
	if err := os.Remove(s.desktopPath); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

func (s *personaSnapshot) cleanup() {
	if s != nil && s.personasBackup != "" {
		_ = os.RemoveAll(s.personasBackup)
		s.personasBackup = ""
	}
}

func writeFileDetached(path string, data []byte, mode fs.FileMode) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	tmp := path + ".restore"
	if err := os.WriteFile(tmp, data, mode.Perm()); err != nil {
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

func copyTree(src, dst string) error {
	return filepath.WalkDir(src, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		target := dst
		if rel != "." {
			target = filepath.Join(dst, rel)
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		switch {
		case d.Type()&os.ModeSymlink != 0:
			link, err := os.Readlink(path)
			if err != nil {
				return err
			}
			return os.Symlink(link, target)
		case d.IsDir():
			return os.MkdirAll(target, info.Mode().Perm())
		default:
			return copyFile(path, target, info.Mode().Perm())
		}
	})
}

func copyFile(src, dst string, mode fs.FileMode) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	if err := os.MkdirAll(filepath.Dir(dst), 0o700); err != nil {
		return err
	}
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
	if err != nil {
		return err
	}
	_, copyErr := io.Copy(out, in)
	closeErr := out.Close()
	if copyErr != nil {
		return copyErr
	}
	return closeErr
}
