package processctl

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/logging"
)

// Restart stops the running process for mode and relaunches the current
// binary with its recorded flags. The metadata file is writable by agent
// commands, so nothing in it is trusted: the recorded binary is ignored, the
// flags must be known ones, and the process must really run them.
func Restart(mode string, timeout time.Duration) error {
	state, err := ReadState(mode)
	if err != nil {
		return err
	}
	if !state.Running {
		return fmt.Errorf("%s is not running", mode)
	}
	pid := state.Metadata.PID
	if pid <= 1 || pid == os.Getpid() {
		return fmt.Errorf("refusing to restart %s with pid %d", mode, pid)
	}
	if len(state.Metadata.CmdArgs) == 0 {
		return fmt.Errorf("no cmd_args recorded for mode %q; cannot relaunch", mode)
	}
	recorded := state.Metadata.CmdArgs[1:]
	args, err := relaunchArgs(mode, recorded)
	if err != nil {
		return fmt.Errorf("cannot relaunch %s: %w", mode, err)
	}
	out, err := exec.Command("ps", "-ww", "-p", strconv.Itoa(pid), "-o", "args=").Output()
	if err != nil || !runsArgs(strings.TrimSpace(string(out)), recorded) {
		return fmt.Errorf("pid %d is not the recorded %s process", pid, mode)
	}
	binary, err := os.Executable()
	if err != nil {
		return fmt.Errorf("locate cometmind binary: %w", err)
	}

	proc, err := os.FindProcess(pid)
	if err != nil {
		return fmt.Errorf("find process: %w", err)
	}
	if err := proc.Signal(syscall.SIGTERM); err != nil && !errors.Is(err, os.ErrProcessDone) {
		return fmt.Errorf("signal process: %w", err)
	}
	deadline := time.Now().Add(timeout)
	for processAlive(pid) && time.Now().Before(deadline) {
		time.Sleep(100 * time.Millisecond)
	}
	if processAlive(pid) {
		_ = proc.Signal(syscall.SIGKILL)
		time.Sleep(300 * time.Millisecond)
	}

	cmd := exec.Command(binary, args...) //nolint:gosec // this binary with validated flags
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	cmd.Stdin = os.Stdin
	if err := cmd.Start(); err != nil {
		return err
	}
	go func() { _ = cmd.Wait() }()
	return nil
}

func validPort(v string) bool {
	n, err := strconv.Atoi(v)
	return err == nil && n > 0 && n < 65536
}

func validServeURL(v string) bool {
	u, err := url.Parse(v)
	return err == nil && u.Scheme == "http" && u.User == nil && (u.Path == "" || u.Path == "/") &&
		u.RawQuery == "" && u.Fragment == "" && validPort(u.Port()) &&
		slices.Contains([]string{"127.0.0.1", "localhost", "::1"}, u.Hostname())
}

// relaunchArgs checks recorded arguments and returns them in canonical form.
func relaunchArgs(mode string, args []string) ([]string, error) {
	flags := map[string]func(string) bool{
		"log-level": func(v string) bool { _, err := logging.ParseLevel(v); return err == nil },
		"workspace": func(v string) bool { return v != "" },
	}
	var command []string
	switch mode {
	case ModeServe:
		command = []string{"serve"}
		flags["port"] = validPort
	case ModeGatewayDiscord:
		command = []string{"gateway", "run"}
		flags["platform"] = func(v string) bool { return v == "discord" }
		flags["serve-url"] = validServeURL
	default:
		return nil, errors.New("serve supervises this process")
	}
	var words, checked []string
	for i := 0; i < len(args); i++ {
		arg := args[i]
		if !strings.HasPrefix(arg, "-") {
			words = append(words, arg)
			continue
		}
		name, value, inline := strings.Cut(strings.TrimPrefix(arg, "--"), "=")
		if arg == "-w" {
			name = "workspace"
		} else if !strings.HasPrefix(arg, "--") {
			return nil, fmt.Errorf("unexpected argument %q", arg)
		}
		if name == "watch-parent" || strings.HasPrefix(name, "client-token-") {
			return nil, errors.New("it belongs to its launcher; restart it from there")
		}
		valid, ok := flags[name]
		if !ok {
			return nil, fmt.Errorf("unexpected flag %q", arg)
		}
		if !inline {
			if i++; i == len(args) {
				return nil, fmt.Errorf("flag %q has no value", arg)
			}
			value = args[i]
		}
		if !valid(value) {
			return nil, fmt.Errorf("invalid value for --%s", name)
		}
		checked = append(checked, "--"+name+"="+value)
	}
	if !slices.Equal(words, command) {
		return nil, fmt.Errorf("recorded command is not %q", strings.Join(command, " "))
	}
	return append(command, checked...), nil
}

// recordedArgs returns args with a relative workspace made absolute, so a
// later restart from another directory finds the same one.
func recordedArgs(args []string) []string {
	out := slices.Clone(args)
	abs := func(v string) string {
		if a, err := filepath.Abs(v); v != "" && err == nil {
			return a
		}
		return v
	}
	for i := 1; i < len(out); i++ {
		switch {
		case (out[i] == "-w" || out[i] == "--workspace") && i+1 < len(out):
			i++
			out[i] = abs(out[i])
		case strings.HasPrefix(out[i], "--workspace="):
			out[i] = "--workspace=" + abs(strings.TrimPrefix(out[i], "--workspace="))
		}
	}
	return out
}

// runsArgs reports whether a process command line carries the recorded
// arguments. A workspace may have been relative when the process started.
func runsArgs(cmdline string, recorded []string) bool {
	if strings.HasSuffix(cmdline, " "+strings.Join(recorded, " ")) {
		return true
	}
	fields := strings.Fields(cmdline)
	if len(fields) <= len(recorded) {
		return false
	}
	live := fields[len(fields)-len(recorded):]
	for i, want := range recorded {
		got := live[i]
		if got == want {
			continue
		}
		if i > 0 && (recorded[i-1] == "-w" || recorded[i-1] == "--workspace") && !filepath.IsAbs(got) {
			continue
		}
		if v, ok := strings.CutPrefix(got, "--workspace="); ok && strings.HasPrefix(want, "--workspace=") && !filepath.IsAbs(v) {
			continue
		}
		return false
	}
	return true
}
