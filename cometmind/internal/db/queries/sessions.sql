-- name: CreateSession :one
INSERT INTO sessions (
    id,
    workspace_id,
    title,
    model_id,
    provider_id,
    status,
    origin,
    agent_mode,
    persona_id
)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
RETURNING *;

-- name: CreateChildSession :one
INSERT INTO sessions (
    id,
    workspace_id,
    title,
    model_id,
    provider_id,
    status,
    parent_session_id,
    purpose,
    delegation_status,
    output_summary,
    subagent_kind,
    agent_mode
)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
RETURNING *;

-- name: ListChildSessions :many
SELECT *
FROM sessions
WHERE parent_session_id = ?
ORDER BY created_at ASC;

-- name: MarkSessionHandoff :exec
UPDATE sessions
SET purpose = 'handoff', updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?;

-- name: UpdateSessionDelegation :exec
UPDATE sessions
SET
    delegation_status = ?,
    output_summary = ?,
    updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?;

-- name: GetActiveChildForParent :one
SELECT *
FROM sessions
WHERE
    parent_session_id = ?
    AND delegation_status = 'running'
ORDER BY updated_at DESC
LIMIT 1;

-- name: GetSession :one
SELECT
    sqlc.embed(s),
    COALESCE(g.platform, '') AS gateway_platform,
    COALESCE(g.platform_channel_id, '') AS gateway_channel_id,
    COALESCE(g.thread_id, '') AS gateway_thread_id
FROM
    sessions s
    LEFT JOIN gateway_sessions g ON g.cometmind_session_id = s.id
WHERE s.id = ?
LIMIT 1;

-- name: DeleteSession :exec
DELETE FROM sessions
WHERE id = ?;

-- name: MarkSessionNonDisposable :exec
UPDATE sessions
SET is_disposable = 0
WHERE id = ?;

-- name: ListUnusedUserSessionIDs :many
-- A session is unused only if it is still disposable and has no messages.
-- This deliberately preserves sessions that were configured or later cleared.
SELECT s.id
FROM sessions s
WHERE s.origin = 'user'
  AND s.parent_session_id IS NULL
  AND s.is_disposable = 1
  AND NOT EXISTS (
      SELECT 1
      FROM messages m
      WHERE m.session_id = s.id
  )
ORDER BY s.created_at ASC;

-- name: ListSessionsByWorkspaceAsc :many
SELECT id, updated_at, delegation_status, parent_session_id, pinned
FROM sessions
WHERE workspace_id = ?
ORDER BY updated_at ASC;

-- name: ListStaleSessionIDs :many
SELECT id
FROM sessions
WHERE
    workspace_id = ?
    AND updated_at < ?
    AND delegation_status NOT IN (
        'pending',
        'running'
    )
ORDER BY updated_at ASC;

-- name: ClearSessionPersona :exec
UPDATE sessions
SET persona_id = ''
WHERE id = ?;

-- name: ListUnstampedSessionsByWorkspace :many
SELECT *
FROM sessions
WHERE workspace_id = ?
  AND persona_id = ''
ORDER BY pinned DESC, updated_at DESC;

-- name: ListSessionsByPersona :many
SELECT *
FROM sessions
WHERE persona_id = ?
ORDER BY pinned DESC, updated_at DESC;

-- name: ListSessionsByWorkspace :many
SELECT *
FROM sessions
WHERE workspace_id = ?
  AND persona_id = ?
ORDER BY pinned DESC, updated_at DESC;

-- name: ListAllSessionIDs :many
SELECT id
FROM sessions
ORDER BY created_at ASC;

-- name: ListEphemeralSessionIDs :many
-- Autonomy and inbox sessions are execution containers, not chats. They are
-- hidden from the sidebar and should not outlive the run that created them.
SELECT id
FROM sessions
WHERE origin IN ('autonomy', 'inbox')
ORDER BY created_at ASC;

-- name: UpdateSessionSubagentKind :exec
UPDATE sessions
SET
    subagent_kind = ?,
    updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?;

