//go:build darwin

package process

import (
	"os/exec"
	"path/filepath"
	"strconv"

	"github.com/Cometline/cometline/cometmind/internal/paths"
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
	private, err := paths.PrivateDir()
	if err != nil {
		return "/bin/sh", []string{"-c", command}, env
	}
	parent := cleanGuardPath(filepath.Dir(private))
	args = append(args, "-D", "PRIVATE="+filepath.Join(parent, filepath.Base(private)))
	profile += `(deny file-read* file-write* (subpath (param "PRIVATE")))`
	// Renaming an ancestor would move the directory out from under the rule.
	for i := 0; parent != filepath.Dir(parent); i++ {
		name := "A" + strconv.Itoa(i)
		args = append(args, "-D", name+"="+parent)
		profile += `(deny file-write-unlink (literal (param "` + name + `")))`
		parent = filepath.Dir(parent)
	}
	for i, file := range paths.CredentialFiles() {
		name := "C" + strconv.Itoa(i)
		resolved := filepath.Join(cleanGuardPath(filepath.Dir(file)), filepath.Base(file))
		if real, err := filepath.EvalSymlinks(file); err == nil {
			resolved = real
		}
		args = append(args, "-D", name+"="+resolved)
		profile += `(deny file-read* file-write* (literal (param "` + name + `")))`
		// Renaming the directory would move the file out from under the rule.
		args = append(args, "-D", name+"D="+filepath.Dir(resolved))
		profile += `(deny file-write-unlink (literal (param "` + name + `D")))`
	}
	return sandboxExec, append(args, "-p", profile, "/bin/sh", "-c", command), env
}
