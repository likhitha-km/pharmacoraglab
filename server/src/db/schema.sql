-- PharmacoRAG schema (version 1). Every tenant-owned table carries org_id.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text UNIQUE NOT NULL,
  industry text,
  size text,
  region text,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL,
  name text NOT NULL,
  password_hash text,
  mfa_secret_enc text,
  mfa_enabled boolean NOT NULL DEFAULT false,
  is_platform_admin boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active',
  failed_logins int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES organisations(id) ON DELETE CASCADE,
  key text NOT NULL,
  name text NOT NULL,
  description text,
  level int NOT NULL DEFAULT 9,
  permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  scope text NOT NULL DEFAULT 'assigned',
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS roles_org_key ON roles (COALESCE(org_id, '00000000-0000-0000-0000-000000000000'::uuid), key);

CREATE TABLE IF NOT EXISTS memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles(id),
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id)
);

CREATE TABLE IF NOT EXISTS teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS team_members (
  team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, user_id)
);

CREATE TABLE IF NOT EXISTS invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  email text NOT NULL,
  role_id uuid NOT NULL REFERENCES roles(id),
  team_id uuid REFERENCES teams(id) ON DELETE SET NULL,
  token_hash text UNIQUE NOT NULL,
  purpose text NOT NULL DEFAULT 'invite',
  invited_by uuid REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id uuid REFERENCES organisations(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  user_agent text,
  ip text
);

CREATE TABLE IF NOT EXISTS investigations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  ref text NOT NULL,
  title text NOT NULL,
  question text NOT NULL,
  objective text,
  owner_id uuid NOT NULL REFERENCES users(id),
  team_id uuid REFERENCES teams(id) ON DELETE SET NULL,
  visibility text NOT NULL DEFAULT 'members',
  status text NOT NULL DEFAULT 'draft',
  run_state text NOT NULL DEFAULT 'idle',
  priority text NOT NULL DEFAULT 'normal',
  due_date date,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  attention jsonb NOT NULL DEFAULT '{}'::jsonb,
  plan jsonb,
  plan_version int NOT NULL DEFAULT 0,
  plan_confirmed_at timestamptz,
  current_run_id uuid,
  current_brief_version int NOT NULL DEFAULT 0,
  watch_enabled boolean NOT NULL DEFAULT false,
  watch_every_days int NOT NULL DEFAULT 7,
  watch_last_at timestamptz,
  template_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  UNIQUE (org_id, ref)
);
CREATE INDEX IF NOT EXISTS investigations_org ON investigations (org_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS investigation_members (
  investigation_id uuid NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  role text NOT NULL,
  added_by uuid REFERENCES users(id),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (investigation_id, user_id)
);

CREATE TABLE IF NOT EXISTS runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  investigation_id uuid NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  run_number int NOT NULL,
  trigger text NOT NULL DEFAULT 'manual',
  plan jsonb NOT NULL,
  plan_version int NOT NULL,
  status text NOT NULL DEFAULT 'running',
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  coverage jsonb NOT NULL DEFAULT '[]'::jsonb,
  cohort jsonb,
  analysis jsonb,
  engine jsonb NOT NULL DEFAULT '{}'::jsonb,
  usage jsonb NOT NULL DEFAULT '{}'::jsonb,
  diff jsonb,
  fingerprint text,
  error text,
  started_by uuid REFERENCES users(id),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  cancel_requested boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS runs_inv ON runs (investigation_id, run_number DESC);

-- Shared and organisation-private evidence library (org_id NULL = public source).
CREATE TABLE IF NOT EXISTS documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES organisations(id) ON DELETE CASCADE,
  source_kind text NOT NULL,
  source_name text NOT NULL,
  external_id text NOT NULL,
  title text NOT NULL,
  url text,
  doi text,
  published_at text,
  jurisdiction text,
  license text,
  study_type text,
  content text NOT NULL,
  content_hash text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  uploaded_by uuid REFERENCES users(id),
  retrieved_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS documents_ext ON documents (COALESCE(org_id, '00000000-0000-0000-0000-000000000000'::uuid), source_name, external_id);

CREATE TABLE IF NOT EXISTS chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  org_id uuid REFERENCES organisations(id) ON DELETE CASCADE,
  seq int NOT NULL,
  section text,
  text text NOT NULL,
  char_start int NOT NULL,
  char_end int NOT NULL,
  embedding vector(384),
  tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(section, '') || ' ' || text)) STORED
);
CREATE INDEX IF NOT EXISTS chunks_doc ON chunks (document_id, seq);
CREATE INDEX IF NOT EXISTS chunks_tsv ON chunks USING gin (tsv);
CREATE INDEX IF NOT EXISTS chunks_vec ON chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS evidence_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  investigation_id uuid NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  ref text NOT NULL,
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  chunk_id uuid,
  source_kind text NOT NULL,
  source_name text NOT NULL,
  external_id text,
  title text NOT NULL,
  url text,
  published_at text,
  jurisdiction text,
  study_type text,
  passage text NOT NULL,
  highlight jsonb NOT NULL DEFAULT '[]'::jsonb,
  content_hash text,
  relevance real,
  retrieval_reason text,
  lane text NOT NULL DEFAULT 'support',
  stance text NOT NULL DEFAULT 'inconclusive',
  stance_reason text,
  quality_tier text,
  quality_reason text,
  included boolean NOT NULL DEFAULT true,
  exclusion_reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS evidence_run ON evidence_items (run_id, ref);

