package server

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/clientauth"
)

func TestReadWorkspaceFilePreviewImageSizeLimit(t *testing.T) {
	t.Parallel()

	workspacePath := t.TempDir()
	smallPath := filepath.Join(workspacePath, "small.png")
	largePath := filepath.Join(workspacePath, "large.png")

	// Minimal valid-enough PNG payload for preview encoding (content is opaque).
	small := []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a}
	if err := os.WriteFile(smallPath, small, 0o644); err != nil {
		t.Fatalf("write small png: %v", err)
	}
	large := make([]byte, maxWorkspaceImagePreviewBytes+1)
	copy(large, small)
	if err := os.WriteFile(largePath, large, 0o644); err != nil {
		t.Fatalf("write large png: %v", err)
	}

	got, err := readWorkspaceFilePreview(workspacePath, "small.png")
	if err != nil {
		t.Fatalf("small image preview: %v", err)
	}
	img, ok := got.(workspaceFileImageContent)
	if !ok || img.Kind != "image" || !strings.HasPrefix(img.DataURL, "data:image/png;base64,") {
		t.Fatalf("unexpected small image result: %#v", got)
	}

	_, err = readWorkspaceFilePreview(workspacePath, "large.png")
	if err == nil {
		t.Fatal("expected large image preview to fail")
	}
	if !strings.Contains(err.Error(), "preview limit") {
		t.Fatalf("error = %v, want preview limit", err)
	}
}

func TestReadWorkspaceFilePreviewAllowsImageAboveTextLimit(t *testing.T) {
	t.Parallel()

	workspacePath := t.TempDir()
	path := filepath.Join(workspacePath, "mid.png")
	// Between text (256 KiB) and image (chat-aligned) limits.
	data := make([]byte, maxMessageFileBytes+1024)
	data[0], data[1], data[2], data[3] = 0x89, 0x50, 0x4e, 0x47
	if err := os.WriteFile(path, data, 0o644); err != nil {
		t.Fatalf("write mid png: %v", err)
	}

	got, err := readWorkspaceFilePreview(workspacePath, "mid.png")
	if err != nil {
		t.Fatalf("mid-size image should use image limit: %v", err)
	}
	if _, ok := got.(workspaceFileImageContent); !ok {
		t.Fatalf("got = %#v, want image content", got)
	}
}

func TestWorkspaceFilesHideClientToken(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	if _, err := clientauth.LoadOrCreate(); err != nil {
		t.Fatal(err)
	}
	for _, c := range [][2]string{{dir, ".private/client-token"}, {filepath.Join(dir, ".private"), "client-token"}} {
		if _, err := readWorkspaceFilePreview(c[0], c[1]); err == nil {
			t.Errorf("read %v", c)
		}
		if err := writeWorkspaceFileContent(c[0], c[1], "x"); err == nil {
			t.Errorf("wrote %v", c)
		}
	}
}

func TestWorkspaceFilesRefuseProtectedWrites(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	if err := os.Mkdir(filepath.Join(dir, "personas"), 0o700); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"cometline-desktop.json", "cometmind.db", "personas/SOUL.md"} {
		p := filepath.Join(dir, name)
		if err := os.WriteFile(p, []byte("keep"), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := writeWorkspaceFileContent(dir, name, "changed"); err == nil {
			t.Errorf("wrote %s", name)
		}
		if got, _ := os.ReadFile(p); string(got) != "keep" {
			t.Errorf("%s = %q", name, got)
		}
	}
	p := filepath.Join(dir, "note.txt")
	if err := os.WriteFile(p, []byte("longer text"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := writeWorkspaceFileContent(dir, "note.txt", "short"); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(p); string(got) != "short" {
		t.Errorf("note = %q", got)
	}
}
