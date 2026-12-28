//go:build darwin

package process

import (
	"os/exec"
	"path/filepath"
	"strings"
)

func applyRunCommandWriteGuard() error {
	// Darwin applies the write deny by wrapping the child with sandbox-exec.
	return nil
}

// WriteGuardEnforced reports whether sandbox-exec can deny run_command writes to persona files.
func WriteGuardEnforced() bool {
	_, err := exec.LookPath("sandbox-exec")
	return err == nil
}

func wrapRunCommand(command, workspace string, env []string) (string, []string, []string) {
	_ = workspace
	protected, err := ProtectedPersonaPaths()
	if err != nil {
		return "/bin/sh", []string{"-c", command}, env
	}
	sandboxExec, err := exec.LookPath("sandbox-exec")
	if err != nil {
		return "/bin/sh", []string{"-c", command}, env
	}
	personas := cleanDarwinPath(protected[0])
	desktop := cleanDarwinPath(protected[1])
	profile := `(version 1)(allow default)` +
		`(deny file-write* (subpath (param "PERSONAS")))` +
		`(deny file-write* (literal (param "DESKTOP")))`
	return sandboxExec, []string{
		"-D", "PERSONAS=" + personas,
		"-D", "DESKTOP=" + desktop,
		"-p", profile,
		"/bin/sh", "-c", command,
	}, env
}

func cleanDarwinPath(path string) string {
	path = filepath.Clean(path)
	if resolved, err := filepath.EvalSymlinks(path); err == nil {
		return resolved
	}
	if strings.HasPrefix(path, "/tmp/") || path == "/tmp" {
		return "/private" + path
	}
	if strings.HasPrefix(path, "/var/") || path == "/var" {
		return "/private" + path
	}
	return path
}
