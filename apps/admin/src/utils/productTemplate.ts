/**
 * Product Excel template — single source of truth for the column spec.
 *
 * Used by:
 *   - `downloadProductTemplate()` to produce the blank template
 *   - `ProductImport.tsx` to validate uploaded files
 *   - `productExportColumns` in `export.ts` so an exported sheet is re-importable
 */

import type { Product, UnitType } from '../types'
import { ymdInAms } from './dateRange'
import { CATALOG_UNIT } from '../constants/unitTypes'

// The catalog is kg-only (constants/unitTypes.ts → CATALOG_UNIT_TYPES), so the
// template carries a single price column, PrijsKg, and no unit column: every
// imported product is written as unit_type 'kg'.

export type TemplateColumnKey =
  | 'ID'
  | 'Naam'
  | 'SKU'
  | 'Barcode'
  | 'PrijsKg'
  | 'Kostprijs'
  | 'BtwPercent'
  | 'Voorraad'
  | 'VoorraadBijhouden'
  | 'Beschrijving'

export interface TemplateColumn {
  key: TemplateColumnKey
  header: string
  required: boolean
  ownerOnly?: boolean
  comment: string
}

export const PRODUCT_TEMPLATE_COLUMNS: readonly TemplateColumn[] = [
  { key: 'ID',                header: 'ID',                  required: false, comment: 'Product ID (MHF-NNNNN). Leeg laten = nieuw product met auto-ID. Bestaande ID = bijwerken.' },
  { key: 'Naam',              header: 'Naam',                required: true,  comment: 'Productnaam (verplicht).' },
  { key: 'SKU',               header: 'SKU',                 required: false, comment: 'Eigen SKU / artikelnummer (optioneel, uniek).' },
  { key: 'Barcode',           header: 'Barcode',             required: false, comment: 'EAN / UPC barcode (optioneel, uniek).' },
  { key: 'PrijsKg',           header: 'Prijs per kg (€)',    required: true,  comment: 'Verkoopprijs per kg. Verplicht voor een product; in een prijslijst betekent leeg: niet op deze lijst.' },
  { key: 'Kostprijs',         header: 'Kostprijs (€)',       required: false, ownerOnly: true, comment: 'Inkoopprijs per kg (alleen eigenaar).' },
  { key: 'BtwPercent',        header: 'BTW %',               required: false, comment: '0, 9 of 21 (standaard 9).' },
  { key: 'Voorraad',          header: 'Voorraad',            required: false, comment: 'Huidige voorraad (standaard 0).' },
  { key: 'VoorraadBijhouden', header: 'Voorraad bijhouden',  required: false, comment: 'Ja of Nee (standaard Ja).' },
  { key: 'Beschrijving',      header: 'Beschrijving',        required: false, comment: 'Korte productomschrijving.' },
] as const

export const TEMPLATE_HEADERS = PRODUCT_TEMPLATE_COLUMNS.map(c => c.header)

export const VALID_TAX_RATES = [0, 9, 21]

/** The product's kg cost: the kg unit-price row's, else products.cost_cents for a kg product. */
function kgCost(p: Product): number | null {
  const row = p.unit_prices?.find(u => u.unit_type === CATALOG_UNIT)
  if (row?.cost_cents != null) return row.cost_cents
  return p.unit_type === CATALOG_UNIT ? (p.cost_cents ?? null) : null
}

/** Map a Product to a row keyed by template column key. */
function productToTemplateRow(
  p: Product,
  overlay?: PriceOverlay,
): Partial<Record<TemplateColumnKey, string | number>> {
  const priceByUnit = new Map<UnitType, number>()
  if (overlay) {
    // Price-list mode — prices come from overlay only; absent products = blank.
    const fromList = overlay.prices.get(p.id)
    if (fromList) {
      for (const [unit, cents] of fromList) priceByUnit.set(unit, cents)
    }
  } else {
    for (const u of p.unit_prices ?? []) {
      if (typeof u.price === 'number') {
        priceByUnit.set(u.unit_type as UnitType, u.price)   // cents
      }
    }
    // `base_price` on the products row is the canonical price for the default
    // unit_type. Legacy rows may only have base_price and no product_unit_prices
    // entries; fall back to it, but only when that default unit is kg (a doos
    // price is not a kg price).
    if (p.unit_type === CATALOG_UNIT && !priceByUnit.has(CATALOG_UNIT)
      && typeof p.base_price === 'number' && p.base_price > 0) {
      priceByUnit.set(CATALOG_UNIT, p.base_price)
    }
  }
  const eur = (cents: number | null | undefined): number | '' =>
    typeof cents === 'number' ? Number((cents / 100).toFixed(2)) : ''
  const taxValue: number | '' = overlay
    ? (overlay.tax.get(p.id) ?? '')
    : p.tax_rate
  return {
    ID: p.product_code ?? '',
    Naam: p.name,
    SKU: p.sku ?? '',
    Barcode: p.barcode ?? '',
    PrijsKg: eur(priceByUnit.get(CATALOG_UNIT)),
    Kostprijs: overlay ? '' : eur(kgCost(p)),
    BtwPercent: taxValue,
    Voorraad: overlay ? '' : p.stock_quantity,
    VoorraadBijhouden: overlay ? '' : (p.track_stock ? 'Ja' : 'Nee'),
    Beschrijving: p.description ?? '',
  }
}

