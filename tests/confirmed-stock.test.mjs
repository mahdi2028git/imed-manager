import assert from 'node:assert/strict';
import '../assets/js/confirmed-stock.js';
const x=globalThis.IMEDConfirmedStock;
assert.ok(x,'confirmed stock module missing');
const originalStock=[{inventoryId:'1145370',irc:'5499896013926258',remainingQty:950},
 {inventoryId:'1145371',irc:'1426250393192361',remainingQty:100}];
const original=JSON.stringify(originalStock);
const doc={
 receiptNo:'IMED-RECEIPT-100',invoiceNo:'253',invoiceDate:'1399/04/18',
 irc:'5499896013926258',inventoryId:'1145370',quantity:50
};
const issued=x.prepare(doc,originalStock,[]);
assert.equal(issued.status,'issued');
const issuedBalance=x.summarize(originalStock,[issued]);
assert.equal(issuedBalance.snapshotQty,1050);
assert.equal(issuedBalance.currentQty,1000,'official issuance deducts 50 in test site');
assert.equal(issuedBalance.appliedDecrease,50);
assert.equal(issuedBalance.issuedDocuments,1);
assert.equal(issuedBalance.projected.get('5499896013926258|1145370'),900);
assert.equal(JSON.stringify(originalStock),original,'official snapshot must not be changed');
assert.throws(()=>x.prepare(doc,originalStock,[issued]),/قبلاً/);
assert.throws(()=>x.prepare({...doc,receiptNo:'IMED-RECEIPT-101',quantity:901},originalStock,[issued]),/بیشتر/);
assert.throws(()=>x.prepare({...doc,receiptNo:'IMED-RECEIPT-102',inventoryId:'12345678'},originalStock,[issued]),/Snapshot/);
const accepted=x.changeStatus([issued],issued.id,'accepted','IMED-confirmation-100');
assert.equal(x.summarize(originalStock,[accepted]).currentQty,1000,'accepting must not deduct twice');
assert.equal(x.summarize(originalStock,[accepted]).appliedDecrease,50);
const rejected=x.changeStatus([issued],issued.id,'rejected','IMED-rejection-100');
assert.equal(x.summarize(originalStock,[rejected]).currentQty,1050,'rejected doc must refund previously projected quantity');
assert.equal(x.summarize(originalStock,[rejected]).appliedDecrease,0);
assert.throws(()=>x.changeStatus([rejected],issued.id,'accepted','new-acceptance'),/ردشده/);
const officialAfterIssuance=[{inventoryId:'1145370',irc:'5499896013926258',remainingQty:900},
 {inventoryId:'1145371',irc:'1426250393192361',remainingQty:100}];
assert.deepEqual(x.reconcileCandidates(originalStock,officialAfterIssuance,[issued]),[issued.id]);
const reflected=x.summarize(officialAfterIssuance,[{...issued,reflectedAt:'2026-11-29T15:00:00Z'}]);
assert.equal(reflected.currentQty,1000,'snapshot includes issuance, so no second deduction');
assert.equal(reflected.appliedDecrease,0);
const rejectedAfterReflection=x.changeStatus([{...issued,reflectedAt:'2026-11-29T15:00:00Z'}],issued.id,'rejected','IMED-rejected-100');
assert.equal(x.summarize(officialAfterIssuance,[rejectedAfterReflection]).currentQty,1050,'rejected after stock decrease adds projected refund until official snapshot');
const officialAfterRefund=[{inventoryId:'1145370',irc:'5499896013926258',remainingQty:950},
 {inventoryId:'1145371',irc:'1426250393192361',remainingQty:100}];
assert.deepEqual(x.reconcileTransitions(officialAfterIssuance,officialAfterRefund,[rejectedAfterReflection]).returned,[issued.id]);
assert.equal(x.summarize(officialAfterRefund,[{...rejectedAfterReflection,reversalReflectedAt:'2026-11-29T16:00:00Z'}]).currentQty,1050);
assert.equal(x.summarize([], [issued]).unmatchedPending,1);
console.log('PASS: on issuance decrement, acceptance no double-count, rejection refunds, dedupe, official snapshot reconciliation');

const replay=[issued,{...issued}];
assert.equal(x.summarize(originalStock,replay).appliedDecrease,50);
assert.deepEqual(x.reconcileCandidates(originalStock,officialAfterIssuance,replay),[issued.id]);
for(const status of ['draft','xml','unknown']){
 const pending={...issued,status};
 assert.equal(x.summarize(originalStock,[pending]).currentQty,1050);
 assert.deepEqual(x.reconcileCandidates(originalStock,officialAfterIssuance,[pending]),[]);
}

for(const conflict of [[issued,rejected],[rejected,issued]]){
 assert.equal(x.summarize(originalStock,conflict).currentQty,1050);
 assert.deepEqual(x.reconcileCandidates(originalStock,officialAfterIssuance,conflict),[]);
}
