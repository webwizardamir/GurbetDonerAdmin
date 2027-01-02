-- One-off data operation, 2027-01-02. NOT a migration: never re-run.
--
-- Pre go-live cleanup. Since the 2026-12-11 wipe exactly one order was entered: a 1 kg test by
-- the developer account (order 1, invoice GD00001, never emailed). This removes it and puts the
-- numbering back to 1. It ABORTS if any other order exists, so a real order can never be lost.
--
-- Stock, customers, products and prices are untouched. Deleted rows are copied to
-- backup_20270102.* first (REVOKEd from app roles).

BEGIN;

LOCK TABLE public.orders, public.order_items, public.documents IN ACCESS EXCLUSIVE MODE;

CREATE SCHEMA backup_20270102;
REVOKE ALL ON SCHEMA backup_20270102 FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  c_order CONSTANT uuid := 'e9709d13-124e-489e-9acf-f943c971faf2';
  t text;
  tables text[] := ARRAY['documents', 'order_items', 'orders'];
  stock_before jsonb;
  stock_after  jsonb;
BEGIN
  IF (SELECT count(*) FROM public.orders) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.orders WHERE id = c_order)
     OR EXISTS (SELECT 1 FROM public.documents WHERE order_id IS DISTINCT FROM c_order)
     OR EXISTS (SELECT 1 FROM public.document_sends)
     OR EXISTS (SELECT 1 FROM public.order_refunds)
     OR EXISTS (SELECT 1 FROM public.payment_overviews) THEN
    RAISE EXCEPTION 'unexpected data present: re-check before wiping';
  END IF;

  SELECT jsonb_object_agg(id, stock_quantity) INTO stock_before FROM public.products;

  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('CREATE TABLE backup_20270102.%I AS SELECT * FROM public.%I', t, t);
    EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER USER', t);
  END LOOP;

  DELETE FROM public.documents   WHERE order_id = c_order;
  DELETE FROM public.order_items WHERE order_id = c_order;
  DELETE FROM public.orders      WHERE id = c_order;

  CREATE TABLE backup_20270102.audit_logs_orders AS
    SELECT * FROM public.audit_logs WHERE entity_type = ANY (tables);
  DELETE FROM public.audit_logs WHERE entity_type = ANY (tables);

  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER USER', t);
  END LOOP;

  UPDATE public.document_settings SET
    order_next_number              = 1,
    invoice_next_number            = 1,
    proforma_next_number           = 1,
    credit_note_next_number        = 1,
    packing_slip_next_number       = 1,
    order_confirmation_next_number = 1,
    payment_reminder_next_number   = 1;

  SELECT jsonb_object_agg(id, stock_quantity) INTO stock_after FROM public.products;
  IF stock_after IS DISTINCT FROM stock_before THEN
    RAISE EXCEPTION 'stock moved during the wipe';
  END IF;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA backup_20270102 FROM PUBLIC, anon, authenticated;

COMMIT;