export interface PriceOverlay {
  /** product_id → unit_type → price in cents. Replaces the product's natural prices. */
  prices: Map<string, Map<UnitType, number>>
  /** product_id → tax_rate. Replaces the product's natural tax_rate. */
  tax: Map<string, number>
  /** Filename override (e.g. "italy-2026-2026-05-19.xlsx"). */
  filename: string
}

export interface DownloadTemplateOptions {
  includeOwnerColumns?: boolean
  /** If provided (and non-empty), the template is filled with one row per product instead of a single sample row. */
  existingProducts?: Product[]
  /**
   * Price-list mode: replace each product's prices with overlay values.
   * Products absent from the overlay maps get blank price/tax cells, signaling
   * "not on this list yet — fill in to add". Used by the Price Lists detail
   * page so the same product template doubles as the price-list template.
   */
  priceOverlay?: PriceOverlay
}

/**
 * Build and download a product Excel template (.xlsx).
 * Includes frozen header, branded styling, cell comments, and data
 * validation lists on the enum columns. When `existingProducts` is
 * provided, one row per product is emitted (bulk-edit mode). Otherwise
 * a single sample row is emitted (blank-template mode).
 */
export async function downloadProductTemplate(
  optsOrIncludeOwner: boolean | DownloadTemplateOptions = true,
): Promise<void> {
  const opts: DownloadTemplateOptions = typeof optsOrIncludeOwner === 'boolean'
    ? { includeOwnerColumns: optsOrIncludeOwner }
    : optsOrIncludeOwner
  const includeOwnerColumns = opts.includeOwnerColumns ?? true
  const existing = opts.existingProducts ?? []
  const overlay = opts.priceOverlay
  const withData = existing.length > 0

  const ExcelJS = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Producten', {
    views: [{ state: 'frozen', ySplit: 1 }],
  })

  // Filter columns based on owner permission
  const cols = PRODUCT_TEMPLATE_COLUMNS.filter(c => includeOwnerColumns || !c.ownerOnly)

  // Header row
  const headerRow = sheet.addRow(cols.map(c => c.header))
  headerRow.eachCell((cell, colNumber) => {
    const col = cols[colNumber - 1]
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: col.required ? 'FF166534' : 'FF16A34A' },
    }
    cell.border = {
      top: { style: 'thin' },
      bottom: { style: 'thin' },
      left: { style: 'thin' },
      right: { style: 'thin' },
    }
    cell.alignment = { vertical: 'middle', horizontal: 'left' }
    cell.note = {
      texts: [{ text: col.comment }],
      margins: { insetmode: 'auto' },
    }
  })
  headerRow.height = 22

  if (withData) {
    // One row per existing product — re-import-safe for bulk edits.
    for (const p of existing) {
      const data = productToTemplateRow(p, overlay)
      sheet.addRow(cols.map(c => data[c.key] ?? ''))
    }
  } else {
    // Single illustrative sample row — delete before importing.
    const sample: Partial<Record<TemplateColumnKey, string | number>> = {
      ID: '',
      Naam: 'Voorbeeld product',
      SKU: '',
      Barcode: '',
      PrijsKg: 8.5,
      Kostprijs: 5,
      BtwPercent: 9,
      Voorraad: 0,
      VoorraadBijhouden: 'Ja',
      Beschrijving: 'Voorbeeld omschrijving',
    }
    const sampleRow = sheet.addRow(cols.map(c => sample[c.key] ?? ''))
    sampleRow.eachCell(cell => {
      cell.font = { italic: true, color: { argb: 'FF94A3B8' } }
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      }
    })
  }

  // Column widths
  cols.forEach((c, i) => {
    sheet.getColumn(i + 1).width = Math.max(c.header.length + 4, 14)
  })

  // Data validation on enum columns — extend at least 200 rows past the
  // last data row so admins can append new products with the dropdowns intact.
  const validationLastRow = Math.max(1000, existing.length + 200)
  const trackColIdx = cols.findIndex(c => c.key === 'VoorraadBijhouden') + 1
  if (trackColIdx > 0) {
    for (let r = 2; r <= validationLastRow; r++) {
      sheet.getCell(r, trackColIdx).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"Ja,Nee"'],
      }
    }
  }

  // Download
  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  const dateStr = ymdInAms()
  link.download = overlay
    ? overlay.filename
    : (withData ? `products-${dateStr}.xlsx` : 'product-template.xlsx')
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(link.href)
}
