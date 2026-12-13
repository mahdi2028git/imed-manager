// Private document reconciliation. actor() is supplied by the existing authenticated Worker.
// Read actual private source rows; no fabricated receipt quantities or inferred prices.
const reviewNorm=v=>String(v??'').trim().replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,' ');
const reviewDate=v=>{const m=reviewNorm(v).match(/^(13\d\d|14\d\d)[/-](\d{1,2})[/-](\d{1,2})$/);if(!m)return '';const y=+m[1],mo=+m[2],d=+m[3];return mo>=1&&mo<=12&&d>=1&&d<=(mo<=6?31:mo<=11?30:([1,5,9,13,17,22,26,30].includes(y%33)?30:29))?m[1]+'/'+m[2].padStart(2,'0')+'/'+m[3].padStart(2,'0'):''};
const reviewNumber=v=>{const s=reviewNorm(v);return /^\d{1,30}$/.test(s)&&!/^0+$/.test(s)?s.replace(/^0+(?=\d)/,''):''};
const reviewPositive=v=>Number.isSafeInteger(v)&&v>0;
const reviewInvoice=(n,d)=>{const date=reviewDate(d),m=reviewNorm(n).match(/^(?:(\d{4})_)?(\d+)$/);if(!date||!m||m[1]&&m[1]!==date.slice(0,4)||!reviewNumber(m[2]))return '';return date.slice(0,4)+'_'+reviewNumber(m[2]);};
const reviewJson=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
// Receipt-only reconciliation. The original source is a private read-only snapshot.
const receiptClaim=k=>'inbound:receipt:'+k;
function validateReceiptReview(b,rows){
 const no=reviewNumber(b.document_no),lines=b.lines;
 if(!no||b.checked!==true||!Array.isArray(lines)||!lines.length||lines.length>100||!Array.isArray(rows)||!rows.length||rows.length!==lines.length)throw Error('همه ردیف‌های اصل سند آیمد و رسید سپیدار باید بررسی شوند.');
 const byId=new Map(rows.map(r=>[String(r._id),r])),used=new Set(),evidence=[];
 for(const l of lines){
  const r=byId.get(String(l.source_id)),name=reviewNorm(l.name),party=reviewNorm(l.party),irc=reviewNorm(l.irc),date=reviewDate(l.date),reason=reviewNorm(l.reason);
  if(!r||used.has(r._id)||!name||name.length>200||!party||party.length>200||!date||!/^\d{8,20}$/.test(irc)||!reviewPositive(l.qty)||!reviewPositive(l.price)||reason.length>500||l.identity_checked!==true)throw Error('اطلاعات یا تأیید هویت یکی از ردیف‌ها ناقص است.');
  if(l.qty!==Number(r.quantity)||l.price!==Number(r.unit_price_rial))throw Error('تعداد و فی ریالی ردیف‌ها برابر نیست؛ سند نیازمند بررسی است.');
  const differences=[];
  if(name!==reviewNorm(r.item_name))differences.push('عنوان کالا');
  if(party!==reviewNorm(r.counterparty))differences.push('طرف حساب');
  if(date!==reviewDate(r.date))differences.push('تاریخ');
  if(differences.length&&reason.length<8)throw Error('برای اختلاف '+differences.join('، ')+' توضیح مستند بنویسید.');
  used.add(r._id);evidence.push({imed:{name,party,irc,date,qty:l.qty,price:l.price},sepidar:r,differences,reason,identity_checked:true});
 }
 return {no,evidence,keys:[...new Set(rows.map(r=>r.receipt_key))]};
}
// Header invoice number is independent of the internal Sepidar receipt number.
const supplierInvoiceNo=v=>{const s=reviewNorm(v).toUpperCase().replace(/\s+/g,'');return /^[\p{L}\d][\p{L}\d\/_.-]{0,79}$/u.test(s)&&!/^[0]+$/.test(s)?s.replace(/^0+(?=\d)/,''):''};
async function inboundIssuerTable(db){
 return (await db.prepare("SELECT name FROM sqlite_master WHERE name IN ('mihan_inbound_lines','mihan_inbound_default_20261210')").all()).results.some(x=>x.name==='mihan_inbound_lines')?'mihan_inbound_lines':'mihan_inbound_default_20261210';
}
async function documentIssuers(db,no){
 const t=await inboundIssuerTable(db);
 const r=await db.prepare("SELECT DISTINCT json_extract(payload,'$.issuer') AS issuer FROM "+t+" WHERE CAST(json_extract(payload,'$.document_no') AS TEXT)=?").bind(no).all();
 return [...new Set(r.results.map(x=>reviewNorm(x.issuer)))];
}
async function supplierIdentity(db,b){
 const no=supplierInvoiceNo(b.original_invoice_no),code=reviewNorm(b.supplier_code),imed=reviewNumber(b.document_no);
 if(!no||!code||!imed)throw Error('شماره سند آیمد، تأمین‌کننده و شماره فاکتور روی سربرگ الزامی است.');
 const supplier=await db.prepare("SELECT supplier_code,supplier_name,name_key FROM mihan_receipt_suppliers WHERE supplier_code=?").bind(code).first();
 if(!supplier)throw Error('تأمین‌کننده معتبر سپیدار انتخاب نشده است.');
 const known=await documentIssuers(db,imed),entered=reviewNorm(b.issuer_name);
 if(known.length>1||known.length===1&&!known[0])throw Error('صادرکننده سند در گزارش نامشخص یا متعارض است.');
 const issuer=known[0]||entered;
 if(!issuer||issuer.length>200)throw Error('نام صادرکننده سند آیمد لازم است.');
 if(known.length&&entered!==issuer)throw Error('صادرکننده باید از اصل سند آیمد انتخاب شود.');
 const exact=await db.prepare("SELECT supplier_code FROM mihan_receipt_suppliers WHERE name_key=?").bind(issuer).first();
 if(exact&&exact.supplier_code!==supplier.supplier_code)throw Error('طرف حساب انتخاب‌شده با صادرکننده سند آیمد یکسان نیست.');
 const reason=reviewNorm(b.issuer_mapping_reason);
 if(!exact&&(b.issuer_mapping_checked!==true||reason.length<8||reason.length>500))throw Error('تفاوت نام صادرکننده و طرف حساب سپیدار را با توضیح مستند تأیید کنید.');
 return {...supplier,issuer_name:issuer,issuer_mapping_reason:exact?'':reason,original_invoice_no:no,imed_document_no:imed};
}
async function supplierPrior(db,s){return db.prepare("SELECT imed_document_no,receipt_keys FROM mihan_supplier_invoice_links WHERE (supplier_code=? OR issuer_name=?) AND original_invoice_no=? AND status='matched'").bind(s.supplier_code,s.issuer_name,s.original_invoice_no).first();}

