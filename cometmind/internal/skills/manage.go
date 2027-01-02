package skills

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

// ErrSkillNotEditable is returned when SKILL.md cannot be updated in place.
var ErrSkillNotEditable = errors.New("skill cannot be edited")

// Capabilities describes what UI/API operations are allowed for one skill.
type Capabilities struct {
	IsSymlink bool
	CanDelete bool
	CanExport bool
	CanEdit   bool
}

// MirrorRoot returns ~/.cometmind/skills.
func MirrorRoot() (string, error) {
	return expandPath("~/.cometmind/skills")
}

// SkillCapabilities reports export/delete/edit rules for a discovered skill.
func SkillCapabilities(skill Skill) (Capabilities, error) {
	caps := Capabilities{
		CanExport: true,
		CanEdit:   skillCanEdit(skill),
		CanDelete: skillCanDelete(skill),
	}
	mirror, err := MirrorRoot()
	if err != nil {
		return caps, err
	}
	mirrorEntry := filepath.Join(mirror, skill.Name)
	info, err := os.Lstat(mirrorEntry)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			if pathInfo, statErr := os.Lstat(skill.Path); statErr == nil && pathInfo.Mode()&os.ModeSymlink != 0 {
				caps.IsSymlink = true
			}
			return caps, nil
		}
		return caps, err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		caps.IsSymlink = true
	}
	return caps, nil
}

