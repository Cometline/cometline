package cmd

import (
	"context"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func TestParentPIDSurvivesReexec(t *testing.T) {
	t.Setenv(parentPIDEnv, "")
	if got := originalParentPID(); got != os.Getppid() {
		t.Fatalf("pid = %d", got)
	}
	gone := os.Getppid() + 1
	t.Setenv(parentPIDEnv, strconv.Itoa(gone))
	got := originalParentPID()
	if got != gone || os.Getenv(parentPIDEnv) != "" {
		t.Fatalf("pid = %d, env = %q", got, os.Getenv(parentPIDEnv))
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	watchParentPID(ctx, got, cancel)
	if ctx.Err() == nil {
		t.Fatal("a lost parent did not stop serve")
	}
}

func TestServeClaimsPortBeforeTouchingData(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("HOME", dir)
	t.Setenv("COMETMIND_DATA_DIR", dir)
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	prev := servePort
	servePort = l.Addr().(*net.TCPAddr).Port
	defer func() { servePort = prev }()
	if _, err := serveOnce(t.Context(), nil); err == nil || ExitCode(err) != exitPortInUse {
		t.Fatalf("serve on a taken port = %v", err)
	}
	if entries, _ := filepath.Glob(filepath.Join(dir, "*")); len(entries) != 0 {
		t.Fatalf("serve wrote %v", entries)
	}
}

func TestWithCarriedToken(t *testing.T) {
	for _, in := range [][]string{
		{"cm", "serve", "--client-token-fd", "5", "--watch-parent"},
		{"cm", "serve", "--client-token-fd=5", "--watch-parent"},
		{"cm", "serve", "--client-token-stdin", "--watch-parent"},
	} {
		if got := strings.Join(withCarriedToken(in), " "); got != "cm serve --watch-parent --client-token-fd=3" {
			t.Errorf("%v -> %s", in, got)
		}
	}
}
