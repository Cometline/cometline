package skills

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func isolatedSkillsHome(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
}

func TestDiscoverFindsSkillsAndDeduplicatesByRootOrder(t *testing.T) {
	isolatedSkillsHome(t)
	rootA := t.TempDir()
	rootB := t.TempDir()
	writeSkill(t, rootA, "alpha", "first")
	writeSkill(t, rootB, "alpha", "second")
	writeSkill(t, rootB, "beta", "second beta")

	reg := Discover("", Config{Enabled: true, Roots: []string{rootA, rootB}})

	alpha, ok := reg.Find("alpha")
	if !ok {
		t.Fatal("alpha not found")
	}
	if alpha.Description != "first" {
		t.Fatalf("alpha description = %q, want first", alpha.Description)
	}
}

func TestDiscoverIncludesQueryWikiSkill(t *testing.T) {
	isolatedSkillsHome(t)
	reg := Discover("", Config{Enabled: true})
	skill, markdown, err := reg.SkillMarkdown("query-wiki")
	if err != nil {
		t.Fatalf("query-wiki: %v errors=%v", err, reg.Errors)
	}
	if skill.Internal {
		t.Fatal("query-wiki must stay visible")
	}
	if !strings.Contains(reg.PromptIndex(), "query-wiki") {
		t.Fatal("prompt index should include query-wiki")
	}
	for _, phrase := range []string{"@runtime/wiki/index.md", "at most 3", "Do not write"} {
		if !strings.Contains(markdown, phrase) {
			t.Fatalf("query-wiki body missing %q", phrase)
		}
	}
	wiki, wikiBody, err := reg.SkillMarkdown("llm-wiki")
	if err != nil {
		t.Fatal(err)
	}
	if wiki.Name != "llm-wiki" {
		t.Fatalf("name = %s", wiki.Name)
	}
	if !strings.Contains(wikiBody, "query-wiki") || !strings.Contains(wikiBody, "Ingest") {
		t.Fatal("llm-wiki should delegate query and keep ingest")
	}
}

func TestDiscoverIncludesBundledLLMWikiSkill(t *testing.T) {
	isolatedSkillsHome(t)

	reg := Discover("", Config{Enabled: true})

	skill, ok := reg.Find("llm-wiki")
	if !ok {
		t.Fatalf("llm-wiki not found; errors=%v", reg.Errors)
	}
	if skill.Internal {
		t.Fatal("llm-wiki should be visible to users")
	}
	if !strings.Contains(reg.PromptIndex(), "llm-wiki") {
		t.Fatal("prompt index should include llm-wiki")
	}
}

func TestDiscoverIncludesBundledSetupSkill(t *testing.T) {
	isolatedSkillsHome(t)

	reg := Discover("", Config{Enabled: true})

	skill, ok := reg.Find("setup-cometline")
	if !ok {
		t.Fatalf("setup-cometline not found; errors=%v", reg.Errors)
	}
	if skill.Internal {
		t.Fatal("setup-cometline should be visible to users")
	}
	idx := reg.PromptIndex()
	if !strings.Contains(idx, "setup-cometline") {
		t.Fatal("prompt index should include setup-cometline")
	}
	if !strings.Contains(idx, "write_skill_draft") || !strings.Contains(idx, "never `write_skill`") {
		t.Fatalf("prompt index should nudge draft authoring: %q", idx)
	}
	if !strings.Contains(idx, "force=true") {
		t.Fatalf("prompt index should mention overlap force gate: %q", idx)
	}
}

func TestDiscoverIncludesCstackPackSkills(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	writeSkill(t, filepath.Join(home, ".cometmind", "cstack", "skills"), "deslop", "cut the tells")
	reg := Discover("", Config{Enabled: true})
	if _, ok := reg.byName["deslop"]; !ok {
		t.Fatal("cstack pack skill was not discovered")
	}
}

