package processctl

import (
	"encoding/json"
	"os"
	"os/exec"
	"slices"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

func TestRelaunchArgs(t *testing.T) {
	for _, c := range []struct {
		mode     string
		in, want []string
	}{
		{ModeServe, []string{"serve", "--port", "7701"}, []string{"serve", "--port=7701"}},
		{ModeGatewayDiscord, []string{"--log-level=info", "gateway", "run", "--platform", "discord", "--serve-url", "http://127.0.0.1:7700"}, []string{"gateway", "run", "--log-level=info", "--platform=discord", "--serve-url=http://127.0.0.1:7700"}},
		{ModeGatewayDiscord, []string{"-c", "id"}, nil},
		{ModeGatewayDiscord, []string{"chat", "hi"}, nil},
		{ModeGatewayDiscord, []string{"gateway", "run", "--serve-url=http://example.com:80"}, nil},
		{ModeGatewayDiscord, []string{"gateway", "run", "--serve-url=http://127.0.0.1:80@example.com:80"}, nil},
		{ModeGatewayDiscord, []string{"gateway", "run", "--persona=orb"}, nil},
		{ModeServe, []string{"serve", "--port"}, nil},
		{ModeServe, []string{"serve", "--port=0"}, nil},
		{ModeServe, []string{"serve", "--client-token-fd", "3"}, nil},
		{PersonaGatewayMode("orb"), []string{"gateway", "run"}, nil},
	} {
		got, err := relaunchArgs(c.mode, c.in)
		if (err == nil) != (c.want != nil) || !slices.Equal(got, c.want) {
			t.Errorf("%s %v = %v, %v", c.mode, c.in, got, err)
		}
	}
}

func TestRestartRefusesForgedMetadata(t *testing.T) {
	withTempDataDir(t)
	path, err := paths.ProcessMetaPath(ModeGatewayDiscord)
	if err != nil {
		t.Fatal(err)
	}
	victim := exec.Command("sleep", "30")
	if err := victim.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = victim.Process.Kill(); _ = victim.Wait() }()
	for _, meta := range []Metadata{
		{PID: 0, CmdArgs: []string{"x", "gateway", "run"}},
		{PID: os.Getpid(), CmdArgs: []string{"x", "gateway", "run"}},
		{PID: victim.Process.Pid, CmdArgs: []string{"sleep", "30"}},
		{PID: victim.Process.Pid, CmdArgs: []string{"x", "gateway", "run"}},
	} {
		raw, _ := json.Marshal(meta)
		if err := os.WriteFile(path, raw, 0o600); err != nil {
			t.Fatal(err)
		}
		if err := Restart(ModeGatewayDiscord, time.Second); err == nil {
			t.Errorf("restarted %+v", meta)
		}
	}
	if !processAlive(victim.Process.Pid) {
		t.Error("unrelated process was stopped")
	}
}
