-- 00120: the catalog is kg-only.
--
-- Gurbet Doner sells everything by the kilo. Stuk / zak / doos are removed from the CATALOG
-- (products, product_unit_prices, price_list_items, customer_prices) and the app no longer
-- offers them anywhere a unit is picked.
--
-- Deliberately NOT touched:
--   * the `unit_type` enum itself and order_items.unit_type: history (and frozen document
--     snapshots) may still carry other units and must keep rendering.
--   * catch weight (00117): it is kg-based already.
--
-- Removed rows are copied to backup_20261211.* first (REVOKEd from app roles).
-- Products that had no kg price end up with base_price = 0 and are listed by the query at the
-- bottom of this file: the owner fills in the real kg price, nothing is guessed.

BEGIN;

CREATE SCHEMA IF NOT EXISTS backup_20261211;
REVOKE ALL ON SCHEMA backup_20261211 FROM PUBLIC, anon, authenticated;

CREATE TABLE backup_20261211.product_unit_prices_non_kg AS
  SELECT * FROM public.product_unit_prices WHERE unit_type::text <> 'kg';
CREATE TABLE backup_20261211.price_list_items_non_kg AS
  SELECT * FROM public.price_list_items WHERE unit_type <> 'kg';
-- Non-kg rows, plus unit-less (NULL = every unit) rows on a product whose default unit was not
-- kg: those were negotiated against a box/piece price and would otherwise apply per kilo.
CREATE TABLE backup_20261211.customer_prices_non_kg AS
  SELECT cp.* FROM public.customer_prices cp
  JOIN public.products p ON p.id = cp.product_id
  WHERE (cp.unit_type IS NOT NULL AND cp.unit_type::text <> 'kg')
     OR (cp.unit_type IS NULL AND p.unit_type::text <> 'kg');
-- price_history cascades from customer_prices: keep its rows too.
CREATE TABLE backup_20261211.price_history_non_kg AS
  SELECT ph.* FROM public.price_history ph
  WHERE ph.customer_price_id IN (SELECT id FROM backup_20261211.customer_prices_non_kg);
CREATE TABLE backup_20261211.products_pre_kg AS
  SELECT id, name, sku, unit_type, stock_unit_type, base_price, cost_cents FROM public.products;

REVOKE ALL ON ALL TABLES IN SCHEMA backup_20261211 FROM PUBLIC, anon, authenticated;

-- 1. Drop the non-kg catalog prices.
DELETE FROM public.product_unit_prices WHERE unit_type::text <> 'kg';
DELETE FROM public.price_list_items    WHERE unit_type <> 'kg';
DELETE FROM public.customer_prices WHERE id IN (SELECT id FROM backup_20261211.customer_prices_non_kg);

-- The kg row is now each product's only (hence default) unit.
UPDATE public.product_unit_prices SET is_default = true WHERE is_default IS DISTINCT FROM true;

-- 2. Point every product at kg. Suppress user triggers (updated_at + audit) so the backfill
--    neither rewrites edit history nor floods the audit log.
ALTER TABLE public.products DISABLE TRIGGER USER;

UPDATE public.products p
SET unit_type       = 'kg',
    stock_unit_type = 'kg',
    -- A product that was already kg keeps its base_price when it has no kg row; any other
    -- product without a kg price goes to 0 and appears in the report below.
    base_price      = COALESCE(k.price, CASE WHEN p.unit_type::text = 'kg' THEN p.base_price ELSE 0 END),
    -- Never carry a per-box/per-piece cost over as the per-kg cost.
    cost_cents      = COALESCE(k.cost_cents, CASE WHEN p.unit_type::text = 'kg' THEN p.cost_cents END)
FROM (SELECT pr.id, pup.price, pup.cost_cents
      FROM public.products pr
      LEFT JOIN public.product_unit_prices pup
        ON pup.product_id = pr.id AND pup.unit_type::text = 'kg') k
WHERE k.id = p.id;

ALTER TABLE public.products ENABLE TRIGGER USER;

ALTER TABLE public.products ALTER COLUMN unit_type SET DEFAULT 'kg';
ALTER TABLE public.products ALTER COLUMN stock_unit_type SET DEFAULT 'kg';

-- 3. Enforce it from now on. order_items gets no CHECK (history).
ALTER TABLE public.products
  ADD CONSTRAINT products_unit_type_kg_only CHECK (unit_type::text = 'kg'),
  ADD CONSTRAINT products_stock_unit_type_kg_only CHECK (stock_unit_type IS NULL OR stock_unit_type::text = 'kg');

ALTER TABLE public.product_unit_prices
  ADD CONSTRAINT product_unit_prices_kg_only CHECK (unit_type::text = 'kg');

ALTER TABLE public.price_list_items DROP CONSTRAINT IF EXISTS price_list_items_unit_type_check;
ALTER TABLE public.price_list_items
  ADD CONSTRAINT price_list_items_unit_type_check CHECK (unit_type = 'kg');

ALTER TABLE public.customer_prices
  ADD CONSTRAINT customer_prices_kg_only CHECK (unit_type IS NULL OR unit_type::text = 'kg');

COMMIT;

-- Report (run after the migration): active products that still need a kg price.
-- SELECT p.sku, p.name FROM public.products p
-- WHERE p.is_active AND NOT EXISTS (
--   SELECT 1 FROM public.product_unit_prices u WHERE u.product_id = p.id AND u.unit_type::text = 'kg'
--     AND u.price IS NOT NULL)
-- ORDER BY p.name;
