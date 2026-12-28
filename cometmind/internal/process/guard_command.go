package process

import (
	"context"
	"os/exec"
)

// GuardedShell starts a shell command whose children cannot keep writes to
// persona SOUL files or cometline-desktop.json. The returned restore function
// reverts those paths to the pre-command snapshot.
func GuardedShell(ctx context.Context, workspace, command string, env []string) (*exec.Cmd, func() error, error) {
	snap, err := snapshotPersonaFiles()
	if err != nil {
		return nil, nil, err
	}
	name, args, childEnv := wrapRunCommand(command, workspace, env)
	cmd := CommandContext(ctx, name, args...)
	cmd.Dir = workspace
	cmd.Env = childEnv
	restore := func() error {
		return snap.restore()
	}
	return cmd, restore, nil
}
