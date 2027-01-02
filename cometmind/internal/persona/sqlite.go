package persona

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/Cometline/cometline/cometmind/internal/db"
)

// SQLiteStore keeps persona records in the runtime database.
type SQLiteStore struct {
	conn *sql.DB
}

// NewSQLiteStore returns a Store over an open, migrated database.
func NewSQLiteStore(conn *sql.DB) *SQLiteStore { return &SQLiteStore{conn: conn} }

func (s *SQLiteStore) View(ctx context.Context, fn func(Reader) error) error {
	return s.Update(ctx, func(tx Tx) error { return fn(tx) })
}

func (s *SQLiteStore) Update(ctx context.Context, fn func(Tx) error) error {
	tx, err := s.conn.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin persona transaction: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	if err := fn(&sqlTx{ctx: ctx, q: db.New(tx)}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit persona transaction: %w", err)
	}
	return nil
}

type sqlTx struct {
	ctx context.Context
	q   *db.Queries
}

func found[T any](v T, err error) (T, bool, error) {
	if errors.Is(err, sql.ErrNoRows) {
		var zero T
		return zero, false, nil
	}
	return v, err == nil, err
}

func (t *sqlTx) Profiles() ([]Profile, error) {
	rows, err := t.q.ListPersonas(t.ctx)
	if err != nil {
		return nil, fmt.Errorf("list personas: %w", err)
	}
	out := make([]Profile, 0, len(rows))
	for _, r := range rows {
		out = append(out, Profile{ID: r.ID, Name: r.Name, Job: r.Job, AvatarToken: r.AvatarToken, AvatarRevision: r.AvatarRevision, Soul: r.Soul, CreatedAt: r.CreatedAt})
	}
	return out, nil
}

func (t *sqlTx) PutProfile(p Profile) error {
	return t.q.UpsertPersona(t.ctx, db.UpsertPersonaParams{ID: p.ID, Name: p.Name, Job: p.Job, AvatarToken: p.AvatarToken, Soul: p.Soul, CreatedAt: p.CreatedAt})
}

func (t *sqlTx) DeleteProfile(id string) error { return t.q.DeletePersona(t.ctx, id) }

func (t *sqlTx) Avatar(id string) (Avatar, bool, error) {
	r, err := t.q.GetPersonaAvatar(t.ctx, id)
	return found(Avatar{MediaType: r.MediaType, Revision: r.Revision, Data: r.Data}, err)
}

func (t *sqlTx) PutAvatar(id string, a Avatar) error {
	return t.q.UpsertPersonaAvatar(t.ctx, db.UpsertPersonaAvatarParams{PersonaID: id, MediaType: a.MediaType, Revision: a.Revision, Data: a.Data})
}

func (t *sqlTx) DeleteAvatar(id string) error { return t.q.DeletePersonaAvatar(t.ctx, id) }

func (t *sqlTx) Preferences() (map[string]Preferences, error) {
	rows, err := t.q.ListPersonaPreferences(t.ctx)
	if err != nil {
		return nil, fmt.Errorf("list persona preferences: %w", err)
	}
	out := make(map[string]Preferences, len(rows))
	for _, r := range rows {
		var p Preferences
		if err := json.Unmarshal([]byte(r.Preferences), &p); err != nil {
			return nil, fmt.Errorf("decode preferences of %q: %w", r.PersonaID, err)
		}
		if p.Discord != nil {
			d := p.Discord.normalized()
			p.Discord = &d
		}
		out[r.PersonaID] = p
	}
	return out, nil
}

func (t *sqlTx) PutPreferences(id string, p Preferences) error {
	raw, err := json.Marshal(p)
	if err != nil {
		return fmt.Errorf("encode preferences of %q: %w", id, err)
	}
	return t.q.UpsertPersonaPreferences(t.ctx, db.UpsertPersonaPreferencesParams{PersonaID: id, Preferences: string(raw)})
}

func (t *sqlTx) DeletePreferences(id string) error { return t.q.DeletePersonaPreferences(t.ctx, id) }

func (t *sqlTx) Proposal(id string) (Proposal, bool, error) {
	r, err := t.q.GetPersonaSoulProposal(t.ctx, id)
	return found(Proposal{Soul: r.Soul, Reason: r.Reason, BaseHash: r.BaseHash, ProposedAt: r.ProposedAt}, err)
}

func (t *sqlTx) PutProposal(id string, p Proposal) error {
	return t.q.UpsertPersonaSoulProposal(t.ctx, db.UpsertPersonaSoulProposalParams{PersonaID: id, Soul: p.Soul, Reason: p.Reason, BaseHash: p.BaseHash, ProposedAt: p.ProposedAt})
}

func (t *sqlTx) DeleteProposal(id string) error { return t.q.DeletePersonaSoulProposal(t.ctx, id) }

func (t *sqlTx) History(id string) ([]HistoryEntry, error) {
	rows, err := t.q.ListPersonaSoulHistory(t.ctx, id)
	if err != nil {
		return nil, fmt.Errorf("list SOUL history: %w", err)
	}
	out := make([]HistoryEntry, 0, len(rows))
	for _, r := range rows {
		out = append(out, HistoryEntry{ID: r.ID, CreatedAt: r.CreatedAt})
	}
	return out, nil
}

func (t *sqlTx) HistoryEntry(id, entryID string) (HistoryEntry, bool, error) {
	r, err := t.q.GetPersonaSoulHistory(t.ctx, db.GetPersonaSoulHistoryParams{PersonaID: id, ID: entryID})
	return found(HistoryEntry{ID: entryID, CreatedAt: r.CreatedAt, Soul: r.Soul}, err)
}

func (t *sqlTx) PutHistory(id string, e HistoryEntry) error {
	return t.q.UpsertPersonaSoulHistory(t.ctx, db.UpsertPersonaSoulHistoryParams{PersonaID: id, ID: e.ID, Soul: e.Soul, CreatedAt: e.CreatedAt})
}

func (t *sqlTx) DeleteHistory(id string) error { return t.q.DeletePersonaSoulHistory(t.ctx, id) }

func (t *sqlTx) State(key string) (int64, error) {
	v, _, err := found(t.q.GetPersonaState(t.ctx, key))
	return v, err
}

func (t *sqlTx) SetState(key string, value int64) error {
	return t.q.SetPersonaState(t.ctx, db.SetPersonaStateParams{Key: key, Value: value})
}
