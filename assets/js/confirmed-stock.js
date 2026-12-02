/* IMED issuance / receiver decision ledger. Never mutate the official IMED snapshot. */
(function(root){
'use strict';
const digits=value=>String(value??'').replace(/[۰-۹]/g,ch=>String(ch.charCodeAt(0)-1776)).replace(/[٠-٩]/g,ch=>String(ch.charCodeAt(0)-1632));
const str=value=>digits(value).trim();
const amount=value=>Number(str(value).replace(/[,٬\s]/g,''));
const key=(irc,inventoryId)=>str(irc)+'|'+str(inventoryId);
const eventKey=(receiptNo,irc,inventoryId)=>str(receiptNo).toUpperCase()+'|'+key(irc,inventoryId);
const status=e=>['issued','accepted','rejected'].includes(e?.status)?e.status:'issued';
// Test-site projected balance decreases upon official issuance. Receiver acceptance does not double-deduct.
// Rejection cancels the pending deduction; the official IMED stock snapshot remains untouched.
const active=e=>status(e)!=='rejected';
function stockMap(rows){
 const last=new Map();
 for(const row of rows||[]){if(!row)continue;const irc=str(row.irc),inventoryId=str(row.inventoryId);
  if(irc&&inventoryId)last.set(key(irc,inventoryId),row);
 }
 return last;
}
// Restored snapshots may contain repeated copies of a confirmed receipt line.
function* receiptLines(events){
 const lines=new Map();
 for(const e of events||[]){
  if(!e||!str(e.receiptNo)||!str(e.irc)||!str(e.inventoryId))continue;
  if(e.status!=null&&!['issued','accepted','rejected'].includes(e.status))continue;
  const q=amount(e.quantity);
  if(!Number.isSafeInteger(q)||q<=0)continue;
  const id=eventKey(e.receiptNo,e.irc,e.inventoryId);
  if(!lines.has(id)){lines.set(id,e);continue;}
  const prior=lines.get(id);
  // Conflicting copies need review. Array order cannot establish which one is official.
  if(prior&&(amount(prior.quantity)!==q||status(prior)!==status(e)||
      Boolean(prior.reflectedAt)!==Boolean(e.reflectedAt)||
      Boolean(prior.reversalReflectedAt)!==Boolean(e.reversalReflectedAt)))lines.set(id,null);
 }
 for(const line of lines.values())if(line)yield line;
}
function summarize(rows,events){
 const latest=stockMap(rows), pendingOut=new Map(),pendingReturn=new Map();
 const unique={issued:new Set(),accepted:new Set(),rejected:new Set()};
 let confirmedQty=0,confirmedLines=0,pendingQty=0,returnQty=0,rejectedQty=0;
 for(const e of receiptLines(events)){
  const q=amount(e.quantity);
  const s=status(e),k=key(e.irc,e.inventoryId);
  unique[s].add(str(e.receiptNo));
  confirmedQty+=q;confirmedLines++;
  if(s==='rejected'){rejectedQty+=q;
   // A rejection after an issued deduction was reflected needs a temporary
   // positive projection until the official stock snapshot shows the return.
   if(e.reflectedAt&&!e.reversalReflectedAt){pendingReturn.set(k,(pendingReturn.get(k)||0)+q);returnQty+=q;}
  }else if(!e.reflectedAt){pendingOut.set(k,(pendingOut.get(k)||0)+q);pendingQty+=q;}
 }
 let snapshotQty=0,currentQty=0,appliedDecrease=0,appliedReturn=0,overbooked=0;
 const projected=new Map();
 for(const [k,row] of latest){
  const official=Math.max(0,amount(row.remainingQty)||0);
  const dec=pendingOut.get(k)||0,ret=pendingReturn.get(k)||0;
  const adjusted=Math.max(0,official-dec+ret);
  const actualDecrease=Math.min(official,dec);
  projected.set(k,adjusted);snapshotQty+=official;currentQty+=adjusted;
  appliedDecrease+=actualDecrease;appliedReturn+=ret;
  overbooked+=Math.max(0,dec-official);
 }
 const keys=new Set([...pendingOut.keys(),...pendingReturn.keys()]);
 return {snapshotQty,currentQty,appliedDecrease,appliedReturn,netDecrease:snapshotQty-currentQty,confirmedQty,confirmedLines,pendingQty,returnQty,rejectedQty,
  confirmedDocuments:new Set([...unique.issued,...unique.accepted,...unique.rejected]).size,
  issuedDocuments:unique.issued.size,acceptedDocuments:unique.accepted.size,rejectedDocuments:unique.rejected.size,
  overbooked,unmatchedPending:[...keys].filter(k=>!latest.has(k)).length,
  projected,pending:pendingOut,pendingReturn,latest};
}
function prepare(input,rows,events){
 const receiptNo=str(input.receiptNo),invoiceNo=str(input.invoiceNo),
 invoiceDate=str(input.invoiceDate).replace(/-/g,'/'),irc=str(input.irc),inventoryId=str(input.inventoryId),quantity=amount(input.quantity);
 if(!receiptNo||receiptNo.length<3||receiptNo.length>100)throw Error('شماره سند صادرشده IMED معتبر نیست.');
 if(!/^\d{1,30}$/.test(invoiceNo))throw Error('شماره فاکتور سپیدار لازم است.');
 if(!/^\d{4}\/\d{2}\/\d{2}$/.test(invoiceDate))throw Error('تاریخ فاکتور را در قالب ۱۴۰۳/۰۱/۰۱ وارد کنید.');
 if(!/^\d{16}$/.test(irc))throw Error('IRC باید ۱۶ رقم باشد.');
 if(!/^\d{1,30}$/.test(inventoryId))throw Error('InventoryID معتبر وارد کنید.');
 if(!Number.isSafeInteger(quantity)||quantity<=0)throw Error('تعداد باید عدد صحیح مثبت باشد.');
 if((events||[]).some(e=>eventKey(e.receiptNo,e.irc,e.inventoryId)===eventKey(receiptNo,irc,inventoryId)))
  throw Error('این شماره سند و InventoryID قبلاً ثبت شده است؛ موجودی دوباره کسر نمی‌شود.');
 if((events||[]).some(e=>str(e.receiptNo).toUpperCase()===receiptNo.toUpperCase()&&(str(e.invoiceNo)!==invoiceNo||str(e.invoiceDate)!==invoiceDate)))
  throw Error('شماره سند با فاکتور سپیدار دیگری ثبت شده است.');
 const summary=summarize(rows,events);
 if(!summary.latest.has(key(irc,inventoryId)))throw Error('این IRC و InventoryID در Snapshot رسمی موجود نیست.');
 if(quantity>(summary.projected.get(key(irc,inventoryId))||0))throw Error('تعداد بیشتر از مانده محاسباتی InventoryID است.');
 return {id:eventKey(receiptNo,irc,inventoryId),receiptNo,invoiceNo,invoiceDate,irc,inventoryId,quantity,
  recordedAt:new Date().toISOString(),status:'issued',statusUpdatedAt:new Date().toISOString(),
  reflectedAt:'',reversalReflectedAt:''};
}
function changeStatus(events,id,next,evidence){
 if(!['issued','accepted','rejected'].includes(next))throw Error('وضعیت نامعتبر است.');
 if(!str(evidence)||str(evidence).length<3)throw Error('شماره سند یا شاهد وضعیت در IMED باید ثبت شود.');
 const previous=(events||[]).find(e=>e.id===id);if(!previous)throw Error('رسید در دفتر پیدا نشد.');
 const old=status(previous);
 if(old==='rejected'&&next!=='rejected')throw Error('سند ردشده را بدون ثبت سند جدید نمی‌توان دوباره فعال کرد.');
 if(next==='issued'&&old!=='issued')throw Error('بازگشت به وضعیت صادرشده مجاز نیست.');
 if(old===next)return {...previous};
 return {...previous,status:next,statusEvidence:str(evidence),statusUpdatedAt:new Date().toISOString()};
}
// Suggest reconciliation against a new official snapshot. These are *candidates*,
// not proof of causality: the operator must verify the IMED registered-doc list.
function reconcileTransitions(before,after,events){
 const old=stockMap(before),fresh=stockMap(after),byKey=new Map();
 for(const e of receiptLines(events)){
  const k=key(e.irc,e.inventoryId);
  let list=byKey.get(k);if(!list){list={out:[],returned:[]};byKey.set(k,list);}
  if(active(e)&&!e.reflectedAt)list.out.push(e);
  if(!active(e)&&e.reflectedAt&&!e.reversalReflectedAt)list.returned.push(e);
 }
 const issued=[],returned=[];
 for(const [k,list] of byKey){
  if(!old.has(k)||!fresh.has(k))continue;
  const delta=amount(old.get(k).remainingQty)-amount(fresh.get(k).remainingQty);
  const outQty=list.out.reduce((s,e)=>s+amount(e.quantity),0);
  const retQty=list.returned.reduce((s,e)=>s+amount(e.quantity),0);
  // Mixed directions cannot safely be inferred from one net delta.
  if(retQty===0&&outQty>0&&delta>=outQty)issued.push(...list.out.map(e=>e.id));
  if(outQty===0&&retQty>0&&-delta>=retQty)returned.push(...list.returned.map(e=>e.id));
 }
 return {issued,returned};
}
const reconcileCandidates=(before,after,events)=>reconcileTransitions(before,after,events).issued;
root.IMEDConfirmedStock={str,amount,key,eventKey,status,stockMap,summarize,prepare,changeStatus,reconcileTransitions,reconcileCandidates};
})(typeof window==='undefined'?globalThis:window);
