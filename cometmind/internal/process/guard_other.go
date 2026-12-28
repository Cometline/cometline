//go:build !linux && !darwin

package process

func applyRunCommandWriteGuard() error {
	return nil
}

// WriteGuardEnforced reports whether this platform can deny run_command writes to persona files.
func WriteGuardEnforced() bool {
	return false
}

func wrapRunCommand(command, workspace string, env []string) (string, []string, []string) {
	_ = workspace
	return "/bin/sh", []string{"-c", command}, env
}
