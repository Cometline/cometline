package persona

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/logging"
	"go.uber.org/zap"
)

const stateRevision = "revision"

var errNoChange = errors.New("no change")

// Service is the only writer of persona state.
type Service struct {
	store Store
	now   func() time.Time

	mu        sync.Mutex
	listeners []func(Change)
	seen      int64
	fallback  string
}

// New returns a Service over store.
func New(store Store) *Service {
	return &Service{store: store, now: time.Now}
}

// OnChange registers fn to run after each committed write, outside the
// transaction. fn must not fail the write that triggered it.
func (s *Service) OnChange(fn func(Change)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.listeners = append(s.listeners, fn)
}

func (s *Service) notify(c Change) {
	s.mu.Lock()
	listeners := slices.Clone(s.listeners)
	s.mu.Unlock()
	for _, fn := range listeners {
		fn(c)
	}
}

// update runs fn in a transaction, bumps the revision, and notifies. fn
// returns errNoChange to finish without writing.
func (s *Service) update(ctx context.Context, fn func(Tx) (Change, error)) error {
	var change Change
	var rev int64
	err := s.store.Update(ctx, func(tx Tx) error {
		var err error
		if change, err = fn(tx); err != nil {
			return err
		}
		if rev, err = tx.State(stateRevision); err != nil {
			return err
		}
		rev++
		return tx.SetState(stateRevision, rev)
	})
	if errors.Is(err, errNoChange) {
		return nil
	}
	if err != nil {
		return err
	}
	s.mu.Lock()
	s.seen = max(s.seen, rev)
	s.mu.Unlock()
	s.notify(change)
	return nil
}

// Watch reports writes made by other processes sharing the store, such as a
// gateway process, until ctx ends.
func (s *Service) Watch(ctx context.Context, every time.Duration) {
	read := func() (int64, error) {
		var rev int64
		err := s.store.View(ctx, func(r Reader) (err error) {
			rev, err = r.State(stateRevision)
			return err
		})
		return rev, err
	}
	last, _ := read()
	tick := time.NewTicker(every)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			rev, err := read()
			if err != nil || rev == last {
				continue
			}
			last = rev
			s.mu.Lock()
			own := rev == s.seen
			s.mu.Unlock()
			if !own {
				s.notify(Change{Discord: true})
			}
		}
	}
}

func readRoster(r Reader) (Roster, error) {
	profiles, err := r.Profiles()
	if err != nil {
		return Roster{}, err
	}
	roster := buildRoster(profiles)
	if roster.Preferences, err = r.Preferences(); err != nil {
		return Roster{}, err
	}
	if roster.Revision, err = r.State(stateRevision); err != nil {
		return Roster{}, err
	}
	return roster, nil
}

// Roster returns the current roster with stored secrets. Call Redacted
// before sending it to a client.
func (s *Service) Roster(ctx context.Context) (Roster, error) {
	var roster Roster
	err := s.store.View(ctx, func(r Reader) (err error) {
		roster, err = readRoster(r)
		return err
	})
	return roster, err
}

// People lists installed personas for prompts and handoffs. A read failure
// degrades to the default roster.
func (s *Service) People() []Person {
	var out []Person
	err := s.store.View(context.Background(), func(r Reader) error {
		profiles, err := r.Profiles()
		if err != nil {
			return err
		}
		out = people(buildRoster(profiles).Members)
		return nil
	})
	if err != nil {
		logging.L().Warn("persona.people_failed", zap.Error(err))
		return DefaultPeople()
	}
	return out
}

// Soul returns the SOUL text of an addressable space.
func (s *Service) Soul(ctx context.Context, id string) (string, error) {
	var soul string
	err := s.store.View(ctx, func(r Reader) error {
		profiles, err := r.Profiles()
		if err != nil {
			return err
		}
		var ok bool
		if soul, ok = liveSoul(profiles, id); !ok {
			return errUnknownSpace(id)
		}
		return nil
	})
	return soul, err
}

// Prompt returns the system prompt a session owned by id runs with.
func (s *Service) Prompt(ctx context.Context, id string) (string, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		id = LegacyID
	}
	soul, err := s.Soul(ctx, id)
	return strings.TrimSpace(soul), err
}

// SetFallbackSoul sets the SOUL that replaces the shipped one for every
// persona without a saved SOUL.
func (s *Service) SetFallbackSoul(soul string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.fallback = strings.TrimSpace(soul)
}

func (s *Service) fallbackSoul() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.fallback
}

// effectiveSoul is the SOUL sessions of id run with.
func (s *Service) effectiveSoul(profiles []Profile, id string) string {
	if _, saved := savedSoul(profiles, id); !saved {
		if fallback := s.fallbackSoul(); fallback != "" {
			return fallback
		}
	}
	soul, _ := liveSoul(profiles, id)
	return soul
}

