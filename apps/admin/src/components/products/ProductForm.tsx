import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2, Package } from 'lucide-react'
import Modal from '../ui/Modal'
import { useAuth } from '../../context/AuthContext'
import type { Product, UnitType } from '../../types'
import { CATALOG_UNIT } from '../../constants/unitTypes'

interface ProductFormProps {
  product?: Product | null
  onClose: () => void
  onSave: (data: ProductFormData) => Promise<void>
}

export interface ProductFormData {
  name: string
  sku?: string
  barcode?: string
  category_id?: string
  unit_type: UnitType  // Default/primary unit type
  base_price: number // in cents (from default unit type)
  cost_cents?: number // Cost of goods in cents (Owner only)
  tax_rate: number
  stock_quantity: number
  default_piece_weight_kg?: number | null
  stock_unit_type?: UnitType
  track_stock: boolean
  description?: string
  // Multi-unit pricing
  unit_prices?: {
    unit_type: UnitType
    price: number | null
    cost_cents?: number | null
    is_default: boolean
  }[]
}

// Catalog is kg-only (CATALOG_UNIT in constants/unitTypes.ts, enforced by CHECK
// constraints in the database): one price per kg, one owner-only cost per kg.
// The form always writes unit_type / stock_unit_type 'kg' and a single kg row
// to product_unit_prices.
const toEuros = (cents: number | null | undefined): string =>
  cents !== null && cents !== undefined ? (cents / 100).toFixed(2) : ''

