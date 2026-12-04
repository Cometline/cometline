package repoinvariants_test

import (
	"bufio"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/repoinvariants"
)

func mustRepoRoot(t *testing.T) string {
	t.Helper()
	root, err := repoinvariants.Root()
	if err != nil {
		t.Fatalf("repo root: %v", err)
	}
	return root
}

func TestNoGoWorkAtRepoRoot(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	if _, err := os.Stat(filepath.Join(root, "go.work")); err == nil {
		t.Fatal("go.work must not exist at repo root; run Go from comet-sdk/ or cometmind/")
	}
}

func TestMonorepoModulesExist(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	for _, dir := range []string{"comet-sdk", "cometmind", "cometline"} {
		if st, err := os.Stat(filepath.Join(root, dir)); err != nil || !st.IsDir() {
			t.Fatalf("missing module directory %q", dir)
		}
	}
}

func TestCometSDKGoModDoesNotDependOnRuntime(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	mod := readFile(t, filepath.Join(root, "comet-sdk", "go.mod"))
	for _, line := range strings.Split(mod, "\n") {
		trim := strings.TrimSpace(line)
		if !strings.HasPrefix(trim, "github.com/Cometline/cometline/comet") {
			continue
		}
		if strings.Contains(trim, "/cometmind") || strings.HasSuffix(strings.Fields(trim)[0], "/cometline") {
			t.Fatalf("comet-sdk must not require runtime modules: %s", trim)
		}
	}
}

func TestCometmindGoModDoesNotDependOnCometlineShell(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	mod := readFile(t, filepath.Join(root, "cometmind", "go.mod"))
	if strings.Contains(mod, "cometline/cometline") {
		t.Fatal("cometmind must not depend on the cometline desktop module")
	}
	if !strings.Contains(mod, "replace github.com/Cometline/cometline/comet-sdk") {
		t.Fatal("cometmind/go.mod should replace comet-sdk with the in-repo module")
	}
}

var makefileSQLC = regexp.MustCompile(`sqlc@v([0-9]+\.[0-9]+\.[0-9]+)`)

func TestMakefileSQLCVersionMatchesGeneratedHeader(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	makefile := readFile(t, filepath.Join(root, "Makefile"))
	m := makefileSQLC.FindStringSubmatch(makefile)
	if len(m) < 2 {
		t.Fatal("Makefile missing pinned sqlc@vX.Y.Z in SQLC variable")
	}
	want := m[1]

	// Any generated sqlc file carries the version header.
	var headerPath string
	_ = filepath.WalkDir(filepath.Join(root, "cometmind", "internal", "db"), func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".sql.go") {
			return nil
		}
		headerPath = path
		return filepath.SkipAll
	})
	if headerPath == "" {
		t.Fatal("no sqlc-generated .sql.go files found")
	}
	header := readFile(t, headerPath)
	if !strings.Contains(header, "sqlc v"+want) {
		t.Fatalf("generated sqlc header in %s does not match Makefile pin v%s", headerPath, want)
	}
}

func TestMiseToolchainMatchesDocumentedStack(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	mise := readFile(t, filepath.Join(root, "mise.toml"))
	pkg := readFile(t, filepath.Join(root, "cometline", "package.json"))

	if !strings.Contains(mise, `node = "22"`) {
		t.Fatal(`mise.toml must pin node = "22"`)
	}
	if !strings.Contains(mise, `pnpm = "11.3.0"`) {
		t.Fatal(`mise.toml must pin pnpm = "11.3.0"`)
	}
	if !strings.Contains(pkg, `"packageManager": "pnpm@11.3.0"`) {
		t.Fatal(`cometline/package.json packageManager must match mise.toml pnpm version`)
	}
}

var excludedRouteRE = regexp.MustCompile(`r\.(GET|POST|DELETE)\("([^"]+)"`)

func TestHandRegisteredRoutesStableSet(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	routesGo := readFile(t, filepath.Join(root, "cometmind", "internal", "server", "routes.go"))

	want := []string{
		"POST /api/v1/sessions/:id/messages",
		"GET /api/v1/sessions/:id/events",
		"GET /api/v1/events",
		"GET /api/v1/sessions/:id/media/:mediaId",
		"GET /api/v1/media/:id/content",
		"GET /api/v1/skills/:name/archive",
		"GET /api/v1/skill-archive",
		"GET /api/v1/skill-archive/:name",
		"POST /api/v1/skills/:name/pin",
		"DELETE /api/v1/skills/:name/pin",
		"POST /api/v1/skills/:name/restore",
	}

	var got []string
	for _, m := range excludedRouteRE.FindAllStringSubmatch(routesGo, -1) {
		got = append(got, m[1]+" "+m[2])
	}
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatalf("hand-registered routes changed.\nGot:  %v\nWant: %v\nUpdate docs/CONVENTIONS.md and this test together.", got, want)
	}
}

