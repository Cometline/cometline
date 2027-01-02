CREATE TABLE workspaces (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    path        TEXT NOT NULL UNIQUE,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000)
);

CREATE TABLE sessions (
    id                 TEXT PRIMARY KEY,
    workspace_id       TEXT NOT NULL REFERENCES workspaces (id),
    title              TEXT NOT NULL DEFAULT '',
    model_id           TEXT NOT NULL,
    provider_id        TEXT NOT NULL,
    status             TEXT NOT NULL DEFAULT 'active'
                       CHECK (status IN ('active', 'archived')),
    origin             TEXT NOT NULL DEFAULT 'user'
                       CHECK (origin IN ('user', 'autonomy', 'inbox')),
    is_disposable      INTEGER NOT NULL DEFAULT 1,
    token_usage        TEXT NOT NULL DEFAULT '{}',
    parent_session_id  TEXT REFERENCES sessions (id) ON DELETE SET NULL,
    purpose            TEXT NOT NULL DEFAULT '',
    delegation_status  TEXT NOT NULL DEFAULT ''
                       CHECK (
                           delegation_status IN (
                               '',
                               'pending',
                               'running',
                               'awaiting_user',
                               'awaiting_permission',
                               'completed',
                               'failed',
                               'cancelled'
                           )
                       ),
    output_summary     TEXT NOT NULL DEFAULT '',
    subagent_kind      TEXT NOT NULL DEFAULT ''
                       CHECK (subagent_kind IN ('', 'general', 'acp', 'coding', 'skill_review', 'wiki_review', 'skill_curator')),
    agent_mode         TEXT NOT NULL DEFAULT 'auto'
                       CHECK (agent_mode IN ('auto', 'cstack')),
    pinned             INTEGER NOT NULL DEFAULT 0,
    context_summary    TEXT NOT NULL DEFAULT '',
    compacted_until_message_id TEXT,
    context_summary_updated_at TEXT,
    skill_review_mutating_count INTEGER NOT NULL DEFAULT 0,
    skill_review_tool_iterations INTEGER NOT NULL DEFAULT 0,
    skill_review_count_reset_at INTEGER NOT NULL DEFAULT 0,
    persona_id         TEXT NOT NULL DEFAULT 'minako',
    created_at         INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000),
    updated_at         INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000)
);

CREATE TABLE messages (
    id          TEXT PRIMARY KEY,
    session_id  TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    role        TEXT NOT NULL
                CHECK (
                    role IN ('user', 'assistant', 'tool_result', 'system')
                ),
    content             TEXT NOT NULL DEFAULT '',
    reasoning_content   TEXT NOT NULL DEFAULT '[]',
    injected_memories   TEXT NOT NULL DEFAULT '[]',
    token_count INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000)
);

CREATE TABLE tool_calls (
    id          TEXT PRIMARY KEY,
    message_id  TEXT NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    tool_name   TEXT NOT NULL,
    arguments   TEXT NOT NULL DEFAULT '{}',
    result      TEXT NOT NULL DEFAULT '',
    duration_ms INTEGER NOT NULL DEFAULT 0,
    exit_code   INTEGER,
    compacted_at INTEGER,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000)
);

CREATE INDEX idx_sessions_workspace ON sessions (workspace_id);

CREATE INDEX idx_sessions_workspace_persona ON sessions (workspace_id, persona_id);

CREATE INDEX idx_sessions_updated ON sessions (updated_at DESC);

CREATE INDEX idx_sessions_origin ON sessions (origin);

CREATE INDEX idx_messages_session ON messages (session_id, created_at);

CREATE INDEX idx_tool_calls_message ON tool_calls (message_id);

CREATE INDEX idx_sessions_parent ON sessions (parent_session_id);

