-- Model task kinds are extensible because trusted verifiers are registered in
-- code. Discovery still has no authority: only the queue may claim verified
-- contracts, and the partial index prevents concurrent same-kind work.
CREATE TABLE engineering_model_tasks_dynamic_next (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL,
 kind TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','blocked','paused','verified')),
 requested_at INTEGER NOT NULL DEFAULT (unixepoch()),
 attempts INTEGER NOT NULL DEFAULT 0,
 lease_until INTEGER NOT NULL DEFAULT 0,
 available_at INTEGER NOT NULL DEFAULT 0,
 run_id TEXT, pr INTEGER, merge_sha TEXT, evidence TEXT,
 research TEXT NOT NULL, base_sha TEXT, proposal TEXT, provider TEXT, reason TEXT
);
INSERT INTO engineering_model_tasks_dynamic_next
 SELECT id,owner,kind,status,requested_at,attempts,lease_until,available_at,run_id,
        pr,merge_sha,evidence,research,base_sha,proposal,provider,reason
 FROM engineering_model_tasks;
CREATE TABLE engineering_usage_dynamic_next (
 task_id TEXT NOT NULL REFERENCES engineering_model_tasks_dynamic_next(id),
 run_id TEXT NOT NULL,
 provider TEXT NOT NULL CHECK(provider IN ('groq','openrouter-free')),
 outcome TEXT NOT NULL CHECK(outcome IN ('accepted','daily_quota','provider_or_validation_failure','invalid_proposal')),
 prompt_tokens INTEGER, completion_tokens INTEGER, reported_cost REAL,
 recorded_at INTEGER NOT NULL DEFAULT (unixepoch()),
 PRIMARY KEY(task_id,run_id,provider)
);
INSERT INTO engineering_usage_dynamic_next
 SELECT task_id,run_id,provider,outcome,prompt_tokens,completion_tokens,reported_cost,recorded_at
 FROM engineering_usage;
DROP TABLE engineering_usage;
DROP TABLE engineering_model_tasks;
ALTER TABLE engineering_model_tasks_dynamic_next RENAME TO engineering_model_tasks;
ALTER TABLE engineering_usage_dynamic_next RENAME TO engineering_usage;
CREATE UNIQUE INDEX engineering_model_tasks_one_active_kind
 ON engineering_model_tasks(owner,kind)
 WHERE status IN ('queued','running','paused');
CREATE INDEX engineering_model_tasks_dynamic_kind ON engineering_model_tasks(kind,status,requested_at);
