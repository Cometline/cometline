package gatewaysup

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/persona"
)

type fakeSource struct {
	mu   sync.Mutex
	want map[string]persona.Discord
	err  error
}

func (f *fakeSource) Gateways(context.Context) (map[string]persona.Discord, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.want, f.err
}

func (f *fakeSource) set(m map[string]persona.Discord) {
	f.mu.Lock()
	f.want = m
	f.mu.Unlock()
}

type fakeProc struct {
	done    chan struct{}
	once    sync.Once
	signals int
}

func (p *fakeProc) Done() <-chan struct{}  { return p.done }
func (p *fakeProc) Signal(os.Signal) error { p.signals++; return nil }
func (p *fakeProc) Stop()                  { p.once.Do(func() { close(p.done) }) }

type fakeLauncher struct {
	started []string
	procs   map[string]*fakeProc
	err     error
}

func (l *fakeLauncher) Start(id string) (Process, error) {
	if l.err != nil {
		return nil, l.err
	}
	p := &fakeProc{done: make(chan struct{})}
	l.started = append(l.started, id)
	l.procs[id] = p
	return p, nil
}

func TestSupervisor(t *testing.T) {
	ctx := t.Context()
	src := &fakeSource{}
	l := &fakeLauncher{procs: map[string]*fakeProc{}}
	s := New(src, l)
	s.getenv = func(string) string { return "" }
	a := persona.Discord{Enabled: true, BotToken: "a"}
	b := persona.Discord{Enabled: true, BotToken: "b"}

	src.set(map[string]persona.Discord{"orb": a, "kitty": a, "bare": {Enabled: true}})
	if err := s.Sync(ctx); err != nil {
		t.Fatal(err)
	}
	st := s.Status()
	if len(l.started) != 2 || len(st) != 3 || st[0].Running || st[0].Error == "" || !st[1].Running {
		t.Fatalf("started %v status %+v", l.started, st)
	}
	if err := s.Sync(ctx); err != nil || len(l.started) != 2 {
		t.Fatalf("unchanged sync restarted: %v %v", l.started, err)
	}

	oldOrb, kitty := l.procs["orb"], l.procs["kitty"]
	src.set(map[string]persona.Discord{"orb": b})
	if err := s.Sync(ctx); err != nil {
		t.Fatal(err)
	}
	<-oldOrb.done
	<-kitty.done
	if len(l.started) != 3 {
		t.Fatalf("started %v", l.started)
	}

	if err := s.Reload(ctx); err != nil || l.procs["orb"].signals != 1 {
		t.Fatalf("reload: %v", err)
	}
	l.procs["orb"].Stop()
	if st := s.Status(); st[0].Running || !strings.Contains(st[0].Error, "exited") {
		t.Fatalf("status %+v", st)
	}
	if err := s.Sync(ctx); err != nil || len(l.started) != 4 {
		t.Fatalf("exited gateway not restarted: %v", l.started)
	}
	if err := s.Restart(ctx); err != nil || len(l.started) != 5 {
		t.Fatalf("restart: %v", l.started)
	}

	src.err = errors.New("db down")
	if err := s.Sync(ctx); err == nil || !s.Status()[0].Running {
		t.Fatal("a read failure must keep gateways running")
	}
	src.err = nil
	l.err = errors.New("no binary")
	_ = s.Restart(ctx)
	if st := s.Status(); st[0].Error != "no binary" {
		t.Fatalf("status %+v", st)
	}
	l.err = nil
	_ = s.Sync(ctx)
	last := l.procs["orb"]
	s.Close()
	<-last.done
	if err := s.Sync(ctx); err != nil || len(s.Status()) != 0 {
		t.Fatal("sync after close started a gateway")
	}
}

func TestExecLauncher(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("needs sh")
	}
	dir := t.TempDir()
	bin := filepath.Join(dir, "fake")
	if err := os.WriteFile(bin, []byte("#!/bin/sh\necho \"$@\"\nexec sleep 30\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	logPath := filepath.Join(dir, "logs", "gw.log")
	p, err := ExecLauncher{Binary: bin, ServeURL: "http://x", LogPath: logPath}.Start("nova")
	if err != nil {
		t.Fatal(err)
	}
	defer p.Stop()
	deadline := time.Now().Add(5 * time.Second)
	for {
		raw, _ := os.ReadFile(logPath)
		if strings.Contains(string(raw), "gateway run --platform discord --persona nova --serve-url http://x --watch-parent") {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("log = %q", raw)
		}
		time.Sleep(10 * time.Millisecond)
	}
	p.Stop()
	<-p.Done()
}

type crashLauncher struct {
	mu     sync.Mutex
	starts []time.Time
}

func (l *crashLauncher) Start(string) (Process, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.starts = append(l.starts, time.Now())
	p := &fakeProc{done: make(chan struct{})}
	p.Stop()
	return p, nil
}

func (l *crashLauncher) count() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.starts)
}

func TestCrashedGatewayRestartsWithBoundedBackoff(t *testing.T) {
	src := &fakeSource{want: map[string]persona.Discord{"orb": {Enabled: true, BotToken: "a"}}}
	l := &crashLauncher{}
	s := New(src, l)
	defer s.Close()
	s.backoff = backoff{base: 5 * time.Millisecond, max: 10 * time.Millisecond, attempts: 3, stable: time.Hour}
	if err := s.Sync(t.Context()); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(5 * time.Second)
	for l.count() < 4 {
		if time.Now().After(deadline) {
			t.Fatalf("starts = %d", l.count())
		}
		time.Sleep(5 * time.Millisecond)
	}
	time.Sleep(60 * time.Millisecond)
	if l.count() != 4 {
		t.Fatalf("starts = %d, want the limit to hold", l.count())
	}
	if st := s.Status(); st[0].Running || !strings.Contains(st[0].Error, "cometline-gateway.log") {
		t.Fatalf("status %+v", st)
	}
	if got := defaultBackoff.delay(20); got != time.Minute {
		t.Fatalf("delay = %s", got)
	}
}

func TestCloseCancelsPendingRestart(t *testing.T) {
	src := &fakeSource{want: map[string]persona.Discord{"orb": {Enabled: true, BotToken: "a"}}}
	l := &crashLauncher{}
	s := New(src, l)
	s.backoff = backoff{base: 50 * time.Millisecond, max: time.Second, attempts: 3, stable: time.Hour}
	_ = s.Sync(t.Context())
	s.Close()
	time.Sleep(100 * time.Millisecond)
	if l.count() != 1 {
		t.Fatalf("starts = %d", l.count())
	}
}
