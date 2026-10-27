-- 004: Web Push subscriptions (one per browser/device). RLS like other tenant tables.
CREATE TABLE push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL,
  label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_success_at timestamptz,
  UNIQUE (endpoint)
);
--;;
CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);
--;;
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
--;;
ALTER TABLE push_subscriptions FORCE ROW LEVEL SECURITY;
--;;
CREATE POLICY owner_all ON push_subscriptions FOR ALL TO app_user
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
--;;
GRANT SELECT, INSERT, UPDATE, DELETE ON push_subscriptions TO app_user;
