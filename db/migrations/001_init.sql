-- 001_init: core schema (savings contributions are transfers with goal_id). Statements are separated by lines containing only --;;
-- Invariants (enforced here, not just in app code):
--  * every user-owned row has user_id and an RLS policy (app.user_id) ; FORCE RLS
--  * money is bigint minor units, amounts are > 0, direction comes from `type`
--  * (user_id, account_id, external_id) unique -> provider IDs can never import twice
--  * (schedule_id, due_date) unique -> recurring occurrences are idempotent
--  * composite FKs (id,user_id) prevent linking rows across users
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN;
  END IF;
END $$;
--;;
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
--;;
CREATE UNIQUE INDEX users_email_lower ON users (lower(email));
--;;
CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
--;;
CREATE INDEX sessions_user ON sessions(user_id);
--;;
CREATE TABLE profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name text,
  currency text NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  budget_start_day int NOT NULL DEFAULT 1 CHECK (budget_start_day BETWEEN 1 AND 31),
  onboarding_step int NOT NULL DEFAULT 0,
  onboarding_done boolean NOT NULL DEFAULT false,
  ai_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--;;
CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  kind text NOT NULL DEFAULT 'bank' CHECK (kind IN ('bank','cash','wallet','savings','credit')),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  -- NULL = balance unknown (never silently treated as zero)
  opening_balance_minor bigint,
  opening_as_of date,
  -- spendable accounts feed "available funds"; savings/other accounts are excluded
  include_in_spendable boolean NOT NULL DEFAULT true,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  CHECK ((opening_balance_minor IS NULL) = (opening_as_of IS NULL))
);
--;;
CREATE TABLE categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  color text NOT NULL DEFAULT '#a3e635',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  UNIQUE (user_id, name)
);
--;;
CREATE TABLE import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  filename text,
  total_rows int NOT NULL,
  imported_rows int NOT NULL,
  skipped_rows int NOT NULL,
  error_rows int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  FOREIGN KEY (account_id, user_id) REFERENCES accounts(id, user_id) ON DELETE CASCADE
);
--;;
CREATE TABLE schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('bill','income')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  -- NULL amount = unknown, surfaced as an explicit assumption in the UI
  amount_minor bigint CHECK (amount_minor IS NULL OR amount_minor > 0),
  is_estimate boolean NOT NULL DEFAULT false,
  frequency text NOT NULL CHECK (frequency IN ('once','weekly','biweekly','monthly','yearly')),
  anchor_date date NOT NULL,
  created_on date NOT NULL, -- local date of creation; occurrences before it are never generated
  end_date date,
  category_id uuid,
  account_id uuid,
  confirmed boolean NOT NULL DEFAULT true, -- income only: false = uncertain, never counted as guaranteed
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  FOREIGN KEY (category_id, user_id) REFERENCES categories(id, user_id),
  FOREIGN KEY (account_id, user_id) REFERENCES accounts(id, user_id)
);
--;;
CREATE TABLE savings_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  target_minor bigint NOT NULL CHECK (target_minor > 0),
  deadline date,
  -- planned contribution per budget period (intent, NOT money moved)
  planned_per_period_minor bigint NOT NULL DEFAULT 0 CHECK (planned_per_period_minor >= 0),
  -- savings account holding the money; when tracked_separately it is excluded from spendable funds
  account_id uuid,
  tracked_separately boolean NOT NULL DEFAULT false,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  FOREIGN KEY (account_id, user_id) REFERENCES accounts(id, user_id) ON DELETE SET NULL (account_id),
  CHECK (NOT tracked_separately OR account_id IS NOT NULL)
);
--;;
CREATE TABLE transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  -- transfer: account_id = from, transfer_account_id = to
  transfer_account_id uuid,
  type text NOT NULL CHECK (type IN ('expense','income','refund','transfer','adjustment')),
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('pending','posted','reversed')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  -- only for adjustment: +1 / -1
  direction smallint CHECK (direction IN (1,-1)),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  txn_date date NOT NULL,
  txn_time timestamptz,
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 300),
  merchant text CHECK (merchant IS NULL OR length(merchant) <= 120),
  category_id uuid,
  notes text CHECK (notes IS NULL OR length(notes) <= 1000),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','csv','integration')),
  refund_of_id uuid,
  import_batch_id uuid,
  external_id text,
  fingerprint text,
  goal_id uuid,
  replaces_pending_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id),
  FOREIGN KEY (account_id, user_id) REFERENCES accounts(id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (transfer_account_id, user_id) REFERENCES accounts(id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (category_id, user_id) REFERENCES categories(id, user_id),
  FOREIGN KEY (refund_of_id, user_id) REFERENCES transactions(id, user_id) ON DELETE SET NULL (refund_of_id),
  FOREIGN KEY (import_batch_id, user_id) REFERENCES import_batches(id, user_id) ON DELETE SET NULL (import_batch_id),
  FOREIGN KEY (goal_id, user_id) REFERENCES savings_goals(id, user_id) ON DELETE SET NULL (goal_id),
  FOREIGN KEY (replaces_pending_id, user_id) REFERENCES transactions(id, user_id) ON DELETE SET NULL (replaces_pending_id),
  CHECK ((type = 'transfer') = (transfer_account_id IS NOT NULL)),
  CHECK (type <> 'transfer' OR transfer_account_id <> account_id),
  CHECK ((type = 'adjustment') = (direction IS NOT NULL)),
  CHECK (type = 'refund' OR refund_of_id IS NULL)
);
--;;
CREATE UNIQUE INDEX transactions_external ON transactions(user_id, account_id, external_id) WHERE external_id IS NOT NULL;
--;;
CREATE INDEX transactions_user_date ON transactions(user_id, txn_date DESC, created_at DESC);
--;;
CREATE INDEX transactions_user_fp ON transactions(user_id, account_id, fingerprint) WHERE fingerprint IS NOT NULL;
--;;
CREATE TABLE schedule_occurrences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  schedule_id uuid NOT NULL,
  nominal_date date NOT NULL, -- idempotency identity (key = kind:schedule:nominal_date)
  due_date date NOT NULL,
  amount_minor bigint CHECK (amount_minor IS NULL OR amount_minor > 0),
  status text NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','paid','skipped')),
  txn_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (schedule_id, nominal_date),
  UNIQUE (id, user_id),
  FOREIGN KEY (schedule_id, user_id) REFERENCES schedules(id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (txn_id, user_id) REFERENCES transactions(id, user_id) ON DELETE SET NULL (txn_id)
);
--;;
CREATE INDEX occurrences_user_due ON schedule_occurrences(user_id, due_date);
--;;
CREATE TABLE category_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id uuid, -- NULL = overall spending target
  limit_minor bigint NOT NULL CHECK (limit_minor > 0),
  warn_percent int NOT NULL DEFAULT 80 CHECK (warn_percent BETWEEN 1 AND 100),
  FOREIGN KEY (category_id, user_id) REFERENCES categories(id, user_id) ON DELETE CASCADE
);
--;;
CREATE UNIQUE INDEX budgets_unique ON category_budgets(user_id, COALESCE(category_id, '00000000-0000-0000-0000-000000000000'::uuid));
--;;
CREATE TABLE integration_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  status text NOT NULL DEFAULT 'not_configured' CHECK (status IN ('not_configured','pending_consent','active','revoked','error')),
  last_sync_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider)
);
--;;
CREATE TABLE audit_events (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
--;;
-- Row-level security: tenant tables only visible/modifiable for app.user_id
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['accounts','categories','import_batches','schedules','savings_goals','transactions',
    'schedule_occurrences','category_budgets','integration_connections','audit_events']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY owner_all ON %I FOR ALL TO app_user
      USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
      WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid)$p$, t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_user', t);
  END LOOP;
  ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
  ALTER TABLE profiles FORCE ROW LEVEL SECURITY;
  CREATE POLICY owner_all ON profiles FOR ALL TO app_user
    USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
    WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
  GRANT SELECT, INSERT, UPDATE, DELETE ON profiles TO app_user;
END $$;
--;;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO app_user;
--;;
-- app_user can never touch credentials/sessions
REVOKE ALL ON users, sessions FROM app_user;
