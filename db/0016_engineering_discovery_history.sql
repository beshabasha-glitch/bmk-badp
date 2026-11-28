CREATE TABLE IF NOT EXISTS engineering_discovery_runs (
 day INTEGER NOT NULL,
 base_sha TEXT NOT NULL,
 run_id TEXT NOT NULL,
 report TEXT NOT NULL,
 created_at INTEGER NOT NULL DEFAULT (unixepoch()),
 PRIMARY KEY(day,base_sha)
);
INSERT OR IGNORE INTO engineering_discovery_runs(day,base_sha,run_id,report)
 SELECT day,base_sha,run_id,report FROM engineering_discovery_reports;
