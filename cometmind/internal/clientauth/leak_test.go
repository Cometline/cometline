package clientauth_test

import (
	"archive/zip"
	"bytes"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/backup"
	"github.com/Cometline/cometline/cometmind/internal/clientauth"
	"github.com/Cometline/cometline/cometmind/internal/media"
	"github.com/Cometline/cometline/cometmind/internal/paths"
	"github.com/Cometline/cometline/cometmind/internal/skills"
)

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func zipNames(t *testing.T, raw []byte, secret string) string {
	t.Helper()
	r, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	must(t, err)
	var names []string
	for _, f := range r.File {
		rc, err := f.Open()
		must(t, err)
		body, _ := io.ReadAll(rc)
		_ = rc.Close()
		if strings.Contains(string(body), secret) {
			t.Errorf("%s holds the client token", f.Name)
		}
		names = append(names, f.Name)
	}
	return strings.Join(names, " ")
}

func TestRuntimeReadersRefuseTheToken(t *testing.T) {
	data := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", data)
	token, err := clientauth.LoadOrCreate()
	must(t, err)
	file := filepath.Join(data, paths.PrivateDirName, "client-token")
	outside := filepath.Join(t.TempDir(), "outside")
	must(t, os.WriteFile(outside, []byte("outside"), 0o600))

	skill := filepath.Join(data, "skill")
	must(t, os.Mkdir(skill, 0o700))
	must(t, os.WriteFile(filepath.Join(skill, "SKILL.md"), []byte("skill"), 0o600))
	must(t, os.Symlink(file, filepath.Join(skill, "link")))
	must(t, os.Symlink(outside, filepath.Join(skill, "other")))

	raw, err := skills.ExportSkill(skills.Skill{Name: "skill", Path: skill})
	must(t, err)
	if got := zipNames(t, raw, token.Reveal()); got != "SKILL.md" {
		t.Errorf("export holds %q", got)
	}
	raw, err = skills.ExportSkill(skills.Skill{Name: "all", Path: data})
	must(t, err)
	zipNames(t, raw, token.Reveal())

	res, err := (&backup.Archiver{}).Run(t.Context(), backup.Config{DestinationDir: t.TempDir()})
	must(t, err)
	raw, err = os.ReadFile(res.Path)
	must(t, err)
	if got := zipNames(t, raw, token.Reveal()); got != "skill/SKILL.md" {
		t.Errorf("backup holds %q", got)
	}

	dir, err := paths.SessionMediaDir("sess1")
	must(t, err)
	link := filepath.Join(dir, "abc.png")
	must(t, os.Symlink(file, link))
	if _, _, err := media.Read("sess1", "abc"); err == nil {
		t.Error("media followed a link")
	}
	if _, err := media.CopyFile("sess2", link, "image/png", ""); err == nil {
		t.Error("media copied through a link")
	}
	if _, err := media.RegisterFile("sess1", link, ""); !errors.Is(err, paths.ErrPrivate) {
		t.Errorf("register = %v", err)
	}
	if _, err := paths.ReadFile(link); !errors.Is(err, paths.ErrPrivate) {
		t.Errorf("ReadFile = %v", err)
	}
	if _, err := paths.ReadFileNoFollow(file); !errors.Is(err, paths.ErrPrivate) {
		t.Errorf("ReadFileNoFollow = %v", err)
	}
}

// TestNoRawFileReads keeps runtime code on the guarded readers in paths.
func TestNoRawFileReads(t *testing.T) {
	raw := regexp.MustCompile(`\bos\.(ReadFile|Open)\(`)
	allowed := map[string]bool{"paths": true, "clientauth": true, "process": true}
	err := filepath.WalkDir("..", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(p, ".go") || strings.HasSuffix(p, "_test.go") {
			return err
		}
		if allowed[strings.Split(filepath.ToSlash(p), "/")[1]] {
			return nil
		}
		src, err := os.ReadFile(p)
		if err == nil && raw.Match(src) {
			t.Errorf("%s reads files directly; use paths.ReadFile or paths.Open", p)
		}
		return err
	})
	must(t, err)
}