export default function ProductForm({ product, onClose, onSave }: ProductFormProps) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const isOwner = profile?.role === 'owner'

  const TAX_RATE_OPTIONS = [
    { value: 9, label: t('products.form.taxRates.food') },
    { value: 21, label: t('products.form.taxRates.high') },
    { value: 0, label: t('products.form.taxRates.none') },
  ]

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Form state
  const [name, setName] = useState('')
  const [sku, setSku] = useState('')
  const [barcode, setBarcode] = useState('')
  const [taxRate, setTaxRate] = useState(9)
  const [stockQuantity, setStockQuantity] = useState(0)
  const [trackStock, setTrackStock] = useState(true)
  // Typical kg per piece for catch-weight goods (a doner spit). Kept as the
  // raw typed string so the field can be emptied — empty means "no typical
  // weight" and saves NULL, which is different from 0.
  const [defaultPieceWeight, setDefaultPieceWeight] = useState('')
  const [description, setDescription] = useState('')

  // kg pricing state. `loadedCostCents` is the kg cost as it came from the
  // database: a shop manager never sees the cost field, and setProductUnitPrices
  // deletes and reinserts the row, so their save carries this value through
  // instead of writing NULL over the owner's cost.
  const [priceEuros, setPriceEuros] = useState('')
  const [costEuros, setCostEuros] = useState('')
  const [loadedCostCents, setLoadedCostCents] = useState<number | null>(null)

  // Populate form when editing
  useEffect(() => {
    if (product) {
      setName(product.name)
      setSku(product.sku || '')
      setBarcode(product.barcode || '')
      setTaxRate(product.tax_rate)
      setStockQuantity(product.stock_quantity || 0)
      setDefaultPieceWeight(product.default_piece_weight_kg ? String(product.default_piece_weight_kg) : '')
      setTrackStock(product.track_stock ?? true)
      setDescription(product.description || '')

      // Prefill from the kg unit-price row; else from base_price, but only when
      // the product itself is a kg product (a legacy doos price is not a kg
      // price). Otherwise leave empty so the user must enter a kg price.
      const kgRow = product.unit_prices?.find(up => up.unit_type === CATALOG_UNIT)
      if (kgRow && kgRow.price !== null) {
        setPriceEuros(toEuros(kgRow.price))
        setCostEuros(kgRow.cost_cents ? toEuros(kgRow.cost_cents) : '')
        setLoadedCostCents(kgRow.cost_cents ?? null)
      } else if (product.unit_type === CATALOG_UNIT) {
        setPriceEuros(toEuros(product.base_price))
        setCostEuros(product.cost_cents ? toEuros(product.cost_cents) : '')
        setLoadedCostCents(product.cost_cents ?? null)
      } else {
        setPriceEuros('')
        setCostEuros('')
        setLoadedCostCents(null)
      }
    }
  }, [product])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    // Validation
    if (!name.trim()) {
      setError(t('products.form.productNameRequired'))
      return
    }

    // Price per kg is required and must be above zero: a product left at 0 after
    // the kg-only migration (00120) would otherwise save as a free product.
    const priceInCents = Math.round(parseFloat(priceEuros.replace(',', '.')) * 100)
    if (priceEuros.trim() === '' || isNaN(priceInCents) || priceInCents <= 0) {
      setError(t('products.form.invalidPrice'))
      return
    }

    // Cost per kg: owner-entered, or carried through unchanged for anyone else
    let costInCents: number | null = null
    if (isOwner) {
      if (costEuros.trim() !== '') {
        costInCents = Math.round(parseFloat(costEuros.replace(',', '.')) * 100)
        if (isNaN(costInCents) || costInCents < 0) {
          setError(t('products.form.invalidCost'))
          return
        }
      }
    } else {
      costInCents = loadedCostCents
    }

    try {
      setSaving(true)

      const formData: ProductFormData = {
        name: name.trim(),
        sku: sku.trim() || undefined,
        barcode: barcode.trim() || undefined,
        unit_type: CATALOG_UNIT,
        base_price: priceInCents,
        tax_rate: taxRate,
        stock_quantity: stockQuantity,
        // Empty stays NULL: "no typical piece weight" is a real answer, and a 0
        // would trip the CHECK. Order lines snapshot their own weight, so
        // changing this never reaches an order that already exists.
        default_piece_weight_kg: defaultPieceWeight.trim() === ''
          ? null
          : Math.round(parseFloat(defaultPieceWeight.replace(',', '.')) * 1000) / 1000,
        stock_unit_type: CATALOG_UNIT,
        track_stock: trackStock,
        description: description.trim() || undefined,
        unit_prices: [
          { unit_type: CATALOG_UNIT, price: priceInCents, cost_cents: costInCents, is_default: true },
        ],
      }

      // products.cost_cents is written by the owner only; a manager's save
      // leaves the column untouched.
      if (isOwner && costInCents !== null) {
        formData.cost_cents = costInCents
      }

      await onSave(formData)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.error'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={
        <div className="flex items-center gap-3">
          <div className="p-2 bg-green-100 dark:bg-green-900/30 rounded-lg">
            <Package className="w-5 h-5 text-green-600 dark:text-green-400" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            {product ? t('products.editProduct') : t('products.addProduct')}
          </h2>
        </div>
      }
      maxWidth="max-w-2xl"
    >
        {/* Form */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto">
          <div className="p-6 space-y-4">
            {/* Error message */}
            {error && (
              <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-600 dark:text-red-400">
                {error}
              </div>
            )}

            {/* Product Name */}
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('products.productName')} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-green-500"
                placeholder={t('products.form.enterProductName')}
                required
              />
            </div>

            {/* SKU and Barcode */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('products.sku')}
                </label>
                <input
                  type="text"
                  value={sku}
                  onChange={e => setSku(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-green-500"
                  placeholder={t('products.form.enterSku')}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('products.barcode')}
                </label>
                <input
                  type="text"
                  value={barcode}
                  onChange={e => setBarcode(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-green-500"
                  placeholder={t('products.form.scanBarcode')}
                />
              </div>
            </div>

            {/* Tax Rate */}
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('products.taxRate')}
              </label>
              <select
                value={taxRate}
                onChange={e => setTaxRate(Number(e.target.value))}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-green-500"
              >
                {TAX_RATE_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Price per kg (+ owner-only cost per kg) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('products.form.pricePerKg')} <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 text-sm">€</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={priceEuros}
                    onChange={e => setPriceEuros(e.target.value)}
                    className="w-full pl-7 pr-12 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-green-500"
                    placeholder="0.00"
                    required
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 text-sm">/ kg</span>
                </div>
              </div>
              {isOwner && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t('products.form.costPerKg')}
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 text-sm">€</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={costEuros}
                      onChange={e => setCostEuros(e.target.value)}
                      className="w-full pl-7 pr-12 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-green-500"
                      placeholder="0.00"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 text-sm">/ kg</span>
                  </div>
                </div>
              )}
            </div>
            <p className="-mt-2 text-xs text-slate-500 dark:text-slate-400">
              {t('products.form.pricePerKgHelp')}
            </p>

            {/* Stock, counted in kg */}
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('products.stock')}
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={stockQuantity}
                  onChange={e => setStockQuantity(parseFloat(e.target.value) || 0)}
                  className="w-full pl-3 pr-10 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-green-500 disabled:opacity-50"
                  placeholder="0"
                  disabled={!trackStock}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 text-sm">kg</span>
              </div>
            </div>

            {/* Catch weight: typical kg per piece.
                A PREFILL for the order form and nothing more — every order line
                snapshots its own weight, because a spit is a range and moves per
                delivery, so editing this never touches an existing order or a
                re-printed invoice. */}
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('products.form.defaultPieceWeight')}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={defaultPieceWeight}
                onChange={e => setDefaultPieceWeight(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-green-500"
                placeholder={t('products.form.defaultPieceWeightPlaceholder')}
              />
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {t('products.form.defaultPieceWeightHelp')}
              </p>
            </div>

            {/* Track Stock Checkbox */}
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                id="trackStock"
                checked={trackStock}
                onChange={e => setTrackStock(e.target.checked)}
                className="w-4 h-4 text-green-600 bg-slate-100 dark:bg-slate-700 border-slate-300 dark:border-slate-600 rounded focus:ring-green-500"
              />
              <label htmlFor="trackStock" className="text-sm text-slate-700 dark:text-slate-300">
                {t('products.form.trackStockLabel')}
              </label>
            </div>
            {!trackStock && (
              <p className="text-xs text-slate-500 dark:text-slate-400 -mt-2 ml-7">
                {t('products.form.stockIgnored')}
              </p>
            )}

            {/* Description */}
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('common.description')}
              </label>
              <textarea
                value={description}
                onChange={e => setDescription(e.target.value)}
                rows={3}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500 resize-none"
                placeholder={t('common.optional') + '...'}
              />
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-700 flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-medium rounded-xl hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-green-600 hover:bg-green-700 disabled:bg-green-400 text-white font-medium rounded-xl transition-colors"
            >
              {saving ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  {t('common.saving')}
                </>
              ) : (
                product ? t('products.form.updateProduct') : t('products.form.createProduct')
              )}
            </button>
          </div>
        </form>
    </Modal>
  )
}
