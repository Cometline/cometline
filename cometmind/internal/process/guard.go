package process

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/paths"
	"go.uber.org/zap"
)

const (
	runCommandGuardEnv     = "COMETMIND_RUNCMD_GUARD"
	runCommandCommandEnv   = "COMETMIND_RUNCMD_COMMAND"
	runCommandWorkspaceEnv = "COMETMIND_RUNCMD_WORKSPACE"
)

func init() { enterRunCommandGuard() }

func enterRunCommandGuard() {
	if os.Getenv(runCommandGuardEnv) != "1" {
		return
	}
	command := os.Getenv(runCommandCommandEnv)
	if strings.TrimSpace(command) == "" {
		fmt.Fprintln(os.Stderr, "run_command guard: missing command")
		os.Exit(127)
	}
	if workspace := os.Getenv(runCommandWorkspaceEnv); workspace != "" {
		_ = os.Chdir(workspace)
	}
	if err := applyRunCommandWriteGuard(); err != nil {
		fmt.Fprintf(os.Stderr, "run_command write guard unavailable: %v\n", err)
	}
	if err := execShell(command, stripGuardEnv(os.Environ())); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(127)
	}
}

func stripGuardEnv(env []string) []string {
	out := make([]string, 0, len(env))
	for _, kv := range env {
		if strings.HasPrefix(kv, runCommandGuardEnv+"=") || strings.HasPrefix(kv, runCommandCommandEnv+"=") || strings.HasPrefix(kv, runCommandWorkspaceEnv+"=") {
			continue
		}
		out = append(out, kv)
	}
	return out
}

func guardedEnv(base []string, command, workspace string) []string {
	return append(stripGuardEnv(base), runCommandGuardEnv+"=1", runCommandCommandEnv+"="+command, runCommandWorkspaceEnv+"="+workspace)
}

// GuardedShell starts a shell command whose children cannot write persona
// storage or read the private directory when the OS guard is available.
func GuardedShell(ctx context.Context, workspace, command string, env []string) (*exec.Cmd, error) {
	if err := prepareRunCommandGuard(); err != nil {
		return nil, err
	}
	name, args, childEnv := wrapRunCommand(command, workspace, env)
	cmd := CommandContext(ctx, name, args...)
	cmd.Dir = workspace
	cmd.Env = childEnv
	return cmd, nil
}

// ProtectedPersonaPaths returns the files that hold persona state, which
// run_command children must not rewrite.
func ProtectedPersonaPaths() ([]string, error) {
	return paths.ProtectedPersonaPaths()
}

func prepareRunCommandGuard() error {
	for _, create := range []func() (string, error){paths.ToolOutputDir, paths.AgentTmpDir, paths.WikiDir} {
		if _, err := create(); err != nil {
			return err
		}
	}
	if err := detachHardlinkedProtectedFiles(); err != nil {
		return err
	}
	if err := checkPrivateLinks(); err != nil {
		return err
	}
	if !WriteGuardEnforced() {
		logging.L().Warn("run_command write guard unavailable", zap.String("goos", runtime.GOOS))
	}
	return nil
}

func checkPrivateLinks() error {
	dir, err := paths.PrivateDir()
	if err != nil {
		return err
	}
	entries, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("read private dir: %w", err)
	}
	for _, e := range entries {
		info, err := e.Info()
		if err != nil {
			continue
		}
		if n, err := fileLinkCount(info); err == nil && n > 1 {
			return fmt.Errorf("%s has more than one hard link; remove the extra link before running commands", e.Name())
		}
	}
	return nil
}

func detachHardlinkedProtectedFiles() error {
	protected, err := ProtectedPersonaPaths()
	if err != nil {
		return err
	}
	if err := detachIfHardlinked(protected[1]); err != nil {
		return err
	}
	// Replacing an open database file would split it from its connections.
	for _, path := range protected[2:] {
		info, err := os.Lstat(path)
		if err != nil {
			continue
		}
		if n, err := fileLinkCount(info); err == nil && n > 1 {
			return fmt.Errorf("%s has more than one hard link; remove the extra link before running commands", filepath.Base(path))
		}
	}
	root := cleanGuardPath(protected[0])
	if _, err := os.Stat(root); err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	return filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || d.Type()&os.ModeSymlink != 0 {
			return err
		}
		return detachIfHardlinked(path)
	})
}

func detachIfHardlinked(path string) error {
	info, err := os.Lstat(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	if !info.Mode().IsRegular() {
		return nil
	}
	nlink, err := fileLinkCount(info)
	if err != nil || nlink < 2 {
		return err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	tmp := path + ".detach"
	if err := os.WriteFile(tmp, data, info.Mode().Perm()); err != nil {
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

func cleanGuardPath(path string) string {
	path = filepath.Clean(path)
	if resolved, err := filepath.EvalSymlinks(path); err == nil {
		return resolved
	}
	if runtime.GOOS == "darwin" && (path == "/tmp" || strings.HasPrefix(path, "/tmp/") || path == "/var" || strings.HasPrefix(path, "/var/")) {
		return "/private" + path
	}
	return path
}

// GuardedCommand starts a helper program, such as git or ripgrep, that may
// read files or run code an agent chose. While a private directory exists
// on macOS, the helper runs under the same guard as GuardedShell. Landlock
// is skipped because it would stop git from writing in a repository that
// contains the data directory.
func GuardedCommand(ctx context.Context, dir string, env []string, name string, args ...string) (*exec.Cmd, error) {
	if runtime.GOOS != "darwin" || !paths.HasPrivateDir() || !WriteGuardEnforced() {
		cmd := CommandContext(ctx, name, args...)
		cmd.Dir, cmd.Env = dir, env
		return cmd, nil
	}
	if _, err := exec.LookPath(name); err != nil {
		return nil, err
	}
	quoted := []string{"exec"}
	for _, a := range append([]string{name}, args...) {
		quoted = append(quoted, "'"+strings.ReplaceAll(a, "'", `'\''`)+"'")
	}
	return GuardedShell(ctx, dir, strings.Join(quoted, " "), env)
}
