CREATE TABLE IF NOT EXISTS engineering_discovery_reports (
 day INTEGER PRIMARY KEY,
 base_sha TEXT NOT NULL,
 run_id TEXT NOT NULL,
 report TEXT NOT NULL
);