func TestUserInvokedSkillStaysOutOfNormalIndex(t *testing.T) {
	root := t.TempDir()
	writeSkill(t, root, "visible", "shown")
	dir := filepath.Join(root, "hidden")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	body := "---\nname: hidden\ndescription: cstack only\ndisable-model-invocation: true\n---\n\n# Hidden\n"
	if err := os.WriteFile(filepath.Join(dir, "SKILL.md"), []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	reg := Discover("", Config{Enabled: true, Roots: []string{root}})
	if strings.Contains(reg.PromptIndex(), "hidden") {
		t.Fatal("hidden skill leaked into the normal index")
	}
	if !strings.Contains(reg.UserInvokedIndex(), "hidden") {
		t.Fatal("hidden skill missing from the cstack index")
	}
	if strings.Contains(reg.UserInvokedIndex(), "visible") {
		t.Fatal("visible skill leaked into the cstack index")
	}
}

func TestPromptIndexEmptyWhenNoSkills(t *testing.T) {
	if got := (Registry{}).PromptIndex(); got != "" {
		t.Fatalf("PromptIndex() = %q, want empty", got)
	}
}

func TestDiscoverIncludesGlobalAgentSkills(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	globalRoot := filepath.Join(home, ".agents", "skills")
	writeSkill(t, globalRoot, "global-finance", "global finance skill")

	reg := Discover("", Config{Enabled: true, IncludeOpenCode: false, IncludeClaude: false})
	skill, ok := reg.Find("global-finance")
	if !ok {
		t.Fatalf("global Agent Skill not found; errors=%v", reg.Errors)
	}
	wantPath, err := filepath.EvalSymlinks(filepath.Join(globalRoot, "global-finance"))
	if err != nil {
		t.Fatal(err)
	}
	if skill.Path != wantPath {
		t.Fatalf("skill path = %q, want %q", skill.Path, wantPath)
	}
}

func TestDiscoverLetsUserSkillOverrideBundledSkill(t *testing.T) {
	isolatedSkillsHome(t)
	root := t.TempDir()
	writeSkill(t, root, "setup-cometline", "custom setup guidance")

	reg := Discover("", Config{Enabled: true, Roots: []string{root}})

	skill, ok := reg.Find("setup-cometline")
	if !ok {
		t.Fatal("setup-cometline not found")
	}
	if skill.Description != "custom setup guidance" {
		t.Fatalf("description = %q, want custom setup guidance", skill.Description)
	}
}

func TestDiscoverSkipsMalformedSkills(t *testing.T) {
	isolatedSkillsHome(t)
	root := t.TempDir()
	dir := filepath.Join(root, "bad")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "SKILL.md"), []byte("# Missing frontmatter"), 0o600); err != nil {
		t.Fatal(err)
	}

	reg := Discover("", Config{Enabled: true, Roots: []string{root}})
	if _, ok := reg.Find("bad"); ok {
		t.Fatal("malformed skill should not be discovered")
	}
	if len(reg.Errors) == 0 {
		t.Fatal("expected parse error")
	}
}

func TestSyncMirrorCreatesSymlinks(t *testing.T) {
	isolatedSkillsHome(t)
	root := t.TempDir()
	mirror := t.TempDir()
	writeSkill(t, root, "alpha", "first")
	reg := Discover("", Config{Enabled: true, Roots: []string{root}})

	created, skipped, err := reg.SyncMirror(mirror)
	if err != nil {
		t.Fatal(err)
	}
	if !containsString(created, "alpha") || len(skipped) != 0 {
		t.Fatalf("created=%v skipped=%v", created, skipped)
	}
	info, err := os.Lstat(filepath.Join(mirror, "alpha"))
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode()&os.ModeSymlink == 0 {
		t.Fatal("mirror entry is not a symlink")
	}
}

func containsString(values []string, target string) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}

