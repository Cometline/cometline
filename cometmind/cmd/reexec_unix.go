//go:build unix

package cmd

import (
	"fmt"
	"os"
	"syscall"
)

// reexec replaces this process with a fresh copy of itself. The PID and the
// parent stay the same, so a supervising desktop app keeps tracking it.
func reexec() error {
	binary, err := os.Executable()
	if err != nil {
		return fmt.Errorf("restart: %w", err)
	}
	return fmt.Errorf("restart: %w", syscall.Exec(binary, os.Args, os.Environ()))
}
