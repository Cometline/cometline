package processctl

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

func TestRecordedWorkspace(t *testing.T) {
	dir, _ := filepath.Abs("proj")
	for _, in := range [][]string{{"cm", "serve", "-w", "proj"}, {"cm", "serve", "--workspace=proj"}} {
		rec := recordedArgs(in)
		if !strings.HasSuffix(rec[len(rec)-1], dir) {
			t.Errorf("recorded %v", rec)
		}
		if !runsArgs(strings.Join(in, " "), rec[1:]) || runsArgs("sleep 30", rec[1:]) || runsArgs("cm chat x y", rec[1:]) {
			t.Errorf("misjudged %v", in)
		}
	}
}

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
		{ModeServe, []string{"serve", "-w", "proj", "--log-level", "warning"}, []string{"serve", "--workspace=proj", "--log-level=warning"}},
		{ModeServe, []string{"serve", "--workspace=proj"}, []string{"serve", "--workspace=proj"}},
		{ModeServe, []string{"serve", "--workspace="}, nil},
		{ModeServe, []string{"serve", "--log-level=loud"}, nil},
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
