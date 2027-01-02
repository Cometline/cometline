-- name: ListPersonas :many
SELECT personas.id, personas.name, personas.job, personas.avatar_token, personas.soul, personas.created_at,
       CAST(COALESCE(persona_avatars.revision, '') AS TEXT) AS avatar_revision
FROM personas
LEFT JOIN persona_avatars ON persona_avatars.persona_id = personas.id
ORDER BY personas.position, personas.id;

-- name: UpsertPersona :exec
INSERT INTO personas (id, position, name, job, avatar_token, soul, created_at)
VALUES (?, (SELECT COALESCE(MAX(position), 0) + 1 FROM personas), ?, ?, ?, ?, ?)
ON CONFLICT (id) DO UPDATE SET
    name = excluded.name,
    job = excluded.job,
    avatar_token = excluded.avatar_token,
    soul = excluded.soul,
    created_at = excluded.created_at;

-- name: DeletePersona :exec
DELETE FROM personas WHERE id = ?;

-- name: GetPersonaAvatar :one
SELECT media_type, revision, data FROM persona_avatars WHERE persona_id = ?;

-- name: UpsertPersonaAvatar :exec
INSERT INTO persona_avatars (persona_id, media_type, revision, data)
VALUES (?, ?, ?, ?)
ON CONFLICT (persona_id) DO UPDATE SET
    media_type = excluded.media_type,
    revision = excluded.revision,
    data = excluded.data;

-- name: DeletePersonaAvatar :exec
DELETE FROM persona_avatars WHERE persona_id = ?;

-- name: ListPersonaPreferences :many
SELECT persona_id, preferences FROM persona_preferences;

-- name: UpsertPersonaPreferences :exec
INSERT INTO persona_preferences (persona_id, preferences)
VALUES (?, ?)
ON CONFLICT (persona_id) DO UPDATE SET preferences = excluded.preferences;

-- name: DeletePersonaPreferences :exec
DELETE FROM persona_preferences WHERE persona_id = ?;

-- name: ListPersonaSoulHistory :many
SELECT id, created_at, proposed FROM persona_soul_history
WHERE persona_id = ?
ORDER BY created_at DESC, id DESC;

-- name: GetPersonaSoulHistory :one
SELECT soul, created_at, proposed FROM persona_soul_history WHERE persona_id = ? AND id = ?;

-- name: UpsertPersonaSoulHistory :exec
INSERT INTO persona_soul_history (persona_id, id, soul, created_at, proposed)
VALUES (?, ?, ?, ?, ?)
ON CONFLICT (persona_id, id) DO UPDATE SET
    soul = excluded.soul,
    created_at = excluded.created_at;

-- name: DeletePersonaSoulHistory :exec
DELETE FROM persona_soul_history WHERE persona_id = ?;

-- name: GetPersonaState :one
SELECT value FROM persona_state WHERE key = ?;

-- name: SetPersonaState :exec
INSERT INTO persona_state (key, value)
VALUES (?, ?)
ON CONFLICT (key) DO UPDATE SET value = excluded.value;

-- name: HasRuntimeHistory :one
SELECT CAST(
    EXISTS (SELECT 1 FROM sessions)
    OR EXISTS (SELECT 1 FROM memories)
    OR EXISTS (SELECT 1 FROM jobs)
    OR EXISTS (SELECT 1 FROM scheduled_jobs)
    OR EXISTS (SELECT 1 FROM inbox_messages)
    OR EXISTS (SELECT 1 FROM session_media)
    OR EXISTS (SELECT 1 FROM usage_events)
AS INTEGER);
