-- Personas, their preferences, avatars, and SOUL review state owned by CometMind.

CREATE TABLE IF NOT EXISTS personas (
    id           TEXT PRIMARY KEY,
    position     INTEGER NOT NULL,
    name         TEXT NOT NULL,
    job          TEXT NOT NULL DEFAULT '',
    avatar_token TEXT NOT NULL DEFAULT '',
    soul         TEXT NOT NULL DEFAULT '',
    created_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS persona_avatars (
    persona_id TEXT PRIMARY KEY,
    media_type TEXT NOT NULL,
    revision   TEXT NOT NULL,
    data       BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS persona_preferences (
    persona_id  TEXT PRIMARY KEY,
    preferences TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS persona_soul_proposals (
    persona_id  TEXT PRIMARY KEY,
    soul        TEXT NOT NULL,
    reason      TEXT NOT NULL,
    base_hash   TEXT NOT NULL,
    proposed_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS persona_soul_history (
    persona_id TEXT NOT NULL,
    id         TEXT NOT NULL,
    soul       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (persona_id, id)
);

CREATE TABLE IF NOT EXISTS persona_state (
    key   TEXT PRIMARY KEY,
    value INTEGER NOT NULL
);
