-- Running this script again preserves existing study records.
CREATE TABLE IF NOT EXISTS learners (
  learner TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 0,
  progress TEXT,
  stats TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  digest TEXT PRIMARY KEY,
  learner TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);

CREATE TABLE IF NOT EXISTS pending (
  ticket TEXT PRIMARY KEY,
  state TEXT UNIQUE NOT NULL,
  nonce TEXT NOT NULL,
  verifier TEXT NOT NULL,
  expires INTEGER NOT NULL,
  learner TEXT,
  proof TEXT,
  pin TEXT,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS pending_expiry ON pending(expires);
