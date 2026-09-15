import {
  Document,
  Page,
  View,
  Text,
  Image,
  StyleSheet,
} from '@react-pdf/renderer'
import type { InvoiceData } from '../../services/documents'
import { getDocText } from '../../services/documentLabels'
import {
  formatPieceWeight,
  formatPieceCountCell,
  withCatchWeightUnit,
} from '../../utils/catchWeight'
import { formatPrice, formatDate } from '../../utils/format'
import { docBrand } from './brandPalette'
import { docLogo } from './logoMetrics'

// A4: 595.28 x 841.89 points
// Credit Note = Refund/correction document, references original invoice

const styles = StyleSheet.create({
  page: {
    fontFamily: 'Helvetica',
    fontSize: 8,
    padding: 28,
    backgroundColor: '#ffffff',
    color: '#1e293b',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  // Height-driven so the width follows the logo's own aspect ratio — see logoMetrics.ts.
  logo: { ...docLogo },
  companyInfo: {},
  companyName: {
    fontSize: 11,
    fontFamily: 'Helvetica-Bold',
    marginBottom: 2,
  },
  companyDetail: {
    fontSize: 7,
    color: '#64748b',
    lineHeight: 1.35,
  },
  headerRight: {
    alignItems: 'flex-end',
  },
  docTitle: {
    fontSize: 18,
    fontFamily: 'Helvetica-Bold',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 3,
    color: docBrand.creditNote.primary,
  },
  docNumber: {
    fontSize: 8.5,
    color: '#475569',
    backgroundColor: docBrand.creditNote.tint,
    padding: 4,
    paddingHorizontal: 10,
  },

  // Credit banner (compact)
  creditBanner: {
    backgroundColor: docBrand.creditNote.tint,
    borderLeftWidth: 2,
    borderLeftColor: docBrand.creditNote.primary,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 6,
  },
  creditBannerText: {
    fontSize: 8.5,
    fontFamily: 'Helvetica-Bold',
    color: docBrand.creditNote.deep,
    textAlign: 'center',
  },

  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  customerBox: {
    width: '55%',
    borderLeftWidth: 2,
    borderLeftColor: docBrand.creditNote.primary,
    paddingLeft: 8,
    paddingVertical: 4,
    backgroundColor: '#f8fafc',
  },
  customerLabel: {
    fontSize: 6.5,
    fontFamily: 'Helvetica-Bold',
    color: '#64748b',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 2,
  },
  customerName: {
    fontSize: 10,
    fontFamily: 'Helvetica-Bold',
    marginBottom: 1,
  },
  customerDetail: {
    fontSize: 8,
    color: '#475569',
    lineHeight: 1.35,
  },
  metaBox: {
    width: '40%',
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 1,
    paddingVertical: 1,
  },
  metaLabel: {
    fontSize: 7.5,
    color: '#64748b',
  },
  metaValue: {
    fontSize: 8,
  },
  metaValueHighlight: {
    fontSize: 8,
    fontFamily: 'Helvetica-Bold',
    color: docBrand.creditNote.primary,
  },

  // Reference section (compact, single line)
  referenceBox: {
    backgroundColor: docBrand.creditNote.tintSoft,
    borderLeftWidth: 2,
    borderLeftColor: docBrand.creditNote.primary,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 6,
  },
  referenceTitle: {
    fontSize: 7.5,
    fontFamily: 'Helvetica-Bold',
    marginBottom: 2,
  },
  referenceText: {
    fontSize: 7.5,
    color: docBrand.creditNote.accent,
  },

  table: {
    marginBottom: 8,
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: docBrand.creditNote.dark,
    paddingVertical: 4,
    paddingHorizontal: 5,
  },
  th: {
    fontSize: 6.5,
    fontFamily: 'Helvetica-Bold',
    color: '#ffffff',
    textTransform: 'uppercase',
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 3,
    paddingHorizontal: 5,
    borderBottomWidth: 0.5,
    borderBottomColor: '#e2e8f0',
  },
  rowEven: {
    backgroundColor: docBrand.creditNote.tintSoft,
  },
  rowOdd: {
    backgroundColor: '#ffffff',
  },
  td: {
    fontSize: 7.5,
  },
  tdBold: {
    fontSize: 7.5,
    fontFamily: 'Helvetica-Bold',
  },
  tdCredit: {
    fontSize: 7.5,
    fontFamily: 'Helvetica-Bold',
    color: '#16a34a',
  },
  colNum: { width: 18, textAlign: 'right', paddingRight: 6 },
  colDesc: { flex: 1, paddingRight: 8 },
  // Catch weight: the weight of one piece, permanently mounted so the credit
  // note keeps the invoice's column set.
  colPieceWeight: { width: 44, textAlign: 'right', paddingRight: 6 },
  colUnitPrice: { width: 70, textAlign: 'right', paddingRight: 6 },
  colPiecePrice: { width: 54, textAlign: 'right', paddingRight: 6 },
  colBoxPrice: { width: 54, textAlign: 'right', paddingRight: 6 },
  // Right-aligned like every other numeric column, and like colPieceWeight
  // beside it: the two factors of a catch-weight line (aantal x stuk) then sit
  // next to each other instead of at opposite edges of their pair, and stacked
  // counts line up on their digits.
  colQty: { width: 55, textAlign: 'right', paddingRight: 6 },
  colExclVat: { width: 70, textAlign: 'right', paddingRight: 6 },
  colCredit: { width: 70, textAlign: 'right' },

  // Bottom section
  bottomSection: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },

  // Reason box
  reasonBox: {
    width: '55%',
    backgroundColor: '#f8fafc',
    borderWidth: 0.5,
    borderColor: '#e2e8f0',
    padding: 7,
  },
  reasonTitle: {
    fontSize: 7.5,
    fontFamily: 'Helvetica-Bold',
    color: '#475569',
    textTransform: 'uppercase',
    marginBottom: 3,
  },
  reasonText: {
    fontSize: 7.5,
    color: '#64748b',
    lineHeight: 1.35,
  },

  // Totals
  totalsBox: {
    width: '40%',
    backgroundColor: '#f8fafc',
    borderTopWidth: 2,
    borderTopColor: docBrand.creditNote.primary,
    padding: 7,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  totalLabel: {
    fontSize: 7.5,
    color: '#64748b',
  },
  totalValue: {
    fontSize: 7.5,
    textAlign: 'right',
  },
  totalValueCredit: {
    fontSize: 7.5,
    textAlign: 'right',
    color: '#16a34a',
  },
  grandTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 4,
    marginTop: 3,
    borderTopWidth: 1.5,
    borderTopColor: docBrand.creditNote.primary,
  },
  grandTotalLabel: {
    fontSize: 9,
    fontFamily: 'Helvetica-Bold',
  },
  grandTotalValue: {
    fontSize: 9,
    fontFamily: 'Helvetica-Bold',
    textAlign: 'right',
    color: '#16a34a',
  },

  // Processing info (compact)
  processingBox: {
    backgroundColor: '#f0fdf4',
    borderLeftWidth: 2,
    borderLeftColor: '#16a34a',
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 6,
  },
  processingTitle: {
    fontSize: 8,
    fontFamily: 'Helvetica-Bold',
    color: '#166534',
    marginBottom: 3,
  },
  processingText: {
    fontSize: 7.5,
    color: '#166534',
    lineHeight: 1.4,
  },

  footer: {
    borderTopWidth: 1,
    borderTopColor: docBrand.creditNote.primary,
    paddingTop: 6,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  footerCompany: {
    fontSize: 7.5,
    fontFamily: 'Helvetica-Bold',
    color: '#1e293b',
    marginBottom: 1,
  },
  footerDetail: {
    fontSize: 6.5,
    color: '#64748b',
    lineHeight: 1.4,
  },
  footerIban: {
    fontSize: 7.5,
    fontFamily: 'Helvetica-Bold',
    color: docBrand.creditNote.deep,
  },
  footerCenter: {
    fontSize: 6.5,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 3,
  },

  // BTW verlegd notice (single-line, professional)
  verlegdBox: {
    borderLeftWidth: 2,
    borderLeftColor: '#f59e0b',
    backgroundColor: '#fffbeb',
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 6,
  },
  verlegdText: {
    fontSize: 7.5,
    color: '#78350f',
    lineHeight: 1.35,
  },
  verlegdLabel: {
    fontFamily: 'Helvetica-Bold',
  },
})

interface CreditNoteTemplateProps {
  data: InvoiceData
}

export function CreditNoteTemplate({ data }: CreditNoteTemplateProps) {
  const T = getDocText(data.lang)
  const hasCompanyDetails = data.company.address || data.company.phone || data.company.email
  const isReverseCharge = !!data.customer.country && data.customer.country.trim().toUpperCase() !== 'NL'
  const hasBox = data.items.some(i => i.unitType === 'doos')

  const customerLines: string[] = []
  if (data.customer.contactPerson) customerLines.push(data.customer.contactPerson)
  if (data.customer.street) customerLines.push(data.customer.street)
  const cityParts: string[] = []
  if (data.customer.postalCode && data.customer.city) {
    cityParts.push(`${data.customer.postalCode} ${data.customer.city}`)
  } else if (data.customer.city) {
    cityParts.push(data.customer.city)
  }
  if (data.customer.country && data.customer.country !== data.customer.city) {
    cityParts.push(data.customer.country)
  }
  if (cityParts.length) customerLines.push(cityParts.join(', '))
  if (data.customer.vatNumber) customerLines.push(`BTW: ${data.customer.vatNumber}`)

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            {data.company.logoUrl && (
              <Image src={data.company.logoUrl} style={styles.logo} />
            )}
            <View style={styles.companyInfo}>
              <Text style={styles.companyName}>{data.company.name}</Text>
              {hasCompanyDetails && (
                <Text style={styles.companyDetail}>
                  {[
                    data.company.address,
                    data.company.postalCode && data.company.city
                      ? `${data.company.postalCode} ${data.company.city}`
                      : null,
                    data.company.phone ? `Tel: ${data.company.phone}` : null,
                    data.company.email,
                  ].filter(Boolean).join('\n')}
                </Text>
              )}
            </View>
          </View>
          <View style={styles.headerRight}>
            <Text style={styles.docTitle}>{data.labels.documentTitle}</Text>
            <Text style={styles.docNumber}>{data.documentNumber}</Text>
          </View>
        </View>

        {/* Credit Banner */}
        <View style={styles.creditBanner}>
          <Text style={styles.creditBannerText}>
            {T.cnBanner}
          </Text>
        </View>

        {/* Customer + Metadata */}
        <View style={styles.infoRow}>
          <View style={styles.customerBox}>
            <Text style={styles.customerLabel}>{data.labels.invoiceAddress}</Text>
            <Text style={styles.customerName}>{data.customer.companyName}</Text>
            <Text style={styles.customerDetail}>
              {customerLines.join('\n')}
            </Text>
          </View>
          <View style={styles.metaBox}>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>{T.metaCreditDate}</Text>
              <Text style={styles.metaValue}>{formatDate(data.documentDate)}</Text>
            </View>
          </View>
        </View>

        {/* Reference */}
        <View style={styles.referenceBox}>
          <Text style={styles.referenceTitle}>{T.cnRefTitle}</Text>
          <Text style={styles.referenceText}>
            {T.cnRefText(data.order.orderNumber, formatDate(data.order.orderDate))}
          </Text>
        </View>

        {/* BTW verlegd notice */}
        {isReverseCharge && (
          <View style={styles.verlegdBox}>
            <Text style={styles.verlegdText}>
              <Text style={styles.verlegdLabel}>{T.verlegdLabel}</Text>
              {T.verlegdBody}
              {data.customer.vatNumber || '—'}
            </Text>
          </View>
        )}

        {/* Items Table */}
        <View style={styles.table}>
          <View style={styles.tableHeader}>
            <Text style={[styles.th, styles.colNum]}>#</Text>
            <Text style={[styles.th, styles.colDesc]}>{T.thDescription}</Text>
            <Text style={[styles.th, styles.colQty]}>{T.thQty}</Text>
            <Text style={[styles.th, styles.colPieceWeight]}>{T.thPieceWeight}</Text>
            {hasBox ? (
              <>
                <Text style={[styles.th, styles.colPiecePrice]}>{T.thPiecePrice}</Text>
                <Text style={[styles.th, styles.colBoxPrice]}>{T.thBoxPrice}</Text>
              </>
            ) : (
              <Text style={[styles.th, styles.colUnitPrice]}>{T.thUnitPrice}</Text>
            )}
            <Text style={[styles.th, styles.colExclVat]}>{T.thExclVat}</Text>
            <Text style={[styles.th, styles.colCredit]}>{T.thCredit}</Text>
          </View>
          {data.items.map((item, idx) => {
            const priceExclVat = item.unitPrice * item.quantity
            const vatAmount = Math.round(priceExclVat * (item.vatRate / 100))
            const priceInclVat = priceExclVat + vatAmount
            const isBoxLine = item.unitType === 'doos'

            return (
              <View
                key={idx}
                wrap={false}
                style={[
                  styles.tableRow,
                  idx % 2 === 0 ? styles.rowEven : styles.rowOdd,
                ]}
              >
                <Text style={[styles.tdBold, styles.colNum]}>{idx + 1}</Text>
                <Text style={[styles.td, styles.colDesc]}>{item.description}</Text>
                {/* Catch weight: same three-factor layout as the invoice, so a
                    customer can lay the two documents side by side. On the usual
                    credit note these cells are EMPTY by construction, and that is
                    correct: the lines are rebuilt from `order_refund_items`, which
                    carry no piece fields because a partial refund need not land on
                    a whole spit. They fill in only on the full-order fallback (a
                    plain cancellation), where the credit note does mirror the
                    invoice line for line. */}
                <Text style={[styles.td, styles.colQty]}>
                  {formatPieceCountCell(item) ?? `${item.quantity} ${item.unit.toLowerCase()}`}
                </Text>
                <Text style={[styles.td, styles.colPieceWeight]}>{formatPieceWeight(item) ?? '—'}</Text>
                {hasBox ? (
                  <>
                    <Text style={[styles.td, styles.colPiecePrice]}>
                      {isBoxLine
                        ? (item.piecePrice != null ? formatPrice(item.piecePrice) : '—')
                        : withCatchWeightUnit(formatPrice(item.unitPrice), item)}
                    </Text>
                    <Text style={[styles.td, styles.colBoxPrice]}>
                      {isBoxLine ? formatPrice(item.unitPrice) : '—'}
                    </Text>
                  </>
                ) : (
                  <Text style={[styles.td, styles.colUnitPrice]}>
                    {withCatchWeightUnit(formatPrice(item.unitPrice), item)}
                  </Text>
                )}
                <Text style={[styles.td, styles.colExclVat]}>{formatPrice(priceExclVat)}</Text>
                <Text style={[styles.tdCredit, styles.colCredit]}>-{formatPrice(priceInclVat)}</Text>
              </View>
            )
          })}
        </View>

        {/* Spacer: pin the block below + footer to the page bottom */}
        <View style={{ marginTop: 'auto' }} />

        {/* Bottom: Reason + Totals */}
        <View style={styles.bottomSection} wrap={false}>
          <View style={styles.reasonBox}>
            <Text style={styles.reasonTitle}>{T.cnReasonTitle}</Text>
            <Text style={styles.reasonText}>
              {T.cnReasonText}
            </Text>
          </View>

          <View style={styles.totalsBox}>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>{T.tSubtotal}</Text>
              <Text style={styles.totalValueCredit}>-{formatPrice(data.subtotal)}</Text>
            </View>
            {data.vatBreakdown.map((vat, idx) => (
              <View key={idx} style={styles.totalRow}>
                <Text style={styles.totalLabel}>{data.labels.vat} {vat.rate}%</Text>
                <Text style={styles.totalValueCredit}>-{formatPrice(vat.amount)}</Text>
              </View>
            ))}
            <View style={styles.grandTotalRow}>
              <Text style={styles.grandTotalLabel}>{T.tCreditTotal}</Text>
              <Text style={styles.grandTotalValue}>-{formatPrice(data.grandTotal)}</Text>
            </View>
          </View>
        </View>

        {/* Processing Info */}
        <View style={styles.processingBox}>
          <Text style={styles.processingTitle}>{T.cnProcessTitle}</Text>
          <Text style={styles.processingText}>
            {T.cnProcessText(formatPrice(data.grandTotal))}
          </Text>
        </View>

        {/* Footer */}
        <View style={styles.footer} wrap={false}>
          <View style={styles.footerRow}>
            <View>
              <Text style={styles.footerCompany}>{data.company.name}</Text>
              <Text style={styles.footerDetail}>
                {[
                  data.company.address,
                  data.company.postalCode && data.company.city
                    ? `${data.company.postalCode} ${data.company.city}`
                    : null,
                ].filter(Boolean).join(', ')}
              </Text>
            </View>
            <View>
              <Text style={styles.footerDetail}>
                {[
                  data.company.kvkNumber && `KVK: ${data.company.kvkNumber}`,
                  data.company.vatNumber && `BTW: ${data.company.vatNumber}`,
                ].filter(Boolean).join('  |  ')}
              </Text>
              {data.company.iban && (
                <Text style={styles.footerIban}>IBAN: {data.company.iban}{data.company.bic ? `  |  BIC: ${data.company.bic}` : ''}</Text>
              )}
            </View>
          </View>
          {data.footerText && (
            <Text style={styles.footerCenter}>{data.footerText}</Text>
          )}
        </View>
      </Page>
    </Document>
  )
}

export default CreditNoteTemplate
