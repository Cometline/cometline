//go:build unix

package process

import (
	"fmt"
	"os"
	"syscall"
)

func fileLinkCount(info os.FileInfo) (uint64, error) {
	st, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return 0, fmt.Errorf("stat %s: missing link count", info.Name())
	}
	return uint64(st.Nlink), nil
}
