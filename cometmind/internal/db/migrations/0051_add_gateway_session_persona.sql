-- Each persona's gateway keeps its own session for the same channel.
-- Existing mappings point at sessions created for Minako.

PRAGMA foreign_keys = OFF;

CREATE TABLE gateway_sessions_new (
    id                   TEXT PRIMARY KEY,
    platform             TEXT NOT NULL,
    platform_user_id     TEXT NOT NULL,
    platform_channel_id  TEXT NOT NULL,
    thread_id            TEXT NOT NULL DEFAULT '',
    cometmind_session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    workspace_id         TEXT NOT NULL REFERENCES workspaces (id),
    last_active_at       INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000),
    persona_id           TEXT NOT NULL DEFAULT 'minako',
    UNIQUE (
        platform,
        platform_user_id,
        platform_channel_id,
        thread_id,
        persona_id
    )
);

INSERT INTO gateway_sessions_new (
    id, platform, platform_user_id, platform_channel_id, thread_id,
    cometmind_session_id, workspace_id, last_active_at
)
SELECT
    id, platform, platform_user_id, platform_channel_id, thread_id,
    cometmind_session_id, workspace_id, last_active_at
FROM gateway_sessions;

DROP TABLE gateway_sessions;

ALTER TABLE gateway_sessions_new RENAME TO gateway_sessions;

CREATE INDEX idx_gateway_sessions_lookup ON gateway_sessions (
    platform,
    platform_user_id,
    platform_channel_id,
    thread_id
);

PRAGMA foreign_keys = ON;