CREATE TABLE session_runs (
    session_id       TEXT PRIMARY KEY REFERENCES sessions (id) ON DELETE CASCADE,
    run_id           TEXT NOT NULL UNIQUE,
    owner            TEXT NOT NULL CHECK (owner IN ('http', 'gateway')),
    abort_requested  INTEGER NOT NULL DEFAULT 0,
    updated_at       INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000)
);

CREATE INDEX idx_session_runs_updated ON session_runs (updated_at);

CREATE TABLE skill_curator_state (
    skill_name TEXT PRIMARY KEY,
    origin TEXT NOT NULL DEFAULT 'self-improvement',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stale', 'archived')),
    pinned INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER NOT NULL DEFAULT 0,
    unused_since INTEGER NOT NULL DEFAULT 0,
    archived_at INTEGER NOT NULL DEFAULT 0,
    pinned_at INTEGER NOT NULL DEFAULT 0,
    delete_notified_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE skill_curator_pass (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    last_pass_at INTEGER NOT NULL DEFAULT 0,
    last_merge_at INTEGER NOT NULL DEFAULT 0,
    runs_idle_since INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE gateway_sessions (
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

CREATE INDEX idx_gateway_sessions_lookup ON gateway_sessions (
    platform,
    platform_user_id,
    platform_channel_id,
    thread_id
);

CREATE TABLE memories (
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

CREATE TABLE memory_events (
    id          TEXT PRIMARY KEY,
    memory_id   TEXT,
    action      TEXT NOT NULL,
    detail      TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000)
);

CREATE VIRTUAL TABLE memories_fts USING fts5 (
    memory_id UNINDEXED,
    content
);

CREATE TABLE jobs (
    id                  TEXT PRIMARY KEY,
    description         TEXT NOT NULL,
    definition_of_done  TEXT NOT NULL DEFAULT '',
    progress            TEXT NOT NULL DEFAULT '',
    status              TEXT NOT NULL DEFAULT 'todo'
                        CHECK (status IN ('todo', 'ongoing', 'done', 'blocked')),
    workspace_path      TEXT,
    assigned_session_id TEXT,
    lease_expires_at    INTEGER,
    created_by          TEXT NOT NULL DEFAULT 'user'
                        CHECK (created_by IN ('user', 'agent')),
    source_session_id   TEXT,
    source_platform     TEXT NOT NULL DEFAULT ''
                        CHECK (source_platform IN ('', 'desktop', 'discord')),
    source_channel_id   TEXT,
    archived_at         INTEGER,
    failure_count       INTEGER NOT NULL DEFAULT 0,
    next_retry_at       INTEGER,
    last_failure_reason TEXT,
    deleted_at          INTEGER,
    scheduled_job_id    TEXT REFERENCES scheduled_jobs (id) ON DELETE SET NULL,
    persona_id          TEXT NOT NULL DEFAULT 'minako',
    created_at          INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000),
    updated_at          INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000)
);

CREATE INDEX idx_jobs_persona ON jobs (persona_id);

CREATE INDEX idx_jobs_status_updated ON jobs (status, updated_at ASC);

CREATE INDEX idx_jobs_assigned_session ON jobs (assigned_session_id);

CREATE INDEX idx_jobs_deleted_at ON jobs (deleted_at);

CREATE INDEX idx_jobs_archived_at ON jobs (archived_at);

CREATE INDEX idx_jobs_next_retry_at ON jobs (next_retry_at);

CREATE INDEX idx_jobs_scheduled_job_open ON jobs (scheduled_job_id, status)
    WHERE scheduled_job_id IS NOT NULL;

CREATE TABLE scheduled_jobs (
    id                 TEXT PRIMARY KEY,
    description        TEXT NOT NULL,
    definition_of_done TEXT NOT NULL DEFAULT '',
    workspace_path     TEXT,
    created_by         TEXT NOT NULL DEFAULT 'user'
                       CHECK (created_by IN ('user', 'agent')),
    source_session_id  TEXT,
    source_platform    TEXT NOT NULL DEFAULT ''
                       CHECK (source_platform IN ('', 'desktop', 'discord')),
    source_channel_id  TEXT,
    cron_expr          TEXT,
    run_at             INTEGER,
    next_run_at        INTEGER NOT NULL,
    last_run_at        INTEGER,
    enabled            INTEGER NOT NULL DEFAULT 1,
    persona_id         TEXT NOT NULL DEFAULT 'minako',
    created_at         INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000),
    updated_at         INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000)
);