func writeSkill(t *testing.T, root, name, desc string) {
	t.Helper()
	dir := filepath.Join(root, name)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	content := "---\nname: " + name + "\ndescription: " + desc + "\n---\n\n# " + name + "\n"
	if err := os.WriteFile(filepath.Join(dir, "SKILL.md"), []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestReadSkillKeepsFrontmatterTags(t *testing.T) {
	isolatedSkillsHome(t)
	root := t.TempDir()
	dir := filepath.Join(root, "tagged")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	content := "---\nname: tagged\ndescription: has tags\ntags:\n  - Go\n  - go\n  - \"\"\n  - review\n---\n\n# tagged\n"
	if err := os.WriteFile(filepath.Join(dir, "SKILL.md"), []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}

	skill, err := ReadSkill(dir)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(skill.Tags, ",") != "Go,review" {
		t.Fatalf("tags = %#v", skill.Tags)
	}
}

func TestReadSkillFileRejectsPathTraversal(t *testing.T) {
	isolatedSkillsHome(t)
	root := t.TempDir()
	writeSkill(t, root, "alpha", "first")
	reg := Discover("", Config{Enabled: true, Roots: []string{root}})

	if _, _, err := reg.ReadSkillFile("alpha", "../secret.txt"); err == nil {
		t.Fatal("expected traversal error")
	}
}

func TestCapabilitiesManagedDirectory(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	mirror, err := MirrorRoot()
	if err != nil {
		t.Fatal(err)
	}
	writeSkill(t, mirror, "alpha", "managed skill")
	reg := Discover("", Config{Enabled: true})
	skill, ok := reg.Find("alpha")
	if !ok {
		t.Fatal("alpha not found")
	}
	caps, err := SkillCapabilities(skill)
	if err != nil {
		t.Fatal(err)
	}
	if !caps.CanExport || !caps.CanDelete || !caps.CanEdit || caps.IsSymlink {
		t.Fatalf("caps = %+v, want export+delete+edit without symlink", caps)
	}
}

func TestCapabilitiesSymlinkMirrorNotDeletable(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	mirror, err := MirrorRoot()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(mirror, 0o700); err != nil {
		t.Fatal(err)
	}
	external := t.TempDir()
	writeSkill(t, external, "alpha", "external skill")
	if err := os.Symlink(filepath.Join(external, "alpha"), filepath.Join(mirror, "alpha")); err != nil {
		t.Fatal(err)
	}
	reg := Discover("", Config{Enabled: true})
	skill, ok := reg.Find("alpha")
	if !ok {
		t.Fatal("alpha not found")
	}
	caps, err := SkillCapabilities(skill)
	if err != nil {
		t.Fatal(err)
	}
	if !caps.CanExport || caps.CanDelete || !caps.CanEdit || !caps.IsSymlink {
		t.Fatalf("caps = %+v, want export+edit with symlink", caps)
	}
}

func TestCapabilitiesBuiltinNotEditable(t *testing.T) {
	isolatedSkillsHome(t)
	reg := Discover("", Config{Enabled: true})
	skill, ok := reg.Find("llm-wiki")
	if !ok {
		t.Fatalf("llm-wiki not found; errors=%v", reg.Errors)
	}
	caps, err := SkillCapabilities(skill)
	if err != nil {
		t.Fatal(err)
	}
	if caps.CanEdit || caps.CanDelete {
		t.Fatalf("caps = %+v, want builtin skill read-only", caps)
	}
}

func TestCapabilitiesGlobalAgentsDeletable(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	agents := filepath.Join(home, ".agents", "skills")
	writeSkill(t, agents, "alpha", "global skill")
	mirror, err := MirrorRoot()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(mirror, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(agents, "alpha"), filepath.Join(mirror, "alpha")); err != nil {
		t.Fatal(err)
	}
	reg := Discover("", Config{Enabled: true})
	skill, ok := reg.Find("alpha")
	if !ok {
		t.Fatal("alpha not found")
	}
	caps, err := SkillCapabilities(skill)
	if err != nil {
		t.Fatal(err)
	}
	if !caps.CanExport || !caps.CanDelete || !caps.CanEdit || !caps.IsSymlink {
		t.Fatalf("caps = %+v, want export+delete+edit with symlink", caps)
	}
}

func TestCapabilitiesWorkspaceNotDeletable(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	workspace := t.TempDir()
	writeSkill(t, filepath.Join(workspace, ".agents", "skills"), "alpha", "workspace skill")
	reg := Discover(workspace, Config{Enabled: true})
	skill, ok := reg.Find("alpha")
	if !ok {
		t.Fatal("alpha not found")
	}
	caps, err := SkillCapabilities(skill)
	if err != nil {
		t.Fatal(err)
	}
	if caps.CanDelete {
		t.Fatalf("caps = %+v, want workspace skill not deletable", caps)
	}
	if err := DeleteManagedSkill(skill); err == nil {
		t.Fatal("DeleteManagedSkill() succeeded for workspace skill")
	}
	if _, err := os.Stat(filepath.Join(workspace, ".agents", "skills", "alpha", "SKILL.md")); err != nil {
		t.Fatalf("workspace skill should remain: %v", err)
	}
}

func TestUpdateDiscoveredSkillWritesSource(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	external := t.TempDir()
	writeSkill(t, external, "alpha", "external skill")
	skill, err := ReadSkill(filepath.Join(external, "alpha"))
	if err != nil {
		t.Fatal(err)
	}
	updated := "---\nname: alpha\ndescription: edited external skill\n---\n\n# Alpha\n\nUpdated\n"
	if err := UpdateDiscoveredSkill(skill, updated); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(external, "alpha", "SKILL.md"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(raw), "Updated") {
		t.Fatalf("source not updated: %q", raw)
	}
}

func TestUpdateDiscoveredSkillRejectsBuiltin(t *testing.T) {
	isolatedSkillsHome(t)
	reg := Discover("", Config{Enabled: true})
	skill, ok := reg.Find("llm-wiki")
	if !ok {
		t.Fatalf("llm-wiki not found; errors=%v", reg.Errors)
	}
	err := UpdateDiscoveredSkill(skill, "---\nname: llm-wiki\ndescription: edited\n---\n\n# No\n")
	if !errors.Is(err, ErrSkillNotEditable) {
		t.Fatalf("UpdateDiscoveredSkill() error = %v, want ErrSkillNotEditable", err)
	}
}

func TestUpdateDiscoveredSkillRejectsNameMismatch(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	if err := WriteSkill("alpha", "---\nname: alpha\ndescription: managed\n---\n\n# Alpha\n", false); err != nil {
		t.Fatal(err)
	}
	reg := Discover("", Config{Enabled: true})
	skill, ok := reg.Find("alpha")
	if !ok {
		t.Fatal("alpha not found")
	}
	err := UpdateDiscoveredSkill(skill, "---\nname: beta\ndescription: wrong name\n---\n\n# Beta\n")
	if err == nil || !strings.Contains(err.Error(), "must match") {
		t.Fatalf("UpdateDiscoveredSkill() error = %v, want name mismatch", err)
	}
}

func TestWriteSkillAndDeleteManagedSkill(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	content := "---\nname: new-skill\ndescription: test skill\n---\n\n# New\n"
	if err := WriteSkill("new-skill", content, false); err != nil {
		t.Fatal(err)
	}
	reg := Discover("", Config{Enabled: true})
	skill, ok := reg.Find("new-skill")
	if !ok {
		t.Fatal("new-skill not found after write")
	}
	data, err := ExportSkill(skill)
	if err != nil || len(data) == 0 {
		t.Fatalf("ExportSkill() = %d bytes, err=%v", len(data), err)
	}
	if err := DeleteManagedSkill(skill); err != nil {
		t.Fatal(err)
	}
	mirror, err := MirrorRoot()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(mirror, "new-skill")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("skill dir still exists: %v", err)
	}
}

func TestDeleteManagedSkillRemovesGlobalSourceAndMirror(t *testing.T) {
	cases := []struct {
		name string
		rel  string
	}{
		{name: "agents", rel: filepath.Join(".agents", "skills")},
		{name: "opencode", rel: filepath.Join(".config", "opencode", "skills")},
		{name: "claude", rel: filepath.Join(".claude", "skills")},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			home := t.TempDir()
			t.Setenv("HOME", home)
			root := filepath.Join(home, tc.rel)
			writeSkill(t, root, "alpha", "global skill")
			mirror, err := MirrorRoot()
			if err != nil {
				t.Fatal(err)
			}
			if err := os.MkdirAll(mirror, 0o700); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(filepath.Join(root, "alpha"), filepath.Join(mirror, "alpha")); err != nil {
				t.Fatal(err)
			}
			reg := Discover("", Config{Enabled: true, IncludeOpenCode: true, IncludeClaude: true})
			skill, ok := reg.Find("alpha")
			if !ok {
				t.Fatal("alpha not found")
			}
			if err := DeleteManagedSkill(skill); err != nil {
				t.Fatal(err)
			}
			if _, err := os.Stat(filepath.Join(root, "alpha")); !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("global skill still exists: %v", err)
			}
			if _, err := os.Lstat(filepath.Join(mirror, "alpha")); !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("mirror symlink still exists: %v", err)
			}
		})
	}
}

