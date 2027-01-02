//go:build darwin

package process

import (
	"os/exec"
	"path/filepath"
	"strconv"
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
	profile := `(version 1)(allow default)`
	var args []string
	for i, path := range protected {
		name := "P" + strconv.Itoa(i)
		// Resolve the parent so a file that does not exist yet matches too.
		resolved := filepath.Join(cleanGuardPath(filepath.Dir(path)), filepath.Base(path))
		args = append(args, "-D", name+"="+resolved)
		profile += `(deny file-write* (subpath (param "` + name + `")))`
	}
	return sandboxExec, append(args, "-p", profile, "/bin/sh", "-c", command), env
}