CREATE INDEX idx_scheduled_jobs_persona ON scheduled_jobs (persona_id);

CREATE INDEX idx_scheduled_jobs_due ON scheduled_jobs (enabled, next_run_at);

CREATE INDEX idx_scheduled_jobs_updated ON scheduled_jobs (updated_at DESC);

CREATE TABLE job_events (
    id                TEXT PRIMARY KEY,
    job_id            TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
    action            TEXT NOT NULL,
    detail            TEXT NOT NULL DEFAULT '',
    actor_session_id  TEXT,
    created_at        INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000)
);

CREATE INDEX idx_job_events_job ON job_events (job_id, created_at);

CREATE TABLE inbox_messages (
    id               TEXT PRIMARY KEY,
    title            TEXT NOT NULL,
    body             TEXT NOT NULL,
    workspace_id     TEXT,
    job_id           TEXT,
    session_id       TEXT,
    status           TEXT NOT NULL DEFAULT 'open'
                     CHECK (status IN ('open', 'archived')),
    archive_reason   TEXT
                     CHECK (
                         archive_reason IS NULL
                         OR archive_reason IN ('replied', 'dismissed')
                     ),
    user_reply       TEXT,
    processed_at     INTEGER,
    process_error    TEXT,
    process_attempts INTEGER NOT NULL DEFAULT 0,
    archived_at      INTEGER,
    deleted_at       INTEGER,
    created_at       INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000),
    updated_at       INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000)
);

CREATE INDEX idx_inbox_messages_status_created ON inbox_messages (status, created_at DESC);

CREATE INDEX idx_inbox_messages_process ON inbox_messages (
    status,
    archive_reason,
    processed_at,
    process_attempts
);

CREATE TABLE model_capability_negatives (
    provider_id TEXT NOT NULL,
    endpoint    TEXT NOT NULL,
    model_id    TEXT NOT NULL,
    feature     TEXT NOT NULL,
    expires_at  INTEGER NOT NULL,
    PRIMARY KEY (provider_id, endpoint, model_id, feature)
);

CREATE INDEX idx_model_capability_negatives_expiry ON model_capability_negatives (expires_at);

CREATE TABLE assistant_provider_states (
    message_id  TEXT NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    provider_id TEXT NOT NULL,
    model_id    TEXT NOT NULL,
    state       TEXT NOT NULL,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000),
    PRIMARY KEY (message_id, provider_id, model_id)
);

CREATE INDEX idx_assistant_provider_states_message ON assistant_provider_states (message_id);

CREATE INDEX idx_inbox_messages_archived_at ON inbox_messages (archived_at);

CREATE TABLE memory_reembed_jobs (
    id           TEXT PRIMARY KEY,
    status       TEXT NOT NULL,
    from_model   TEXT NOT NULL DEFAULT '',
    to_provider  TEXT NOT NULL DEFAULT '',
    to_model     TEXT NOT NULL DEFAULT '',
    to_base_url  TEXT NOT NULL DEFAULT '',
    to_api_key   TEXT NOT NULL DEFAULT '',
    total        INTEGER NOT NULL DEFAULT 0,
    completed    INTEGER NOT NULL DEFAULT 0,
    cursor_id    TEXT NOT NULL DEFAULT '',
    error        TEXT NOT NULL DEFAULT '',
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL
);

