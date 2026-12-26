package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

// SystemPromptPathForSpace reads only Electron's resolved paths, never the
// foreground selection. Electron replaces the file atomically without a reload.
func (c *Config) SystemPromptPathForSpace(personaID string) (string, error) {
	if override := strings.TrimSpace(os.Getenv("COMETMIND_SYSTEM_PROMPT_PATH")); override != "" {
		return override, nil
	}
	path, err := paths.DesktopSettingsPath()
	if err != nil {
		return "", err
	}
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return c.SystemPromptPath, nil
	}
	if err != nil {
		return "", fmt.Errorf("read persona prompt paths: %w", err)
	}
	var desktop struct {
		Paths map[string]string `json:"systemPromptPaths"`
	}
	if err := json.Unmarshal(raw, &desktop); err != nil {
		return "", fmt.Errorf("decode persona prompt paths: %w", err)
	}
	if desktop.Paths == nil {
		return c.SystemPromptPath, nil
	}
	personaID = strings.TrimSpace(personaID)
	if personaID == "" {
		personaID = "minako"
	}
	prompt, ok := desktop.Paths[personaID]
	if !ok {
		return "", fmt.Errorf("no system prompt configured for persona %q", personaID)
	}
	return prompt, nil
}

// Person is one persona the runtime can address.
type Person struct {
	ID   string
	Name string
	Job  string
}

// People lists builtin and custom personas with display names from desktop settings.
func People() []Person {
	people := []Person{{ID: "orb", Name: "Orb", Job: "Keeps the roster, and hands work out only when another job matches"}}
	path, err := paths.DesktopSettingsPath()
	if err != nil {
		return people
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return people
	}
	var desktop struct {
		App struct {
			Personas struct {
				Custom []struct {
					ID   string `json:"id"`
					Name string `json:"name"`
					Job  string `json:"job"`
				} `json:"custom"`
			} `json:"personas"`
		} `json:"app"`
	}
	if json.Unmarshal(raw, &desktop) != nil {
		return people
	}
	index := map[string]int{"orb": 0}
	for _, custom := range desktop.App.Personas.Custom {
		id := strings.TrimSpace(custom.ID)
		name := strings.TrimSpace(custom.Name)
		job := strings.TrimSpace(custom.Job)
		if id == "" || name == "" {
			continue
		}
		if i, ok := index[id]; ok {
			people[i].Name = name
			people[i].Job = job
			continue
		}
		index[id] = len(people)
		people = append(people, Person{ID: id, Name: name, Job: job})
	}
	return people
}

// PersonName returns the display name for a persona id.
func PersonName(personaID string) string {
	personaID = strings.TrimSpace(personaID)
	if personaID == "" {
		personaID = "minako"
	}
	for _, person := range People() {
		if person.ID == personaID {
			return person.Name
		}
	}
	return personaID
}
