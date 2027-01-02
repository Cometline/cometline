package runtime

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/skills"
)

func skillDoc(name, desc string) string {
	return "---\nname: " + name + "\ndescription: " + desc + "\nmetadata:\n  cometline:\n    origin: self-improvement\n---\n\n# Workflow\n\n1. Run the checks.\n"
}

func toolCallChunk(index int, name string, args any) string {
	raw, _ := json.Marshal(args)
	quoted, _ := json.Marshal(string(raw))
	return fmt.Sprintf("data: {\"choices\":[{\"index\":0,\"delta\":{\"tool_calls\":[{\"index\":%d,\"id\":\"call_%d\",\"type\":\"function\",\"function\":{\"name\":%q,\"arguments\":%s}}]}}]}\n\n", index, index, name, quoted)
}

func TestCuratorMergeArchivesAbsorbedSkills(t *testing.T) {
	var requests atomic.Int32
	rt, _ := modelRuntime(t, func(_ *http.Request, body string) string {
		if !strings.Contains(body, "Self-improvement skills:") {
			t.Errorf("merge prompt missing: %s", body)
		}
		if requests.Add(1) > 1 {
			return stopStream
		}
		return toolCallChunk(0, "write_skill", map[string]any{"name": "ship-checklist", "content": skillDoc("ship-checklist", "Ship a reviewed change"), "overwrite": true}) +
			toolCallChunk(1, "report_merged_skills", map[string]any{"target": "ship-checklist", "absorbed": []string{"release-steps"}}) +
			"data: {\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"tool_calls\"}]}\n\ndata: [DONE]\n\n"
	})
	root, err := skills.MirrorRoot()
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"ship-checklist", "release-steps"} {
		dir := filepath.Join(root, name)
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "SKILL.md"), []byte(skillDoc(name, "Steps for "+name)), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	ctx := context.Background()
	if err := rt.Curator.Sync(ctx); err != nil {
		t.Fatal(err)
	}
	sub := rt.Events.Subscribe()
	defer sub.Close()

	if err := rt.runCuratorMerge(ctx); err != nil {
		t.Fatal(err)
	}

	if status, _ := rt.Curator.Lookup(ctx, "release-steps"); status != skills.CuratorStatusArchived {
		t.Fatalf("absorbed skill status = %q, want archived", status)
	}
	select {
	case ev := <-sub.Events:
		if ev.Kind != event.KindSkillCuratorMerged || ev.CuratorTarget != "ship-checklist" || !slices.Equal(ev.CuratorSources, []string{"release-steps"}) {
			t.Fatalf("event = %+v", ev)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("missing skill_curator_merged")
	}
	var left int
	if err := rt.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM sessions`).Scan(&left); err != nil {
		t.Fatal(err)
	}
	if left != 0 {
		t.Fatalf("%d merge sessions left behind", left)
	}
}