// PromptOr is Prompt, except that fallback replaces the shipped SOUL of a
// persona without a saved SOUL.
func (s *Service) PromptOr(ctx context.Context, id, fallback string) (string, error) {
	if fallback == "" {
		return s.Prompt(ctx, id)
	}
	id = strings.TrimSpace(id)
	if id == "" {
		id = LegacyID
	}
	soul := fallback
	err := s.store.View(ctx, func(r Reader) error {
		profiles, err := r.Profiles()
		if saved, ok := savedSoul(profiles, id); ok {
			soul = saved
		}
		return err
	})
	return strings.TrimSpace(soul), err
}

// Avatar returns the uploaded image of a persona.
func (s *Service) Avatar(ctx context.Context, id string) (Avatar, error) {
	var avatar Avatar
	err := s.store.View(ctx, func(r Reader) error {
		var ok bool
		var err error
		if avatar, ok, err = r.Avatar(id); err != nil {
			return err
		}
		if !ok {
			return notFound("Avatar image not found")
		}
		return nil
	})
	return avatar, err
}

// Save creates or edits a profile.
func (s *Service) Save(ctx context.Context, req SaveRequest) (Persona, error) {
	var saved Persona
	err := s.update(ctx, func(tx Tx) (Change, error) {
		var err error
		saved, err = s.save(tx, req)
		return Change{PersonaID: saved.ID}, err
	})
	return saved, err
}

// Installed reports whether id is a roster member.
func (s *Service) Installed(ctx context.Context, id string) bool {
	err := s.store.View(ctx, func(r Reader) error {
		_, _, err := member(r, id)
		return err
	})
	return err == nil
}

// AgentChange is a profile change one persona's agent asks for. An empty
// Name or Soul keeps the current value of an existing member.
type AgentChange struct {
	ID, Name, Soul string
	Job            *string
}

// SaveFromAgent applies a change requested by the agent of caller, an
// installed persona. Any member may create personas and edit itself or
// others, except that only the permanent persona edits itself. Avatars are
// out of reach. A replaced SOUL goes to history in the same transaction.
func (s *Service) SaveFromAgent(ctx context.Context, caller string, c AgentChange) (Person, error) {
	target := Slug(c.ID)
	if target == "" {
		target = Slug(c.Name)
	}
	if target == "" {
		return Person{}, invalid("a persona id or name is required")
	}
	if b, _ := findBuiltin(target); b.permanent && caller != target {
		return Person{}, invalid("only " + target + " can edit itself")
	}
	size := len(target) + len(c.Name) + len(c.Soul)
	if c.Job != nil {
		size += len(*c.Job)
	}
	if size > MaxAgentChangeBytes {
		return Person{}, invalid("persona change exceeds the 1 MiB limit")
	}
	var saved Persona
	err := s.update(ctx, func(tx Tx) (Change, error) {
		_, profiles, err := member(tx, caller)
		if errors.Is(err, ErrNotFound) {
			return Change{}, notFound("only an installed persona can save a persona")
		}
		if err != nil {
			return Change{}, err
		}
		req := SaveRequest{ID: target, Name: strings.TrimSpace(c.Name), Soul: strings.TrimSpace(c.Soul), Job: c.Job}
		if current, ok := buildRoster(profiles).FindMember(target); ok {
			live := s.effectiveSoul(profiles, target)
			if req.Name == "" {
				req.Name = current.Name
			}
			_, hasSoul := savedSoul(profiles, target)
			switch {
			case !hasSoul && (req.Soul == "" || req.Soul == strings.TrimSpace(live)):
				req.Soul, req.inheritSoul = "", true
			case req.Soul == "":
				req.Soul = live
			default:
				if err := s.keepSoul(tx, target, live, req.Soul); err != nil {
					return Change{}, err
				}
			}
		}
		saved, err = s.save(tx, req)
		return Change{PersonaID: saved.ID}, err
	})
	if err != nil {
		return Person{}, err
	}
	return Person{ID: saved.ID, Name: saved.Name, Job: saved.Job}, nil
}

// Install adds a catalog persona with its shipped SOUL and face.
func (s *Service) Install(ctx context.Context, id string) (Persona, error) {
	b, ok := findBuiltin(id)
	if !ok {
		return Persona{}, notFound("Persona is not in the catalog.")
	}
	return s.Save(ctx, installRequest(b))
}

func installRequest(b builtin) SaveRequest {
	return SaveRequest{ID: b.id, Name: b.name, Soul: b.soul(), AvatarToken: &b.avatarToken, InstallOnly: true}
}

