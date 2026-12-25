-- Every memory belongs to a persona. Existing unstamped rows become Minako.

PRAGMA foreign_keys = OFF;

CREATE TABLE memories_new (
    id                  TEXT PRIMARY KEY,
    scope               TEXT NOT NULL DEFAULT 'global',
    kind                TEXT NOT NULL DEFAULT 'fact',
    preference_category TEXT NOT NULL DEFAULT '',
    content             TEXT NOT NULL,
    embedding           BLOB,
    embedding_model     TEXT,
    source              TEXT NOT NULL,
    base_weight         REAL NOT NULL DEFAULT 1.0,
    access_count        INTEGER NOT NULL DEFAULT 0,
    application_policy  TEXT NOT NULL DEFAULT 'relevant'
                        CHECK (application_policy IN ('always', 'relevant')),
    retention_policy    TEXT NOT NULL DEFAULT 'decaying'
                        CHECK (retention_policy IN ('protected', 'decaying')),
    origin_type         TEXT NOT NULL DEFAULT '',
    origin_id           TEXT NOT NULL DEFAULT '',
    summary_json        TEXT NOT NULL DEFAULT '{}',
    source_session_id   TEXT,
    persona_id          TEXT NOT NULL DEFAULT 'minako',
    superseded_by       TEXT,
    archived            INTEGER NOT NULL DEFAULT 0,
    archived_reason     TEXT,
    last_accessed_at    INTEGER,
    created_at          INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000),
    updated_at          INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000)
);

INSERT INTO memories_new (
    id, scope, kind, preference_category, content, embedding, embedding_model, source,
    base_weight, access_count, application_policy, retention_policy, origin_type, origin_id,
    summary_json, source_session_id, persona_id, superseded_by, archived, archived_reason,
    last_accessed_at, created_at, updated_at
)
SELECT
    id, scope, kind, preference_category, content, embedding, embedding_model, source,
    base_weight, access_count, application_policy, retention_policy, origin_type, origin_id,
    summary_json, source_session_id,
    CASE WHEN persona_id = '' THEN 'minako' ELSE persona_id END,
    superseded_by, archived, archived_reason, last_accessed_at, created_at, updated_at
FROM memories;

DROP TABLE memories;

ALTER TABLE memories_new RENAME TO memories;

CREATE INDEX idx_memories_active ON memories (archived, scope);

CREATE INDEX idx_memories_persona ON memories (archived, persona_id);

CREATE INDEX idx_memories_weight ON memories (archived, base_weight);

CREATE INDEX idx_memories_preference_category ON memories (
    archived,
    kind,
    preference_category,
    updated_at DESC
);

CREATE INDEX idx_memories_kind_created ON memories (archived, kind, created_at DESC);

CREATE INDEX idx_memories_retrieval_pool ON memories (
    archived,
    kind,
    application_policy,
    updated_at DESC
);

CREATE INDEX idx_memories_lineage ON memories (
    archived,
    origin_type,
    origin_id,
    kind,
    created_at DESC
);

CREATE INDEX idx_memories_lifecycle ON memories (
    archived,
    retention_policy,
    application_policy,
    kind,
    last_accessed_at,
    created_at
);

PRAGMA foreign_keys = ON;
