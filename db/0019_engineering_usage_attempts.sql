-- Usage is an attempt-level audit stream. A task may call the free model twice
-- in one workflow run, so the previous task/run/provider primary key was too
-- restrictive and caused the retry record to fail.
CREATE TABLE engineering_usage_attempts_next (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 task_id TEXT NOT NULL REFERENCES engineering_model_tasks(id),
 run_id TEXT NOT NULL,
 provider TEXT NOT NULL CHECK(provider IN ('groq','openrouter-free')),
 outcome TEXT NOT NULL CHECK(outcome IN ('accepted','daily_quota','provider_or_validation_failure','invalid_proposal')),
 prompt_tokens INTEGER, completion_tokens INTEGER, reported_cost REAL,
 recorded_at INTEGER NOT NULL DEFAULT (unixepoch())
);
INSERT INTO engineering_usage_attempts_next(task_id,run_id,provider,outcome,prompt_tokens,completion_tokens,reported_cost,recorded_at)
 SELECT task_id,run_id,provider,outcome,prompt_tokens,completion_tokens,reported_cost,recorded_at
 FROM engineering_usage;
DROP TABLE engineering_usage;
ALTER TABLE engineering_usage_attempts_next RENAME TO engineering_usage;
CREATE INDEX engineering_usage_attempts_recorded ON engineering_usage(recorded_at DESC,task_id);