-- name: CompactChildSession :exec
UPDATE sessions
SET
    token_usage = '{}',
    context_summary = '',
    compacted_until_message_id = NULL,
    context_summary_updated_at = NULL,
    updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?;

-- name: ListStaleChildSessionIDs :many
SELECT id
FROM sessions
WHERE
    parent_session_id IS NOT NULL
    AND delegation_status IN ('completed', 'failed', 'cancelled')
    AND updated_at < ?
ORDER BY updated_at ASC;

-- name: ListAllSessions :many
SELECT
    sqlc.embed(s),
    COALESCE(g.platform, '') AS gateway_platform,
    COALESCE(g.platform_channel_id, '') AS gateway_channel_id,
    COALESCE(g.thread_id, '') AS gateway_thread_id
FROM
    sessions s
    LEFT JOIN gateway_sessions g ON g.cometmind_session_id = s.id
WHERE s.parent_session_id IS NULL
  AND s.origin NOT IN ('autonomy', 'inbox')
ORDER BY s.pinned DESC, s.updated_at DESC;

-- name: UpdateSessionTitle :exec
UPDATE sessions
SET
    title = ?,
    is_disposable = 0,
    updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?;

-- name: SetTitleIfEmpty :exec
-- Atomically sets title only when the current title is blank.
-- The WHERE condition collapses the read-check-write into a single
-- SQLite statement, eliminating the TOCTOU race in SetTitleIfEmpty.
UPDATE sessions
SET
    title = ?,
    is_disposable = 0,
    updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?
  AND trim(title) = '';

-- name: UpdateSessionTokenUsage :exec
UPDATE sessions
SET
    token_usage = ?,
    updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?;

-- name: UpdateSessionModel :exec
UPDATE sessions
SET
    model_id = ?,
    provider_id = ?,
    is_disposable = 0,
    updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?;

-- name: UpdateSessionPinned :exec
UPDATE sessions
SET
    pinned = ?,
    is_disposable = 0,
    updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?;

-- name: UpdateSessionAgentMode :one
UPDATE sessions
SET
    agent_mode = ?,
    is_disposable = 0,
    updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?
RETURNING *;

-- name: UpdateSessionWorkspace :exec
UPDATE sessions
SET
    workspace_id = ?,
    is_disposable = 0,
    updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?;

-- name: TouchSession :exec
UPDATE sessions
SET updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?;

-- name: UpdateSessionContextSummary :exec
UPDATE sessions
SET
    context_summary = ?,
    compacted_until_message_id = ?,
    context_summary_updated_at = ?,
    updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?;

-- name: ResetSessionTranscriptState :exec
UPDATE sessions
SET
    token_usage = ?,
    context_summary = '',
    compacted_until_message_id = NULL,
    context_summary_updated_at = NULL,
    updated_at = unixepoch ('now', 'subsec') * 1000
WHERE id = ?;

-- name: AddSkillReviewMutatingCount :one
UPDATE sessions
SET skill_review_mutating_count = skill_review_mutating_count + ?
WHERE id = ?
RETURNING skill_review_mutating_count;

-- name: AddSkillReviewToolIterations :one
UPDATE sessions
SET skill_review_tool_iterations = skill_review_tool_iterations + ?
WHERE id = ?
RETURNING skill_review_tool_iterations;

-- name: SetSkillReviewCounter :exec
UPDATE sessions
SET
    skill_review_mutating_count = ?,
    skill_review_count_reset_at = ?
WHERE id = ?;

-- name: SetSkillReviewToolIterations :exec
UPDATE sessions
SET skill_review_tool_iterations = ?
WHERE id = ?;

-- name: ResetWikiReviewAfterStart :exec
UPDATE sessions
SET skill_review_mutating_count = 0
WHERE id = ?;

-- name: ResetSkillReviewAfterStart :exec
UPDATE sessions
SET
    skill_review_tool_iterations = 0,
    skill_review_count_reset_at = ?
WHERE id = ?;
