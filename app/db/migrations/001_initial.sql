-- app.db initial schema (ADR-003 §3.4). Forward-only: change tables in a new file.
-- Decision vocabulary matches lab.complaints: accepted | rejected | partial refund, ai | human.

CREATE TABLE cases (
  id                    TEXT PRIMARY KEY,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  business_date         TEXT NOT NULL,
  status                TEXT NOT NULL CHECK (status IN ('processing', 'failed', 'proposed', 'decided')),
  failed_step           TEXT CHECK (failed_step IN ('image', 'rules', 'jev', 'agent')),
  case_type             TEXT NOT NULL CHECK (case_type IN ('complaint', 'return')),
  order_id              INTEGER,
  order_item_id         INTEGER,
  product_id            INTEGER,
  customer_id           INTEGER,
  category              TEXT NOT NULL,
  model_text            TEXT NOT NULL,
  purchase_date_form    TEXT NOT NULL,
  reason_text           TEXT,
  purchase_date_used    TEXT,
  purchase_date_source  TEXT CHECK (purchase_date_source IN ('order', 'form')),
  order_snapshot        TEXT,
  form_mismatches       TEXT,
  unverified            INTEGER NOT NULL DEFAULT 0 CHECK (unverified IN (0, 1)),
  reason_category       TEXT,
  image_path            TEXT,
  image_original_format TEXT,
  image_bytes_in        INTEGER,
  image_bytes_out       INTEGER,
  image_assessment      TEXT,
  llm_cost_usd          REAL NOT NULL DEFAULT 0
);
CREATE INDEX idx_cases_created ON cases(created_at);
CREATE INDEX idx_cases_customer ON cases(customer_id, status);

CREATE TABLE rule_results (
  case_id          TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  rule_key         TEXT NOT NULL,
  value_json       TEXT NOT NULL,
  passed           INTEGER CHECK (passed IN (0, 1)),
  is_hard          INTEGER NOT NULL CHECK (is_hard IN (0, 1)),
  is_approximation INTEGER NOT NULL CHECK (is_approximation IN (0, 1)),
  label_pl         TEXT NOT NULL,
  UNIQUE (case_id, rule_key)
);

CREATE TABLE jev_judgments (
  case_id            TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  question_key       TEXT NOT NULL,
  asked              INTEGER NOT NULL CHECK (asked IN (0, 1)),
  status             TEXT NOT NULL CHECK (status IN ('ok', 'unavailable', 'not_asked')),
  answer             TEXT,
  probability        REAL,
  probabilities_json TEXT,
  threshold_json     TEXT,
  met                INTEGER NOT NULL CHECK (met IN (0, 1)),
  used_in_decision   INTEGER NOT NULL CHECK (used_in_decision IN (0, 1)),
  model_snapshot     TEXT,
  request_id         TEXT,
  cost_usd           REAL,
  created_at         TEXT NOT NULL,
  UNIQUE (case_id, question_key)
);

CREATE TABLE proposals (
  case_id                   TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
  decision                  TEXT NOT NULL CHECK (decision IN ('accepted', 'rejected', 'partial refund')),
  next_step                 TEXT NOT NULL CHECK (next_step IN ('auto', 'human', 'ask_customer')),
  human_review_reasons_json TEXT NOT NULL,
  justification_md          TEXT NOT NULL,
  cited_rules_json          TEXT NOT NULL,
  conflicts_json            TEXT NOT NULL,
  contradictions_json       TEXT NOT NULL,
  injection_detected        INTEGER NOT NULL CHECK (injection_detected IN (0, 1)),
  fallback_used             INTEGER NOT NULL CHECK (fallback_used IN (0, 1)),
  first_message_md          TEXT NOT NULL,
  model                     TEXT,
  proposal_json             TEXT NOT NULL,
  created_at                TEXT NOT NULL
);

CREATE TABLE final_decisions (
  case_id                TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
  decision               TEXT NOT NULL CHECK (decision IN ('accepted', 'rejected', 'partial refund')),
  decision_source        TEXT NOT NULL CHECK (decision_source IN ('ai', 'human')),
  override_justification TEXT,
  decided_at             TEXT NOT NULL,
  CHECK (
    (decision_source = 'ai' AND override_justification IS NULL)
    OR (decision_source = 'human' AND length(trim(override_justification)) >= 10)
  )
);

CREATE TABLE analytics_sessions (
  id         TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE chat_messages (
  id                   TEXT PRIMARY KEY,
  case_id              TEXT REFERENCES cases(id) ON DELETE CASCADE,
  analytics_session_id TEXT REFERENCES analytics_sessions(id) ON DELETE CASCADE,
  role                 TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  message_json         TEXT NOT NULL,
  created_at           TEXT NOT NULL,
  seq                  INTEGER NOT NULL,
  CHECK ((case_id IS NULL) <> (analytics_session_id IS NULL))
);
CREATE INDEX idx_chat_messages_case ON chat_messages(case_id, seq);
CREATE INDEX idx_chat_messages_session ON chat_messages(analytics_session_id, seq);

CREATE TABLE sql_audit_log (
  id          INTEGER PRIMARY KEY,
  session_id  TEXT NOT NULL,
  question    TEXT,
  sql_text    TEXT,
  attempt     INTEGER NOT NULL CHECK (attempt BETWEEN 1 AND 3),
  outcome     TEXT NOT NULL CHECK (outcome IN ('success', 'error', 'rejected', 'timeout', 'truncated')),
  row_count   INTEGER,
  duration_ms INTEGER,
  error_text  TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_sql_audit_session ON sql_audit_log(session_id, created_at);
