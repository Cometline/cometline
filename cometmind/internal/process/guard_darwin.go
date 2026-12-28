//go:build darwin

package process

import (
	"os/exec"
)

func applyRunCommandWriteGuard() error {
	// Darwin applies the write deny by wrapping the child with sandbox-exec.
	return nil
}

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
	personas := cleanGuardPath(protected[0])
	desktop := cleanGuardPath(protected[1])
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