func (s *Service) save(tx Tx, req SaveRequest) (Persona, error) {
	name, soul := strings.TrimSpace(req.Name), strings.TrimSpace(req.Soul)
	if name == "" {
		return Persona{}, invalid("Persona name is required.")
	}
	if soul == "" && !req.inheritSoul {
		return Persona{}, invalid("SOUL.md content is required.")
	}
	if req.AvatarToken != nil && !validAvatarToken(*req.AvatarToken) {
		return Persona{}, invalid("Invalid avatar token.")
	}
	var image *Avatar
	if req.AvatarDataURL != nil {
		if req.AvatarToken != nil && *req.AvatarToken != "" {
			return Persona{}, invalid("Choose one avatar type.")
		}
		decoded, err := decodeAvatar(*req.AvatarDataURL)
		if err != nil {
			return Persona{}, err
		}
		image = &decoded
	}

	profiles, err := tx.Profiles()
	if err != nil {
		return Persona{}, err
	}
	now := s.now().UnixMilli()
	id := nextID(Slug(req.ID), name, profiles, now)
	existing := findProfile(profiles, id)
	switch {
	case req.RequireExisting && existing == nil:
		return Persona{}, notFound("Persona not found.")
	case req.InstallOnly && existing != nil:
		return Persona{}, conflict("Persona already installed.")
	}
	storedJob := ""
	if existing != nil {
		storedJob = existing.Job
	}
	if req.Job != nil && req.ExpectedJob != nil && *req.ExpectedJob != storedJob {
		return Persona{}, conflict("Persona job changed.")
	}

	next := Profile{ID: id, CreatedAt: now, Job: complete(id, nil).Job}
	if existing != nil {
		next = *existing
	}
	next.Name, next.Soul = name, soul+"\n"
	if req.inheritSoul {
		next.Soul = ""
	}
	if req.Job != nil {
		next.Job = strings.TrimSpace(*req.Job)
	}
	switch {
	case image != nil:
		next.AvatarToken, next.AvatarRevision = "", image.Revision
		if err := tx.PutAvatar(id, *image); err != nil {
			return Persona{}, err
		}
	case req.AvatarToken != nil:
		next.AvatarToken = sanitizeAvatarToken(*req.AvatarToken)
		if next.AvatarToken != "" && next.AvatarRevision != "" {
			next.AvatarRevision = ""
			if err := tx.DeleteAvatar(id); err != nil {
				return Persona{}, err
			}
		}
	}
	if err := tx.PutProfile(next); err != nil {
		return Persona{}, fmt.Errorf("save persona: %w", err)
	}
	return complete(id, &next), nil
}

func dropProfile(tx Tx, id string) error {
	return errors.Join(tx.DeleteProfile(id), tx.DeleteAvatar(id), tx.DeleteHistory(id))
}

// Reset restores a built-in's shipped profile and keeps its preferences.
func (s *Service) Reset(ctx context.Context, id string) error {
	id = Slug(id)
	if !isBuiltin(id) {
		return invalid("Persona is not built in.")
	}
	return s.update(ctx, func(tx Tx) (Change, error) {
		return Change{PersonaID: id}, dropProfile(tx, id)
	})
}

// Delete removes an installed persona and everything stored for it.
func (s *Service) Delete(ctx context.Context, id string) error {
	id = Slug(id)
	if id == "" {
		return invalid("Invalid persona id.")
	}
	return s.update(ctx, func(tx Tx) (Change, error) {
		roster, err := readRoster(tx)
		if err != nil {
			return Change{}, err
		}
		member, ok := roster.FindMember(id)
		if !ok {
			return Change{}, notFound("Persona not found.")
		}
		if !member.CanDelete {
			return Change{}, invalid("Orb cannot be deleted.")
		}
		change := Change{PersonaID: id, Discord: roster.Preferences[id].Discord != nil}
		return change, errors.Join(dropProfile(tx, id), tx.DeletePreferences(id))
	})
}

// PatchPreferences changes some preferences of an installed persona and
// returns the resulting roster.
func (s *Service) PatchPreferences(ctx context.Context, id string, patch PreferencePatch) (Roster, error) {
	err := s.update(ctx, func(tx Tx) (Change, error) {
		roster, err := readRoster(tx)
		if err != nil {
			return Change{}, err
		}
		if _, ok := roster.FindMember(id); !ok {
			return Change{}, notFound("Space no longer exists.")
		}
		next, changed, err := applyPatch(roster.Preferences[id], patch)
		if err != nil {
			return Change{}, err
		}
		if !changed {
			return Change{}, errNoChange
		}
		return Change{PersonaID: id, Discord: patch.Changes.Discord.Present}, tx.PutPreferences(id, next)
	})
	if err != nil {
		return Roster{}, err
	}
	return s.Roster(ctx)
}

// DiscordConfig returns the stored gateway settings of one persona.
func (s *Service) DiscordConfig(ctx context.Context, id string) (Discord, error) {
	id = strings.TrimSpace(id)
	roster, err := s.Roster(ctx)
	if err != nil {
		return Discord{}, err
	}
	prefs, ok := roster.Preferences[id]
	if !ok {
		return Discord{}, notFound(fmt.Sprintf("no preferences stored for persona %q", id))
	}
	if prefs.Discord == nil {
		return Discord{}.normalized(), nil
	}
	return *prefs.Discord, nil
}

// Gateways returns the enabled Discord settings of every persona that has them.
func (s *Service) Gateways(ctx context.Context) (map[string]Discord, error) {
	roster, err := s.Roster(ctx)
	if err != nil {
		return nil, err
	}
	out := map[string]Discord{}
	for id, prefs := range roster.Preferences {
		if prefs.Discord != nil && prefs.Discord.Enabled {
			out[id] = *prefs.Discord
		}
	}
	return out, nil
}
