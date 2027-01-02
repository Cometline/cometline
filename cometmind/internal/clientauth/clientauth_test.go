package clientauth

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestToken(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	if _, err := Load(); !errors.Is(err, ErrNoToken) {
		t.Fatalf("err = %v", err)
	}
	a, err := LoadOrCreate()
	if err != nil {
		t.Fatal(err)
	}
	b, _ := LoadOrCreate()
	if !b.Matches(a.Reveal()) || b.Matches(a.Reveal()+"x") || b.Matches("") {
		t.Fatal("match mismatch")
	}
	if (Token{}).Matches("") {
		t.Fatal("zero token matched")
	}
	if strings.Contains(fmt.Sprintf("%v %+v %#v %s", a, a, a, a), a.Reveal()) {
		t.Fatal("token printed")
	}
	info, err := os.Stat(filepath.Join(dir, ".private", "client-token"))
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("mode = %v, %v", info, err)
	}
	c, _ := Rotate()
	if c.Matches(a.Reveal()) {
		t.Fatal("rotate kept the token")
	}
	if r, err := Read(strings.NewReader(c.Reveal() + "\nrest")); err != nil || !r.Matches(c.Reveal()) {
		t.Fatalf("read: %v", err)
	}
	for _, bad := range []string{"", "short", strings.Repeat("a", 600), strings.Repeat("a ", 30)} {
		if _, err := Read(strings.NewReader(bad)); err == nil {
			t.Errorf("accepted %q", bad)
		}
	}
}
