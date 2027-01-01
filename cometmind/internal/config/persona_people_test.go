package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPeopleOmitsUninstalledCatalogPersona(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	raw := []byte(`{"app":{"personas":{"custom":[{"id":"minako","name":"Minako","job":"Cometline repo work"}]}}}`)
	if err := os.WriteFile(filepath.Join(dir, "cometline-desktop.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}
	ids := map[string]string{}
	for _, person := range People() {
		ids[person.ID] = person.Job
	}
	if ids["minako"] != "Cometline repo work" {
		t.Fatalf("people = %#v, want installed minako", ids)
	}
	if _, ok := ids["souma"]; ok {
		t.Fatalf("uninstalled souma is listed: %#v", ids)
	}
}

func TestPeopleGivesOrbTheMainAgentJob(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	people := People()
	if len(people) != 1 || people[0].ID != "orb" || people[0].Job != "Keeps the roster, and hands work out only when another job matches" {
		t.Fatalf("People() = %#v, want orb's handoff job", people)
	}
}

func TestPeopleIncludesOrbAndCustomJob(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	raw := []byte(`{"app":{"personas":{"custom":[{"id":"orb","name":"Orb","job":"daily chat"},{"id":"kitty","name":"Kitty","job":"merge a green PR"}]}}}`)
	if err := os.WriteFile(filepath.Join(dir, "cometline-desktop.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}

	people := People()
	if len(people) != 2 {
		t.Fatalf("People() = %#v, want orb and kitty", people)
	}
	if people[0].ID != "orb" || people[0].Job != "daily chat" {
		t.Fatalf("first person = %#v, want orb with job", people[0])
	}
	last := people[len(people)-1]
	if last.ID != "kitty" || last.Job != "merge a green PR" {
		t.Fatalf("custom person = %#v, want kitty with job", last)
	}
}

func TestPeopleKeepsExplicitEmptyOrbJob(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	raw := []byte(`{"app":{"personas":{"custom":[{"id":"orb","name":"Orb","job":""}],"preferences":{"orb":{}}}}}`)
	if err := os.WriteFile(filepath.Join(dir, "cometline-desktop.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}
	people := People()
	if len(people) != 1 || people[0].ID != "orb" || people[0].Job != "" {
		t.Fatal("expected a single Orb with its job still cleared")
	}
}
