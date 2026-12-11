-- One-off data operation, 2026-12-11. NOT a migration: never re-run.
--
-- Gurbet Doner was not live; every order in the database was trial data. The owner asked for a
-- FULL RESET: every order plus everything hanging off it (documents, email log, refunds,
-- reminders, statements, saved route plans) and the order / document numbering back to 1.
--
-- Stock is deliberately LEFT AS IS (owner's choice): order_items_restore_stock would otherwise
-- add every deleted line back onto products.stock_quantity, so all user triggers on the touched
-- tables are disabled for the duration. FK cascades are internal triggers and still run.
--
-- Everything deleted is copied to backup_20261211.* first (REVOKEd from app roles).

BEGIN;

CREATE SCHEMA IF NOT EXISTS backup_20261211;
REVOKE ALL ON SCHEMA backup_20261211 FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  -- Children first. Tables that may not exist on this database are skipped.
  t text;
  tables text[] := ARRAY[
    'invoice_reminders', 'invoice_reminder_state',
    'document_sends', 'payment_overviews', 'documents',
    'order_refund_items', 'order_refunds',
    'order_discounts', 'order_fees', 'reminders',
    'payments', 'invoices',
    'order_items', 'orders',
    'delivery_route_plans'
  ];
  stock_before numeric;
  stock_after  numeric;
BEGIN
  SELECT COALESCE(SUM(stock_quantity), 0) INTO stock_before FROM public.products;

  -- Back up and silence triggers.
  FOREACH t IN ARRAY tables LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('CREATE TABLE backup_20261211.%I AS SELECT * FROM public.%I', t, t);
      EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER USER', t);
    END IF;
  END LOOP;

  -- Delete.
  FOREACH t IN ARRAY tables LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DELETE FROM public.%I', t);
    END IF;
  END LOOP;

  -- Audit rows describing the deleted entities (entity_type = TG_TABLE_NAME, see 00084).
  EXECUTE 'CREATE TABLE backup_20261211.audit_logs_orders AS SELECT * FROM public.audit_logs
           WHERE entity_type = ANY ($1)' USING tables;
  DELETE FROM public.audit_logs WHERE entity_type = ANY (tables);

  -- Re-enable triggers.
  FOREACH t IN ARRAY tables LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER USER', t);
    END IF;
  END LOOP;

  -- Numbering back to 1. The atomic RPCs take GREATEST(counter, max_used + 1); with the
  -- tables empty the counter wins.
  UPDATE public.document_settings SET
    order_next_number              = 1,
    invoice_next_number            = 1,
    proforma_next_number           = 1,
    credit_note_next_number        = 1,
    packing_slip_next_number       = 1,
    order_confirmation_next_number = 1,
    payment_reminder_next_number   = 1;

  SELECT COALESCE(SUM(stock_quantity), 0) INTO stock_after FROM public.products;
  IF stock_after IS DISTINCT FROM stock_before THEN
    RAISE EXCEPTION 'stock moved during the wipe: % -> %', stock_before, stock_after;
  END IF;
  IF EXISTS (SELECT 1 FROM public.orders) OR EXISTS (SELECT 1 FROM public.documents) THEN
    RAISE EXCEPTION 'wipe incomplete';
  END IF;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA backup_20261211 FROM PUBLIC, anon, authenticated;

COMMIT;
