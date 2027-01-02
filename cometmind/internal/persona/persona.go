// Package persona owns who lives on a CometMind runtime: the roster, each
// persona's profile, SOUL, avatar, and preferences, and the review of SOUL
// proposals. The built-in personas and their shipped SOUL text are embedded,
// so a headless runtime has a working roster.
//
// Every write runs in one store transaction and then notifies subscribers.
// Which space a client has open is that client's own choice and is not kept
// here.
package persona

import (
	"errors"
	"fmt"
)

const (
	// DefaultID is the permanent persona that keeps the roster.
	DefaultID = "orb"
	// LegacyID owns sessions created before persona spaces existed.
	LegacyID = "minako"

	// MaxAvatarBytes bounds one uploaded avatar image.
	MaxAvatarBytes = 20 << 20
	// MaxProposalBytes bounds a proposed SOUL.
	MaxProposalBytes = 16 << 10
	// MaxAgentChangeBytes bounds a persona change made by an agent.
	MaxAgentChangeBytes = 1 << 20

	maxReasonRunes = 500
)

// Error kinds. Match them with errors.Is.
var (
	ErrInvalid  = errors.New("invalid persona request")
	ErrNotFound = errors.New("persona not found")
	ErrConflict = errors.New("persona conflict")

	ErrProposalTooLarge = invalid("proposed SOUL exceeds size limit")
)

// ruleError is a rejection whose message is shown to the user as written.
type ruleError struct {
	kind error
	msg  string
}

func (e *ruleError) Error() string { return e.msg }
func (e *ruleError) Unwrap() error { return e.kind }

func invalid(msg string) error  { return &ruleError{kind: ErrInvalid, msg: msg} }
func notFound(msg string) error { return &ruleError{kind: ErrNotFound, msg: msg} }
func conflict(msg string) error { return &ruleError{kind: ErrConflict, msg: msg} }

func errUnknownSpace(id string) error {
	return notFound(fmt.Sprintf("no system prompt configured for persona %q", id))
}

// Persona is one addressable space with its defaults filled in.
type Persona struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Job  string `json:"job"`
	// AvatarToken is a face or glyph token. Empty when an uploaded image is used.
	AvatarToken string `json:"avatar_token"`
	// AvatarRevision identifies the uploaded image. Empty when there is none.
	AvatarRevision string `json:"avatar_revision"`
	CanDelete      bool   `json:"can_delete"`
	CanReset       bool   `json:"can_reset"`
	CanInstall     bool   `json:"can_install"`
	// Saved reports whether the user stored a profile for this persona.
	Saved bool `json:"saved"`
	// CreatedAt is when the stored profile was created, in Unix milliseconds.
	CreatedAt int64 `json:"created_at"`
}

// Person is the part of a roster member that agents and handoffs use.
type Person struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Job  string `json:"job"`
}

// Roster is the persona state clients render.
type Roster struct {
	// Revision grows with every write.
	Revision int64 `json:"revision"`
	// DefaultID is the space to fall back to when a chosen one is gone.
	DefaultID string `json:"default_id"`
	// Members are the people the runtime offers: Orb, then saved profiles.
	Members []Persona `json:"members"`
	// Spaces are every addressable space: all built-ins, then saved profiles.
	// A built-in that is not installed still owns its legacy sessions.
	Spaces      []Persona              `json:"spaces"`
	Preferences map[string]Preferences `json:"preferences"`
}

// FindMember returns the installed persona with id.
func (r Roster) FindMember(id string) (Persona, bool) { return find(r.Members, id) }

// FindSpace returns the addressable space with id.
func (r Roster) FindSpace(id string) (Persona, bool) { return find(r.Spaces, id) }

func find(list []Persona, id string) (Persona, bool) {
	for _, p := range list {
		if p.ID == id {
			return p, true
		}
	}
	return Persona{}, false
}

// Avatar is an uploaded image.
type Avatar struct {
	MediaType string
	Revision  string
	Data      []byte
}

// Change describes one committed write.
type Change struct {
	PersonaID string
	// Discord reports that the write may change which gateways should run.
	Discord bool
}

// SaveRequest creates or edits a profile. Nil fields keep their stored value.
type SaveRequest struct {
	ID   string  `json:"id,omitempty"`
	Name string  `json:"name"`
	Soul string  `json:"soul"`
	Job  *string `json:"job,omitempty"`
	// ExpectedJob rejects the save when the stored job differs.
	ExpectedJob   *string `json:"expected_job,omitempty"`
	AvatarToken   *string `json:"avatar_token,omitempty"`
	AvatarDataURL *string `json:"avatar_data_url,omitempty"`
	// InstallOnly rejects the save when a profile already exists.
	InstallOnly bool `json:"install_only,omitempty"`
	// RequireExisting rejects the save when no profile exists.
	RequireExisting bool `json:"require_existing,omitempty"`
}
