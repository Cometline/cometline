-- Sessions belong to a persona. Rows from before spaces exist stay with Minako.

ALTER TABLE sessions ADD COLUMN persona_id TEXT NOT NULL DEFAULT 'minako';

CREATE INDEX idx_sessions_workspace_persona ON sessions (workspace_id, persona_id);
