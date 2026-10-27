-- 002: per-user capture tokens for the alert-ingest endpoint (/api/ingest).
-- Like users/sessions this table is admin-only: the token is looked up by hash BEFORE the user is known,
-- so it is not exposed to app_user at all. Only a SHA-256 hash is stored; the token itself is shown once.
CREATE TABLE ingest_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 60),
  token_hash text NOT NULL UNIQUE,
  account_id uuid,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (account_id, user_id) REFERENCES accounts(id, user_id) ON DELETE SET NULL (account_id)
);
--;;
CREATE INDEX ingest_tokens_user ON ingest_tokens(user_id);
--;;
REVOKE ALL ON ingest_tokens FROM app_user;
