//go:build !unix

package process

import (
	"os"
	"os/exec"
)

func execShell(command string, env []string) error {
	cmd := exec.Command("sh", "-c", command)
	cmd.Env = env
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	return cmd.Run()
}
