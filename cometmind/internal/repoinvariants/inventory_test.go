package repoinvariants_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/repoinvariants"
)

type inventoryFile struct {
	Path        string `json:"path"`
	BytesBefore *int   `json:"bytes_before"`
	BytesAfter  *int   `json:"bytes_after"`
}

type inventoryDoc struct {
	Files []inventoryFile `json:"files"`
}

func TestInventoryJSONMatchesFilesystem(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	raw, err := os.ReadFile(filepath.Join(root, "audit", "agent-instructions", "inventory.json"))
	if err != nil {
		t.Fatal(err)
	}
	var doc inventoryDoc
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatalf("parse inventory: %v", err)
	}
	if len(doc.Files) == 0 {
		t.Fatal("inventory has no files")
	}

	for _, f := range doc.Files {
		path := filepath.Join(root, filepath.FromSlash(f.Path))
		var size int64
		if st, err := os.Lstat(path); err != nil {
			t.Errorf("%s: missing on disk: %v", f.Path, err)
			continue
		} else if st.Mode()&os.ModeSymlink != 0 {
			target, err := os.Readlink(path)
			if err != nil {
				t.Errorf("%s: readlink: %v", f.Path, err)
				continue
			}
			targetPath := filepath.Join(filepath.Dir(path), target)
			tst, err := os.Stat(targetPath)
			if err != nil {
				t.Errorf("%s -> %s: %v", f.Path, target, err)
				continue
			}
			size = tst.Size()
		} else {
			size = st.Size()
		}
		if f.BytesAfter == nil {
			t.Errorf("%s: inventory missing bytes_after", f.Path)
			continue
		}
		if int(size) != *f.BytesAfter {
			t.Errorf("%s: on disk %d bytes, inventory says %d", f.Path, size, *f.BytesAfter)
		}
	}

	agentsPath := filepath.Join(root, "AGENTS.md")
	agentsRaw, err := os.ReadFile(agentsPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := repoinvariants.ValidateAgentsMarkdown(string(agentsRaw)); err != nil {
		t.Fatalf("AGENTS.md: %v", err)
	}
}
