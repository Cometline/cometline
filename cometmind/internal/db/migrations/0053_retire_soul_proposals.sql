-- SOUL proposals are retired. Pending ones stay in history, marked as proposed.

ALTER TABLE persona_soul_history ADD COLUMN proposed INTEGER NOT NULL DEFAULT 0;

INSERT OR IGNORE INTO persona_soul_history (persona_id, id, soul, created_at, proposed)
SELECT persona_id, 'proposal-' || proposed_at, soul, proposed_at, 1 FROM persona_soul_proposals;

DROP TABLE persona_soul_proposals;
