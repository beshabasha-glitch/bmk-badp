-- Candidate for a fresh isolated PostgreSQL database only. Not applied.
BEGIN;
CREATE SCHEMA badp;
REVOKE ALL ON SCHEMA badp FROM PUBLIC, anon, authenticated;
SET LOCAL search_path TO badp, pg_catalog;
-- Draft D1 schema; not applied
CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text));
CREATE TABLE jobs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), status TEXT NOT NULL CHECK(status IN ('queued','running','succeeded','failed','blocked')), created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text));
CREATE TABLE audit_events (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), actor_id TEXT NOT NULL, action TEXT NOT NULL, outcome TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text));
CREATE INDEX jobs_project_idx ON jobs(project_id,status);
CREATE INDEX audit_project_idx ON audit_events(project_id,created_at);

-- Draft migration; apply only to isolated BADP database.
CREATE TABLE actors (id TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text));
CREATE TABLE memberships (project_id TEXT NOT NULL REFERENCES projects(id), actor_id TEXT NOT NULL REFERENCES actors(id), role TEXT NOT NULL CHECK(role IN ('viewer','developer','owner')), PRIMARY KEY(project_id,actor_id));
CREATE TABLE budget_months (month TEXT PRIMARY KEY, spent_cents INTEGER NOT NULL DEFAULT 0 CHECK(spent_cents>=0), reserved_cents INTEGER NOT NULL DEFAULT 0 CHECK(reserved_cents>=0), limit_cents INTEGER NOT NULL DEFAULT 1000 CHECK(limit_cents BETWEEN 0 AND 1000), CHECK(spent_cents+reserved_cents<=limit_cents));
CREATE TABLE reservations (id TEXT PRIMARY KEY, month TEXT NOT NULL REFERENCES budget_months(month), project_id TEXT NOT NULL REFERENCES projects(id), cents INTEGER NOT NULL CHECK(cents>=0), status TEXT NOT NULL CHECK(status IN ('reserved','settled','released')));

CREATE TABLE conversations (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), title TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text), UNIQUE(id,project_id));
CREATE TABLE messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, project_id TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('user','assistant','system')), body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text), FOREIGN KEY(conversation_id,project_id) REFERENCES conversations(id,project_id));
CREATE TABLE approval_requests (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), actor_id TEXT NOT NULL REFERENCES actors(id), digest TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','approved','denied','expired')), expires_at TEXT NOT NULL);
CREATE INDEX messages_conversation_idx ON messages(conversation_id,created_at);

CREATE TABLE identities (issuer TEXT NOT NULL, subject TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES actors(id), PRIMARY KEY(issuer,subject));

CREATE TABLE development_runs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), goal TEXT NOT NULL, stage TEXT NOT NULL CHECK(stage IN ('plan','patch','test','repair','preview','review','complete','blocked')), repairs INTEGER NOT NULL DEFAULT 0 CHECK(repairs BETWEEN 0 AND 2), revision INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text), UNIQUE(id,project_id));
CREATE TABLE development_events (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, project_id TEXT NOT NULL, stage TEXT NOT NULL, outcome TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text), FOREIGN KEY(run_id,project_id) REFERENCES development_runs(id,project_id));

-- Artifacts keep each generated plan, patch set, test result, and preview in
-- the isolated BADP database. They are not deployments or project worktrees.
CREATE TABLE development_artifacts (
 id TEXT PRIMARY KEY,
 run_id TEXT NOT NULL,
 project_id TEXT NOT NULL,
 type TEXT NOT NULL CHECK(type IN ('plan','patch','test','preview','failure')),
 content_json TEXT NOT NULL CHECK(length(content_json) BETWEEN 2 AND 500000),
 created_at TEXT NOT NULL DEFAULT (CURRENT_TIMESTAMP::text),
 FOREIGN KEY(run_id,project_id) REFERENCES development_runs(id,project_id)
);
CREATE INDEX development_artifacts_run_idx ON development_artifacts(project_id,run_id,created_at);

-- Dedicated BADP run ownership; a fresh token fences writers after expiry.
ALTER TABLE development_runs ADD COLUMN lease_token TEXT;
ALTER TABLE development_runs ADD COLUMN lease_until BIGINT;

CREATE TABLE IF NOT EXISTS chat_tasks (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL,
 prompt TEXT NOT NULL,
 attachment_name TEXT,
 attachment_text TEXT,
 state TEXT NOT NULL CHECK(state IN ('queued','running','paused','review','blocked')),
 attempt TEXT,
 updated_at BIGINT NOT NULL DEFAULT (floor(extract(epoch from clock_timestamp()))::bigint),
 created_at BIGINT NOT NULL DEFAULT (floor(extract(epoch from clock_timestamp()))::bigint)
);
CREATE INDEX IF NOT EXISTS chat_tasks_owner_created ON chat_tasks(owner, created_at DESC);

ALTER TABLE chat_tasks ADD COLUMN allow_ai INTEGER NOT NULL DEFAULT 0 CHECK(allow_ai IN (0,1));

