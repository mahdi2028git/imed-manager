// Pure merge for parsed, complete three-part IMED stock reports.
const digits=v=>String(v??'').trim().replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
const key=r=>{const k=digits(r.inventory_code??r.InventoryID);if(!/^\d+$/.test(k))throw Error('Invalid InventoryID');return k;};
const count=v=>{const s=digits(v).replace(/[,٬]/g,'');if(!/^\d+$/.test(s)||!Number.isSafeInteger(Number(s)))throw Error('Invalid stock quantity');return Number(s);};
export function mergeVirtualStock(previous,parts){
 if(!Array.isArray(previous)||!Array.isArray(parts)||parts.length!==3||parts.some(p=>!Array.isArray(p)||!p.length))throw Error('Three nonempty parsed reports required');
 const old=new Map(),incoming=new Map();
 for(const r of previous){const k=key(r);if(old.has(k))throw Error('Duplicate prior InventoryID '+k);old.set(k,r);}
 for(const rows of parts)for(const r of rows){
  const k=key(r),irc=digits(r.irc??r.IRC),remaining=count(r.remaining),initial=count(r.initial),distributed=count(r.distributed);
  if(!/^\d{16}$/.test(irc)||remaining+distributed!==initial)throw Error('Inconsistent stock '+k);
  const normalized={...r,inventory_code:k,irc,remaining,initial,distributed};
  const prior=incoming.get(k);
  if(prior&&['irc','remaining','initial','distributed','entry_date'].some(f=>String(prior[f]??'')!==String(normalized[f]??'')))throw Error('Conflicting duplicate '+k);
  if(!prior)incoming.set(k,normalized);
 }
 const rows=[],summary={added:0,updated:0,unchanged:0,missing:0,zero:0};
 for(const [k,r] of incoming){const p=old.get(k);if(p&&digits(p.irc??p.IRC)!==r.irc)throw Error('IRC changed for '+k);
  if(!p)summary.added++;else if(['remaining','initial','distributed','entry_date'].some(f=>String(p[f]??'')!==String(r[f]??'')))summary.updated++;else summary.unchanged++;
  if(!r.remaining)summary.zero++;
  rows.push({...p,...r,missing_from_snapshot:false,eligible_for_matching:r.remaining>0});
 }
 for(const [k,p] of old)if(!incoming.has(k)){summary.missing++;rows.push({...p,inventory_code:k,missing_from_snapshot:true,eligible_for_matching:false});}
 return {rows,summary,matchingRows:rows.filter(r=>r.eligible_for_matching)};
}
