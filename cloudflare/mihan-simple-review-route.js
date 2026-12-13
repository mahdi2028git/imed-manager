// Simple incoming review. Original data is read from existing private source tables.
function simpleSignature(rows){
 const issuer=reviewNorm(rows[0]?.issuer);
 if(!issuer||rows.some(r=>reviewNorm(r.issuer)!==issuer||!/^\d{8,20}$/.test(reviewNorm(r.irc))||!reviewPositive(Number(r.qty))||!reviewPositive(Number(r.unit_price_rial))))return '';
 return JSON.stringify([issuer,rows.map(r=>[reviewNorm(r.irc),Number(r.qty),Number(r.unit_price_rial)]).map(x=>JSON.stringify(x)).sort()]);
}
const simplePairs=(rows,qty,price)=>rows.map(r=>[Number(r[qty]),Number(r[price])]).filter(x=>x.every(reviewPositive)).map(x=>JSON.stringify(x)).sort();
function simpleCompare(a,b){const x=simplePairs(a,'qty','unit_price_rial'),y=simplePairs(b,'quantity','unit_price_rial');return x.length===a.length&&y.length===b.length&&x.length===y.length&&JSON.stringify(x)===JSON.stringify(y);}
function simpleActualDate(rows){const dates=[...new Set(rows.map(r=>r.distribution_date_status==='issue_date_fallback_1405'?'':reviewDate(r.distribution_date)))];return dates.length===1?dates[0]:'';}
async function simpleDocs(db){
 const t=await inboundIssuerTable(db);
 const result=(await db.prepare("SELECT payload FROM "+t+" LIMIT 20001").all()).results;if(result.length>20000)throw Error('تعداد اسناد بیش از سقف بررسی است.');
 const groups=new Map();for(const x of result){const r=JSON.parse(x.payload),no=reviewNumber(r.document_no);if(!no)continue;if(!groups.has(no))groups.set(no,[]);groups.get(no).push(r);}
 const prior=(await db.prepare("SELECT document_no,evidence FROM mihan_document_reviews WHERE direction='inbound' AND status='confirmed'").all()).results;
 const byNo=new Map(prior.map(x=>[x.document_no,x])),bySig=new Map();
 for(const x of prior){const e=JSON.parse(x.evidence);let sig=e.signature||simpleSignature(groups.get(x.document_no)||[]);if(sig){if(!bySig.has(sig))bySig.set(sig,[]);bySig.get(sig).push({no:x.document_no,date:simpleActualDate(Array.isArray(e.imed)?e.imed:groups.get(x.document_no)||[])});}}
 const docs=[...groups].map(([no,rows])=>{const signature=simpleSignature(rows),actual=simpleActualDate(rows),matches=(bySig.get(signature)||[]).filter(p=>p.no!==no),previous=matches.filter(p=>!actual||!p.date||actual===p.date).map(p=>p.no),different_date=matches.filter(p=>actual&&p.date&&actual!==p.date).map(p=>p.no);return {document_no:no,issuer:reviewNorm(rows[0]?.issuer),date:rows[0]?.distribution_date||rows[0]?.issue_date||'',line_count:rows.length,official_status:rows[0]?.status||'',status:byNo.has(no)?'matched':previous.length?'warning':different_date.length?'different_date':'pending',previous,different_date,signature,rows};}).sort((a,b)=>b.date.localeCompare(a.date)||b.document_no.localeCompare(a.document_no));
 return docs;
}
async function simpleReceipt(db,key){
 if(!/^\d{2,4}(?:_\d+)?:\d{1,20}$/.test(key||''))throw Error('رسید معتبر انتخاب کنید.');
 const rows=(await db.prepare("SELECT payload FROM mihan_receipt_review_source WHERE receipt_key=? ORDER BY row_id LIMIT 101").bind(key).all()).results.map(x=>JSON.parse(x.payload));
 if(!rows.length||rows.length>100)throw Error('رسید کامل در مرجع یافت نشد.');
 return rows;
}
async function simpleReview(db,user,b){
 const docs=await simpleDocs(db);
 if(b.op==='simple-list')return reviewJson({docs:docs.map(({rows,signature,...d})=>d)});
 const d=docs.find(x=>x.document_no===reviewNumber(b.document_no));if(!d)return reviewJson({error:'سند در گزارش دریافتی یافت نشد؛ گزارش تازه را وارد کنید.'},404);
 if(b.op==='simple-candidates'){
  const exact=await db.prepare("SELECT supplier_code FROM mihan_receipt_suppliers WHERE name_key=?").bind(d.issuer).first();
  const pairs=JSON.stringify(simplePairs(d.rows,'qty','unit_price_rial').map(x=>JSON.parse(x)));
  // Include same-company invoices and amount matches for aliases; never assume other names are identical.
  const result=(await db.prepare("SELECT receipt_key,payload FROM mihan_receipt_review_source WHERE receipt_key IN (SELECT DISTINCT r.receipt_key FROM mihan_receipt_review_source r WHERE r.counterparty=? OR EXISTS (SELECT 1 FROM json_each(?) j WHERE CAST(json_extract(r.payload,'$.quantity') AS REAL)=json_extract(j.value,'$[0]') AND CAST(json_extract(r.payload,'$.unit_price_rial') AS REAL)=json_extract(j.value,'$[1]')) LIMIT 1500) ORDER BY receipt_key,row_id LIMIT 12000").bind(d.issuer,pairs).all()).results;
  const grouped=new Map();for(const x of result){if(!grouped.has(x.receipt_key))grouped.set(x.receipt_key,[]);grouped.get(x.receipt_key).push(JSON.parse(x.payload));}
  const claims=(await db.prepare("SELECT claim_key,document_key FROM mihan_document_review_claims WHERE claim_key LIKE 'inbound:receipt:%'").all()).results;const claimed=new Map(claims.map(x=>[x.claim_key,x.document_key.replace(/^inbound:/,'')]));
  const candidates=[...grouped].map(([key,rows])=>({key,issuer:rows[0].counterparty,date:rows[0].date,exact_party:rows.every(r=>reviewNorm(r.counterparty)===d.issuer),amount_match:simpleCompare(d.rows,rows),previous:claimed.get(receiptClaim(key))||'',rows})).filter(c=>c.exact_party||!exact&&c.amount_match);
  candidates.sort((a,b)=>Number(b.amount_match)-Number(a.amount_match)||Number(b.exact_party)-Number(a.exact_party)||b.date.localeCompare(a.date));
  return reviewJson({document:d,candidates:candidates.slice(0,100),truncated:candidates.length>100});
 }
 if(b.op!=='simple-confirm'||b.checked!==true)return reviewJson({error:'تأیید کاربر لازم است.'},400);
 if(d.status==='matched')return reviewJson({error:'سند قبلاً تطبیق شده است.'},409);
 if(!d.signature)return reviewJson({error:'مشخصات سند ناقص است؛ قابل تأیید نیست.'},400);
 const rows=await simpleReceipt(db,b.receipt_key);
 if(!simpleCompare(d.rows,rows))return reviewJson({error:'تعداد یا فی ریالی ردیف‌ها برابر نیست؛ تأیید نشد.'},400);
 const exact=await db.prepare("SELECT supplier_code FROM mihan_receipt_suppliers WHERE name_key=?").bind(d.issuer).first();
 if(exact&&rows.some(r=>reviewNorm(r.counterparty)!==d.issuer))return reviewJson({error:'نام تأمین‌کننده یکسان نیست.'},400);
 if(rows.some(r=>reviewNorm(r.counterparty)!==reviewNorm(rows[0].counterparty)))return reviewJson({error:'طرف حساب رسید متعارض است.'},400);
 const claim=receiptClaim(b.receipt_key),prior=await db.prepare("SELECT document_key FROM mihan_document_review_claims WHERE claim_key=?").bind(claim).first();
 if(prior)return reviewJson({error:'همین فاکتور قبلاً با سند '+prior.document_key.replace(/^inbound:/,'')+' تطبیق شده است؛ تأیید نکنید.'},409);
 if(d.previous.length&&b.distinct_purchase!==true)return reviewJson({error:'سند مشابه قبلاً تطبیق شده است؛ ابتدا خرید مستقل را از اصل فاکتور احراز کنید.'},409);
 const key='inbound:'+d.document_no,evidence={mode:'simple',signature:d.signature,issuer:d.issuer,imed:d.rows,sepidar:rows,distinct_purchase:b.distinct_purchase===true};
 try{await db.batch([db.prepare("INSERT INTO mihan_document_reviews(document_key,direction,document_no,status,evidence,reviewer_id) VALUES(?,'inbound',?,'confirmed',?,?)").bind(key,d.document_no,JSON.stringify(evidence),user.id),db.prepare("INSERT INTO mihan_document_review_claims(claim_key,document_key,invoice_key,source_row_id) VALUES(?,?,NULL,?)").bind(claim,key,b.receipt_key)])}catch{return reviewJson({error:'این سند یا فاکتور قبلاً تطبیق شده یا ذخیره انجام نشد.'},409)}
 return reviewJson({ok:true});
}