CREATE TABLE IF NOT EXISTS engineering_queue (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('dashboard-theme','composer-keyboard')),
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','blocked','paused','verified')),
 requested_at BIGINT NOT NULL DEFAULT (floor(extract(epoch from clock_timestamp()))::bigint),
 lease_until BIGINT NOT NULL DEFAULT 0,
 attempts INTEGER NOT NULL DEFAULT 0,
 run_id TEXT,
 pr INTEGER,
 merge_sha TEXT,
 evidence TEXT
);
CREATE INDEX IF NOT EXISTS engineering_queue_pending ON engineering_queue(status, requested_at);

CREATE TABLE IF NOT EXISTS engineering_control (
 id INTEGER PRIMARY KEY CHECK(id=1),
 paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0,1)),
 updated_at BIGINT NOT NULL DEFAULT (floor(extract(epoch from clock_timestamp()))::bigint)
);
INSERT INTO engineering_control(id) VALUES (1) ON CONFLICT (id) DO NOTHING;
CREATE TABLE IF NOT EXISTS engineering_inspections (
 day BIGINT PRIMARY KEY,
 base_sha TEXT NOT NULL,
 blueprint_sha TEXT NOT NULL,
 charter_sha TEXT NOT NULL,
 observed_sha TEXT,
 source_url TEXT NOT NULL,
 source_status TEXT NOT NULL,
 run_id TEXT NOT NULL
);

ALTER TABLE engineering_queue ADD COLUMN recipe TEXT CHECK(recipe IS NULL OR recipe='dashboard-theme-selector');
CREATE UNIQUE INDEX IF NOT EXISTS engineering_one_recipe ON engineering_queue(owner,recipe) WHERE recipe IS NOT NULL;

CREATE TABLE IF NOT EXISTS engineering_model_tasks (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL,
 kind TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','blocked','paused','verified')),
 requested_at BIGINT NOT NULL DEFAULT (floor(extract(epoch from clock_timestamp()))::bigint),
 attempts INTEGER NOT NULL DEFAULT 0,
 lease_until BIGINT NOT NULL DEFAULT 0,
 available_at BIGINT NOT NULL DEFAULT 0,
 run_id TEXT, pr INTEGER, merge_sha TEXT, evidence TEXT,
 research TEXT NOT NULL, base_sha TEXT, proposal TEXT, provider TEXT, reason TEXT
);
CREATE TABLE IF NOT EXISTS engineering_intake (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, command TEXT NOT NULL,
 requested_at BIGINT NOT NULL DEFAULT (floor(extract(epoch from clock_timestamp()))::bigint), run_id TEXT,
 status TEXT NOT NULL CHECK(status IN ('queued','inspected','needs_scope','paused')),
 summary TEXT
);

CREATE TABLE IF NOT EXISTS engineering_usage (
 id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
 task_id TEXT NOT NULL REFERENCES engineering_model_tasks(id),
 run_id TEXT NOT NULL,
 provider TEXT NOT NULL CHECK(provider IN ('groq','openrouter-free')),
 outcome TEXT NOT NULL CHECK(outcome IN ('accepted','daily_quota','provider_or_validation_failure','invalid_proposal')),
 prompt_tokens INTEGER, completion_tokens INTEGER, reported_cost DOUBLE PRECISION,
 recorded_at BIGINT NOT NULL DEFAULT (floor(extract(epoch from clock_timestamp()))::bigint)
);

CREATE TABLE IF NOT EXISTS engineering_discovery_reports (
 day BIGINT PRIMARY KEY,
 base_sha TEXT NOT NULL,
 run_id TEXT NOT NULL,
 report TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS engineering_discovery_runs (
 day BIGINT NOT NULL,
 base_sha TEXT NOT NULL,
 run_id TEXT NOT NULL,
 report TEXT NOT NULL,
 created_at BIGINT NOT NULL DEFAULT (floor(extract(epoch from clock_timestamp()))::bigint),
 PRIMARY KEY(day,base_sha)
);
INSERT INTO engineering_discovery_runs(day,base_sha,run_id,report)
 SELECT day,base_sha,run_id,report FROM engineering_discovery_reports ON CONFLICT (day,base_sha) DO NOTHING;

CREATE UNIQUE INDEX engineering_model_tasks_one_active_kind ON engineering_model_tasks(owner,kind) WHERE status IN ('queued','running','paused');
CREATE INDEX engineering_model_tasks_dynamic_kind ON engineering_model_tasks(kind,status,requested_at);
CREATE INDEX engineering_usage_attempts_recorded ON engineering_usage(recorded_at DESC,task_id);
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE actors ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE budget_months ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE development_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE development_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE development_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE engineering_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE engineering_control ENABLE ROW LEVEL SECURITY;
ALTER TABLE engineering_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE engineering_model_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE engineering_intake ENABLE ROW LEVEL SECURITY;
ALTER TABLE engineering_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE engineering_discovery_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE engineering_discovery_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA badp FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA badp FROM PUBLIC, anon, authenticated;
COMMIT;
