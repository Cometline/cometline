-- Relationship notes belong to a persona. Facts stay global, so existing rows keep an empty stamp.

ALTER TABLE memories ADD COLUMN persona_id TEXT NOT NULL DEFAULT '';

CREATE INDEX idx_memories_persona ON memories (archived, persona_id);
