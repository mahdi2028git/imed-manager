const DAILY_KINDS=new Set(['daily_sepidar','daily_stock_1','daily_stock_2','daily_stock_3','daily_inbound','daily_xml_results']);
const DAILY_CHUNK=262144,DAILY_LIMIT=8*1024*1024;
const dailyJson=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
const dailyHash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
const dailyMeta=f=>f&&DAILY_KINDS.has(f.kind)&&typeof f.version==='string'&&/^[a-f0-9]{64}$/.test(f.version)&&typeof f.filename==='string'&&f.filename.length<=200&&!/[\x00-\x1f\\/]/.test(f.filename)&&/\.(xls|xlsx|xlsm|csv)$/i.test(f.filename);
function mihanDailyState(files,active,now=new Date()){
 const required=['daily_sepidar','daily_stock_1','daily_stock_2','daily_stock_3','daily_inbound','daily_xml_results'];
 const byKind=new Map((files||[]).map(f=>[f.kind,f]));
 const versions=active?.source_versions||{};
 // A previously applied, content-addressed source remains valid until replaced.
 // Stock and result freshness are still enforced by the active run below.
 const reusable=required.filter(k=>!byKind.has(k)&&!!active?.run_id&&typeof versions[k]==='string'&&/^[a-f0-9]{64}$/.test(versions[k]));
 const missing=required.filter(k=>!byKind.has(k)&&!reusable.includes(k));
 const changed=required.filter(k=>byKind.has(k)&&versions[k]!==byKind.get(k).version);
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));
 const today=parts.year+'/'+parts.month.padStart(2,'0')+'/'+parts.day.padStart(2,'0');
 const snapshot=String(active?.snapshot||'').replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/-/g,'/').replace(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/,(m,y,mo,d)=>y+'/'+mo.padStart(2,'0')+'/'+d.padStart(2,'0'));
 const applied=!!active?.run_id&&!missing.length&&!changed.length;
 const previousResultsChecked=active?.previous_results_checked===true;
 const current=applied&&snapshot===today;
 const ready=current&&previousResultsChecked;
 const reasons=[];
 if(missing.length)reasons.push('فایل‌های لازم کامل نیستند');
 if(changed.length)reasons.push('فایل‌های جدید هنوز در گزارش فعال اعمال نشده‌اند');
 if(!applied&&!changed.length&&!missing.length)reasons.push('شناسه گزارش فعال مشخص نیست');
 if(snapshot!==today)reasons.push('تاریخ مبنای گزارش با امروز یکسان نیست');
 if(!previousResultsChecked)reasons.push('نتیجه XMLهای قبلی هنوز در گزارش کنترل نشده است');
 return {applied,ready_for_daily_xml:ready,missing,changed,reused_sources:reusable,today,snapshot,run_id:active?.run_id||null,previous_results_checked:previousResultsChecked,message:ready?'گزارش با فایل‌های مبنا همگام است؛ تأیید زنده آیمد جداگانه لازم است.':'خروجی روزانه آماده نیست: '+reasons.join('؛ ')+'. فقط خروجی بررسی مجاز است.'};
}

