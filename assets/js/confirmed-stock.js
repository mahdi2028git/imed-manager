/* Confirmed IMED registrations: local audit ledger, never mutates an official inventory snapshot. */
(function (root) {
  'use strict';
  const digits = value => String(value ?? '').replace(/[۰-۹]/g, ch => String(ch.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, ch => String(ch.charCodeAt(0) - 1632));
  const str = value => digits(value).trim();
  const amount = value => Number(str(value).replace(/[,٬\s]/g, ''));
  const key = (irc, inventoryId) => str(irc) + '|' + str(inventoryId);
  const eventKey = (receiptNo, irc, inventoryId) => str(receiptNo).toUpperCase() + '|' + key(irc, inventoryId);
  function stockMap(rows) {
    const latest = new Map();
    for (const row of rows || []) {
      if (!row) continue;
      const irc = str(row.irc), inventoryId = str(row.inventoryId);
      if (irc && inventoryId) latest.set(key(irc, inventoryId), row);
    }
    return latest;
  }
  function summarize(rows, events) {
    const latest = stockMap(rows);
    const pending = new Map();
    let confirmedQty = 0, pendingQty = 0, confirmedLines = 0;
    const receipts = new Set();
    for (const e of events || []) {
      if (!e) continue;
      const qty = amount(e.quantity);
      if (!Number.isSafeInteger(qty) || qty <= 0) continue;
      confirmedQty += qty;
      confirmedLines++;
      receipts.add(str(e.receiptNo));
      if (!e.reflectedAt) {
        const k = key(e.irc, e.inventoryId);
        pending.set(k, (pending.get(k) || 0) + qty);
        pendingQty += qty;
      }
    }
    let snapshotQty = 0, currentQty = 0, appliedDecrease = 0, overbooked = 0;
    const projected = new Map();
    for (const [k, row] of latest) {
      const official = Math.max(0, amount(row.remainingQty) || 0);
      const need = pending.get(k) || 0;
      const available = Math.max(0, official - need);
      projected.set(k, available);
      snapshotQty += official;
      currentQty += available;
      appliedDecrease += official - available;
      overbooked += Math.max(0, need - official);
    }
    const unmatchedPending = [...pending.entries()].filter(([k]) => !latest.has(k));
    return {
      snapshotQty, currentQty, appliedDecrease, confirmedQty, pendingQty,
      confirmedLines, confirmedDocuments: receipts.size, overbooked,
      unmatchedPending: unmatchedPending.length, projected, pending, latest
    };
  }
  function prepare(input, rows, events) {
    const receiptNo = str(input.receiptNo), invoiceNo = str(input.invoiceNo), invoiceDate = str(input.invoiceDate).replace(/-/g, '/');
    const irc = str(input.irc), inventoryId = str(input.inventoryId);
    const quantity = amount(input.quantity);
    if (!receiptNo || receiptNo.length < 3 || receiptNo.length > 100) throw Error('شناسه سند رسمی IMED معتبر نیست.');
    if (!invoiceNo || !/^\d{1,30}$/.test(invoiceNo)) throw Error('شماره فاکتور سپیدار لازم است.');
    if (!/^\d{4}\/\d{2}\/\d{2}$/.test(invoiceDate)) throw Error('تاریخ شمسی فاکتور را به شکل ۱۴۰۳/۰۱/۰۱ وارد کنید.');
    if (!/^\d{16}$/.test(irc)) throw Error('IRC باید ۱۶ رقم باشد.');
    if (!/^\d{1,30}$/.test(inventoryId)) throw Error('InventoryID معتبر وارد کنید.');
    if (!Number.isSafeInteger(quantity) || quantity <= 0) throw Error('تعداد ثبت‌شده باید عدد صحیح مثبت باشد.');
    const existing = (events || []).find(e => eventKey(e.receiptNo, e.irc, e.inventoryId) === eventKey(receiptNo, irc, inventoryId));
    if (existing) throw Error('این رسید و InventoryID قبلاً ثبت شده است؛ دوباره از انبار کم نمی‌شود.');
    if ((events || []).some(e => str(e.receiptNo).toUpperCase() === receiptNo.toUpperCase() &&
      (str(e.invoiceNo) !== invoiceNo || str(e.invoiceDate) !== invoiceDate))) {
      throw Error('شناسه رسید با فاکتور دیگری ثبت شده است؛ بررسی دستی لازم است.');
    }
    const summary = summarize(rows, events);
    const stock = summary.latest.get(key(irc, inventoryId));
    if (!stock) throw Error('این IRC و InventoryID در Snapshot رسمی موجود نیست.');
    if (quantity > (summary.projected.get(key(irc, inventoryId)) || 0)) throw Error('تعداد ثبت از مانده محاسباتی این InventoryID بیشتر است؛ Snapshot را بررسی کنید.');
    return {
      id: eventKey(receiptNo, irc, inventoryId), receiptNo, invoiceNo, invoiceDate,
      irc, inventoryId, quantity, recordedAt: new Date().toISOString(), reflectedAt: ''
    };
  }
  // A new official snapshot can include a previously recorded decrease.
  // Only offer reconciliation when the observed decrease covers every pending receipt for this InventoryID.
  function reconcileCandidates(before, after, events) {
    const oldMap = stockMap(before), newMap = stockMap(after);
    const pending = new Map();
    for (const e of events || []) {
      if (e.reflectedAt) continue;
      const k = key(e.irc, e.inventoryId);
      pending.set(k, (pending.get(k) || 0) + amount(e.quantity));
    }
    const resolved = new Set();
    for (const [k, qty] of pending) {
      const oldRow = oldMap.get(k), newRow = newMap.get(k);
      if (!oldRow || !newRow || !Number.isFinite(qty) || qty <= 0) continue;
      if (amount(oldRow.remainingQty) - amount(newRow.remainingQty) >= qty) resolved.add(k);
    }
    return (events || []).filter(e => !e.reflectedAt && resolved.has(key(e.irc, e.inventoryId))).map(e => e.id);
  }
  root.IMEDConfirmedStock = { str, amount, key, eventKey, stockMap, summarize, prepare, reconcileCandidates };
})(typeof window === 'undefined' ? globalThis : window);

[executed on device: DESKTOP-952BNEM (1ab01b8b-aeba-4477-a242-c078e2400c8d)]