async function mihanDocumentReviewRoute(request,env){
 const u=new URL(request.url);if(u.pathname!=='/api/mihan-document-review')return null;
 const user=await actor(request,env);if(!user||user.role!=='admin')return reviewJson({error:'ورود مدیر لازم است'},user?403:401);
 const db=env.DB;
 try{
  if(request.method==='GET'){
   const docs=(await db.prepare("SELECT d.document_no,d.created_at,c.claim_key FROM mihan_document_reviews d JOIN mihan_document_review_claims c ON c.document_key=d.document_key WHERE d.direction='inbound' AND c.claim_key LIKE 'inbound:receipt:%' ORDER BY d.created_at DESC LIMIT 300").all()).results;
   const source=await db.prepare("SELECT count(*) AS rows,count(DISTINCT receipt_key) AS receipts,max(document_date) AS newest FROM mihan_receipt_review_source").first();
   const suppliers=(await db.prepare("SELECT supplier_code,supplier_name FROM mihan_receipt_suppliers ORDER BY supplier_name").all()).results;
   const links=(await db.prepare("SELECT imed_document_no,supplier_code,supplier_name,issuer_name,original_invoice_no,receipt_keys,status,previous_imed_no,updated_at FROM mihan_supplier_invoice_links ORDER BY updated_at DESC LIMIT 1000").all()).results;
   const files=(await db.prepare("SELECT kind,updated_at FROM source_file_current WHERE owner_id=? AND kind LIKE 'daily_%'").bind(user.id).all()).results;
   const t=await inboundIssuerTable(db);const issuers=(await db.prepare("SELECT DISTINCT json_extract(payload,'$.issuer') AS issuer FROM "+t+" ORDER BY issuer").all()).results.map(x=>reviewNorm(x.issuer)).filter(Boolean);return reviewJson({documents:docs,source,suppliers,links,files,issuers});
  }
  if(request.method!=='POST')return reviewJson({error:'روش نامعتبر'},405);
  if(request.headers.get('origin')!==u.origin||!request.headers.get('content-type')?.startsWith('application/json'))return reviewJson({error:'درخواست نامعتبر'},403);
  if(Number(request.headers.get('content-length')||0)>100000)return reviewJson({error:'حجم درخواست زیاد است'},413);
  const raw=await request.text();if(raw.length>100000)return reviewJson({error:'حجم درخواست زیاد است'},413);
  const b=JSON.parse(raw);
  if(['simple-list','simple-candidates','simple-confirm'].includes(b.op))return await simpleReview(db,user,b);
  if(b.op==='supplier-check'||b.op==='save-check'){
   if(b.header_checked!==true)throw Error('شماره فاکتور اصلی روی سربرگ را تأیید کنید.');
   const s=await supplierIdentity(db,b),prior=await supplierPrior(db,s);
   const existing=await db.prepare("SELECT status,original_invoice_no,supplier_code,previous_imed_no FROM mihan_supplier_invoice_links WHERE imed_document_no=?").bind(s.imed_document_no).first();
   if(existing?.status==='matched')return reviewJson({status:'matched',previous_imed_no:s.imed_document_no});
   const duplicate=!!prior&&prior.imed_document_no!==s.imed_document_no;
   const status=duplicate?'duplicate':'pending';
   if(b.op==='save-check'){
    await db.prepare("INSERT INTO mihan_supplier_invoice_links(imed_document_no,supplier_code,supplier_name,issuer_name,issuer_mapping_reason,original_invoice_no,status,previous_imed_no,reviewer_id) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(imed_document_no) DO UPDATE SET supplier_code=excluded.supplier_code,supplier_name=excluded.supplier_name,issuer_name=excluded.issuer_name,issuer_mapping_reason=excluded.issuer_mapping_reason,original_invoice_no=excluded.original_invoice_no,status=excluded.status,previous_imed_no=excluded.previous_imed_no,reviewer_id=excluded.reviewer_id,updated_at=CURRENT_TIMESTAMP WHERE mihan_supplier_invoice_links.status<>'matched'").bind(s.imed_document_no,s.supplier_code,s.supplier_name,s.issuer_name,s.issuer_mapping_reason,s.original_invoice_no,status,duplicate?prior.imed_document_no:null,user.id).run();
   }
   return reviewJson({status,previous_imed_no:duplicate?prior.imed_document_no:null,receipt_keys:prior?JSON.parse(prior.receipt_keys):[]});
  }
  if(b.op==='list-receipts'){
   const q=reviewNorm(b.query||'');if(q.length>160)return reviewJson({error:'عبارت نامعتبر'},400);
   const term='%'+q.replace(/[%_\\]/g,c=>'\\'+c)+'%',offset=Math.max(0,Math.min(100000,Number.isSafeInteger(b.offset)?b.offset:0));
   const result=await db.prepare("SELECT r.receipt_key,min(r.document_no) AS document_no,min(r.document_date) AS document_date,min(r.counterparty) AS counterparty,count(*) AS lines,sum(json_extract(r.payload,'$.quantity')) AS qty,d.document_no AS previous_imed_no FROM mihan_receipt_review_source r LEFT JOIN mihan_document_review_claims c ON c.claim_key='inbound:receipt:'||r.receipt_key LEFT JOIN mihan_document_reviews d ON d.document_key=c.document_key WHERE (?='' OR r.document_no=? OR r.receipt_key=? OR r.counterparty LIKE ? ESCAPE '\\' OR r.item_name LIKE ? ESCAPE '\\') GROUP BY r.receipt_key,d.document_no ORDER BY document_date DESC,r.receipt_key LIMIT 51 OFFSET ?").bind(q,q,q.replace(/_(\d+)$/,':$1'),term,term,offset).all();
   return reviewJson({rows:result.results.slice(0,50),more:result.results.length>50});
  }
  if(b.op==='search'){
   const q=reviewNorm(b.query);if((q.length<2&&!/^\d$/.test(q))||q.length>160)return reviewJson({error:'عبارت جست‌وجو معتبر نیست'},400);
   const term='%'+q.replace(/[%_\\]/g,'\\$&')+'%';
   const result=await db.prepare("SELECT r.receipt_key,min(r.document_no) AS document_no,min(r.document_date) AS document_date,min(r.counterparty) AS counterparty,d.document_no AS previous_imed_no FROM mihan_receipt_review_source r LEFT JOIN mihan_document_review_claims c ON c.claim_key='inbound:receipt:'||r.receipt_key LEFT JOIN mihan_document_reviews d ON d.document_key=c.document_key WHERE r.document_no=? OR r.receipt_key=? OR r.product_code=? OR r.item_name LIKE ? ESCAPE '\\' OR r.counterparty LIKE ? ESCAPE '\\' GROUP BY r.receipt_key,d.document_no ORDER BY document_date DESC LIMIT 101").bind(q,q.replace(/_(\d+)$/,':$1'),q,term,term).all();
   return reviewJson({rows:result.results.slice(0,100),truncated:result.results.length>100});
  }
  if(b.op==='inbound-document'){
   const no=reviewNumber(b.document_no);if(!no)return reviewJson({error:'شماره سند معتبر نیست'},400);
   const t=(await db.prepare("SELECT name FROM sqlite_master WHERE name IN ('mihan_inbound_lines','mihan_inbound_default_20261210')").all()).results.some(x=>x.name==='mihan_inbound_lines')?'mihan_inbound_lines':'mihan_inbound_default_20261210';
   const rows=(await db.prepare("SELECT payload FROM "+t+" WHERE CAST(json_extract(payload,'$.document_no') AS TEXT)=? LIMIT 101").bind(no).all()).results.map(x=>JSON.parse(x.payload));
   if(rows.length>100)return reviewJson({error:'سند بیش از سقف بررسی است'},409);
   return reviewJson({rows,existing:await db.prepare("SELECT document_no FROM mihan_document_reviews WHERE document_key=?").bind('inbound:'+no).first()});
  }
  if(!['receipt','confirm'].includes(b.op)||!Array.isArray(b.keys)||!b.keys.length||b.keys.length>10||new Set(b.keys).size!==b.keys.length||b.keys.some(k=>typeof k!=='string'||!/^\d{2,4}(?:_\d+)?:\d{1,20}$/.test(k)))return reviewJson({error:'رسید معتبر انتخاب کنید'},400);
  const ks=JSON.stringify(b.keys),duplicates=(await db.prepare("SELECT c.claim_key,d.document_no FROM mihan_document_review_claims c JOIN mihan_document_reviews d ON d.document_key=c.document_key WHERE c.claim_key IN (SELECT 'inbound:receipt:'||value FROM json_each(?))").bind(ks).all()).results;
  const rows=(await db.prepare("SELECT payload FROM mihan_receipt_review_source WHERE receipt_key IN (SELECT value FROM json_each(?)) ORDER BY receipt_key,row_id LIMIT 101").bind(ks).all()).results.map(x=>JSON.parse(x.payload));
  if(rows.length>100||new Set(rows.map(r=>r.receipt_key)).size!==b.keys.length)return reviewJson({error:'اصل رسید کامل در مرجع یافت نشد یا بیش از سقف بررسی است'},409);
  if(b.op==='receipt')return reviewJson({rows,duplicates});
  if(duplicates.length)return reviewJson({error:'رسید قبلاً با سند آیمد '+duplicates.map(x=>x.document_no).join('، ')+' تطبیق داده شده؛ دوباره تأیید نکنید.',duplicates},409);
  const s=await supplierIdentity(db,b);
  if(b.header_checked!==true)throw Error('شماره فاکتور اصلی روی سربرگ را تأیید کنید.');
  const prior=await supplierPrior(db,s);if(prior)return reviewJson({error:'فاکتور اصلی همین تأمین‌کننده قبلاً با سند آیمد '+prior.imed_document_no+' ثبت شده؛ دوباره تأیید نکنید.'},409);
  for(const r of rows){const match=await db.prepare("SELECT supplier_code FROM mihan_receipt_suppliers WHERE name_key=?").bind(reviewNorm(r.counterparty)).first();if(!match||match.supplier_code!==s.supplier_code)throw Error('طرف حساب رسید انبار با تأمین‌کننده انتخاب‌شده یکی نیست.');}
  const doc=validateReceiptReview(b,rows),docKey='inbound:'+doc.no;
  if(doc.evidence.some(x=>reviewNorm(x.imed.party)!==s.issuer_name))throw Error('صادرکننده همه ردیف‌ها باید با صادرکننده سند آیمد برابر باشد.');
  if(await db.prepare("SELECT document_no FROM mihan_document_reviews WHERE document_key=?").bind(docKey).first())return reviewJson({error:'این شماره سند آیمد قبلاً بررسی شده است.'},409);
  // A receipt is reserved as a whole; no effect on sales or virtual inventory.
  const statements=[db.prepare("INSERT INTO mihan_document_reviews(document_key,direction,document_no,status,evidence,reviewer_id) VALUES(?,'inbound',?,'confirmed',?,?)").bind(docKey,doc.no,JSON.stringify(doc.evidence),user.id),...doc.keys.map(k=>db.prepare("INSERT INTO mihan_document_review_claims(claim_key,document_key,invoice_key,source_row_id) VALUES(?,?,NULL,?)").bind(receiptClaim(k),docKey,k))];
  statements.push(db.prepare("INSERT INTO mihan_supplier_invoice_links(imed_document_no,supplier_code,supplier_name,issuer_name,issuer_mapping_reason,original_invoice_no,receipt_keys,status,previous_imed_no,reviewer_id) VALUES(?,?,?,?,?,?,?,'matched',NULL,?) ON CONFLICT(imed_document_no) DO UPDATE SET supplier_code=excluded.supplier_code,supplier_name=excluded.supplier_name,issuer_name=excluded.issuer_name,issuer_mapping_reason=excluded.issuer_mapping_reason,original_invoice_no=excluded.original_invoice_no,receipt_keys=excluded.receipt_keys,status='matched',previous_imed_no=NULL,reviewer_id=excluded.reviewer_id,updated_at=CURRENT_TIMESTAMP ").bind(s.imed_document_no,s.supplier_code,s.supplier_name,s.issuer_name,s.issuer_mapping_reason,s.original_invoice_no,JSON.stringify(doc.keys),user.id));
  const recorded=await db.prepare("SELECT status FROM mihan_supplier_invoice_links WHERE imed_document_no=?").bind(s.imed_document_no).first();if(recorded?.status==='duplicate'||recorded?.status==='matched')return reviewJson({error:'وضعیت این سند قبلاً ثبت شده؛ تأیید مجدد مجاز نیست.'},409);
  try{await db.batch(statements)}catch{return reviewJson({error:'ثبت انجام نشد؛ احتمال تأیید هم‌زمان یا تکراری. دوباره وضعیت رسید را بررسی کنید.'},409)}
  return reviewJson({ok:true,status:'internal_matched',document_no:doc.no,receipts:doc.keys});
 }catch(e){return reviewJson({error:e.message||'بررسی ناموفق'},400)}
}
if(typeof module!=='undefined')module.exports={reviewNorm,reviewDate,reviewNumber,validateReceiptReview,receiptClaim};
