package persona

import (
	"bytes"
	"encoding/json"
	"reflect"
	"regexp"
	"slices"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/settingsapply"
)

// Preferences are one persona's overrides of runtime-wide defaults.
type Preferences struct {
	DefaultModel  *Model   `json:"default_model,omitempty"`
	Glow          *Glow    `json:"glow,omitempty"`
	Discord       *Discord `json:"discord,omitempty"`
	LegacyModelID string   `json:"legacy_model_id,omitempty"`
	ModelImported bool     `json:"model_imported,omitempty"`
}

// Model pins a provider and model.
type Model struct {
	ProviderID string `json:"provider_id"`
	ModelID    string `json:"model_id"`
}

// Glow is the composer appearance of a persona's space.
type Glow struct {
	PresetID     string      `json:"preset_id"`
	GlowColor    string      `json:"glow_color"`
	RingColor    string      `json:"ring_color"`
	CustomPreset *GlowColors `json:"custom_preset,omitempty"`
}

// GlowColors is a pair of composer colors.
type GlowColors struct {
	GlowColor string `json:"glow_color"`
	RingColor string `json:"ring_color"`
}

// Discord configures the gateway that speaks for one persona.
type Discord struct {
	Enabled         bool     `json:"enabled"`
	BotToken        string   `json:"bot_token"`
	BotTokenEnv     string   `json:"bot_token_env"`
	ProviderID      string   `json:"provider_id"`
	ModelID         string   `json:"model_id"`
	AllowedUsers    []string `json:"allowed_users"`
	AllowedChannels []string `json:"allowed_channels"`
	RequireMention  bool     `json:"require_mention"`
	WorkspacePath   string   `json:"workspace_path"`
}

func (d Discord) normalized() Discord {
	if d.AllowedUsers == nil {
		d.AllowedUsers = []string{}
	}
	if d.AllowedChannels == nil {
		d.AllowedChannels = []string{}
	}
	return d
}

// Field is a patch value that may be absent, null (clear), or set.
type Field[T any] struct {
	Present bool
	Value   *T
}

// Set returns a present field holding v.
func Set[T any](v T) Field[T] { return Field[T]{Present: true, Value: &v} }

// Clear returns a present field that removes the stored value.
func Clear[T any]() Field[T] { return Field[T]{Present: true} }

// UnmarshalJSON records presence and rejects unknown nested fields.
func (f *Field[T]) UnmarshalJSON(raw []byte) error {
	f.Present, f.Value = true, nil
	if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		return nil
	}
	var v T
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&v); err != nil {
		return err
	}
	f.Value = &v
	return nil
}

// PreferenceChanges is a partial update, or the values an update expects.
type PreferenceChanges struct {
	DefaultModel Field[Model]   `json:"default_model"`
	Glow         Field[Glow]    `json:"glow"`
	Discord      Field[Discord] `json:"discord"`
}

// UnmarshalJSON treats an omitted bot token as a request to keep the stored one.
func (c *PreferenceChanges) UnmarshalJSON(raw []byte) error {
	type plain PreferenceChanges
	var decoded plain
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&decoded); err != nil {
		return err
	}
	if decoded.Discord.Value != nil {
		var probe struct {
			Discord struct {
				BotToken *string `json:"bot_token"`
			} `json:"discord"`
		}
		if err := json.Unmarshal(raw, &probe); err != nil {
			return err
		}
		if probe.Discord.BotToken == nil {
			decoded.Discord.Value.BotToken = settingsapply.SecretSentinel
		}
	}
	*c = PreferenceChanges(decoded)
	return nil
}

// PreferencePatch changes some preferences of one persona.
type PreferencePatch struct {
	Changes PreferenceChanges `json:"changes"`
	// Expected rejects the patch when a changed field no longer matches.
	Expected PreferenceChanges `json:"expected"`
	// ImportKey marks a one-time import of a model choice a client kept locally.
	ImportKey string `json:"import_key,omitempty"`
}

var glowPresets = []string{"clay", "blue", "rose", "custom"}

func (c PreferenceChanges) validate() error {
	if m := c.DefaultModel.Value; m != nil && (m.ProviderID == "" || m.ModelID == "") {
		return invalid("A default model needs a provider and a model.")
	}
	if g := c.Glow.Value; g != nil && !slices.Contains(glowPresets, g.PresetID) {
		return invalid("Unknown glow preset.")
	}
	if d := c.Discord.Value; d != nil {
		*d = d.normalized()
	}
	return nil
}

// Redacted returns a copy that is safe to send to clients.
func (r Roster) Redacted() Roster {
	prefs := make(map[string]Preferences, len(r.Preferences))
	for id, p := range r.Preferences {
		if p.Discord != nil {
			d := redactDiscord(*p.Discord)
			p.Discord = &d
		}
		prefs[id] = p
	}
	r.Preferences = prefs
	return r
}

