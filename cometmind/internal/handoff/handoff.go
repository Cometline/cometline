// Package handoff lets one persona ask another persona on the same runtime.
//
// Ask validates a request, picks or opens the target chat, and hands the
// question to the turn lifecycle. It returns a pending card at once. When the
// target has answered, the result reaches the caller's session through the
// turn queue: mid-turn when the caller is running, otherwise in a follow-up
// turn. Handoffs made while answering, or while reading a result, belong to
// the same dialogue and share its hop limit.
package handoff

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync"

	"github.com/Cometline/cometline/cometmind/internal/handoff/contract"
	"github.com/Cometline/cometline/cometmind/internal/id"
	"github.com/Cometline/cometline/cometmind/internal/persona"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/turn"
)

// Request and Card are defined in a leaf package so the tool adapter below
// the turn lifecycle can share them.
type (
	Request = contract.Request
	Card    = contract.Card
)

// ErrLimit means the dialogue has used all of its hops.
var ErrLimit = errors.New("handoff limit reached")

// invalidError rejects a request the caller can correct.
type invalidError string

func (e invalidError) Error() string { return string(e) }

const (
	errNoPersona    invalidError = "to_persona_id is required"
	errNoText       invalidError = "text is required"
	errNoFileID     invalidError = "file id is required"
	errForeignFile  invalidError = "file is not owned by the calling session"
	errSameSpace    invalidError = "handoff requires another space"
	errUnknownSpace invalidError = "persona is not installed"
)

// IsInvalid reports whether err rejects the request itself.
func IsInvalid(err error) bool {
	var invalid invalidError
	return errors.As(err, &invalid) || errors.Is(err, session.ErrSpaceMismatch)
}

// Deps are the collaborators of a Service.
type Deps struct {
	Sessions *session.Service
	Turns    *turn.Service
	// People lists installed personas. Nil lists only Orb.
	People func() []persona.Person
	// Supervisor tracks deliveries so shutdown can wait for them. Optional.
	Supervisor turn.Supervisor
}

// Service accepts handoffs and delivers their results.
type Service struct {
	sessions *session.Service
	turns    *turn.Service
	people   func() []persona.Person
	spawn    func(parent context.Context, fn func(context.Context)) bool

	mu      sync.Mutex
	pending map[string][]*pending
	chats   map[chatKey]string
}

// New returns a Service. Deliveries live until the turn service's context ends.
func New(deps Deps) *Service {
	s := &Service{
		sessions: deps.Sessions,
		turns:    deps.Turns,
		people:   deps.People,
		pending:  make(map[string][]*pending),
		chats:    make(map[chatKey]string),
		spawn: func(parent context.Context, fn func(context.Context)) bool {
			go fn(parent)
			return true
		},
	}
	if s.people == nil {
		s.people = persona.DefaultPeople
	}
	if deps.Supervisor != nil {
		s.spawn = deps.Supervisor.Go
	}
	return s
}

// Ask hands a question from session fromID to another persona. ctx bounds
// admission only; delivery outlives it and stops through Cancel. A ctx taken
// from a turn of an ongoing dialogue continues that dialogue.
func (s *Service) Ask(ctx context.Context, fromID string, req Request) (Card, error) {
	req, err := normalize(req)
	if err != nil {
		return Card{}, err
	}
	from, err := s.sessions.GetSession(ctx, fromID)
	if err != nil {
		return Card{}, err
	}
	if err := s.check(ctx, from, req); err != nil {
		return Card{}, err
	}
	d := dialogueFrom(ctx)
	if err := d.hop(from.ID); err != nil {
		return Card{}, err
	}
	target, err := s.target(ctx, from, req, d)
	if err != nil {
		return Card{}, err
	}
	d.join(target.ID)
	if err := ctx.Err(); err != nil {
		return Card{}, err
	}
	for _, fileID := range req.FileIDs {
		if err := s.sessions.GrantMediaRead(target.ID, from.ID, fileID); err != nil {
			return Card{}, errForeignFile
		}
	}
	return s.accept(from, target, req, d)
}

