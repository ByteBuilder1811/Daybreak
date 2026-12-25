-- 006: short-lived copy of a deleted transaction so a delete can be undone exactly (source, references and bill link included).
-- Purged after a day by the next delete; removed with the user; isolated by RLS like every tenant table.
CREATE TABLE deleted_transactions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  occurrence_id uuid,
  deleted_at timestamptz NOT NULL DEFAULT now()
);
--;;
CREATE INDEX deleted_transactions_user ON deleted_transactions(user_id, deleted_at);
--;;
ALTER TABLE deleted_transactions ENABLE ROW LEVEL SECURITY;
--;;
ALTER TABLE deleted_transactions FORCE ROW LEVEL SECURITY;
--;;
CREATE POLICY owner_all ON deleted_transactions FOR ALL TO app_user
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
--;;
GRANT SELECT, INSERT, DELETE ON deleted_transactions TO app_user;
