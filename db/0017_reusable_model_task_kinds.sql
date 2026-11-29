-- A verified finding must not permanently consume its kind. Keep one active
-- task per owner/kind while allowing later discoveries to create a fresh task.
CREATE TABLE engineering_model_tasks_next (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('language-names','theme-actions')),
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','blocked','paused','verified')),
 requested_at INTEGER NOT NULL DEFAULT (unixepoch()),
 attempts INTEGER NOT NULL DEFAULT 0,
 lease_until INTEGER NOT NULL DEFAULT 0,
 available_at INTEGER NOT NULL DEFAULT 0,
 run_id TEXT, pr INTEGER, merge_sha TEXT, evidence TEXT,
 research TEXT NOT NULL, base_sha TEXT, proposal TEXT, provider TEXT, reason TEXT
);
INSERT INTO engineering_model_tasks_next
 SELECT id,owner,kind,status,requested_at,attempts,lease_until,available_at,run_id,
        pr,merge_sha,evidence,research,base_sha,proposal,provider,reason
 FROM engineering_model_tasks;
DROP TABLE engineering_model_tasks;
ALTER TABLE engineering_model_tasks_next RENAME TO engineering_model_tasks;
CREATE UNIQUE INDEX engineering_model_tasks_one_active_kind
 ON engineering_model_tasks(owner,kind)
 WHERE status IN ('queued','running','paused');
