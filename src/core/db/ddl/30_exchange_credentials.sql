-- 30_exchange_credentials.sql
-- Per-user exchange API keys (encrypted at rest).

BEGIN;
SET search_path = settings, public;

CREATE TABLE IF NOT EXISTS exchange_credentials (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES auth."user"(user_id) ON DELETE CASCADE,
  exchange        text NOT NULL,
  label           text,
  api_key_enc     text NOT NULL,
  key_fingerprint text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  revoked_at      timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_exchange_credentials_active
  ON exchange_credentials (user_id, exchange, key_fingerprint)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS ix_exchange_credentials_user_exchange
  ON exchange_credentials (user_id, exchange);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgname = 't_exchange_credentials_u'
  ) THEN
    CREATE TRIGGER t_exchange_credentials_u
    BEFORE UPDATE ON exchange_credentials
    FOR EACH ROW EXECUTE FUNCTION util.touch_updated_at();
  END IF;
END$$;

ALTER TABLE exchange_credentials ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol_r text := 'exchange_credentials_r';
  pol_w text := 'exchange_credentials_w';
  tgt_read text := 'PUBLIC';
  tgt_write text := 'PUBLIC';
  cur_expr text := 'nullif(current_setting(''app.current_user_id'', true), '''')::uuid';
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cp_reader')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cp_app')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cp_writer')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cp_admin') THEN
    tgt_read  := 'cp_reader, cp_app, cp_writer, cp_admin';
    tgt_write := 'cp_app, cp_writer, cp_admin';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'settings'
      AND tablename = 'exchange_credentials'
      AND policyname = pol_r
  ) THEN
    EXECUTE format(
      'create policy %I on settings.exchange_credentials
         for select
         to %s
         using (user_id = %s)',
      pol_r, tgt_read, cur_expr
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'settings'
      AND tablename = 'exchange_credentials'
      AND policyname = pol_w
  ) THEN
    EXECUTE format(
      'create policy %I on settings.exchange_credentials
         for all
         to %s
         using (user_id = %s)
         with check (user_id = %s)',
      pol_w, tgt_write, cur_expr, cur_expr
    );
  END IF;
END$$;

COMMIT;
