// ==UserScript==
// @name IMED Priority Queue Bridge (review-only)
// @namespace https://github.com/mahdi2028git/imed-manager
// @version 0.1.0
// @description Import local prioritized invoice JSON, inspect first item, hand off to installed IMED helper; never final-submit.
// @match https://register.imed.ir/SaleDistribution/Dist/Dist_QuotaDistribution.aspx*
// @run-at document-idle
// @grant none
// ==/UserScript==
(() => {
  'use strict';
  if (window.__IMED_PRIORITY_BRIDGE__) return;
  window.__IMED_PRIORITY_BRIDGE__ = true;
  const KEY = 'IMED.priority.bridge.review.v1';
  const parse = raw => {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) throw Error('Expected array of invoice records');
    const seen = new Set();
    return data.map((x, i) => {
      const key = String(x.key || '').trim();
      if (!/^(97|98|99|400|401|402|403|403-2|404|405)_\d+$/.test(key) || seen.has(key)) throw Error('Invalid/duplicate key at '+i);
      seen.add(key);
      const qty = Number(x.proposedQuantity);
      if (!Number.isFinite(qty) || qty < 0) throw Error('Invalid proposed quantity at '+i);
      return { key, proposedQuantity: qty, date: String(x.date||''), status: 'REVIEW_ONLY' };
    }).sort((a,b) => b.proposedQuantity-a.proposedQuantity || a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  };
  const read = () => { try { return parse(localStorage.getItem(KEY) || '[]'); } catch(e) { console.error(e); return []; } };
  const importJson = raw => { const items=parse(raw);localStorage.setItem(KEY,JSON.stringify(items));return {count:items.length,first:items[0]||null}; };
  const inspect = () => read().map((x,i)=>({rank:i+1,...x}));
  const handoff = key => {
    const item = read().find(x=>x.key===key);
    if(!item) throw Error('Invoice not in reviewed queue');
    if(!window.IMED || typeof window.IMED.load!=='function') throw Error('IMED helper not available');
    // No unattended batch, no temporary/final submit; existing helper enforces its own checks.
    return window.IMED.load(item.key);
  };
  window.IMEDPriority = Object.freeze({importJson, inspect, next:()=>read()[0]||null, handoff});
  console.info('IMEDPriority bridge ready. Use IMEDPriority.importJson(jsonText), inspect(), next(), handoff(key). No auto submission.');
})();
