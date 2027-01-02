//go:build unix

package paths

import "syscall"

const noFollow = syscall.O_NOFOLLOW | syscall.O_NONBLOCK