func TestDraftPromoteRejectRoundTrip(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	content := "---\nname: draft-skill\ndescription: Draft skill\n---\n\nUse this draft."
	if err := WriteDraft("draft-skill", content, false); err != nil {
		t.Fatalf("WriteDraft() error = %v", err)
	}
	reg := Discover("", Config{Enabled: true})
	if _, ok := reg.Find("draft-skill"); ok {
		t.Fatalf("draft should not be discoverable before promotion")
	}
	drafts, err := ListDrafts()
	if err != nil {
		t.Fatalf("ListDrafts() error = %v", err)
	}
	if len(drafts) != 1 || drafts[0].Name != "draft-skill" {
		t.Fatalf("ListDrafts() = %+v", drafts)
	}
	if err := PromoteDraft("draft-skill"); err != nil {
		t.Fatalf("PromoteDraft() error = %v", err)
	}
	reg = Discover("", Config{Enabled: true})
	if _, ok := reg.Find("draft-skill"); !ok {
		t.Fatalf("promoted skill should be discoverable")
	}
	drafts, err = ListDrafts()
	if err != nil {
		t.Fatalf("ListDrafts() after promote error = %v", err)
	}
	if len(drafts) != 0 {
		t.Fatalf("draft should be removed after promotion: %+v", drafts)
	}

	rejected := strings.ReplaceAll(content, "draft-skill", "rejected-skill")
	if err := WriteDraft("rejected-skill", rejected, false); err != nil {
		t.Fatalf("WriteDraft(rejected) error = %v", err)
	}
	if err := RejectDraft("rejected-skill"); err != nil {
		t.Fatalf("RejectDraft() error = %v", err)
	}
	drafts, err = ListDrafts()
	if err != nil {
		t.Fatalf("ListDrafts() after reject error = %v", err)
	}
	if len(drafts) != 0 {
		t.Fatalf("draft should be removed after rejection: %+v", drafts)
	}
}

func TestExpandCreateSkillCommandIncludesRequest(t *testing.T) {
	out := ExpandCreateSkillCommand("commit message helper")
	if !strings.Contains(out, "write_skill_draft") || !strings.Contains(out, "commit message helper") {
		t.Fatalf("unexpected expansion: %s", out)
	}
}
