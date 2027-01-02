-- 00121: drop the legacy order-total trigger (it charged BTW twice).
--
-- calculate_order_total() dates from 00001, when order_items.total was ex-BTW. Lines have long
-- been stored INCLUDING BTW, so after every write to order_items the trigger replaced the correct
-- header the app had just saved with:
--     subtotal = SUM(line totals incl. BTW)
--     total    = that + tax - discount      (BTW counted twice, delivery_fee dropped)
-- A 1 kg line of 11,90 at 9% was invoiced at 14,04 instead of 12,97.
--
-- The app owns the header: buildOrderRows() on create/edit and recalculateOrderTotals() on
-- single-line add/remove (services/orders.ts). No database function writes order_items.
-- Do not reintroduce a totals trigger.

DROP TRIGGER IF EXISTS calculate_order_total_on_item_change ON public.order_items;
DROP FUNCTION IF EXISTS public.calculate_order_total();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger
             WHERE tgrelid = 'public.order_items'::regclass
               AND tgname = 'calculate_order_total_on_item_change')
     OR to_regprocedure('public.calculate_order_total()') IS NOT NULL THEN
    RAISE EXCEPTION '00121: the order total trigger is still present';
  END IF;
END $$;