async function mihanDailyRoute(request,env){
 const user=await actor(request,env);if(!user||user.role!=='admin')return dailyJson({error:'ورود مدیر لازم است'},user?403:401);
 const db=env.DB;
 try{
  if(request.method==='GET'){
   const files=(await db.prepare("SELECT kind,version,filename,chunks,updated_at FROM source_file_current WHERE owner_id=? AND kind LIKE 'daily_%' ORDER BY kind").bind(user.id).all()).results.filter(x=>DAILY_KINDS.has(x.kind));
   const release=await db.prepare("SELECT payload FROM mihan_release WHERE id='active'").first();let active={};try{active=JSON.parse(release?.payload||'{}')}catch{};return dailyJson({files,...mihanDailyState(files,active)});
  }
  if(request.method!=='POST')return dailyJson({error:'روش نامعتبر'},405);
  if(request.headers.get('origin')!==new URL(request.url).origin)return dailyJson({error:'مبدأ نامعتبر'},403);
  if(!request.headers.get('content-type')?.startsWith('application/json'))return dailyJson({error:'قالب نامعتبر'},415);
  if(Number(request.headers.get('content-length')||0)>360000)return dailyJson({error:'بسته بزرگ است'},413);
  const raw=await request.text();if(raw.length>360000)return dailyJson({error:'بسته بزرگ است'},413);
  let b;try{b=JSON.parse(raw)}catch{return dailyJson({error:'اطلاعات نامعتبر'},400)}
  if(b.op==='chunk'){
   if(!dailyMeta(b)||!Number.isInteger(b.index)||b.index<0||b.index>=32||typeof b.data!=='string'||!b.data.length||b.data.length>349528||b.data.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(b.data))return dailyJson({error:'قطعه فایل نامعتبر'},400);
   const part=atob(b.data);if(!part.length||part.length>DAILY_CHUNK)return dailyJson({error:'اندازه قطعه نامعتبر'},400);
   await db.prepare("INSERT INTO source_file_chunks(owner_id,kind,version,chunk_index,payload,filename) VALUES(?,?,?,?,?,?) ON CONFLICT(owner_id,kind,version,chunk_index) DO NOTHING").bind(user.id,b.kind,b.version,b.index,b.data,b.filename).run();
   return dailyJson({ok:true});
  }
  if(b.op!=='commit'||!Array.isArray(b.files)||!b.files.length||b.files.length>6)return dailyJson({error:'فهرست نامعتبر'},400);
  const kinds=new Set(b.files.map(f=>f?.kind));
  if(kinds.size!==b.files.length||b.files.some(f=>!dailyMeta(f)||!Number.isInteger(f.size)||f.size<=0||f.size>DAILY_LIMIT||f.chunks!==Math.ceil(f.size/DAILY_CHUNK)))return dailyJson({error:'مشخصات نامعتبر'},400);
  const stocks=[...kinds].filter(k=>k?.startsWith('daily_stock_'));if(stocks.length&&stocks.length!==3)return dailyJson({error:'هر سه گزارش انبار باید با هم بارگذاری شوند'},400);
  for(const f of b.files){
   const data=new Uint8Array(f.size);let offset=0,next=0;
   for(let start=0;start<f.chunks;start+=8){
    const rows=(await db.prepare('SELECT chunk_index,payload FROM source_file_chunks WHERE owner_id=? AND kind=? AND version=? AND chunk_index>=? AND chunk_index<? ORDER BY chunk_index').bind(user.id,f.kind,f.version,start,Math.min(start+8,f.chunks)).all()).results;
    for(const row of rows){
     if(row.chunk_index!==next++)return dailyJson({error:'قطعه فایل دریافت نشده است'},409);
     const bytes=atob(row.payload);if(bytes.length!==Math.min(DAILY_CHUNK,f.size-offset))return dailyJson({error:'اندازه فایل ناقص است'},409);
     for(let i=0;i<bytes.length;i++)data[offset+i]=bytes.charCodeAt(i);offset+=bytes.length;
    }
   }
   if(next!==f.chunks||offset!==f.size||await dailyHash(data)!==f.version)return dailyJson({error:'اعتبار فایل ناموفق است'},409);
  }
  const stamp=new Date().toISOString();
  await db.batch(b.files.map(f=>db.prepare("INSERT INTO source_file_current(owner_id,kind,version,filename,chunks,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(owner_id,kind) DO UPDATE SET version=excluded.version,filename=excluded.filename,chunks=excluded.chunks,updated_at=excluded.updated_at").bind(user.id,f.kind,f.version,f.filename,f.chunks,stamp)));
  return dailyJson({ok:true,stored:b.files.length,applied:false,updated_at:stamp});
 }catch(e){console.error('MIHAN_DAILY_STAGE',e?.message||String(e));return dailyJson({error:'ذخیره ناموفق بود؛ نسخه قبلی محفوظ است'},503)}
}


