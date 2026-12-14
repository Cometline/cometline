package cstack

import (
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
)

const rootAlias = "~/.cometmind/cstack"

// Dirs are the workflow folders the router reads.
var Dirs = []string{"playbooks", "principles", "skills", "agents"}

// Root returns the workflow directory, created if missing. It recovers an
// interrupted swap and installs the bundled pack when nothing newer is
// installed. A file the user changed is never overwritten.
//
// Only a root that cannot be used at all is an error: HOME cannot be resolved,
// the directory cannot be created or is not a directory, or an interrupted
// swap left the old directory that cannot be put back. Any other failure
// is logged and reported as last_install_error, and the existing files stay
// in use, so one bad file in the directory cannot stop the app.
func Root() (string, error) {
	root, err := expand(rootAlias)
	if err != nil {
		return "", err
	}
	stateMu.Lock()
	defer stateMu.Unlock()
	// Recovery runs before MkdirAll: after a crash between the two swap
	// renames root is missing, and an empty root would make recovery drop
	// the old one.
	recoverErr := recoverSwap(root)
	if _, err := os.Stat(root); errors.Is(err, fs.ErrNotExist) && recoverErr != nil {
		// The old dir could not be put back, so creating an empty root would
		// hide it and the next start would delete it.
		return "", recoverErr
	}
	if err := os.MkdirAll(root, 0o700); err != nil {
		return "", err
	}
	if info, err := os.Stat(root); err != nil {
		return "", err
	} else if !info.IsDir() {
		return "", &os.PathError{Op: "open", Path: root, Err: errNotDir}
	}
	prepare(root, recoverErr)
	return root, nil
}

var errNotDir = errors.New("not a directory")

// prepare logs and records problems but never fails. The caller holds stateMu.
func prepare(root string, problem error) {
	for _, dir := range Dirs {
		if err := os.MkdirAll(filepath.Join(root, dir), 0o700); err != nil && problem == nil {
			problem = err
		}
	}
	installErr := installBundled(root)
	if installErr != nil {
		problem = installErr
	}
	state := readState(root)
	if problem != nil && problem.Error() != state.LastInstallError && problem.Error() != state.LastFetchError {
		slog.Warn("cstack: using the existing workflow files", "root", root, "error", problem)
	}
	msg := ""
	if installErr != nil {
		msg = installErr.Error()
	} else if problem != nil {
		msg = problem.Error()
	}
	if state.LastInstallError != msg {
		state.LastInstallError = msg
		if err := writeState(root, state); err != nil {
			slog.Warn("cstack: could not record the install error", "error", err)
		}
	}
}

// List returns the names in one workflow folder, without reading bodies. A
// markdown file is listed by its basename, and a folder by its name when it
// holds a SKILL.md. A folder it cannot read lists nothing.
func List(dir string) ([]string, error) {
	root, err := Root()
	if err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(filepath.Join(root, dir))
	if err != nil {
		slog.Warn("cstack: could not list workflow folder", "dir", dir, "error", err)
		return nil, nil
	}
	var names []string
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() {
			if _, err := os.Stat(filepath.Join(root, dir, name, "SKILL.md")); err == nil {
				names = append(names, name)
			}
			continue
		}
		if strings.EqualFold(filepath.Ext(name), ".md") && !strings.EqualFold(name, "README.md") {
			names = append(names, strings.TrimSuffix(name, filepath.Ext(name)))
		}
	}
	return names, nil
}

func expand(p string) (string, error) {
	if p == "~" || strings.HasPrefix(p, "~/") {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", err
		}
		if p == "~" {
			p = home
		} else {
			p = filepath.Join(home, strings.TrimPrefix(p, "~/"))
		}
	}
	return filepath.Abs(p)
}