CREATE TABLE session_media (
    id                 TEXT PRIMARY KEY,
    session_id         TEXT REFERENCES sessions (id) ON DELETE SET NULL,
    storage_session_id TEXT NOT NULL,
    workspace_id       TEXT REFERENCES workspaces (id) ON DELETE SET NULL,
    kind            TEXT NOT NULL
                    CHECK (kind IN ('image', 'video')),
    media_type      TEXT NOT NULL,
    alt             TEXT NOT NULL DEFAULT '',
    prompt          TEXT NOT NULL DEFAULT '',
    model           TEXT NOT NULL DEFAULT '',
    provider_id     TEXT NOT NULL DEFAULT '',
    source          TEXT NOT NULL DEFAULT 'generated'
                    CHECK (
                        source IN (
                            'generated',
                            'presented',
                            'captured',
                            'imported',
                            'user'
                        )
                    ),
    source_media_id TEXT NOT NULL DEFAULT '',
    persona_id      TEXT NOT NULL DEFAULT 'minako',
    status          TEXT NOT NULL DEFAULT 'ready'
                    CHECK (status IN ('ready', 'deleted')),
    byte_size       INTEGER NOT NULL DEFAULT 0,
    duration_ms     INTEGER,
    detached_at     INTEGER NOT NULL DEFAULT 0,
    created_at      INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000)
);

CREATE INDEX idx_session_media_gallery ON session_media (status, created_at DESC);

CREATE INDEX idx_session_media_workspace ON session_media (workspace_id, status, created_at DESC);

CREATE INDEX idx_session_media_session ON session_media (session_id, status, created_at DESC);

CREATE INDEX idx_session_media_persona ON session_media (persona_id, status, created_at DESC);

CREATE INDEX idx_session_media_kind ON session_media (kind, status, created_at DESC);

CREATE INDEX idx_session_media_detached ON session_media (session_id, status, detached_at);

CREATE TABLE usage_events (
    id            TEXT PRIMARY KEY,
    created_at    INTEGER NOT NULL DEFAULT (unixepoch ('now', 'subsec') * 1000),
    workspace_id  TEXT REFERENCES workspaces (id) ON DELETE SET NULL,
    session_id    TEXT REFERENCES sessions (id) ON DELETE SET NULL,
    provider_id   TEXT NOT NULL,
    model_id      TEXT NOT NULL,
    call_kind     TEXT NOT NULL,
    input_tokens  INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read    INTEGER NOT NULL DEFAULT 0,
    cache_write   INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_usage_events_created ON usage_events (created_at DESC);

CREATE INDEX idx_usage_events_model ON usage_events (provider_id, model_id);

CREATE INDEX idx_usage_events_workspace ON usage_events (workspace_id, created_at DESC);

CREATE INDEX idx_usage_events_kind ON usage_events (call_kind, created_at DESC);

CREATE INDEX idx_usage_events_session ON usage_events (session_id);

CREATE TABLE personas (
    id           TEXT PRIMARY KEY,
    position     INTEGER NOT NULL,
    name         TEXT NOT NULL,
    job          TEXT NOT NULL DEFAULT '',
    avatar_token TEXT NOT NULL DEFAULT '',
    soul         TEXT NOT NULL DEFAULT '',
    created_at   INTEGER NOT NULL
);

CREATE TABLE persona_avatars (
    persona_id TEXT PRIMARY KEY,
    media_type TEXT NOT NULL,
    revision   TEXT NOT NULL,
    data       BLOB NOT NULL
);

CREATE TABLE persona_preferences (
    persona_id  TEXT PRIMARY KEY,
    preferences TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE persona_soul_proposals (
    persona_id  TEXT PRIMARY KEY,
    soul        TEXT NOT NULL,
    reason      TEXT NOT NULL,
    base_hash   TEXT NOT NULL,
    proposed_at INTEGER NOT NULL
);

CREATE TABLE persona_soul_history (
    persona_id TEXT NOT NULL,
    id         TEXT NOT NULL,
    soul       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (persona_id, id)
);

CREATE TABLE persona_state (
    key   TEXT PRIMARY KEY,
    value INTEGER NOT NULL
);
