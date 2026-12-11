import { supabase } from './supabase'
import type { Product, UnitType } from '../types'
import { CATALOG_UNIT, CATALOG_UNIT_TYPES } from '../constants/unitTypes'

export interface ProductFilters {
  search?: string
  category_id?: string
  limit?: number
  offset?: number
}

// Fetch products with optional filters
export async function fetchProducts(filters: ProductFilters = {}): Promise<Product[]> {
  // Build base query
  const buildQuery = (includeUnitPrices: boolean) => {
    const selectQuery = includeUnitPrices
      ? `*, category:categories(*), unit_prices:product_unit_prices(*)`
      : `*, category:categories(*)`

    let query = supabase
      .from('products')
      .select(selectQuery)
      .order('name', { ascending: true })

    if (filters.search) {
      // Quote each value and strip `"`/`\` so commas/parens in the term are
      // treated literally and can't inject extra PostgREST `.or()` nodes
      // (same hardening as services/orders.ts buildSearchOr).
      const q = filters.search.replace(/["\\]/g, '')
      query = query.or(
        `name.ilike."%${q}%",sku.ilike."%${q}%",barcode.ilike."%${q}%",product_code.ilike."%${q}%"`
      )
    }

    if (filters.category_id) {
      query = query.eq('category_id', filters.category_id)
    }

    if (filters.offset !== undefined && filters.limit) {
      query = query.range(filters.offset, filters.offset + filters.limit - 1)
    } else if (filters.limit) {
      query = query.limit(filters.limit)
    }

    return query
  }

  // Try with unit_prices first, fall back without if table doesn't exist
  let { data, error } = await buildQuery(true)

  if (error && error.message?.includes('product_unit_prices')) {
    // Table doesn't exist yet, retry without unit_prices
    const result = await buildQuery(false)
    data = result.data
    error = result.error
  }

  if (error) throw error
  return (data as unknown as Product[]) || []
}

/**
 * Fetch every product (with category + unit prices) in batches of 1000,
 * since Supabase caps a single response at 1000 rows. Used for exporting
 * the full product master to Excel.
 */
export async function fetchAllProducts(): Promise<Product[]> {
  const PAGE_SIZE = 1000
  const all: Product[] = []
  let from = 0
  while (true) {
    const { data, error } = await supabase
      .from('products')
      .select(`*, category:categories(*), unit_prices:product_unit_prices(*)`)
      .order('product_code', { ascending: true, nullsFirst: false })
      .order('name', { ascending: true })
      .range(from, from + PAGE_SIZE - 1)
    if (error) throw error
    const rows = (data as unknown as Product[]) ?? []
    all.push(...rows)
    if (rows.length < PAGE_SIZE) break
    from += PAGE_SIZE
  }
  return all
}

// Fetch product count with filters (for pagination)
export async function fetchProductCount(filters: ProductFilters = {}): Promise<number> {
  let query = supabase
    .from('products')
    .select('id', { count: 'exact', head: true })

  if (filters.search) {
    const q = filters.search.replace(/["\\]/g, '')
    query = query.or(
      `name.ilike."%${q}%",sku.ilike."%${q}%",barcode.ilike."%${q}%",product_code.ilike."%${q}%"`
    )
  }

  if (filters.category_id) {
    query = query.eq('category_id', filters.category_id)
  }

  const { count, error } = await query
  if (error) throw error
  return count || 0
}

// Fetch single product by ID
export async function fetchProductById(id: string): Promise<Product | null> {
  // Try with unit_prices first
  let { data, error } = await supabase
    .from('products')
    .select(`*, category:categories(*), unit_prices:product_unit_prices(*)`)
    .eq('id', id)
    .single()

  if (error && error.message?.includes('product_unit_prices')) {
    // Table doesn't exist yet, retry without unit_prices
    const result = await supabase
      .from('products')
      .select(`*, category:categories(*)`)
      .eq('id', id)
      .single()
    data = result.data
    error = result.error
  }

  if (error) throw error
  return data as unknown as Product | null
}

// Fetch product by barcode
export async function fetchProductByBarcode(barcode: string): Promise<Product | null> {
  // Try with unit_prices first
  let { data, error } = await supabase
    .from('products')
    .select(`*, category:categories(*), unit_prices:product_unit_prices(*)`)
    .eq('barcode', barcode)
    .single()

  if (error && error.message?.includes('product_unit_prices')) {
    // Table doesn't exist yet, retry without unit_prices
    const result = await supabase
      .from('products')
      .select(`*, category:categories(*)`)
      .eq('barcode', barcode)
      .single()
    data = result.data
    error = result.error
  }

  if (error && error.code !== 'PGRST116') throw error // PGRST116 = no rows returned
  return data as unknown as Product | null
}

// Create product
export async function createProduct(product: {
  name: string
  sku?: string
  barcode?: string
  category_id?: string
  unit_type: UnitType
  base_price: number // in cents
  cost_cents?: number // Cost of goods in cents (Owner only)
  tax_rate?: number
  stock_quantity?: number
  stock_unit_type?: UnitType
  track_stock?: boolean
  description?: string
  // Typical kg per piece for catch-weight goods (00117). PREFILL ONLY: order
  // lines snapshot their own weight, so this never reaches an existing order.
  default_piece_weight_kg?: number | null
}): Promise<Product> {
  const { data: userData } = await supabase.auth.getUser()
  const userId = userData?.user?.id

  const insertData: Record<string, unknown> = {
    name: product.name,
    sku: product.sku || null,
    barcode: product.barcode || null,
    category_id: product.category_id || null,
    // Catalog is kg-only (CHECK constraint): whatever the caller passed, the
    // product is sold and stocked per kg.
    unit_type: CATALOG_UNIT,
    base_price: product.base_price,
    tax_rate: product.tax_rate ?? 9.00,
    stock_quantity: product.stock_quantity ?? 0,
    stock_unit_type: CATALOG_UNIT,
    track_stock: product.track_stock ?? true,
    description: product.description || null,
    // Explicit null when absent: the CHECK rejects 0, and NULL is the real
    // "this product is not counted in pieces".
    default_piece_weight_kg: product.default_piece_weight_kg ?? null,
    created_by: userId,
  }

  // Only include cost_cents if provided (Owner only field)
  if (product.cost_cents !== undefined) {
    insertData.cost_cents = product.cost_cents
  }

  // Try with unit_prices first
  let { data, error } = await supabase
    .from('products')
    .insert(insertData)
    .select(`*, category:categories(*), unit_prices:product_unit_prices(*)`)
    .single()

  if (error && error.message?.includes('product_unit_prices')) {
    // Table doesn't exist yet, retry without unit_prices
    const result = await supabase
      .from('products')
      .insert(insertData)
      .select(`*, category:categories(*)`)
      .single()
    data = result.data
    error = result.error
  }

  if (error) throw error
  return data as unknown as Product
}

// Update product
export async function updateProduct(
  id: string,
  updates: {
    name?: string
    sku?: string
    barcode?: string
    category_id?: string | null
    unit_type?: UnitType
    base_price?: number
    cost_cents?: number
    tax_rate?: number
    stock_quantity?: number
    stock_unit_type?: UnitType
    track_stock?: boolean
    description?: string
    default_piece_weight_kg?: number | null
  }
): Promise<Product> {
  // Catalog is kg-only (CHECK constraint): a unit written here is always kg.
  const payload = {
    ...updates,
    ...(updates.unit_type !== undefined ? { unit_type: CATALOG_UNIT } : {}),
    ...(updates.stock_unit_type !== undefined ? { stock_unit_type: CATALOG_UNIT } : {}),
  }

  // Try with unit_prices first
  let { data, error } = await supabase
    .from('products')
    .update(payload)
    .eq('id', id)
    .select(`*, category:categories(*), unit_prices:product_unit_prices(*)`)
    .single()

  if (error && error.message?.includes('product_unit_prices')) {
    // Table doesn't exist yet, retry without unit_prices
    const result = await supabase
      .from('products')
      .update(payload)
      .eq('id', id)
      .select(`*, category:categories(*)`)
      .single()
    data = result.data
    error = result.error
  }

  if (error) throw error
  return data as unknown as Product
}

// Delete product
export async function deleteProduct(id: string): Promise<void> {
  const { error } = await supabase
    .from('products')
    .delete()
    .eq('id', id)

  if (error) throw error
}

// Check if barcode is unique
export async function isBarcodeUnique(barcode: string, excludeId?: string): Promise<boolean> {
  if (!barcode) return true

  let query = supabase
    .from('products')
    .select('id')
    .eq('barcode', barcode)

  if (excludeId) {
    query = query.neq('id', excludeId)
  }

  const { data, error } = await query

  if (error) throw error
  return !data || data.length === 0
}

// Check if SKU is unique
export async function isSkuUnique(sku: string, excludeId?: string): Promise<boolean> {
  if (!sku) return true

  let query = supabase
    .from('products')
    .select('id')
    .eq('sku', sku)

  if (excludeId) {
    query = query.neq('id', excludeId)
  }

  const { data, error } = await query

  if (error) throw error
  return !data || data.length === 0
}

// ===========================================================================
// Bulk Excel import
// ===========================================================================

export interface ImportProductInput {
  product_code?: string | null
  sku?: string | null
  name: string
  category_id?: string | null
  barcode?: string | null
  default_unit_type: UnitType
  unit_prices: Partial<Record<UnitType, number>>   // cents
  cost_cents?: number | null
  tax_rate?: number | null
  stock_quantity?: number | null
  track_stock?: boolean
  description?: string | null
}

export interface ImportProductsResult {
  created: number
  updated: number
  errors: string[]
}

/**
 * Upsert products from a validated Excel import.
 *
 * - Rows with a product_code matching an existing row → UPDATE
 * - Rows with an unknown product_code → INSERT with that code (admin-set)
 * - Rows with blank product_code → INSERT; trigger auto-assigns MHF-NNNNN
 *
 * Caller is expected to have run client-side validation already; errors
 * returned here are infrastructural (DB constraint violations, etc.).
 */
export async function upsertProductsFromImport(
  rows: ImportProductInput[],
): Promise<ImportProductsResult> {
  const result: ImportProductsResult = { created: 0, updated: 0, errors: [] }
  if (rows.length === 0) return result

  const { data: userData } = await supabase.auth.getUser()
  const userId = userData?.user?.id
  if (!userId) {
    result.errors.push('Sessie verlopen. Log opnieuw in voordat u importeert.')
    return result
  }

  // Resolve existing IDs by product_code in a single query
  const codes = rows.map(r => r.product_code?.trim()).filter((c): c is string => !!c)
  const existing: Record<string, string> = {}   // product_code -> id
  if (codes.length > 0) {
    const { data, error } = await supabase
      .from('products')
      .select('id, product_code')
      .in('product_code', codes)
    if (error) {
      result.errors.push(`Lookup failed: ${error.message}`)
      return result
    }
    for (const row of data ?? []) {
      if (row.product_code) existing[row.product_code] = row.id
    }
  }

  // Partition rows by whether we already have a matching product_code.
  // Updates go through a bulk upsert on the primary key; inserts go through
  // a bulk .insert() and we zip the returned IDs back by input order so we
  // can attach unit-price rows to each.
  type ProductRow = {
    id?: string
    name: string
    category_id: string | null
    unit_type: UnitType
    sku: string | null
    barcode: string | null
    tax_rate: number
    stock_quantity: number
    stock_unit_type: UnitType
    track_stock: boolean
    description: string | null
    base_price: number
    cost_cents?: number
    product_code?: string
    created_by?: string
  }
  type Prices = Partial<Record<UnitType, number>>
  const updates: Array<{ id: string; payload: ProductRow; prices: Prices; cost?: number }> = []
  const inserts: Array<{ payload: ProductRow; prices: Prices; cost?: number }> = []

  for (const row of rows) {
    const code = row.product_code?.trim() || null
    const matchedId = code ? existing[code] : undefined

    // Catalog is kg-only: every imported product is a kg product, priced from
    // its kg price, whatever default_unit_type the caller passed.
    const base: ProductRow = {
      name: row.name,
      category_id: row.category_id ?? null,
      unit_type: CATALOG_UNIT,
      sku: row.sku?.trim() || null,
      barcode: row.barcode?.trim() || null,
      tax_rate: row.tax_rate ?? 9.00,
      stock_quantity: row.stock_quantity ?? 0,
      stock_unit_type: CATALOG_UNIT,
      track_stock: row.track_stock ?? true,
      description: row.description ?? null,
      base_price: row.unit_prices[CATALOG_UNIT] ?? 0,
      ...(row.cost_cents !== undefined && row.cost_cents !== null ? { cost_cents: row.cost_cents } : {}),
    }

    const cost = row.cost_cents ?? undefined
    if (matchedId) {
      updates.push({ id: matchedId, payload: { ...base, id: matchedId }, prices: row.unit_prices, cost })
    } else {
      const insertPayload: ProductRow = { ...base, created_by: userId, ...(code ? { product_code: code } : {}) }
      inserts.push({ payload: insertPayload, prices: row.unit_prices, cost })
    }
  }

  // Run the product-row upserts and insert in parallel. Updates are split by
  // whether the row carries a cost: PostgREST nulls a key missing from some rows
  // of one batch, so a mixed batch would wipe the cost of rows with a blank
  // Kostprijs cell (same trap as upsertPriceListItems).
  const updatesWithCost = updates.filter(u => u.cost !== undefined).map(u => u.payload)
  const updatesNoCost = updates.filter(u => u.cost === undefined).map(u => u.payload)
  const upsertProducts = (batch: ProductRow[]) =>
    batch.length > 0
      ? supabase.from('products').upsert(batch, { onConflict: 'id' })
      : Promise.resolve({ error: null })
  const [updateResCost, updateResNoCost, insertRes] = await Promise.all([
    upsertProducts(updatesWithCost),
    upsertProducts(updatesNoCost),
    inserts.length > 0
      ? supabase.from('products').insert(inserts.map(i => i.payload)).select('id')
      : Promise.resolve({ error: null, data: [] as { id: string }[] }),
  ])

  const updateError = updateResCost.error ?? updateResNoCost.error
  if (updateError) {
    result.errors.push(`Bulk update: ${updateError.message}`)
  } else {
    result.updated = updates.length
  }

  let insertedIds: { id: string }[] = []
  if (insertRes.error) {
    result.errors.push(`Bulk insert: ${insertRes.error.message}`)
  } else {
    insertedIds = ('data' in insertRes ? insertRes.data : []) ?? []
    result.created = insertedIds.length
  }

  // Bulk-upsert unit prices for all rows (updates + inserts).
  // Inserts come back in input order from PostgREST so we zip by index.
  // The imported Kostprijs is written onto the kg row too: the cost chain reads
  // the unit row before products.cost_cents, so writing only the product would
  // make an edited Kostprijs silently ineffective. Rows without a cost go in a
  // separate batch so their existing unit cost is never nulled.
  type UnitPriceRow = { product_id: string; unit_type: UnitType; price: number; cost_cents?: number }
  const withCost: UnitPriceRow[] = []
  const noCost: UnitPriceRow[] = []
  const addPrices = (productId: string, prices: Prices, cost?: number) => {
    for (const [unit_type, price] of Object.entries(prices) as [UnitType, number][]) {
      // Only catalog units (kg) are written; the DB CHECK rejects any other.
      if (!(CATALOG_UNIT_TYPES as readonly string[]).includes(unit_type)) continue
      if (typeof price === 'number' && price >= 0) {
        if (cost !== undefined) withCost.push({ product_id: productId, unit_type, price, cost_cents: cost })
        else noCost.push({ product_id: productId, unit_type, price })
      }
    }
  }
  for (const u of updates) addPrices(u.id, u.prices, u.cost)
  for (let i = 0; i < insertedIds.length; i++) addPrices(insertedIds[i].id, inserts[i].prices, inserts[i].cost)

  for (const batch of [withCost, noCost]) {
    if (batch.length === 0) continue
    const { error } = await supabase
      .from('product_unit_prices')
      .upsert(batch, { onConflict: 'product_id,unit_type' })
    if (error) result.errors.push(`Unit prices bulk upsert: ${error.message}`)
  }

  return result
}
