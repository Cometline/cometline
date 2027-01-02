package gatewaysup

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"syscall"
	"time"
)

const (
	stopGrace   = 5 * time.Second
	maxLogBytes = 10 << 20
)

// ExecLauncher runs `<Binary> gateway run --persona <id>`.
type ExecLauncher struct {
	Binary   string
	ServeURL string
	LogPath  string
	Desktop  bool
}

func (l ExecLauncher) Start(personaID string) (Process, error) {
	log, err := openLog(l.LogPath)
	if err != nil {
		return nil, err
	}
	defer log.Close()
	args := []string{"gateway", "run", "--platform", "discord", "--persona", personaID, "--serve-url", l.ServeURL, "--watch-parent"}
	if l.Desktop {
		args = append(args, "--desktop")
	}
	cmd := exec.Command(l.Binary, args...)
	cmd.Stdout, cmd.Stderr = log, log
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start gateway: %w", err)
	}
	p := &execProcess{cmd: cmd, done: make(chan struct{})}
	go func() {
		_ = cmd.Wait()
		close(p.done)
	}()
	return p, nil
}

func openLog(path string) (*os.File, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, fmt.Errorf("gateway log dir: %w", err)
	}
	if info, err := os.Stat(path); err == nil && info.Size() >= maxLogBytes {
		_ = os.Rename(path, path+".1")
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return nil, fmt.Errorf("open gateway log: %w", err)
	}
	return f, nil
}

type execProcess struct {
	cmd  *exec.Cmd
	done chan struct{}
	once sync.Once
}

func (p *execProcess) Done() <-chan struct{}      { return p.done }
func (p *execProcess) Signal(sig os.Signal) error { return p.cmd.Process.Signal(sig) }
func (p *execProcess) Stop() {
	p.once.Do(func() {
		if err := p.cmd.Process.Signal(syscall.SIGTERM); err != nil {
			_ = p.cmd.Process.Kill()
		}
		select {
		case <-p.done:
		case <-time.After(stopGrace):
			_ = p.cmd.Process.Kill()
			<-p.done
		}
	})
}
