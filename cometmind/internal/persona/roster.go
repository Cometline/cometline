package persona

import (
	"embed"
	"strconv"
	"strings"
)

//go:embed souls/*.md
var souls embed.FS

type builtin struct {
	id, name, job, avatarToken string
	// permanent built-ins are always members. Others install from the catalog.
	permanent bool
}

var builtins = []builtin{
	{id: DefaultID, name: "Orb", job: "Hands work out only when another job matches", avatarToken: "f:circle:cobalt", permanent: true},
	{id: LegacyID, name: "Minako", avatarToken: "f:minako:cobalt"},
	{id: "souma", name: "Souma", avatarToken: "f:souma:cobalt"},
}

func findBuiltin(id string) (builtin, bool) {
	for _, b := range builtins {
		if b.id == id {
			return b, true
		}
	}
	return builtin{}, false
}

func isBuiltin(id string) bool {
	_, ok := findBuiltin(id)
	return ok
}

func (b builtin) soul() string {
	raw, err := souls.ReadFile("souls/" + b.id + ".md")
	if err != nil {
		panic("persona: missing embedded SOUL for " + b.id)
	}
	return string(raw)
}

// DefaultPeople is the roster of a runtime with no saved profiles.
func DefaultPeople() []Person {
	return people(buildRoster(nil).Members)
}

func people(members []Persona) []Person {
	out := make([]Person, 0, len(members))
	for _, m := range members {
		out = append(out, Person{ID: m.ID, Name: m.Name, Job: strings.TrimSpace(m.Job)})
	}
	return out
}

func complete(id string, saved *Profile) Persona {
	b, builtinKnown := findBuiltin(id)
	member := b.permanent || saved != nil
	p := Persona{
		ID:          id,
		Name:        b.name,
		Job:         b.job,
		AvatarToken: b.avatarToken,
		CanDelete:   member && !b.permanent,
		CanReset:    b.permanent,
		CanInstall:  builtinKnown && !member,
		Builtin:     builtinKnown,
	}
	if !builtinKnown {
		p.Name = id
		p.AvatarToken = "f:" + defaultFaceShape(id) + ":cobalt"
	}
	if saved == nil {
		return p
	}
	p.Name, p.Job, p.Saved, p.CreatedAt = saved.Name, saved.Job, true, saved.CreatedAt
	if saved.AvatarToken != "" || saved.AvatarRevision != "" {
		p.AvatarToken = saved.AvatarToken
		if saved.AvatarToken == "" {
			p.AvatarRevision = saved.AvatarRevision
		}
	}
	return p
}

func buildRoster(profiles []Profile) Roster {
	saved := make(map[string]*Profile, len(profiles))
	order := make([]string, 0, len(profiles))
	for i := range profiles {
		if _, dup := saved[profiles[i].ID]; dup {
			continue
		}
		saved[profiles[i].ID] = &profiles[i]
		order = append(order, profiles[i].ID)
	}
	r := Roster{DefaultID: DefaultID, Members: []Persona{}, Spaces: []Persona{}, Preferences: map[string]Preferences{}}
	for _, b := range builtins {
		p := complete(b.id, saved[b.id])
		r.Spaces = append(r.Spaces, p)
		if b.permanent {
			r.Members = append(r.Members, p)
		}
	}
	for _, id := range order {
		b, known := findBuiltin(id)
		p := complete(id, saved[id])
		if !known {
			r.Spaces = append(r.Spaces, p)
		}
		if !b.permanent {
			r.Members = append(r.Members, p)
		}
	}
	return r
}

func findProfile(profiles []Profile, id string) *Profile {
	for i := range profiles {
		if profiles[i].ID == id {
			return &profiles[i]
		}
	}
	return nil
}

// liveSoul returns the exact stored or shipped SOUL text of a space.
func liveSoul(profiles []Profile, id string) (string, bool) {
	if soul, ok := savedSoul(profiles, id); ok {
		return soul, true
	}
	if b, ok := findBuiltin(id); ok {
		return b.soul(), true
	}
	return "", false
}

// savedSoul returns the SOUL stored for id, if it has one of its own.
func savedSoul(profiles []Profile, id string) (string, bool) {
	p := findProfile(profiles, id)
	if p == nil || (strings.TrimSpace(p.Soul) == "" && isBuiltin(id)) {
		return "", false
	}
	return p.Soul, true
}

// Slug turns a name or requested id into a path-safe persona id.
func Slug(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	var b strings.Builder
	dash := false
	for _, r := range value {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			dash = false
			continue
		}
		if b.Len() > 0 && !dash {
			b.WriteByte('-')
			dash = true
		}
	}
	out := strings.Trim(b.String(), "-")
	if len(out) > 48 {
		out = strings.Trim(out[:48], "-")
	}
	return out
}

func nextID(requested, name string, profiles []Profile, now int64) string {
	if requested != "" {
		return requested
	}
	taken := func(id string) bool { return isBuiltin(id) || findProfile(profiles, id) != nil }
	base := Slug(name)
	if base == "" {
		base = "persona"
	}
	if !taken(base) {
		return base
	}
	for i := 2; i < 1000; i++ {
		if candidate := base + "-" + strconv.Itoa(i); !taken(candidate) {
			return candidate
		}
	}
	return base + "-" + strconv.FormatInt(now, 10)
}
