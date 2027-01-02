//go:build unix

package cmd

import (
	"fmt"
	"os"
	"strconv"
	"syscall"
)

// reexec replaces this process with a fresh copy of itself. The PID and the
// parent stay the same, so a supervising desktop app keeps tracking it.
// parentPID, when positive, is the launcher the new process keeps watching.
func reexec(parentPID int) error {
	binary, err := os.Executable()
	if err != nil {
		return fmt.Errorf("restart: %w", err)
	}
	env := os.Environ()
	if parentPID > 0 {
		env = append(env, parentPIDEnv+"="+strconv.Itoa(parentPID))
	}
	return fmt.Errorf("restart: %w", syscall.Exec(binary, os.Args, env))
}
