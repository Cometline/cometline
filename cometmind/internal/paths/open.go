package paths

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

// ErrPrivate means a read would reach a secret file.
var ErrPrivate = errors.New("path is private")

// ErrNotRegular means a read that refuses links met a link or special file.
var ErrNotRegular = errors.New("not a regular file")

func isPrivateFile(dir string, st os.FileInfo) bool {
	if !st.Mode().IsRegular() {
		return false
	}
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		if private, err := os.Lstat(filepath.Join(dir, e.Name())); err == nil && os.SameFile(st, private) {
			return true
		}
	}
	return false
}

// checkOpened compares the opened file itself, so swapping a link after the
// path check gains nothing.
func checkOpened(f *os.File, path string) (*os.File, os.FileInfo, error) {
	return checkOpenedFor(f, path, false)
}

func checkOpenedFor(f *os.File, path string, credentials bool) (*os.File, os.FileInfo, error) {
	st, err := f.Stat()
	if err == nil {
		if dir := privateDirPath(); (dir != "" && isPrivateFile(dir, st)) || (!credentials && isCredential(st)) {
			err = fmt.Errorf("%s: %w", path, ErrPrivate)
		}
	}
	if err != nil {
		_ = f.Close()
		return nil, nil, err
	}
	return f, st, nil
}

// Open is os.Open for paths an agent or client may influence. It never
// opens a file in PrivateDir or a credential file.
func Open(path string) (*os.File, error) {
	if HasPrivateDir() && InPrivateDir(path) {
		return nil, fmt.Errorf("%s: %w", path, ErrPrivate)
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	f, _, err = checkOpened(f, path)
	return f, err
}

// OpenNoFollow is Open for files the runtime owns. It refuses a symlink in
// the last path element and anything but a regular file.
func OpenNoFollow(path string) (*os.File, error) { return openNoFollow(path, false) }

// OpenForBackup is OpenNoFollow that also opens credential files.
func OpenForBackup(path string) (*os.File, error) { return openNoFollow(path, true) }

func openNoFollow(path string, credentials bool) (*os.File, error) {
	before, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !before.Mode().IsRegular() {
		return nil, fmt.Errorf("%s: %w", path, ErrNotRegular)
	}
	f, err := os.OpenFile(path, os.O_RDONLY|noFollow, 0)
	if err != nil {
		return nil, err
	}
	f, st, err := checkOpenedFor(f, path, credentials)
	if err != nil {
		return nil, err
	}
	if !os.SameFile(before, st) {
		_ = f.Close()
		return nil, fmt.Errorf("%s: %w", path, ErrNotRegular)
	}
	return f, nil
}

// ReadFile is os.ReadFile through Open.
func ReadFile(path string) ([]byte, error) { return readAll(Open(path)) }

// ReadFileNoFollow is os.ReadFile through OpenNoFollow.
func ReadFileNoFollow(path string) ([]byte, error) { return readAll(OpenNoFollow(path)) }

func readAll(f *os.File, err error) ([]byte, error) {
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return io.ReadAll(f)
}

// Overwrite replaces the content of the existing file at path, provided it
// is still the file checked describes.
func Overwrite(path string, checked os.FileInfo, data []byte) error {
	f, err := os.OpenFile(path, os.O_WRONLY|noFollow, 0)
	if err != nil {
		return err
	}
	f, st, err := checkOpened(f, path)
	if err != nil {
		return err
	}
	if !os.SameFile(checked, st) {
		_ = f.Close()
		return fmt.Errorf("%s: file changed", path)
	}
	err = f.Truncate(0)
	if err == nil {
		_, err = f.Write(data)
	}
	return errors.Join(err, f.Close())
}