func redactDiscord(d Discord) Discord {
	d = d.normalized()
	if strings.TrimSpace(d.BotToken) != "" {
		d.BotToken = settingsapply.SecretSentinel
	}
	if settingsapply.LooksLikeDiscordToken(d.BotTokenEnv) {
		d.BotTokenEnv = settingsapply.SecretSentinel
	}
	return d
}

func stale[T any](change, expected Field[T], current *T) bool {
	return change.Present && expected.Present && !reflect.DeepEqual(current, expected.Value)
}

// applyPatch returns the next preferences. changed is false when a model
// import has nothing to do.
func applyPatch(current Preferences, patch PreferencePatch) (next Preferences, changed bool, err error) {
	changes, expected := patch.Changes, patch.Expected
	if err := changes.validate(); err != nil {
		return current, false, err
	}
	if expected.Discord.Value != nil {
		*expected.Discord.Value = expected.Discord.Value.normalized()
	}
	if key := patch.ImportKey; key != "" {
		model := changes.DefaultModel.Value
		if current.DefaultModel != nil || (current.ModelImported && (current.LegacyModelID != key || model == nil)) {
			return current, false, nil
		}
		if changes.Glow.Present || changes.Discord.Present || !changes.DefaultModel.Present {
			return current, false, invalid("Invalid model import.")
		}
		if model != nil && model.ProviderID+":"+model.ModelID != key {
			return current, false, invalid("Mismatched legacy model.")
		}
	}

	var stored *Discord
	if current.Discord != nil {
		d := current.Discord.normalized()
		stored = &d
	}
	seen := stored
	if stored != nil && expected.Discord.Value != nil && settingsapply.IsSecretSentinel(expected.Discord.Value.BotToken) {
		d := redactDiscord(*stored)
		if d.BotToken != "" {
			d.BotToken = expected.Discord.Value.BotToken
		}
		seen = &d
	}
	if stale(changes.DefaultModel, expected.DefaultModel, current.DefaultModel) ||
		stale(changes.Glow, expected.Glow, current.Glow) ||
		stale(changes.Discord, expected.Discord, seen) {
		return current, false, conflict("Persona preferences changed.")
	}

	next = current
	if changes.DefaultModel.Present {
		next.ModelImported = true
		next.LegacyModelID = ""
		next.DefaultModel = changes.DefaultModel.Value
		if next.DefaultModel == nil && patch.ImportKey != "" {
			next.LegacyModelID = patch.ImportKey
		}
	}
	if changes.Glow.Present {
		next.Glow = changes.Glow.Value
	}
	if changes.Discord.Present {
		next.Discord = changes.Discord.Value
		if next.Discord != nil {
			d := *next.Discord
			var prev Discord
			if stored != nil {
				prev = *stored
			}
			if settingsapply.IsSecretSentinel(d.BotToken) {
				d.BotToken = prev.BotToken
			}
			if settingsapply.IsSecretSentinel(d.BotTokenEnv) {
				d.BotTokenEnv = prev.BotTokenEnv
			}
			next.Discord = &d
		}
	}
	return next, true, nil
}

var glowColors = map[string]GlowColors{
	"clay": {GlowColor: "#935353", RingColor: "#727374"},
	"blue": {GlowColor: "#64b6f4", RingColor: "#4a9de8"},
	"rose": {GlowColor: "#f43f5e", RingColor: "#fb7185"},
}

var hexColor = regexp.MustCompile(`^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$`)

func normalizeHex(value, fallback string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	if !hexColor.MatchString(value) {
		return fallback
	}
	if len(value) == 4 {
		r, g, b := value[1:2], value[2:3], value[3:4]
		return "#" + r + r + g + g + b + b
	}
	return value
}

func normalizeColors(c GlowColors) GlowColors {
	def := glowColors["clay"]
	return GlowColors{GlowColor: normalizeHex(c.GlowColor, def.GlowColor), RingColor: normalizeHex(c.RingColor, def.RingColor)}
}

// normalizeGlow completes a glow saved by an older desktop release.
func normalizeGlow(g Glow) Glow {
	colors := normalizeColors(GlowColors{GlowColor: g.GlowColor, RingColor: g.RingColor})
	matched := ""
	for _, id := range glowPresets[:3] {
		if glowColors[id] == colors {
			matched = id
		}
	}
	var custom *GlowColors
	if g.CustomPreset != nil {
		c := normalizeColors(*g.CustomPreset)
		custom = &c
	} else if matched == "" {
		custom = &colors
	}
	preset := g.PresetID
	if !slices.Contains(glowPresets, preset) {
		preset = matched
		if preset == "" {
			preset = "clay"
		}
	}
	if preset == "custom" {
		if custom == nil {
			custom = &colors
		}
		return Glow{PresetID: preset, GlowColor: custom.GlowColor, RingColor: custom.RingColor, CustomPreset: custom}
	}
	c := glowColors[preset]
	return Glow{PresetID: preset, GlowColor: c.GlowColor, RingColor: c.RingColor, CustomPreset: custom}
}
