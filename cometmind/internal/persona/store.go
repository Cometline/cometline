package persona

import "context"

// Profile is one stored persona profile.
type Profile struct {
	ID          string
	Name        string
	Job         string
	AvatarToken string
	// AvatarRevision is read-only here; PutAvatar and DeleteAvatar change it.
	AvatarRevision string
	// Soul is empty for a built-in that still uses the default SOUL.
	Soul      string
	CreatedAt int64
}

// HistoryEntry is an earlier SOUL. Soul is empty in listings.
type HistoryEntry struct {
	ID        string
	CreatedAt int64
	Soul      string
	// Proposed marks a proposal left over from the retired review flow.
	Proposed bool
}

// Store persists persona records. Implementations must run each Update
// atomically and serialize updates across every process sharing the store.
type Store interface {
	// View reads a consistent snapshot.
	View(ctx context.Context, fn func(Reader) error) error
	// Update applies fn atomically. An error from fn discards every write.
	Update(ctx context.Context, fn func(Tx) error) error
}

// Reader reads persona records inside one transaction. Lookups report
// whether the record exists.
type Reader interface {
	// Profiles lists stored profiles in the order they were created.
	Profiles() ([]Profile, error)
	Avatar(id string) (Avatar, bool, error)
	Preferences() (map[string]Preferences, error)
	// History lists earlier SOUL versions, newest first, without their text.
	History(id string) ([]HistoryEntry, error)
	HistoryEntry(id, entryID string) (HistoryEntry, bool, error)
	// Used reports whether the runtime holds chats, memories, jobs, or other
	// content from earlier use.
	Used() (bool, error)
	// State reads a named counter. An unset counter is 0.
	State(key string) (int64, error)
}

// Tx writes persona records inside one transaction.
type Tx interface {
	Reader
	// PutProfile inserts a profile last, or replaces it in place.
	PutProfile(p Profile) error
	DeleteProfile(id string) error
	PutAvatar(id string, a Avatar) error
	DeleteAvatar(id string) error
	PutPreferences(id string, p Preferences) error
	DeletePreferences(id string) error
	PutHistory(id string, e HistoryEntry) error
	DeleteHistory(id string) error
	SetState(key string, value int64) error
}