// ExportSkill zips the regular files of a skill directory. The directory
// itself may be a symlink; links inside it are left out.
func ExportSkill(skill Skill) ([]byte, error) {
	root, err := filepath.EvalSymlinks(skill.Path)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(root)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return nil, fmt.Errorf("skill path is not a directory")
	}

	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	err = filepath.WalkDir(root, func(path string, d os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if d.IsDir() {
			if paths.InPrivateDir(path) {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		f, err := paths.OpenNoFollow(path)
		if errors.Is(err, paths.ErrPrivate) || errors.Is(err, paths.ErrNotRegular) {
			return nil
		}
		if err != nil {
			return err
		}
		defer f.Close()
		w, err := zw.Create(filepath.ToSlash(rel))
		if err != nil {
			return err
		}
		_, err = io.Copy(w, f)
		return err
	})
	if err != nil {
		zw.Close()
		return nil, err
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// DeleteManagedSkill removes a deletable skill directory and any mirror symlink.
func DeleteManagedSkill(skill Skill) error {
	caps, err := SkillCapabilities(skill)
	if err != nil {
		return err
	}
	if !caps.CanDelete {
		return fmt.Errorf("skill %q cannot be deleted", skill.Name)
	}
	if strings.TrimSpace(skill.Path) == "" {
		return fmt.Errorf("skill %q has no path", skill.Name)
	}
	mirror, err := MirrorRoot()
	if err != nil {
		return err
	}
	mirrorEntry := filepath.Join(mirror, skill.Name)
	info, lstatErr := os.Lstat(mirrorEntry)
	removeMirrorLink := lstatErr == nil && info.Mode()&os.ModeSymlink != 0
	if err := os.RemoveAll(skill.Path); err != nil {
		return err
	}
	if !removeMirrorLink {
		return nil
	}
	if err := os.Remove(mirrorEntry); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}

// ValidSkillName matches Composer slash-command skill names.
func ValidSkillName(name string) bool {
	name = strings.TrimSpace(name)
	if name == "" {
		return false
	}
	for _, r := range name {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			continue
		}
		return false
	}
	return true
}

// WriteSkill creates or updates SKILL.md under ~/.cometmind/skills/{name}/.
func WriteSkill(name, content string, overwrite bool) error {
	name = strings.TrimSpace(name)
	if !ValidSkillName(name) {
		return fmt.Errorf("invalid skill name %q", name)
	}
	content = strings.TrimSpace(content)
	if content == "" {
		return fmt.Errorf("skill content is required")
	}
	fm, err := parseFrontmatter(content)
	if err != nil {
		return fmt.Errorf("invalid SKILL.md: %w", err)
	}
	if strings.TrimSpace(fm.Name) == "" || strings.TrimSpace(fm.Description) == "" {
		return fmt.Errorf("SKILL.md frontmatter must include name and description")
	}
	if strings.TrimSpace(fm.Name) != name {
		return fmt.Errorf("frontmatter name %q must match skill name %q", fm.Name, name)
	}

	mirror, err := MirrorRoot()
	if err != nil {
		return err
	}
	dir := filepath.Join(mirror, name)
	skillPath := filepath.Join(dir, "SKILL.md")
	if !overwrite {
		if _, err := os.Stat(skillPath); err == nil {
			return fmt.Errorf("skill %q already exists; delete it first or set overwrite=true", name)
		} else if !errors.Is(err, os.ErrNotExist) {
			return err
		}
	} else if existing, err := paths.ReadFile(skillPath); err == nil {
		content, err = preserveSelfImprovementOrigin(string(existing), content)
		if err != nil {
			return err
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	return os.WriteFile(skillPath, []byte(content), 0o644)
}

func skillCanEdit(skill Skill) bool {
	if skill.Internal {
		return false
	}
	root, err := BuiltinRoot()
	if err != nil || root == "" {
		return true
	}
	return !pathUnderRoot(skill.Path, root)
}

func skillCanDelete(skill Skill) bool {
	if skill.Internal || strings.TrimSpace(skill.Path) == "" {
		return false
	}
	if root, err := BuiltinRoot(); err == nil && root != "" && pathUnderRoot(skill.Path, root) {
		return false
	}
	for _, root := range deletableSkillRoots() {
		if pathUnderRoot(skill.Path, root) {
			return true
		}
	}
	return false
}

func deletableSkillRoots() []string {
	candidates := []string{
		"~/.cometmind/skills",
		"~/.agents/skills",
		"~/.config/opencode/skills",
		"~/.claude/skills",
	}
	roots := make([]string, 0, len(candidates))
	for _, candidate := range candidates {
		expanded, err := expandPath(candidate)
		if err != nil || expanded == "" {
			continue
		}
		roots = append(roots, expanded)
	}
	return roots
}

func pathUnderRoot(path, root string) bool {
	cleanPath := filepath.Clean(path)
	cleanRoot := filepath.Clean(root)
	if resolved, err := filepath.EvalSymlinks(cleanPath); err == nil {
		cleanPath = resolved
	}
	if resolved, err := filepath.EvalSymlinks(cleanRoot); err == nil {
		cleanRoot = resolved
	}
	if cleanPath == cleanRoot {
		return true
	}
	return strings.HasPrefix(cleanPath, cleanRoot+string(os.PathSeparator))
}

// UpdateDiscoveredSkill writes SKILL.md at the skill's resolved path.
func UpdateDiscoveredSkill(skill Skill, content string) error {
	caps, err := SkillCapabilities(skill)
	if err != nil {
		return err
	}
	if !caps.CanEdit {
		return fmt.Errorf("%w: %s", ErrSkillNotEditable, skill.Name)
	}
	content = strings.TrimSpace(content)
	if content == "" {
		return fmt.Errorf("skill content is required")
	}
	fm, err := parseFrontmatter(content)
	if err != nil {
		return fmt.Errorf("invalid SKILL.md: %w", err)
	}
	if strings.TrimSpace(fm.Name) == "" || strings.TrimSpace(fm.Description) == "" {
		return fmt.Errorf("SKILL.md frontmatter must include name and description")
	}
	if strings.TrimSpace(fm.Name) != skill.Name {
		return fmt.Errorf("frontmatter name %q must match skill name %q", fm.Name, skill.Name)
	}
	if strings.TrimSpace(skill.Path) == "" {
		return fmt.Errorf("skill %q has no path", skill.Name)
	}
	return os.WriteFile(filepath.Join(skill.Path, "SKILL.md"), []byte(content), 0o644)
}