// Cancel stops every handoff that session fromID is waiting on. Each one
// still reports a cancelled result to that session.
func (s *Service) Cancel(fromID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, p := range s.pending[fromID] {
		p.cancelled = true
		if !p.admitting {
			p.stop()
		}
	}
}

func normalize(req Request) (Request, error) {
	req.ToPersonaID = strings.TrimSpace(req.ToPersonaID)
	req.TargetSessionID = strings.TrimSpace(req.TargetSessionID)
	req.Text = strings.TrimSpace(req.Text)
	if req.ToPersonaID == "" {
		return req, errNoPersona
	}
	if req.Text == "" {
		return req, errNoText
	}
	req.FileIDs = slices.Clone(req.FileIDs)
	for i, fileID := range req.FileIDs {
		req.FileIDs[i] = strings.TrimSpace(fileID)
		if req.FileIDs[i] == "" {
			return req, errNoFileID
		}
	}
	return req, nil
}

func (s *Service) check(ctx context.Context, from session.Session, req Request) error {
	if req.ToPersonaID == from.Persona() {
		return errSameSpace
	}
	if !slices.ContainsFunc(s.people(), func(p persona.Person) bool { return p.ID == req.ToPersonaID }) {
		return errUnknownSpace
	}
	for _, fileID := range req.FileIDs {
		file, err := s.sessions.GetMedia(ctx, fileID)
		if err != nil || file.SessionID != from.ID || file.Status != "ready" {
			return errForeignFile
		}
	}
	return nil
}

// pending is one accepted handoff whose result is not delivered yet.
type pending struct {
	id        string
	callerID  string
	targetID  string
	personaID string
	dialogue  *dialogue
	ctx       context.Context
	stop      context.CancelFunc
	// admitting defers cancellation until the question is admitted, so an
	// abort in that window becomes a cancelled result. Guarded by Service.mu.
	admitting bool
	cancelled bool
}

func (s *Service) accept(from, target session.Session, req Request, d *dialogue) (Card, error) {
	// The accepting turn's context ends when that turn finishes normally, so
	// delivery runs under the turn service's context.
	ctx, stop := context.WithCancel(s.turns.Context())
	p := &pending{
		id: id.New(), callerID: from.ID, targetID: target.ID, personaID: req.ToPersonaID,
		dialogue: d, ctx: ctx, stop: stop, admitting: true,
	}
	s.mu.Lock()
	s.pending[p.callerID] = append(s.pending[p.callerID], p)
	s.mu.Unlock()

	wait, err := s.submit(p, target, question(s.personName(from.Persona()), req, d))
	if err != nil {
		s.forget(p)
		return Card{}, err
	}
	s.mu.Lock()
	p.admitting = false
	if p.cancelled {
		p.stop()
	}
	s.mu.Unlock()

	started := s.spawn(s.turns.Context(), func(supervised context.Context) {
		defer context.AfterFunc(supervised, p.stop)()
		if supervised.Err() != nil {
			p.stop()
		}
		s.deliver(p, wait())
	})
	if !started {
		// Shutting down: end the admitted turn and report it cancelled.
		p.stop()
		s.deliver(p, wait())
	}
	return Card{HandoffID: p.id, SessionID: target.ID, Status: statusPending}, nil
}

func (s *Service) forget(p *pending) {
	p.stop()
	s.mu.Lock()
	defer s.mu.Unlock()
	kept := slices.DeleteFunc(s.pending[p.callerID], func(o *pending) bool { return o == p })
	if len(kept) == 0 {
		delete(s.pending, p.callerID)
		return
	}
	s.pending[p.callerID] = kept
}

func (s *Service) personName(id string) string {
	for _, p := range s.people() {
		if p.ID == id {
			return p.Name
		}
	}
	return id
}
