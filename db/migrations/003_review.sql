-- 003: captured (auto) transactions are flagged until the user says what they were for.
ALTER TABLE transactions ADD COLUMN needs_review boolean NOT NULL DEFAULT false;
--;;
CREATE INDEX transactions_review ON transactions(user_id, txn_date DESC) WHERE needs_review;
--;;
-- when to prompt: instant = every time the app opens with pending items; daily = once in the evening; off = inbox only
ALTER TABLE profiles ADD COLUMN review_mode text NOT NULL DEFAULT 'instant' CHECK (review_mode IN ('instant','daily','off'));
