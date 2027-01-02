//go:build !unix

package cmd

import "errors"

// reexec exits so the supervising process starts a new one.
func reexec() error { return errors.New("restart required") }
