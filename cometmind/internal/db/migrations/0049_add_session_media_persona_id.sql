-- Uploads stay on the same disk. The catalog row records which persona owns the file.

ALTER TABLE session_media ADD COLUMN persona_id TEXT NOT NULL DEFAULT 'minako';

CREATE INDEX idx_session_media_persona ON session_media (persona_id, status, created_at DESC);
