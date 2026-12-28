//go:build !linux && !darwin

package process

import (
	"os"
	"os/exec"
)

func applyRunCommandWriteGuard() error { return nil }

func WriteGuardEnforced() bool { return false }

func wrapRunCommand(command, workspace string, env []string) (string, []string, []string) {
	_ = workspace
	return "/bin/sh", []string{"-c", command}, env
}

func fileLinkCount(os.FileInfo) (uint64, error) { return 1, nil }

func execShell(command string, env []string) error {
	cmd := exec.Command("sh", "-c", command)
	cmd.Env = env
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	return cmd.Run()
}
