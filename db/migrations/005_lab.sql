-- 005: Payment Reliability Lab. SYNTHETIC payments only; completely separate from the user's finance tables.
-- Guarantees enforced by the database, independent of application code:
--  * one stored event per (user, provider_event_id)            -> duplicate deliveries collapse
--  * at most one capture ledger row per payment                -> a payment can never be counted twice
--  * one ledger row per refund id                              -> a refund can never be applied twice
--  * 0 <= refunded <= amount
--  * app_user cannot UPDATE or DELETE ledger or log rows       -> append-only
CREATE TABLE lab_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'created' CHECK (status IN ('created','pending','failed','succeeded','partially_refunded','refunded')),
  refunded_minor bigint NOT NULL DEFAULT 0 CHECK (refunded_minor >= 0 AND refunded_minor <= amount_minor),
  attempt int NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  captured_attempt int,
  label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);
--;;
CREATE TABLE lab_idempotency_keys (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key text NOT NULL CHECK (length(key) BETWEEN 8 AND 100),
  request_hash text NOT NULL,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
--;;
CREATE TABLE lab_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_event_id text NOT NULL,
  payment_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('payment.pending','payment.succeeded','payment.failed','refund.succeeded')),
  amount_minor bigint NOT NULL,
  attempt int NOT NULL DEFAULT 1,
  refund_id text,
  payload_hash text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processed','ignored','dead')),
  outcome text,
  tries int NOT NULL DEFAULT 0,       -- processing failures
  defers int NOT NULL DEFAULT 0,      -- waits for a prerequisite (refund before success); not failures
  delivery_count int NOT NULL DEFAULT 1,
  fail_times int NOT NULL DEFAULT 0, -- fault injection (set by the simulator only, never by a webhook body)
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (user_id, provider_event_id),
  UNIQUE (id, user_id),
  FOREIGN KEY (payment_id, user_id) REFERENCES lab_payments(id, user_id) ON DELETE CASCADE
);
--;;
CREATE INDEX lab_events_queue ON lab_events(next_attempt_at, received_at) WHERE status = 'queued';
--;;
CREATE TABLE lab_ledger (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL,
  event_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('capture','refund')),
  refund_id text,
  amount_minor bigint NOT NULL CHECK ((kind = 'capture' AND amount_minor > 0) OR (kind = 'refund' AND amount_minor < 0)),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((kind = 'refund') = (refund_id IS NOT NULL)),
  UNIQUE (event_id),
  FOREIGN KEY (payment_id, user_id) REFERENCES lab_payments(id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (event_id, user_id) REFERENCES lab_events(id, user_id) ON DELETE CASCADE
);
--;;
CREATE UNIQUE INDEX lab_ledger_one_capture ON lab_ledger(payment_id) WHERE kind = 'capture';
--;;
CREATE UNIQUE INDEX lab_ledger_one_refund ON lab_ledger(payment_id, refund_id) WHERE kind = 'refund';
--;;
CREATE TABLE lab_log (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL,
  level text NOT NULL DEFAULT 'info' CHECK (level IN ('info','warn','error')),
  message text NOT NULL,
  from_status text,
  to_status text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (payment_id, user_id) REFERENCES lab_payments(id, user_id) ON DELETE CASCADE
);
--;;
-- What the simulated payment provider believes, one row per attempt (a retry never erases history).
CREATE TABLE lab_provider_payments (
  payment_id uuid NOT NULL,
  attempt int NOT NULL DEFAULT 1,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('pending','failed','succeeded')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  PRIMARY KEY (payment_id, attempt),
  FOREIGN KEY (payment_id, user_id) REFERENCES lab_payments(id, user_id) ON DELETE CASCADE
);
--;;
CREATE TABLE lab_provider_refunds (
  payment_id uuid NOT NULL,
  refund_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  PRIMARY KEY (payment_id, refund_id),
  FOREIGN KEY (payment_id, user_id) REFERENCES lab_payments(id, user_id) ON DELETE CASCADE
);
--;;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['lab_payments','lab_idempotency_keys','lab_events','lab_ledger','lab_log','lab_provider_payments','lab_provider_refunds']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY owner_all ON %I FOR ALL TO app_user
      USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
      WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid)$p$, t);
  END LOOP;
END $$;
--;;
GRANT SELECT, INSERT, UPDATE, DELETE ON lab_payments, lab_idempotency_keys, lab_events, lab_provider_payments, lab_provider_refunds TO app_user;
--;;
GRANT SELECT, INSERT ON lab_ledger, lab_log TO app_user;
--;;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO app_user;
--;;
-- a non-superuser connecting role must be able to SET ROLE app_user
GRANT app_user TO CURRENT_USER;
--;;
-- the background worker (connecting role, not app_user) may only discover WHICH users have due events
CREATE POLICY worker_discover ON lab_events FOR SELECT TO CURRENT_USER USING (true);
