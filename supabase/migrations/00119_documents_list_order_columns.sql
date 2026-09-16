-- ============================================================================
-- 00119: documents_list exposes the order's status, payment method and
--        hidden flag, so the Invoices register can filter on them
-- ============================================================================
-- The Invoices page can narrow by document type, generated-at date and the
-- snapshot's customer name. Everything the register is actually read FOR --
-- which orders are still waiting for payment, which were paid cash -- lives on
-- `orders`, and the view already INNER JOINs it (00114) without exposing a
-- single column of it. So the filters had nowhere to run.
--
-- Filtering has to happen in the DB, not in the page: the list is paged 50 at a
-- time, the stat cards are head-counts and "export all results" is its own
-- query. A client-side filter would make those four disagree with each other.
--
-- security_invoker = true => the view runs with the QUERYING user's privileges,
-- so the documents RLS (00071, plus the 00095 hidden-order gate) and the orders
-- RLS still apply. Do NOT drop it or this leaks documents to any authenticated
-- user (incl. portal customers).
--
-- `hidden_from_managers` is safe to expose here precisely because of that: a
-- shop manager's result set can never contain a hidden document
-- (documents_select_admin is `is_admin_user() AND (is_owner() OR NOT
-- order_is_hidden(order_id))`), so for them the column is always false. It
-- feeds the owner-only "Zichtbaarheid" filter, mirroring the Orders page.
--
-- `o.status` is aliased to `order_status`: unaliased it would sit next to
-- `document_type` and read as the document's own state.
--
-- Existing column names, types and order are unchanged -- the three are
-- APPENDED -- so CREATE OR REPLACE succeeds without dropping dependents.
--
-- ⚠️ Latent since 00088, now with five appended columns instead of two: `d.*`
-- is expanded ONCE, at creation, so the stored definition is a fixed column
-- list. The day anyone adds a column to `documents`, the next
-- `CREATE OR REPLACE ... SELECT d.*, ...` inserts it at position 10 and
-- Postgres refuses with "cannot change name of view column". The fix then is to
-- DROP and recreate (re-granting), or to spell out d's columns explicitly.
-- ============================================================================

CREATE OR REPLACE VIEW documents_list
WITH (security_invoker = true) AS
SELECT
  d.*,
  d.snapshot->'customer'->>'companyName' AS customer_name,
  d.snapshot->'order'->>'orderNumber'    AS order_number,
  o.status                               AS order_status,
  o.payment_method,
  o.hidden_from_managers
FROM documents d
JOIN orders o ON o.id = d.order_id
WHERE o.deleted_at IS NULL;
