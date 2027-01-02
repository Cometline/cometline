//go:build !unix

package cmd

import "errors"

// reexec exits so the supervising process starts a new one.
func reexec(int, string) error { return errors.New("restart required") }