CREATE TABLE IF NOT EXISTS briefs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  investigation_id uuid NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  run_id uuid REFERENCES runs(id) ON DELETE SET NULL,
  version int NOT NULL,
  origin text NOT NULL,
  content jsonb NOT NULL,
  verification jsonb NOT NULL DEFAULT '{}'::jsonb,
  change_note text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (investigation_id, version)
);

CREATE TABLE IF NOT EXISTS review_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  investigation_id uuid NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  brief_version int,
  action text NOT NULL,
  claim_id text,
  reason text,
  actor_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  investigation_id uuid NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id),
  parent_id uuid REFERENCES comments(id) ON DELETE CASCADE,
  anchor jsonb,
  body text NOT NULL,
  mentions jsonb NOT NULL DEFAULT '[]'::jsonb,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  title text NOT NULL,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, org_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_events (
  seq bigserial PRIMARY KEY,
  org_id uuid,
  actor_id uuid,
  action text NOT NULL,
  object_type text,
  object_id text,
  summary text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip text,
  prev_hash text,
  hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_org ON audit_events (org_id, seq DESC);

CREATE TABLE IF NOT EXISTS case_datasets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  version int NOT NULL DEFAULT 1,
  file_name text,
  mapping jsonb NOT NULL DEFAULT '{}'::jsonb,
  row_count int NOT NULL DEFAULT 0,
  accepted_count int NOT NULL DEFAULT 0,
  quality jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active',
  uploaded_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS case_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  dataset_id uuid NOT NULL REFERENCES case_datasets(id) ON DELETE CASCADE,
  case_key text NOT NULL,
  drug text NOT NULL,
  drug_norm text NOT NULL,
  reaction text NOT NULL,
  reaction_norm text NOT NULL,
  event_date date,
  report_date date,
  age real,
  sex text,
  serious boolean,
  outcome text,
  country text,
  narrative_enc text,
  flags jsonb NOT NULL DEFAULT '[]'::jsonb,
  duplicate_of uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS case_records_lookup ON case_records (org_id, drug_norm, reaction_norm);

CREATE TABLE IF NOT EXISTS templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES organisations(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  question text NOT NULL,
  defaults jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS saved_searches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  investigation_id uuid NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  brief_version int,
  format text NOT NULL,
  file_name text NOT NULL,
  sha256 text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS source_health (
  source text PRIMARY KEY,
  status text NOT NULL,
  last_success_at timestamptz,
  last_error_at timestamptz,
  last_error text,
  latency_ms int,
  checked_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS source_cache (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

-- Medicine start date for organisation cases, so time-to-onset can be calculated from real dates.
ALTER TABLE case_records ADD COLUMN IF NOT EXISTS drug_start_date date;

-- Recent searches, per person and organisation.
CREATE TABLE IF NOT EXISTS search_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  query text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS search_history_user ON search_history (org_id, user_id, created_at DESC);

-- Files attached to an investigation (tenant- and investigation-scoped).
CREATE TABLE IF NOT EXISTS attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  investigation_id uuid NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  mime text NOT NULL,
  size_bytes int NOT NULL,
  content bytea NOT NULL,
  content_hash text NOT NULL,
  note text,
  uploaded_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attachments_inv ON attachments (investigation_id, created_at DESC);

-- What each agent planned and did in a run (searches are reused by automatic re-checks).
ALTER TABLE runs ADD COLUMN IF NOT EXISTS agents jsonb;

-- Follow-up questions answered by the follow-up agent (kept separate from the reviewed brief).
CREATE TABLE IF NOT EXISTS followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  investigation_id uuid NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  run_id uuid REFERENCES runs(id) ON DELETE SET NULL,
  question text NOT NULL,
  status text NOT NULL DEFAULT 'running',
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  answer jsonb,
  sources jsonb NOT NULL DEFAULT '{}'::jsonb,
  method text,
  usage jsonb,
  asked_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS followups_inv ON followups (investigation_id, created_at DESC);

-- Agent access tokens: let an outside AI agent (through MCP or A2A) read investigations
-- and propose new ones on behalf of one person. Agents can never confirm plans, run,
-- edit, review or approve: those stay with people in the app.
CREATE TABLE IF NOT EXISTS agent_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  prefix text NOT NULL,
  token_hash text UNIQUE NOT NULL,
  scopes jsonb NOT NULL DEFAULT '["read"]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS agent_tokens_user ON agent_tokens (user_id, org_id);

-- Customisable reports: a saved choice of widgets and filters. The data is always computed
-- for the person opening the report, within their own permissions.
CREATE TABLE IF NOT EXISTS report_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  widgets jsonb NOT NULL DEFAULT '[]'::jsonb,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  shared boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS report_definitions_org ON report_definitions (org_id, updated_at DESC);
