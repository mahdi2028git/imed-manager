// Private document reconciliation. actor() is supplied by the existing authenticated Worker.
// Read actual private source rows; no fabricated receipt quantities or inferred prices.
const reviewNorm=v=>String(v??'').trim().replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,' ');
const reviewDate=v=>{const m=reviewNorm(v).match(/^(13\d\d|14\d\d)[/-](\d{1,2})[/-](\d{1,2})$/);if(!m)return '';const y=+m[1],mo=+m[2],d=+m[3];return mo>=1&&mo<=12&&d>=1&&d<=(mo<=6?31:mo<=11?30:([1,5,9,13,17,22,26,30].includes(y%33)?30:29))?m[1]+'/'+m[2].padStart(2,'0')+'/'+m[3].padStart(2,'0'):''};
const reviewNumber=v=>{const s=reviewNorm(v);return /^\d{1,30}$/.test(s)&&!/^0+$/.test(s)?s.replace(/^0+(?=\d)/,''):''};
const reviewPositive=v=>Number.isSafeInteger(v)&&v>0;
const reviewInvoice=(n,d)=>{const date=reviewDate(d),m=reviewNorm(n).match(/^(?:(\d{4})_)?(\d+)$/);if(!date||!m||m[1]&&m[1]!==date.slice(0,4)||!reviewNumber(m[2]))return '';return date.slice(0,4)+'_'+reviewNumber(m[2]);};
const reviewJson=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
function reviewDocument(b){
 const direction=b?.direction,no=reviewNumber(b?.document_no),lines=b?.lines;
 if(!['inbound','outbound'].includes(direction)||!no||!Array.isArray(lines)||!lines.length||lines.length>100)throw Error('شماره سند، نوع و تمام ردیف‌ها لازم است.');
 if(!['تایید سند توزیع توسط دریافت کننده','تأیید سند توزیع توسط دریافت کننده'].includes(reviewNorm(b.official_status)))throw Error('فقط سند نهایی دارای تأیید دریافت‌کننده قابل تأیید است.');
 const ids=new Set();
 const normalized=lines.map(r=>{
  const id=reviewNorm(r.id),irc=reviewNorm(r.irc),name=reviewNorm(r.name),date=reviewDate(r.date),party=reviewNorm(r.party);
  if(!id||id.length>80||ids.has(id)||!/^\d{8,20}$/.test(irc)||!name||name.length>200||!party||party.length>200||!date||!reviewPositive(r.qty)||!reviewPositive(r.price))throw Error('ردیف، IRC، نام، طرف حساب، تاریخ، تعداد و فی معتبر لازم است.');
  ids.add(id);return {id,irc,name,date,party,qty:r.qty,price:r.price};
 });
 return {key:direction+':'+no,direction,no,lines:normalized};
}
function reviewCompare(doc,src){
 const issues=[];
 if(reviewNorm(doc.name)!==reviewNorm(src.item_name))issues.push('عنوان کالا متفاوت؛ هویت کالا باید احراز شود');
 if(reviewNorm(doc.party)!==reviewNorm(src.counterparty))issues.push('طرف حساب متفاوت');
 if(reviewDate(doc.date)!==reviewDate(src.date))issues.push('اختلاف تاریخ');
 if(doc.qty!==Number(src.quantity))issues.push('اختلاف تعداد');
 if(doc.price!==Number(src.unit_price_rial))issues.push('اختلاف فی ریالی');
 if(reviewNorm(doc.irc)!==reviewNorm(src.irc))issues.push('IRC متفاوت یا نامشخص');
 return issues;
}
async function reviewSource(env,body){
 if(!env.MIHAN_GRAPH_SOURCE)throw Error('منبع کامل اسناد سپیدار متصل نیست؛ تأیید انجام نشد.');
 const r=await env.MIHAN_GRAPH_SOURCE.fetch('https://internal/reconcile',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 if(!r.ok)throw Error('خواندن اصل اسناد سپیدار ممکن نیست.');
 const data=await r.json();if(!Array.isArray(data.rows))throw Error('پاسخ منبع نامعتبر است.');return data.rows;
}
async function mihanDocumentReviewRoute(request,env){
 const u=new URL(request.url);if(u.pathname!=='/api/mihan-document-review')return null;
 const user=await actor(request,env);if(!user||user.role!=='admin')return reviewJson({error:'ورود مدیر لازم است'},user?403:401);
 const db=env.DB;
 try{
  if(request.method==='GET'){
   const claims=(await db.prepare("SELECT DISTINCT invoice_key FROM mihan_document_review_claims WHERE invoice_key IS NOT NULL").all()).results;
   const docs=(await db.prepare("SELECT document_key,direction,document_no,status,created_at FROM mihan_document_reviews ORDER BY created_at DESC LIMIT 300").all()).results;
   return reviewJson({ok:true,blocked_invoice_keys:claims.map(x=>x.invoice_key),documents:docs});
  }
  if(request.method!=='POST')return reviewJson({error:'روش نامعتبر'},405);
  if(request.headers.get('origin')!==u.origin||!request.headers.get('content-type')?.startsWith('application/json'))return reviewJson({error:'درخواست نامعتبر'},403);
  const raw=await request.text();if(raw.length>150000)return reviewJson({error:'درخواست بیش از حد بزرگ است'},413);
  const b=JSON.parse(raw);
  if(b.op==='search'){
   const q=reviewNorm(b.query),direction=b.direction;
   if(q.length<2||q.length>160||!['inbound','outbound'].includes(direction))return reviewJson({error:'عبارت جستجو معتبر نیست'},400);
   const rows=await reviewSource(env,{op:'search',query:q,direction});
   return reviewJson({rows});
  }
  if(b.op!=='confirm')return reviewJson({error:'عملیات نامعتبر'},400);
  const doc=reviewDocument(b);
  if(b.checked!==true||!Array.isArray(b.links)||b.links.length!==doc.lines.length)throw Error('همه ردیف‌ها باید با اصل سند بررسی شوند.');
  const ids=b.links.map(x=>reviewNorm(x.source_id)),linkIds=b.links.map(x=>reviewNorm(x.line_id));
  if(new Set(ids).size!==ids.length||new Set(linkIds).size!==doc.lines.length||ids.some(x=>!x||x.length>180)||doc.lines.some(x=>!linkIds.includes(x.id)))throw Error('ردیف تکراری یا پیوند ناقص است.');
  const rows=await reviewSource(env,{op:'resolve',ids,direction:doc.direction});
  const byId=new Map(rows.map(r=>[String(r._id),r]));
  const evidence=[],claims=[];
  for(const line of doc.lines){
   const link=b.links.find(l=>reviewNorm(l.line_id)===line.id),src=byId.get(reviewNorm(link.source_id));
   if(!src)throw Error('ردیف اصلی سپیدار یافت نشد.');
   const issues=reviewCompare(line,src);
   // Exact one-to-one only in V1; ambiguous or split quantities cannot be confirmed.
   if(issues.length)throw Error(issues.join('؛ '));
   const invoice=doc.direction==='outbound'?reviewInvoice(src.invoice_no,src.invoice_date):null;
   if(doc.direction==='outbound'&&!invoice)throw Error('ارتباط سند خروج انبار با فاکتور فروش احراز نشده است.');
   const sourceId=String(src._id);
   // stable reference supplied by the private source, independent of mutable row index
   const stable=reviewNorm(src.stable_key);
   if(!stable||stable.length>500)throw Error('شناسه پایدار ردیف سپیدار نامشخص است.');
   evidence.push({imed:line,sepidar:src,invoice_key:invoice});
   claims.push({key:doc.direction+':'+stable,invoice,sourceId});
  }
  // Atomic batch; document key and claim key uniqueness prevent duplicate review and reuse.
  // Never update inventory or send anything to the external IMED portal.
  const statements=[db.prepare("INSERT INTO mihan_document_reviews(document_key,direction,document_no,status,evidence,reviewer_id) VALUES(?,?,?,'confirmed',?,?)").bind(doc.key,doc.direction,doc.no,JSON.stringify(evidence),user.id),...claims.map(c=>db.prepare("INSERT INTO mihan_document_review_claims(claim_key,document_key,invoice_key,source_row_id) VALUES(?,?,?,?)").bind(c.key,doc.key,c.invoice,c.sourceId))];
  try{await db.batch(statements)}catch{return reviewJson({error:'ثبت تأیید انجام نشد؛ احتمال سند یا ردیف تکراری. وضعیت قبلی محفوظ است.'},409)}
  return reviewJson({ok:true,document_key:doc.key,status:'confirmed',blocked_invoice_keys:[...new Set(claims.map(x=>x.invoice).filter(Boolean))]});
 }catch(e){return reviewJson({error:e.message||'بررسی ناموفق'},400)}
}
if(typeof module!=='undefined')module.exports={reviewNorm,reviewDate,reviewInvoice,reviewDocument,reviewCompare};
