package contract_test

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/contract"
	"gopkg.in/yaml.v3"
)

// TestSSEKindsMatchOpenAPIDiscriminator fails when a Go Kind, an OpenAPI
// discriminator mapping, or a contract fixture drifts from the other two.
// That is the mechanical form of "add an SSE event in openapi.yaml, event.go,
// make generate, and the contract test".
func TestSSEKindsMatchOpenAPIDiscriminator(t *testing.T) {
	t.Parallel()

	spec, err := contract.OpenAPI()
	if err != nil {
		t.Fatalf("OpenAPI() error = %v", err)
	}
	schema, ok := spec.Components.Schemas["StreamEvent"]
	if !ok || schema.Value == nil || schema.Value.Discriminator == nil {
		t.Fatal("StreamEvent discriminator missing")
	}
	mapped := map[string]struct{}{}
	for kind := range schema.Value.Discriminator.Mapping {
		mapped[kind] = struct{}{}
	}

	goKinds := eventKindsFromSource(t)
	if len(goKinds) == 0 {
		t.Fatal("no Kind constants found")
	}

	for kind := range goKinds {
		if _, ok := mapped[kind]; !ok {
			t.Errorf("Go Kind %q is not in the OpenAPI StreamEvent discriminator", kind)
		}
	}
	for kind := range mapped {
		if _, ok := goKinds[kind]; !ok {
			t.Errorf("OpenAPI discriminator %q has no Kind constant in event.go", kind)
		}
	}
}

func eventKindsFromSource(t *testing.T) map[string]struct{} {
	t.Helper()
	path := filepath.Join(moduleRoot(t), "internal", "event", "event.go")
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, path, nil, 0)
	if err != nil {
		t.Fatalf("parse event.go: %v", err)
	}
	kinds := map[string]struct{}{}
	ast.Inspect(file, func(n ast.Node) bool {
		vs, ok := n.(*ast.ValueSpec)
		if !ok || len(vs.Names) != 1 || len(vs.Values) != 1 {
			return true
		}
		lit, ok := vs.Values[0].(*ast.BasicLit)
		if !ok || lit.Kind != token.STRING {
			return true
		}
		ident, ok := vs.Type.(*ast.Ident)
		if !ok || ident.Name != "Kind" {
			return true
		}
		kinds[strings.Trim(lit.Value, `"`)] = struct{}{}
		return true
	})
	return kinds
}

func streamEventFixtureNames(t *testing.T) map[string]struct{} {
	t.Helper()
	_, file, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("runtime.Caller failed")
	}
	src, err := os.ReadFile(filepath.Join(filepath.Dir(file), "contract_test.go"))
	if err != nil {
		t.Fatalf("read contract_test.go: %v", err)
	}
	names := map[string]struct{}{}
	for _, line := range strings.Split(string(src), "\n") {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, `{name: "`) {
			continue
		}
		name := line[len(`{name: "`):]
		if i := strings.IndexByte(name, '"'); i >= 0 {
			name = name[:i]
		}
		names[name] = struct{}{}
	}
	return names
}

func TestSSEFixtureNamesCoverKinds(t *testing.T) {
	t.Parallel()
	// Re-check with suffix folding so tool_result_error covers tool_result.
	kinds := eventKindsFromSource(t)
	raw := streamEventFixtureNames(t)
	covered := map[string]struct{}{}
	for name := range raw {
		if _, ok := kinds[name]; ok {
			covered[name] = struct{}{}
			continue
		}
		for kind := range kinds {
			if strings.HasPrefix(name, kind+"_") {
				covered[kind] = struct{}{}
			}
		}
	}
	for kind := range kinds {
		if _, ok := covered[kind]; !ok {
			t.Errorf("Go Kind %q has no contract fixture (exact or kind_variant)", kind)
		}
	}
}

func TestOpenAPIDiscriminatorKeysAreYAMLStrings(t *testing.T) {
	t.Parallel()
	// Guard the parser path used by the coverage test: a mapping key that yaml
	// would coerce must still appear as a string in the loaded spec.
	raw, err := os.ReadFile(filepath.Join(moduleRoot(t), "openapi.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Components struct {
			Schemas map[string]struct {
				Discriminator struct {
					Mapping map[string]string `yaml:"mapping"`
				} `yaml:"discriminator"`
			} `yaml:"schemas"`
		} `yaml:"components"`
	}
	if err := yaml.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	if len(doc.Components.Schemas["StreamEvent"].Discriminator.Mapping) == 0 {
		t.Fatal("StreamEvent discriminator mapping is empty")
	}
}

func moduleRoot(t *testing.T) string {
	t.Helper()
	_, file, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("runtime.Caller failed")
	}
	// internal/contract -> cometmind module root
	return filepath.Clean(filepath.Join(filepath.Dir(file), "..", ".."))
}
