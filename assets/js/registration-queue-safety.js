// IMED registration queue safety gate (no portal side effects).
// Keep source approvals immutable; never infer a missing field from a PDF.
export function validateInvoice(invoice) {
  const errors = [];
  if (!invoice || typeof invoice !== 'object') return ['INVALID_INVOICE'];
  if (!/^\d+$/.test(String(invoice.invoice ?? ''))) errors.push('INVOICE_NUMBER');
  if (!/^\d{4}\/\d{2}\/\d{2}$/.test(String(invoice.date ?? ''))) errors.push('INVOICE_DATE');
  if (!/^(97|98|99|400|401|402|403-1|403-2|404|405)$/.test(String(invoice.period ?? ''))) errors.push('FISCAL_PERIOD');
  if (!invoice.university) errors.push('UNIVERSITY');
  if (invoice.stock_verified_live !== true) errors.push('LIVE_STOCK_UNVERIFIED');
  if (invoice.duplicate_checked_live !== true) errors.push('DUPLICATE_UNVERIFIED');
  if (!invoice.hospital && !invoice.receiver) errors.push('RECEIVER');
  if (!Array.isArray(invoice.items) || !invoice.items.length) errors.push('NO_LINES');
  for (const [i, line] of (invoice.items || []).entries()) {
    if (!/^\d{16}$/.test(String(line.irc ?? ''))) errors.push('IRC:' + i);
    if (!/^\d+$/.test(String(line.inventory_id ?? ''))) errors.push('INVENTORY_ID:' + i);
    if (!Number.isSafeInteger(Number(line.qty)) || Number(line.qty) <= 0) errors.push('QUANTITY:' + i);
    if (!Number.isSafeInteger(Number(line.imed_unit_rials)) || Number(line.imed_unit_rials) <= 0) errors.push('RIAL_PRICE:' + i);
    if (!Number.isSafeInteger(Number(line.remaining)) || Number(line.remaining) < Number(line.qty)) errors.push('STOCK:' + i);
    if (line.match !== 'CONFIRMED') errors.push('MATCH_UNCONFIRMED:' + i);
    if (line.inventory_verified_live !== true) errors.push('INVENTORY_UNVERIFIED:' + i);
  }
  if (invoice.status !== 'APPROVED_FOR_DRAFT' && invoice.status !== 'APPROVED_FOR_ISSUE') errors.push('NOT_APPROVED');
  return errors;
}
export function prioritize(invoices) {
  return [...invoices].map(invoice => ({
    invoice,
    errors: validateInvoice(invoice),
    reducible: (invoice.items || []).reduce((sum, line) =>
      sum + (line.match === 'CONFIRMED' && Number(line.remaining) >= Number(line.qty) ? Number(line.qty) : 0), 0)
  })).sort((a,b) => Number(a.errors.length === 0) - Number(b.errors.length === 0) ? (a.errors.length === 0 ? -1 : 1) :
    b.reducible - a.reducible || String(a.invoice.date).localeCompare(String(b.invoice.date)));
}
export function safeDraftQueue(invoices) {
  const seen = new Set();
  return prioritize(invoices).filter(x => {
    const key = x.invoice.period + '|' + x.invoice.invoice;
    if (seen.has(key)) return false;
    seen.add(key);
    return x.errors.length === 0;
  }).map(x => x.invoice);
}
