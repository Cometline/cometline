//go:build unix

package cmd

import (
	"fmt"
	"os"
	"strconv"
	"syscall"

	"golang.org/x/sys/unix"
)

// reexec replaces this process with a fresh copy of itself. The PID and the
// parent stay the same, so a supervising desktop app keeps tracking it.
// parentPID, when positive, is the launcher the new process keeps watching.
// A non-empty token travels through an inherited pipe.
func reexec(parentPID int, token string) error {
	binary, err := os.Executable()
	if err != nil {
		return fmt.Errorf("restart: %w", err)
	}
	env := os.Environ()
	if parentPID > 0 {
		env = append(env, parentPIDEnv+"="+strconv.Itoa(parentPID))
	}
	args := os.Args
	if token != "" {
		if err := carryToken(token); err != nil {
			return fmt.Errorf("restart: carry client token: %w", err)
		}
		args = withCarriedToken(args)
	}
	return fmt.Errorf("restart: %w", syscall.Exec(binary, args, env))
}

// carryToken leaves a pipe holding token open on carriedTokenFD across exec.
// Call it only after every child process has stopped.
func carryToken(token string) error {
	var fds [2]int
	if err := unix.Pipe(fds[:]); err != nil {
		return err
	}
	_, err := unix.Write(fds[1], []byte(token+"\n"))
	_ = unix.Close(fds[1])
	if err != nil || fds[0] == carriedTokenFD {
		return err
	}
	_ = unix.Close(carriedTokenFD)
	fd, err := unix.FcntlInt(uintptr(fds[0]), unix.F_DUPFD, carriedTokenFD)
	if err != nil {
		return err
	}
	if fd != carriedTokenFD {
		return fmt.Errorf("descriptor %d is taken", carriedTokenFD)
	}
	return unix.Close(fds[0])
}
