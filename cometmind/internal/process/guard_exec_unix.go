//go:build unix

package process

import "syscall"

func execShell(command string, env []string) error {
	return syscall.Exec("/bin/sh", []string{"sh", "-c", command}, env)
}
