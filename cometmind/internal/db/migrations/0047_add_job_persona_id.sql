-- Jobs and schedules belong to a persona. Rows from before spaces exist stay with Minako.

ALTER TABLE jobs ADD COLUMN persona_id TEXT NOT NULL DEFAULT 'minako';
ALTER TABLE scheduled_jobs ADD COLUMN persona_id TEXT NOT NULL DEFAULT 'minako';

CREATE INDEX idx_jobs_persona ON jobs (persona_id);
CREATE INDEX idx_scheduled_jobs_persona ON scheduled_jobs (persona_id);
