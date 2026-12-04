-- Candidate migration: apply via tracked Lovable migrations, not direct DDL.
BEGIN;
CREATE SCHEMA badp;
REVOKE ALL ON SCHEMA badp FROM PUBLIC, anon, authenticated;
CREATE TABLE badp.projects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES auth.users(id),
 name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 120),
 repository text NOT NULL CHECK(repository ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,owner_id), UNIQUE(owner_id,repository)
);
CREATE TABLE badp.tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL, owner_id uuid NOT NULL,
 objective text NOT NULL CHECK(char_length(objective) BETWEEN 1 AND 4000),
 request_key uuid NOT NULL,
 status text NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','authorized','queued','inspecting','planning','generating','verifying','review_ready','publishing','pr_open','merge_ready','merged','deploying','verified','completed','blocked','failed','cancelled','rolled_back')),
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(project_id,owner_id) REFERENCES badp.projects(id,owner_id),
 UNIQUE(project_id,request_key), UNIQUE(id,project_id,owner_id)
);
CREATE TABLE badp.task_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 task_id uuid NOT NULL, project_id uuid NOT NULL, owner_id uuid NOT NULL,
 revision bigint NOT NULL CHECK(revision>=0), event_type text NOT NULL,
 evidence_ref text NOT NULL CHECK(char_length(evidence_ref) BETWEEN 1 AND 2048),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(task_id,project_id,owner_id) REFERENCES badp.tasks(id,project_id,owner_id),
 UNIQUE(task_id,revision)
);
CREATE TABLE badp.project_controls (
 project_id uuid PRIMARY KEY, owner_id uuid NOT NULL,
 paused boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(project_id,owner_id) REFERENCES badp.projects(id,owner_id)
);
CREATE INDEX tasks_project_status ON badp.tasks(project_id,status,created_at);
ALTER TABLE badp.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE badp.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE badp.task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE badp.project_controls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA badp FROM PUBLIC, anon, authenticated;
COMMIT;