func TestToolFamiliesDoNotImportParentToolsPackage(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	toolsRoot := filepath.Join(root, "cometmind", "internal", "tools")
	parentImport := `"github.com/Cometline/cometline/cometmind/internal/tools"`

	families := []string{"fsops", "web", "media", "jobs", "mcp", "memory", "settings", "subagent", "skills", "inbox"}
	for _, fam := range families {
		dir := filepath.Join(toolsRoot, fam)
		if st, err := os.Stat(dir); err != nil || !st.IsDir() {
			t.Fatalf("missing tool family directory %s", fam)
		}
		err := filepath.WalkDir(dir, func(path string, d os.DirEntry, err error) error {
			if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
				return nil
			}
			src := readFile(t, path)
			if strings.Contains(src, parentImport) {
				t.Errorf("%s imports parent internal/tools package", path)
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}

func TestFrontendFeatureLayout(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	features := filepath.Join(root, "cometline", "src", "lib", "features")
	want := []string{
		"chat", "composer", "gallery", "inbox", "jobs", "onboarding",
		"settings", "shell", "sidebar", "skills", "usage", "workspace",
	}
	for _, name := range want {
		if st, err := os.Stat(filepath.Join(features, name)); err != nil || !st.IsDir() {
			t.Errorf("missing feature directory src/lib/features/%s", name)
		}
	}
}

func TestAgentsMDWithinSizeBudget(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	const maxBytes = 12_000 // excludes gitnexus-injected block if present
	raw, err := os.ReadFile(filepath.Join(root, "AGENTS.md"))
	if err != nil {
		t.Fatal(err)
	}
	body := repoinvariants.AgentsCore(string(raw))
	if len(body) > maxBytes {
		t.Fatalf("AGENTS.md core (without gitnexus block) is %d bytes; budget is %d. Move enforceable rules into tests/lints.", len(body), maxBytes)
	}
}

func TestAgentsMDHasSubstantiveInstructions(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	raw, err := os.ReadFile(filepath.Join(root, "AGENTS.md"))
	if err != nil {
		t.Fatal(err)
	}
	if err := repoinvariants.ValidateAgentsMarkdown(string(raw)); err != nil {
		t.Fatal(err)
	}
}

func TestAgentsMDHasNoCommittedGitNexusBlock(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	raw, err := os.ReadFile(filepath.Join(root, "AGENTS.md"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), "<!-- gitnexus:start -->") {
		t.Fatal("AGENTS.md must not commit the GitNexus MCP tool-operation block; use vendor skills or workspace injection instead")
	}
}

func TestValidateAgentsMarkdownRejectsPointerStub(t *testing.T) {
	t.Parallel()
	broken := `# Claude Code

Contributor and agent instructions: **[AGENTS.md](./AGENTS.md)** (single source of truth).

Run ` + "`make check`" + ` before opening a PR. Long architecture and learning docs under ` + "`docs/`" + ` and ` + "`ARCHITECTURE_GUIDE.md`" + ` are for human readers, not duplicated here.
`
	if err := repoinvariants.ValidateAgentsMarkdown(broken); err == nil {
		t.Fatal("expected pointer-only AGENTS.md to be rejected")
	}
}

func TestCLAUDEmdSymlinksToAgentsMD(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	claudePath := filepath.Join(root, "CLAUDE.md")
	target, err := os.Readlink(claudePath)
	if err != nil {
		t.Fatalf("CLAUDE.md must be a symlink to AGENTS.md: %v", err)
	}
	if target != "AGENTS.md" {
		t.Fatalf("CLAUDE.md symlink target = %q, want AGENTS.md", target)
	}
}

func TestBuiltinProductSkillsPresent(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	base := filepath.Join(root, "cometmind", "internal", "skills", "builtin")
	for _, name := range []string{"query-wiki", "setup-cometline", "llm-wiki"} {
		path := filepath.Join(base, name, "SKILL.md")
		if _, err := os.Stat(path); err != nil {
			t.Errorf("missing product skill %s", path)
		}
	}
}

func TestMigrationFilesHaveContiguousNumbers(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	migDir := filepath.Join(root, "cometmind", "internal", "db", "migrations")
	entries, err := os.ReadDir(migDir)
	if err != nil {
		t.Fatal(err)
	}
	var nums []int
	re := regexp.MustCompile(`^(\d{4})_`)
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".sql") {
			continue
		}
		m := re.FindStringSubmatch(e.Name())
		if len(m) < 2 {
			continue
		}
		n, _ := strconv.Atoi(m[1])
		nums = append(nums, n)
	}
	if len(nums) == 0 {
		t.Fatal("no migration files found")
	}
	slices.Sort(nums)
	if nums[0] != 2 {
		t.Fatalf("expected first migration 0002, got %04d", nums[0])
	}
	for i := 1; i < len(nums); i++ {
		if nums[i] != nums[i-1]+1 {
			t.Fatalf("migration numbering gap between %04d and %04d", nums[i-1], nums[i])
		}
	}
}

func TestRegistryGoParses(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	path := filepath.Join(root, "cometmind", "internal", "tools", "registry.go")
	fset := token.NewFileSet()
	if _, err := parser.ParseFile(fset, path, nil, parser.AllErrors); err != nil {
		t.Fatalf("registry.go must parse: %v", err)
	}
}

func readFile(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	return string(b)
}

// Ensure server/route comment stays aligned with conventions doc (smoke).
func TestConventionsMentionsHandRegisteredRoutes(t *testing.T) {
	t.Parallel()
	root := mustRepoRoot(t)
	path := filepath.Join(root, "docs", "CONVENTIONS.md")
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()

	sc := bufio.NewScanner(f)
	var all strings.Builder
	for sc.Scan() {
		all.WriteString(sc.Text())
		all.WriteByte('\n')
	}
	text := all.String()
	if !strings.Contains(text, "routes.go") || !strings.Contains(text, "TestHandRegisteredRoutesStableSet") {
		t.Fatal("docs/CONVENTIONS.md should document hand-registered HTTP routes (see TestHandRegisteredRoutesStableSet)")
	}
}
