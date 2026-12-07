package tools

import (
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// TestToolFamiliesDoNotImportParent fails when a tool family imports the
// parent tools package. That import cycle is the rule AGENTS.md used to state
// in prose ("families must not import the parent tools package").
func TestToolFamiliesDoNotImportParent(t *testing.T) {
	t.Parallel()
	root := moduleRoot(t)
	toolsDir := filepath.Join(root, "internal", "tools")
	parent := "github.com/Cometline/cometline/cometmind/internal/tools"
	entries, err := os.ReadDir(toolsDir)
	if err != nil {
		t.Fatal(err)
	}
	fset := token.NewFileSet()
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		family := filepath.Join(toolsDir, entry.Name())
		err := filepath.Walk(family, func(path string, info os.FileInfo, err error) error {
			if err != nil || info.IsDir() || !strings.HasSuffix(path, ".go") {
				return err
			}
			file, err := parser.ParseFile(fset, path, nil, parser.ImportsOnly)
			if err != nil {
				t.Errorf("parse %s: %v", path, err)
				return nil
			}
			for _, imp := range file.Imports {
				pathLit := strings.Trim(imp.Path.Value, `"`)
				if pathLit == parent {
					rel, _ := filepath.Rel(toolsDir, path)
					t.Errorf("%s imports parent package %s", rel, parent)
				}
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}

func moduleRoot(t *testing.T) string {
	t.Helper()
	_, file, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("runtime.Caller failed")
	}
	return filepath.Clean(filepath.Join(filepath.Dir(file), "..", ".."))
}
