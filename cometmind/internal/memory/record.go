package memory

import (
	"database/sql"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/db"
	"github.com/oklog/ulid/v2"
)

// Record is the domain view of a memory row.
type Record struct {
	ID                 string
	Scope              string
	Kind               string
	PreferenceCategory string
	Content            string
	Embedding          []float32
	EmbeddingModel     string
	Source             string
	BaseWeight         float64
	AccessCount        int64
	ApplicationPolicy  string
	RetentionPolicy    string
	OriginType         string
	OriginID           string
	SummaryJSON        string
	SourceSessionID    string
	PersonaID          string
	Archived           bool
	ArchivedReason     string
	LastAccessedAt     *time.Time
	CreatedAt          time.Time
	UpdatedAt          time.Time
}

// NewID returns a durable identifier for a memory that is about to be written.
// Callers can reserve the id before doing slow embedding work.
func NewID() string { return ulid.Make().String() }

func recordFromDB(row db.Memory) Record {
	r := Record{
		ID:                 row.ID,
		Scope:              row.Scope,
		Kind:               row.Kind,
		PreferenceCategory: row.PreferenceCategory,
		Content:            row.Content,
		Embedding:          decodeEmbedding(row.Embedding),
		Source:             row.Source,
		BaseWeight:         row.BaseWeight,
		AccessCount:        row.AccessCount,
		ApplicationPolicy:  row.ApplicationPolicy,
		RetentionPolicy:    row.RetentionPolicy,
		OriginType:         row.OriginType,
		OriginID:           row.OriginID,
		SummaryJSON:        row.SummaryJson,
		PersonaID:          row.PersonaID,
		Archived:           row.Archived == 1,
		CreatedAt:          time.UnixMilli(row.CreatedAt),
		UpdatedAt:          time.UnixMilli(row.UpdatedAt),
	}
	if row.EmbeddingModel.Valid {
		r.EmbeddingModel = row.EmbeddingModel.String
	}
	if row.SourceSessionID.Valid {
		r.SourceSessionID = row.SourceSessionID.String
	}
	if row.ArchivedReason.Valid {
		r.ArchivedReason = row.ArchivedReason.String
	}
	if row.LastAccessedAt.Valid {
		t := time.UnixMilli(row.LastAccessedAt.Int64)
		r.LastAccessedAt = &t
	}
	return r
}

const (
	ApplicationAlways   = "always"
	ApplicationRelevant = "relevant"
	RetentionProtected  = "protected"
	RetentionDecaying   = "decaying"
)

func normalizeApplicationPolicy(kind, policy string) string {
	if policy == ApplicationAlways && normalizeKind(kind) == "preference" {
		return ApplicationAlways
	}
	return ApplicationRelevant
}

func normalizeRetentionPolicy(policy string) string {
	if policy == RetentionProtected {
		return RetentionProtected
	}
	return RetentionDecaying
}

func applyPolicyInvariants(rec *Record) {
	rec.ApplicationPolicy = normalizeApplicationPolicy(rec.Kind, rec.ApplicationPolicy)
	rec.RetentionPolicy = normalizeRetentionPolicy(rec.RetentionPolicy)
	if rec.ApplicationPolicy == ApplicationAlways {
		rec.RetentionPolicy = RetentionProtected
	}
}

func nullString(s string) sql.NullString {
	if s == "" {
		return sql.NullString{}
	}
	return sql.NullString{String: s, Valid: true}
}

func nullInt64MS(t *time.Time) sql.NullInt64 {
	if t == nil {
		return sql.NullInt64{}
	}
	return sql.NullInt64{Int64: t.UnixMilli(), Valid: true}
}
