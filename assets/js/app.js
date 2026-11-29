(()=>{
const STORE='imedManager_v01';
const CLOUD_API='https://imed-manager-api.mahdigithub28.workers.dev';
const CLOUD_KEY_STORAGE='imedManagerCloudApiKey';
let cloudEnabled=false;
const IDB_NAME='imedManagerSqliteStorage';
const IDB_STORE='databaseFiles';
let SQL=null, sqliteDB=null, saveQueue=Promise.resolve();
const state={imed:[],sepidar:[],allocations:{},matchProposals:null,receiverMappings:{},virtualInventory:[],virtualInventoryMeta:{},confirmedStockEvents:[],currentDoc:'',importRows:[],importHeaders:[],importName:'',importMode:'imed',importRaw:[],importSources:{},preview:[]};
const $=id=>document.getElementById(id);
const faNum=n=>Number(n||0).toLocaleString('fa-IR');
const latin=s=>String(s??'').replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const num=v=>{let s=latin(v).replace(/[٬,\s]/g,'').replace(/[٫]/g,'.');let n=Number(s);return Number.isFinite(n)?n:0};
const norm=s=>latin(String(s??'').toLowerCase()).replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\u200c\s\-_/،,().]/g,'').trim();
// Explicitly user-approved receiver alias, rechecked against all receiver-coding rows.
// 56918426 = active Tehran medical center "بیمارستان عرفان نیایش".
// 99065020 belongs to the different short-name "عرفان" and MUST NOT be inferred
// from a Sepidar customer named "بیمارستان عرفان".
const APPROVED_RECEIVER_CODING_ALIASES=new Map([
 [norm('بیمارستان عرفان'),'56918426'],
 [norm('بیمارستان عرفان نیایش'),'56918426']
]);
function approvedReceiverCodeForCustomer(customer){
 return state.receiverMappings?.[window.IMEDReceiverMatcher?.norm(customer)||norm(customer)]?.code||APPROVED_RECEIVER_CODING_ALIASES.get(norm(customer))||'';
}
const id=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
window.addEventListener('error',e=>{
 console.error('IMED Manager runtime error:',e.error||e.message);
 const t=document.getElementById('toast');
 if(t){t.textContent='خطای اجرای برنامه: '+(e.message||'خطای JavaScript');t.classList.add('show')}
});
window.addEventListener('unhandledrejection',e=>{
 console.error('IMED Manager async error:',e.reason);
 const t=document.getElementById('toast');
 if(t){t.textContent='خطای عملیات: '+(e.reason?.message||String(e.reason||'خطای نامشخص'));t.classList.add('show')}
});

const money=n=>faNum(n);
// IMED and Sepidar prices have separate sources; an absent price is not a zero-value sale.
const hasRialAmount=v=>v!==null&&v!==undefined&&String(v).trim()!==''&&num(v)>0;
const computedLineTotal=(quantity,unitPrice)=>hasRialAmount(unitPrice)?num(quantity)*num(unitPrice):null;
const imedLineTotal=d=>hasRialAmount(d?.imedTotalAmount)?num(d.imedTotalAmount):computedLineTotal(d?.quantity,d?.imedUnitPrice);
const sepidarLineTotal=s=>hasRialAmount(s?.totalAmount)?num(s.totalAmount):computedLineTotal(s?.quantity,s?.unitPrice);
const moneyOrDash=v=>v===null||v===undefined?'—':money(v);
const financialValue=v=>hasRialAmount(v)?money(v):'—';
const priceMismatch=(quantity,unitPrice,sourceTotal)=>hasRialAmount(unitPrice)&&hasRialAmount(sourceTotal)&&Math.abs(num(quantity)*num(unitPrice)-num(sourceTotal))>0.5;
function toast(s){$('toast').textContent=s;$('toast').classList.add('show');setTimeout(()=>$('toast').classList.remove('show'),3000)}
const externalScriptLoads=new Map();
function loadExternalScript(src,globalName){if(globalName&&window[globalName])return Promise.resolve();const sources=Array.isArray(src)?src:[src];const cacheKey=sources.join('|');if(externalScriptLoads.has(cacheKey))return externalScriptLoads.get(cacheKey);const task=(async()=>{let lastError;for(const url of sources){try{await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=url;script.async=true;script.onload=resolve;script.onerror=()=>{script.remove();reject(new Error('بارگذاری ناموفق: '+url))};document.head.appendChild(script)});if(!globalName||window[globalName])return;throw new Error('کتابخانه بارگذاری شد اما متغیر '+globalName+' ساخته نشد')}catch(err){lastError=err}}throw new Error('هیچ‌یک از منابع کتابخانه در دسترس نیستند. '+(lastError?.message||''))})();externalScriptLoads.set(cacheKey,task);task.catch(()=>externalScriptLoads.delete(cacheKey));return task}
const SQL_JS_URL=['https://cdn.jsdelivr.net/npm/sql.js@1.10.3/dist/sql-wasm.js','https://unpkg.com/sql.js@1.10.3/dist/sql-wasm.js'];
const XLSX_JS_URL=['https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js','https://unpkg.com/xlsx@0.18.5/dist/xlsx.full.min.js','https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'];
function openIDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open(IDB_NAME,1);req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(IDB_STORE))db.createObjectStore(IDB_STORE)};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||new Error('IndexedDB open failed'))})}
async function idbGet(key){const db=await openIDB();return new Promise((resolve,reject)=>{const tx=db.transaction(IDB_STORE,'readonly'),req=tx.objectStore(IDB_STORE).get(key);req.onsuccess=()=>resolve(req.result??null);req.onerror=()=>reject(req.error);tx.oncomplete=()=>db.close()})}
async function idbPut(key,value){const db=await openIDB();return new Promise((resolve,reject)=>{const tx=db.transaction(IDB_STORE,'readwrite');tx.objectStore(IDB_STORE).put(value,key);tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>{const e=tx.error;db.close();reject(e)};tx.onabort=()=>{const e=tx.error;db.close();reject(e)}})}
function createSchema(db){db.exec(`
CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS imed_distributions (
 id TEXT PRIMARY KEY, distribution_no TEXT, distribution_date TEXT, receiver TEXT,
 product TEXT, irc TEXT, quantity REAL, supplier TEXT, distribution_type TEXT, raw_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_imed_distribution_no ON imed_distributions(distribution_no);
CREATE INDEX IF NOT EXISTS idx_imed_irc ON imed_distributions(irc);
CREATE TABLE IF NOT EXISTS sepidar_rows (
 id TEXT PRIMARY KEY, invoice_no TEXT, invoice_date TEXT, customer TEXT,
 product TEXT, irc TEXT, quantity REAL, unit_price REAL, raw_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sepidar_invoice_no ON sepidar_rows(invoice_no);
CREATE INDEX IF NOT EXISTS idx_sepidar_irc ON sepidar_rows(irc);
CREATE TABLE IF NOT EXISTS allocations (
 id TEXT PRIMARY KEY, distribution_id TEXT NOT NULL, source_id TEXT, invoice_no TEXT,
 invoice_date TEXT, allocated_qty REAL, unit_price REAL, raw_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alloc_distribution ON allocations(distribution_id);
CREATE TABLE IF NOT EXISTS virtual_inventory (id TEXT PRIMARY KEY, inventory_id TEXT, irc TEXT, product TEXT, initial_qty REAL, remaining_qty REAL, entry_date TEXT, raw_json TEXT NOT NULL, main_group TEXT, sub_group TEXT, persian_name TEXT, persian_distinction TEXT, legal_company TEXT, manufacturer_country TEXT, main_supplier TEXT, model TEXT, distributed_qty REAL, supplier_type TEXT, distribution_issuer TEXT, declaration TEXT, order_registration TEXT, batch_no TEXT, strategic_reserves TEXT, production_date TEXT, expiry_date TEXT);
`);
const invCols=['main_group TEXT','sub_group TEXT','persian_name TEXT','persian_distinction TEXT','legal_company TEXT','manufacturer_country TEXT','main_supplier TEXT','model TEXT','distributed_qty REAL','supplier_type TEXT','distribution_issuer TEXT','declaration TEXT','order_registration TEXT','batch_no TEXT','strategic_reserves TEXT','production_date TEXT','expiry_date TEXT'];
const existingInvCols=new Set((db.exec('PRAGMA table_info(virtual_inventory)')[0]?.values||[]).map(r=>r[1]));
for(const col of invCols){const name=col.split(' ')[0];if(!existingInvCols.has(name))db.exec('ALTER TABLE virtual_inventory ADD COLUMN '+col)}
db.exec(`CREATE INDEX IF NOT EXISTS idx_virtual_inventory_irc ON virtual_inventory(irc);
CREATE INDEX IF NOT EXISTS idx_virtual_inventory_id ON virtual_inventory(inventory_id);
CREATE TABLE IF NOT EXISTS confirmed_stock_events (id TEXT PRIMARY KEY, receipt_no TEXT NOT NULL, invoice_no TEXT NOT NULL, invoice_date TEXT NOT NULL, inventory_id TEXT NOT NULL, irc TEXT NOT NULL, quantity REAL NOT NULL, recorded_at TEXT NOT NULL, reflected_at TEXT, raw_json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_confirmed_stock_inventory ON confirmed_stock_events(inventory_id,irc);
CREATE TABLE IF NOT EXISTS inventory_sync_log (id TEXT PRIMARY KEY, fetched_at TEXT, source_url TEXT, page_title TEXT, row_count INTEGER, raw_json TEXT NOT NULL);
INSERT OR REPLACE INTO app_meta(key,value) VALUES('schema_version','4');
`)}
function runPrepared(db,sql,values){const st=db.prepare(sql);try{st.run(values)}finally{st.free()}}
function jsonRows(db,table){const r=db.exec(`SELECT raw_json FROM ${table} ORDER BY rowid`);if(!r.length)return[];return r[0].values.map(row=>JSON.parse(row[0]))}
function loadStateFromSQLite(db){createSchema(db);state.imed=jsonRows(db,'imed_distributions');state.sepidar=jsonRows(db,'sepidar_rows');state.virtualInventory=jsonRows(db,'virtual_inventory');state.confirmedStockEvents=jsonRows(db,'confirmed_stock_events');state.allocations={};const r=db.exec('SELECT distribution_id, raw_json FROM allocations ORDER BY rowid');if(r.length){for(const row of r[0].values){const did=row[0];if(!state.allocations[did])state.allocations[did]=[];state.allocations[did].push(JSON.parse(row[1]))}}const m=db.exec("SELECT value FROM app_meta WHERE key='virtual_inventory_meta'");state.virtualInventoryMeta=m.length&&m[0].values.length?JSON.parse(m[0].values[0][0]):{};const im=db.exec("SELECT value FROM app_meta WHERE key='import_sources'");state.importSources=im.length&&im[0].values.length?JSON.parse(im[0].values[0][0]):{};const cd=db.exec("SELECT value FROM app_meta WHERE key='current_doc'");state.currentDoc=cd.length&&cd[0].values.length?String(cd[0].values[0][0]):'';const mp=db.exec("SELECT value FROM app_meta WHERE key='match_proposals'");state.matchProposals=mp.length&&mp[0].values.length?JSON.parse(mp[0].values[0][0]):null;const rc=db.exec("SELECT value FROM app_meta WHERE key='receiver_mappings'");state.receiverMappings=rc.length&&rc[0].values.length?JSON.parse(rc[0].values[0][0]):{} }
function writeStateToSQLite(){if(!sqliteDB)throw new Error('SQLite database not initialized');const db=sqliteDB;db.exec('BEGIN');try{
 db.exec('DELETE FROM allocations; DELETE FROM sepidar_rows; DELETE FROM imed_distributions;');
 for(const d of state.imed){runPrepared(db,'INSERT INTO imed_distributions VALUES (?,?,?,?,?,?,?,?,?,?)',[String(d.id||id()),String(d.distributionNo||''),String(d.distributionDate||''),String(d.receiver||''),String(d.product||''),String(d.irc||''),num(d.quantity),String(d.supplier||''),String(d.distributionType||''),JSON.stringify(d)])}
 for(const s of state.sepidar){runPrepared(db,'INSERT INTO sepidar_rows VALUES (?,?,?,?,?,?,?,?,?)',[String(s.id||id()),String(s.invoiceNo||''),String(s.invoiceDate||''),String(s.customer||''),String(s.product||''),String(s.irc||''),num(s.quantity),num(s.unitPrice),JSON.stringify(s)])}
 for(const [did,list] of Object.entries(state.allocations||{})){for(const a of list||[]){runPrepared(db,'INSERT INTO allocations VALUES (?,?,?,?,?,?,?,?)',[String(a.id||id()),String(did),String(a.sourceId||''),String(a.invoiceNo||''),String(a.invoiceDate||''),num(a.allocatedQty),num(a.unitPrice),JSON.stringify(a)])}}
 db.exec('DELETE FROM virtual_inventory;');
 for(const v of (state.virtualInventory||[])){runPrepared(db,`INSERT INTO virtual_inventory (id,inventory_id,irc,product,initial_qty,remaining_qty,entry_date,raw_json,main_group,sub_group,persian_name,persian_distinction,legal_company,manufacturer_country,main_supplier,model,distributed_qty,supplier_type,distribution_issuer,declaration,order_registration,batch_no,strategic_reserves,production_date,expiry_date) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[String(v.id||id()),String(v.inventoryId||''),String(v.irc||''),String(v.product||v.persianName||''),num(v.initialQty),num(v.remainingQty),String(v.entryDate||''),JSON.stringify(v),String(v.mainGroup||''),String(v.subGroup||''),String(v.persianName||v.product||''),String(v.persianDistinction||''),String(v.legalCompany||''),String(v.manufacturerCountry||''),String(v.mainSupplier||''),String(v.model||''),num(v.distributedQty),String(v.supplierType||''),String(v.distributionIssuer||''),String(v.declaration||''),String(v.orderRegistration||''),String(v.batchNo||''),String(v.strategicReserves||''),String(v.productionDate||''),String(v.expiryDate||'')])}
 db.exec('DELETE FROM confirmed_stock_events;');
 for(const e of state.confirmedStockEvents||[]){runPrepared(db,'INSERT INTO confirmed_stock_events (id,receipt_no,invoice_no,invoice_date,inventory_id,irc,quantity,recorded_at,reflected_at,raw_json) VALUES (?,?,?,?,?,?,?,?,?,?)',[e.id,e.receiptNo,e.invoiceNo,e.invoiceDate,e.inventoryId,e.irc,num(e.quantity),e.recordedAt||'',e.reflectedAt||'',JSON.stringify(e)])}
 runPrepared(db,"INSERT OR REPLACE INTO app_meta(key,value) VALUES('virtual_inventory_meta',?)",[JSON.stringify(state.virtualInventoryMeta||{})]);
 runPrepared(db,"INSERT OR REPLACE INTO app_meta(key,value) VALUES('import_sources',?)",[JSON.stringify(state.importSources||{})]);
 runPrepared(db,"INSERT OR REPLACE INTO app_meta(key,value) VALUES('current_doc',?)",[String(state.currentDoc||'')]);
 runPrepared(db,"INSERT OR REPLACE INTO app_meta(key,value) VALUES('match_proposals',?)",[JSON.stringify(state.matchProposals||null)]);
  runPrepared(db,"INSERT OR REPLACE INTO app_meta(key,value) VALUES('receiver_mappings',?)",[JSON.stringify(state.receiverMappings||{})]);
 db.exec('COMMIT');
 }catch(e){try{db.exec('ROLLBACK')}catch(_){}throw e}}
async function persistSQLiteToBrowser(){if(!sqliteDB)return;const bytes=sqliteDB.export();const copy=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);await idbPut('main',copy)}
function progressMarkup(label,percent,detail=''){const p=Math.max(0,Math.min(100,Number(percent)||0));return '<div style="display:flex;justify-content:space-between;gap:10px;align-items:center"><b>'+esc(label)+'</b><b class="mono">'+Math.round(p)+'٪</b></div><div class="progress" style="height:10px;margin:9px 0 5px"><span style="width:'+p+'%;transition:width .18s ease"></span></div>'+(detail?'<div class="smalltext">'+esc(detail)+'</div>':'')}
function cloudStatus(message){const el=$('cloudSyncStatus');if(el)el.textContent=message}
function cloudProgress(percent,detail){const el=$('cloudSyncStatus');if(el)el.innerHTML=progressMarkup('در حال انتقال اطلاعات به Cloudflare',percent,detail)}
function cloudKey(){return localStorage.getItem(CLOUD_KEY_STORAGE)||''}
async function cloudRequest(path,options={}){const key=cloudKey();if(!key)throw new Error('ابتدا کلید دسترسی Cloudflare را وارد و اتصال را برقرار کنید');const headers={...(options.headers||{}),Authorization:'Bearer '+key};if(options.body)headers['Content-Type']='application/json';const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),90000);try{const response=await fetch(CLOUD_API+path,{...options,headers,signal:controller.signal});let body={};try{body=await response.json()}catch(_){}if(!response.ok){const error=new Error(body.error||('خطای سرور: '+response.status));error.status=response.status;throw error}return body}catch(err){if(err.name==='AbortError')throw new Error('مهلت پاسخ سرور تمام شد؛ اتصال اینترنت را بررسی کنید و دوباره تلاش کنید');throw err}finally{clearTimeout(timer)}}
function cloudSnapshot(){return{version:1,savedAt:new Date().toISOString(),imed:state.imed,sepidar:state.sepidar,allocations:state.allocations,virtualInventory:state.virtualInventory,virtualInventoryMeta:state.virtualInventoryMeta,confirmedStockEvents:state.confirmedStockEvents,currentDoc:state.currentDoc,importSources:state.importSources,matchProposals:state.matchProposals||null,receiverMappings:state.receiverMappings||{}}}
async function cloudPushSnapshot(){
 if(!cloudEnabled)return;
 if(!state.imed.length&&!state.sepidar.length&&!state.virtualInventory.length&&!Object.keys(state.allocations||{}).length)throw new Error('اطلاعات محلی خالی است؛ برای جلوگیری از پاک‌شدن نسخه ابری، ارسال متوقف شد. ابتدا نسخه ابری را بازیابی کن.');
 const payload=new TextEncoder().encode(JSON.stringify(cloudSnapshot()));
 const chunkSize=100000,total=Math.ceil(payload.length/chunkSize);
 const uploadId=(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2));
 cloudProgress(0,'آماده‌سازی '+faNum(payload.length)+' بایت اطلاعات…');
 for(let index=0;index<total;index++){
  const part=payload.subarray(index*chunkSize,Math.min((index+1)*chunkSize,payload.length));
  let binary='';
  for(let i=0;i<part.length;i++)binary+=String.fromCharCode(part[i]);
  const data=btoa(binary);
  let chunkError=null;
  for(let attempt=1;attempt<=4;attempt++){try{await cloudRequest('/api/state/chunk',{method:'POST',body:JSON.stringify({uploadId,index,total,data})});chunkError=null;break}catch(err){chunkError=err;if(attempt<4){cloudProgress(Math.round((index/total)*100),'ارسال بخش '+faNum(index+1)+' ناموفق بود؛ تلاش مجدد '+faNum(attempt)+' از 3…');await new Promise(resolve=>setTimeout(resolve,1200*attempt))}}}
  if(chunkError)throw new Error('ارسال بخش '+(index+1)+' پس از ۴ تلاش ناموفق بود: '+chunkError.message);
  const percent=Math.min(99,Math.round(((index+1)/total)*100));
  cloudProgress(percent,'بخش '+faNum(index+1)+' از '+faNum(total)+' — '+faNum(Math.min(payload.length,(index+1)*chunkSize))+' از '+faNum(payload.length)+' بایت');
 }
 cloudProgress(99,'همه بخش‌ها ارسال شد؛ در حال نهایی‌سازی و ذخیره در پایگاه داده…');
 const result=await cloudRequest('/api/state/commit',{method:'POST',body:JSON.stringify({uploadId,total})});
 cloudStatus('انتقال کامل به Cloudflare D1 — '+faNum(result.parts)+' بخش — '+new Date().toLocaleString('fa-IR'));
 return result;
}
async function cloudApplySnapshot(data,{allowShrink=false}={}){if(!data||typeof data!=='object'||!Array.isArray(data.imed)||!Array.isArray(data.sepidar)||!Array.isArray(data.virtualInventory)||!data.allocations||typeof data.allocations!=='object')throw new Error('ساختار نسخه ابری ناقص است؛ اطلاعات فعلی تغییر نکرد.');const remote={imed:data.imed.length,sepidar:data.sepidar.length,inventory:data.virtualInventory.length};if(!remote.imed&&!remote.sepidar&&!remote.inventory&&!Object.keys(data.allocations).length)throw new Error('نسخه ابری خالی است؛ برای جلوگیری از حذف اطلاعات، بازیابی متوقف شد.');const local={imed:state.imed.length,sepidar:state.sepidar.length,inventory:state.virtualInventory.length};if(!allowShrink&&(remote.imed<local.imed||remote.sepidar<local.sepidar||remote.inventory<local.inventory))throw new Error('نسخه ابری از اطلاعات این دستگاه رکوردهای کمتری دارد؛ برای جلوگیری از حذف داده‌ها، همگام‌سازی خودکار متوقف شد.');const mergedConfirmedEvents=mergeConfirmedReceiptEvents(state.confirmedStockEvents,data.confirmedStockEvents);state.imed=data.imed;state.sepidar=data.sepidar;state.allocations=data.allocations;state.virtualInventory=data.virtualInventory;state.virtualInventoryMeta=data.virtualInventoryMeta||{};state.confirmedStockEvents=mergedConfirmedEvents;state.currentDoc=String(data.currentDoc||'');state.importSources=data.importSources||{};state.matchProposals=data.matchProposals||state.matchProposals||null;state.receiverMappings=data.receiverMappings||state.receiverMappings||{};invalidateSepidarSearchIndex();writeStateToSQLite();await persistSQLiteToBrowser();refresh();if(state.currentDoc)openDoc(state.currentDoc)}
async function cloudLoadOnStartup(){if(!cloudKey())return;cloudEnabled=false;try{await cloudRequest('/api/state');cloudStatus('اتصال Cloudflare برقرار است؛ همگام‌سازی خودکار غیرفعال است و اطلاعات محلی حفظ می‌شوند.')}catch(err){cloudStatus('اتصال Cloudflare برقرار نشد: '+err.message);console.error('Cloud startup connection failed',err)}}

function persistCurrentDoc(){if(!sqliteDB)return Promise.resolve();saveQueue=saveQueue.then(async()=>{runPrepared(sqliteDB,"INSERT OR REPLACE INTO app_meta(key,value) VALUES('current_doc',?)",[String(state.currentDoc||'')]);await persistSQLiteToBrowser();if(cloudEnabled)await cloudPushSnapshot()}).catch(err=>{console.error(err);toast('ذخیره آخرین سند ناموفق بود: '+err.message)});return saveQueue}
function save(){refresh();saveQueue=saveQueue.then(async()=>{writeStateToSQLite();await persistSQLiteToBrowser();if(cloudEnabled)await cloudPushSnapshot()}).catch(err=>{console.error(err);toast('ذخیره محلی/ابری ناموفق بود: '+err.message)});return saveQueue}
async function exportSQLiteFile(){await saveQueue;writeStateToSQLite();await persistSQLiteToBrowser();const bytes=sqliteDB.export();const blob=new Blob([bytes],{type:'application/vnd.sqlite3'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='imed_manager.sqlite';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('فایل SQLite دانلود شد')}
async function initApp(){try{await loadExternalScript(SQL_JS_URL,'initSqlJs');if(!window.initSqlJs)throw new Error('کتابخانه SQLite بارگذاری نشد؛ اتصال اینترنت را بررسی کنید');SQL=await initSqlJs({locateFile:f=>`https://cdn.jsdelivr.net/npm/sql.js@1.10.3/dist/${f}`});const saved=await idbGet('main');if(saved){sqliteDB=new SQL.Database(new Uint8Array(saved));createSchema(sqliteDB);loadStateFromSQLite(sqliteDB)}else{sqliteDB=new SQL.Database();createSchema(sqliteDB);let migrated=false;try{const old=JSON.parse(localStorage.getItem(STORE)||'null');if(old&&Array.isArray(old.imed)&&Array.isArray(old.sepidar)){state.imed=old.imed;state.sepidar=old.sepidar;state.allocations=old.allocations||{};migrated=true}}catch(e){console.warn('Legacy localStorage migration skipped',e)}writeStateToSQLite();await persistSQLiteToBrowser();if(migrated)toast('اطلاعات قبلی به SQLite منتقل شد')}if(state.imed.length&&!state.imed.some(d=>String(d.id)===String(state.currentDoc)))state.currentDoc=state.imed[0].id;await persistCurrentDoc();refresh();if(state.currentDoc)openDoc(state.currentDoc);await cloudLoadOnStartup();const typeIdRepair=applyKnownTypeIds();if(typeIdRepair.changed){await save();toast(faNum(typeIdRepair.changed)+' سند با نگاشت قطعی TypeID اصلاح و ذخیره شد')}if(state.imed.length&&state.sepidar.length){try{await renderAllAutoMatches()}catch(matchRestoreError){console.warn('Saved automatic match results could not be restored on startup',matchRestoreError);cloudStatus('بازیابی/محاسبه پیشنهادهای تطبیق ناموفق بود: '+matchRestoreError.message)}}await refreshAutoMatchButtonState()}catch(e){console.error(e);toast('راه‌اندازی پایگاه داده ناموفق بود: '+e.message)}}
const titleMap={dashboard:'داشبورد',import:'ورود اطلاعات',distributions:'اسناد توزیع',sepidar:'فاکتورهای فروش سپیدار',reconcile:'تطبیق و ردیابی',allmatches:'جدول تطبیق همه اسناد',inventory:'انبار مجازی IMED',xml:'تولید XML',formscript:'اسکریپت ثبت IMED',settings:'تنظیمات'};
function goto(v){const target=$('view-'+v);if(!target){console.warn('Navigation target not found:',v);return false}document.querySelectorAll('.view').forEach(x=>x.classList.remove('active'));target.classList.add('active');document.querySelectorAll('.nav button').forEach(b=>b.classList.toggle('active',b.dataset.view===v));const heading=$('pageTitle');if(heading)heading.textContent=titleMap[v]||'';if(v==='reconcile')refreshDocOptions();if(v==='inventory')renderInventory();if(v==='xml')refreshXmlDocs();if(v==='formscript')refreshScriptDocs();window.scrollTo({top:0,behavior:'instant'});return true}
const navRoot=document.querySelector('.nav');
if(navRoot){
 const navigateFromEvent=e=>{const button=e.target.closest('button[data-view]');if(!button||!navRoot.contains(button))return;e.preventDefault();e.stopPropagation();goto(button.dataset.view)};
 navRoot.addEventListener('click',navigateFromEvent,true);
 navRoot.querySelectorAll('button[data-view]').forEach(button=>{
  button.disabled=false;
  button.removeAttribute('aria-disabled');
  button.style.pointerEvents='auto';
  button.addEventListener('click',e=>{e.preventDefault();goto(button.dataset.view)});
 });
}
window.imedManagerNavigate=goto;
document.querySelectorAll('[data-goto]').forEach(b=>b.addEventListener('click',()=>goto(b.dataset.goto)));
function allocationsFor(docId){return state.allocations[docId]||[]}
function target(doc){return num(doc?.quantity)}
function totalAllocated(docId){return allocationsFor(docId).reduce((s,a)=>s+num(a.allocatedQty),0)}
function docStatus(d){let t=target(d),s=totalAllocated(d.id);if(t>0&&Math.abs(s-t)<.00001&&allocationsFor(d.id).length)return'exact';if(s>t&&t>0)return'over';if(s>0)return'partial';return'none'}
let activePositiveIrcs=new Set();
function dashboardDocStatus(d){if(!activePositiveIrcs.has(norm(d.irc)))return'out-of-scope';const row=allAutoRows.find(x=>String(x.d?.id)===String(d.id));if(!row)return docStatus(d);if(row.status==='کامل')return'exact';if(row.status==='ناقص'||(row.planned||[]).length||num(row.already)>0)return'partial';return'none'}
function statusTag(status){if(status==='out-of-scope')return'<span class="tag neutral">خارج از تطبیق: مانده صفر/ناموجود</span>';if(status==='exact')return'<span class="tag good">تطبیق کامل</span>';if(status==='over')return'<span class="tag bad">بیش از مقدار توزیع</span>';if(status==='partial')return'<span class="tag warn">ناقص</span>';return'<span class="tag neutral">بدون تطبیق</span>'}
function needsManualReviewStatus(status){return status==='none'||status==='over'}
// Only remaining positive stock and matched invoices awaiting clearance count.
// Inventory valuation is independent of Sepidar invoices, matching and allocations.
// IMED explanatory/distribution document prices are the only permissible price source.
// IMED virtual-stock valuation: never consult Sepidar or matching allocations.
// Prefer a price linked to the exact InventoryID; fall back to the same IRC.
// Unknown prices remain unknown rather than being silently estimated.
function calculateImedInventoryValue(){
 const byInventoryId=new Map(),byIrc=new Map();
 const priceOf=(record,quantity)=>{
  const unit=record.imedUnitPrice??record.imedInvoiceUnitPrice??record.invoiceUnitPriceRial??record.unitPriceRial??record['فی ریالی']??record['قیمت واحد ریالی'];
  if(hasRialAmount(unit))return num(unit);
  const total=record.imedTotalAmount??record.imedInvoiceTotalRial??record.invoiceTotalRial;
  return quantity>0&&hasRialAmount(total)?num(total)/quantity:null;
 };
 const collect=(map,key,quantity,unit)=>{
  if(!key||quantity<=0||!hasRialAmount(unit))return;
  const old=map.get(key)||{amount:0,quantity:0};
  old.amount+=quantity*num(unit);old.quantity+=quantity;map.set(key,old);
 };
 for(const d of state.imed||[]){
  const irc=norm(d.irc),inventoryId=String(d.inventoryId||d.InventoryID||'').trim();
  const quantity=num(d.quantity);
  const unit=priceOf(d,quantity);
  collect(byInventoryId,inventoryId,quantity,unit);
  collect(byIrc,irc,quantity,unit);
 }
 let stockTotal=0,stockPriced=0,missingStockPrice=0;
 const active=latestPositiveVirtualInventoryRows(effectiveVirtualInventory());
 for(const v of active){
  const quantity=num(v.remainingQty),inventoryId=String(v.inventoryId||'').trim();
  const direct=priceOf(v,num(v.initialQty)||quantity);
  const linked=byInventoryId.get(inventoryId)||byIrc.get(norm(v.irc));
  const unit=hasRialAmount(direct)?direct:linked?.quantity>0?linked.amount/linked.quantity:null;
  if(!hasRialAmount(unit)){missingStockPrice++;continue;}
  stockTotal+=quantity*unit;stockPriced++;
 }
 return {stockTotal,stockPriced,missingStockPrice,directImed:stockPriced,estimatedSepidar:0};
}
function calculateClearanceFinancials(){
 const active=latestPositiveVirtualInventoryRows(effectiveVirtualInventory());
 const capacity=positiveInventoryByIrc(effectiveVirtualInventory());
 const available=new Map(capacity),usedSources=new Map();
 const imedRates=new Map(),sepRates=new Map();
 const add=(rates,irc,qty,price)=>{
  if(!irc||qty<=0||!hasRialAmount(price))return;
  const previous=rates.get(irc)||{sum:0,qty:0};
  previous.sum+=qty*num(price);previous.qty+=qty;rates.set(irc,previous);
 };
 for(const d of state.imed){
  const irc=norm(d.irc),qty=num(d.quantity);
  if(!capacity.has(irc)||qty<=0)continue;
  const rate=hasRialAmount(d.imedUnitPrice)?num(d.imedUnitPrice):
   hasRialAmount(d.imedTotalAmount)?num(d.imedTotalAmount)/qty:null;
  add(imedRates,irc,qty,rate);
 }
 const bySource=new Map(state.sepidar.map(x=>[String(x.id),x]));
 const docs=state.imed.filter(d=>capacity.has(norm(d.irc))).slice()
  .sort((a,b)=>dateOrderValue(a.distributionDate)-dateOrderValue(b.distributionDate)||String(a.id).localeCompare(String(b.id)));
 let queueTotal=0,queueRows=0,queuePriced=0,queueQty=0,missingReceiver=0,overCapacity=0;
 for(const d of docs){
  const irc=norm(d.irc);
  for(const a of quotaAllocationsFor(d)){
   const requested=Math.max(0,num(a.allocatedQty)),remaining=Math.max(0,num(available.get(irc)));
   if(!requested||!remaining){overCapacity+=requested;continue}
   if(norm(a.irc)&&norm(a.irc)!==irc)continue;
   const source=a.sourceId?bySource.get(String(a.sourceId)):null;
   const free=source?Math.max(0,num(source.quantity)-num(usedSources.get(String(a.sourceId)))):requested;
   const qty=Math.min(requested,remaining,free);
   if(qty<=0){overCapacity+=requested;continue}
   available.set(irc,remaining-qty);
   if(source)usedSources.set(String(a.sourceId),num(usedSources.get(String(a.sourceId)))+qty);
   const price=hasRialAmount(a.unitPrice)?a.unitPrice:source?.unitPrice;
   if(hasRialAmount(price)){queueTotal+=qty*num(price);queuePriced++;add(sepRates,irc,qty,price)}
   if(!(approvedReceiverCodeForCustomer(a.customer||source?.customer||d.receiver)||d.receiverCode))missingReceiver++;
   queueRows++;queueQty+=qty;overCapacity+=requested-qty;
  }
 }
 const stock=calculateImedInventoryValue();
 const {stockTotal,stockPriced,directImed,estimatedSepidar}=stock;
 return {stockValue:stockPriced?stockTotal:null,stockPriced,stockCount:active.length,
  directImed,estimatedSepidar,missingStockPrice:active.length-stockPriced,
  queueValue:queuePriced?queueTotal:null,queueRows,queuePriced,queueQty,
  missingReceiver,overCapacity};
}
function mergeConfirmedReceiptEvents(local,remote){
 const merged=new Map();
 for(const e of [...(local||[]),...(Array.isArray(remote)?remote:[])]){
  if(!e||!e.id)throw new Error('دفتر ثبت ابری شامل رکورد نامعتبر است.');
  const earlier=merged.get(e.id);
  if(earlier){
   if(['receiptNo','invoiceNo','invoiceDate','irc','inventoryId','quantity'].some(k=>String(earlier[k])!==String(e[k])))throw new Error('تعارض شماره سند IMED در نسخه ابری؛ اطلاعات موجود تغییر نکرد.');
   const beforeStatus=window.IMEDConfirmedStock.status(earlier),incomingStatus=window.IMEDConfirmedStock.status(e);
   const beforeTime=earlier.statusUpdatedAt||earlier.recordedAt||'',incomingTime=e.statusUpdatedAt||e.recordedAt||'';
   if(beforeStatus!==incomingStatus&&beforeTime===incomingTime)throw new Error('تعارض وضعیت سند IMED در نسخه پشتیبان؛ برای جلوگیری از خطا همگام‌سازی متوقف شد.');
   const newer=incomingTime>beforeTime?e:earlier;
   merged.set(e.id,{...newer,reflectedAt:earlier.reflectedAt||e.reflectedAt||'',
     reversalReflectedAt:earlier.reversalReflectedAt||e.reversalReflectedAt||''});
  }else merged.set(e.id,e);
 }
 return [...merged.values()];
}
function confirmedStockSummary(){return window.IMEDConfirmedStock.summarize(state.virtualInventory,state.confirmedStockEvents)}
function effectiveVirtualInventory(){
 const info=confirmedStockSummary();
 return (state.virtualInventory||[]).map(v=>({...v,remainingQty:info.projected.has(window.IMEDConfirmedStock.key(v.irc,v.inventoryId))?info.projected.get(window.IMEDConfirmedStock.key(v.irc,v.inventoryId)):num(v.remainingQty)}));
}
function renderConfirmedStock(){
 const info=confirmedStockSummary();
 const set=(name,value)=>{if($(name))$(name).textContent=faNum(value)};
 set('statOfficialStockQty',info.snapshotQty);
 set('statReceiptDecrease',info.appliedDecrease);
 set('statReceiptReturn',info.appliedReturn);
 set('statReceiverPending',info.issuedDocuments);
 set('statReceiverRejected',info.rejectedDocuments);
 set('statComputedStockQty',info.currentQty);
 set('statConfirmedReceiptCount',info.confirmedDocuments);
 if($('confirmedStockStatus'))$('confirmedStockStatus').textContent=
  'مانده رسمی آخرین Snapshot: '+faNum(info.snapshotQty)+'؛ کاهش اسناد صادرشده و هنوز منعکس‌نشده در Snapshot: '+faNum(info.appliedDecrease)+
  '؛ برگشت اسناد ردشده و هنوز منعکس‌نشده در Snapshot: '+faNum(info.appliedReturn)+
  '؛ مانده محاسباتی: '+faNum(info.currentQty)+'. وضعیت گیرنده: '+faNum(info.issuedDocuments)+
  ' سند در انتظار، '+faNum(info.acceptedDocuments)+' سند تأییدشده، '+faNum(info.rejectedDocuments)+' سند ردشده.'+
  (info.unmatchedPending?' هشدار: '+faNum(info.unmatchedPending)+' ردیف با InventoryID ناموجود در Snapshot فعلی.':'')+
  (info.overbooked?' هشدار: '+faNum(info.overbooked)+' واحد بیش از موجودی موجود.':'')+
  ' موجودی محاسباتی باید با انبار مجازی رسمی IMED کنترل شود؛ در سایت آزمایشی صدور نهایی با شماره سند رسمی موجودی محاسباتی را کم می‌کند؛ تأیید گیرنده جدا پیگیری می‌شود.';
 const selector=$('confirmedStatusReceipt');
 if(selector){
  const selected=selector.value;
  selector.innerHTML='<option value="">انتخاب شماره سند</option>'+
   (state.confirmedStockEvents||[]).map(e=>'<option value="'+esc(e.id)+'">'+esc(e.receiptNo)+' — '+esc(e.irc)+' — '+esc(e.inventoryId)+'</option>').join('');
  if(state.confirmedStockEvents.some(e=>e.id===selected))selector.value=selected;
 }
 if($('confirmedReceiptsTable')){
  const events=(state.confirmedStockEvents||[]).slice(-8).reverse();
  $('confirmedReceiptsTable').innerHTML=events.length?'<div class="table-wrap"><table><thead><tr><th>شماره سند IMED</th><th>فاکتور سپیدار</th><th>IRC</th><th>InventoryID</th><th>تعداد</th><th>وضعیت</th></tr></thead><tbody>'+
    events.map(e=>'<tr><td>'+esc(e.receiptNo)+'</td><td>'+esc(e.invoiceNo)+' / '+esc(e.invoiceDate)+'</td><td class="mono">'+esc(e.irc)+'</td><td>'+esc(e.inventoryId)+'</td><td>'+faNum(e.quantity)+'</td><td>'+({issued:'صادرشده / در انتظار تأیید',accepted:'تأییدشده',rejected:'ردشده / برگشت موجودی'}[window.IMEDConfirmedStock.status(e)])+'</td></tr>').join('')+'</tbody></table></div>':'<div class="smalltext">هنوز هیچ رسید تأییدشده‌ای ثبت نشده است.</div>';
 }
}
if($('saveConfirmedReceipt'))$('saveConfirmedReceipt').onclick=async()=>{
 try{
  if(!$('confirmedReceiptVerified').checked)throw new Error('ابتدا تأیید کن که شماره سند را در آرشیو رسمی IMED دیده‌ای.');
  const input={receiptNo:$('confirmedReceiptNo').value,invoiceNo:$('confirmedInvoiceNo').value,invoiceDate:$('confirmedInvoiceDate').value,irc:$('confirmedReceiptIrc').value,inventoryId:$('confirmedReceiptInventoryId').value,quantity:$('confirmedReceiptQuantity').value};
  const receipt=window.IMEDConfirmedStock.prepare(input,state.virtualInventory,state.confirmedStockEvents);
  state.confirmedStockEvents.push(receipt);
  try{await saveQueue;writeStateToSQLite();await persistSQLiteToBrowser()}
  catch(error){state.confirmedStockEvents=state.confirmedStockEvents.filter(e=>e.id!==receipt.id);console.error('Registration ledger persistence:',error);toast('ذخیره محلی رسید ناموفق بود؛ موجودی کم نشد.');return}
  refresh();
  if(cloudEnabled){try{await cloudPushSnapshot()}catch(error){cloudEnabled=false;console.error('Registration ledger cloud sync:',error);cloudStatus('دفتر رسید محلی ذخیره شده؛ همگام‌سازی ابری ناموفق: '+error.message)}}
  $('confirmedReceiptVerified').checked=false;
  $('confirmedReceiptNo').value='';
  $('confirmedReceiptQuantity').value='';
  toast('صدور رسمی ثبت شد؛ موجودی محاسباتی سایت آزمایشی کاهش یافت.');
 }catch(err){console.warn('Confirmed stock receipt rejected:',err);toast('رسید ذخیره نشد: '+err.message)}
};
if($('saveConfirmedStatus'))$('saveConfirmedStatus').onclick=async()=>{
 try{
  if(!$('confirmedStatusVerified')?.checked)throw new Error('وضعیت سند را ابتدا در لیست رسمی اسناد توزیع IMED کنترل کن.');
  const docId=$('confirmedStatusReceipt').value,decision=$('confirmedStatusDecision').value;
  const evidence=$('confirmedStatusEvidence').value.trim();
  const index=state.confirmedStockEvents.findIndex(e=>e.id===docId);
  if(index<0)throw new Error('شماره سند انتخاب نشده است.');
  const old=state.confirmedStockEvents[index];
  const updated=window.IMEDConfirmedStock.changeStatus(state.confirmedStockEvents,docId,decision,evidence);
  state.confirmedStockEvents[index]=updated;
  try{await saveQueue;writeStateToSQLite();await persistSQLiteToBrowser()}
  catch(err){state.confirmedStockEvents[index]=old;console.error('IMED status store failed:',err);throw new Error('وضعیت در SQLite ذخیره نشد: '+err.message)}
  $('confirmedStatusVerified').checked=false;$('confirmedStatusEvidence').value='';
  refresh();
  if(cloudEnabled){try{await cloudPushSnapshot()}catch(err){cloudEnabled=false;cloudStatus('تغییر وضعیت محلی ذخیره شد اما همگام‌سازی ابری ناموفق بود: '+err.message)}}
  toast('وضعیت ثبت شد؛ اثر کاهش یا برگشت موجودی محاسبه شد.');
 }catch(err){console.error('IMED receiver status rejected:',err);toast('وضعیت ذخیره نشد: '+err.message)}
};
if($('exportConfirmedReceipts'))$('exportConfirmedReceipts').onclick=()=>{
 downloadCSV([['شماره سند رسمی IMED','شماره فاکتور سپیدار','تاریخ فاکتور','IRC','InventoryID','تعداد','تاریخ ثبت','وضعیت گیرنده','شاهد وضعیت','لحاظ کسر در Snapshot','لحاظ برگشت در Snapshot'],...(state.confirmedStockEvents||[]).map(e=>[e.receiptNo,e.invoiceNo,e.invoiceDate,e.irc,e.inventoryId,e.quantity,e.recordedAt,window.IMEDConfirmedStock.status(e),e.statusEvidence||'',e.reflectedAt||'',e.reversalReflectedAt||''])],'imed_confirmed_receipts.csv');
};
function refresh(){
 activePositiveIrcs=new Set(positiveInventoryByIrc(effectiveVirtualInventory()).keys());
 renderConfirmedStock();
 $('statDist').textContent=faNum(state.imed.length);$('statSep').textContent=faNum(state.sepidar.length);
 const full=state.imed.filter(d=>dashboardDocStatus(d)==='exact').length,pending=state.imed.filter(d=>needsManualReviewStatus(dashboardDocStatus(d))).length;
 $('statFull').textContent=faNum(full);$('statPending').textContent=faNum(pending);
  const financials=calculateClearanceFinancials();
  if($('statImedAmount'))$('statImedAmount').textContent=financials.stockValue===null?'—':money(financials.stockValue);
  if($('statSepAmount'))$('statSepAmount').textContent=financials.queueValue===null?'—':money(financials.queueValue);
  if($('statFinancialCoverage'))$('statFinancialCoverage').textContent=
   'انبار مجازی با مانده مثبت: '+faNum(financials.stockPriced)+' قلم ارزش‌گذاری‌شده از '+faNum(financials.stockCount)+
   ' (نرخ اسناد IMED: '+faNum(financials.directImed)+
   '، فاقد نرخ: '+faNum(financials.missingStockPrice)+'). '+
   'سپیدارِ در صف ثبت: '+faNum(financials.queueRows)+' ردیف، '+faNum(financials.queueQty)+
   ' عدد، از جمله '+faNum(financials.missingReceiver)+' ردیف نیازمند تکمیل ReceiverCode. '+
   'این دو ارزش فقط محدوده مانده مثبت انبار را نشان می‌دهند؛ کل فروش تاریخی سپیدار جمع نشده و قیمت ناموجود به‌جای صفر «—» است.';
 $('recentDistributions').innerHTML=state.imed.length?`<div class="table-wrap"><table><thead><tr><th>شماره سند</th><th>کالا</th><th>تعداد</th><th>وضعیت</th></tr></thead><tbody>${state.imed.slice().sort((a,b)=>dateOrderValue(a.distributionDate)-dateOrderValue(b.distributionDate)).slice(0,6).map(d=>`<tr><td>${esc(d.distributionNo||'—')}</td><td>${esc(d.product||'—')}</td><td>${faNum(d.quantity)}</td><td>${statusTag(dashboardDocStatus(d))}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">هنوز سندی وارد نشده است.</div>';
 const counts={exact:full,partial:state.imed.filter(d=>dashboardDocStatus(d)==='partial').length,over:state.imed.filter(d=>dashboardDocStatus(d)==='over').length,none:state.imed.filter(d=>dashboardDocStatus(d)==='none').length,'out-of-scope':state.imed.filter(d=>dashboardDocStatus(d)==='out-of-scope').length};
 const denominator=Math.max(1,state.imed.length);
 $('matchOverview').innerHTML=state.imed.length?Object.entries({exact:'کامل',partial:'ناقص',over:'بیش از مقدار',none:'بدون تطبیق','out-of-scope':'مانده صفر / خارج از دامنه'}).map(([k,v])=>`<div style="margin:13px 0"><div style="display:flex;justify-content:space-between"><span>${v}</span><b>${faNum(counts[k])}</b></div><div class="progress"><span style="width:${counts[k]/denominator*100}%;background:${k==='exact'?'#15966c':k==='over'?'#c53b32':k==='partial'?'#d28a1e':'#9aa7b5'}"></span></div></div>`).join(''):'<div class="empty">پس از ورود داده‌ها، وضعیت اینجا نمایش داده می‌شود.</div>';
 renderDist();renderSep();refreshDocOptions();renderInventory();refreshXmlDocs();
}
function renderDist(){let q=norm($('distSearch')?.value||'');let rows=state.imed.filter(d=>!q||norm([d.distributionNo,d.product,d.irc,d.receiver,d.distributionDate].join(' ')).includes(q)).sort((a,b)=>dateOrderValue(a.distributionDate)-dateOrderValue(b.distributionDate));$('distTable').innerHTML=rows.length?`<div class="table-wrap"><table><thead><tr><th>شماره سند توزیع</th><th>تاریخ</th><th>TypeID</th><th>دریافت‌کننده</th><th>کالا</th><th>IRC</th><th>تعداد توزیع</th><th>فی ریالی IMED</th><th>مبلغ کل IMED (ریال)</th><th>وضعیت تطبیق</th><th></th></tr></thead><tbody>${rows.map(d=>`<tr><td><b>${esc(d.distributionNo||'—')}</b></td><td>${esc(d.distributionDate||'—')}</td><td>${esc(d.typeId||inferTypeId(d)||'نامشخص')}</td><td>${esc(d.receiver||'—')}</td><td>${esc(d.product||'—')}</td><td class="mono">${esc(d.irc||'—')}</td><td>${faNum(d.quantity)}</td><td>${financialValue(d.imedUnitPrice)}</td><td>${moneyOrDash(imedLineTotal(d))}${priceMismatch(d.quantity,d.imedUnitPrice,d.imedTotalAmount)?' ⚠️ اختلاف با فی':''}</td><td>${statusTag(dashboardDocStatus(d))}</td><td><button class="btn small" data-match="${d.id}">تطبیق</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">موردی پیدا نشد یا هنوز سندی وارد نکرده‌اید.</div>';$('distTable').querySelectorAll('[data-match]').forEach(b=>b.onclick=()=>{goto('reconcile');$('reconcileDoc').value=b.dataset.match;openDoc(b.dataset.match)})}
// Page by DISTINCT invoices (invoice number + date + customer), not by product rows.
// All source rows remain in state.sepidar, and CSV export still includes all rows.
let sepPage=1;
let sepPageSize=7;
function sepInvoiceKey(s,index){
 const number=norm(s.invoiceNo),date=norm(s.invoiceDate),customer=norm(s.customer);
 return number&&date ? [number,date,customer].join('|') : 'incomplete-invoice-row:'+index;
}
function renderSep(){
 const el=$('sepTable'), pager=$('sepPager');
 if(!el||!pager)return;
 const query=norm($('sepSearch')?.value||'');
 const groups=new Map();
 state.sepidar.forEach((s,i)=>{
  const key=sepInvoiceKey(s,i);
  if(!groups.has(key))groups.set(key,{key,number:String(s.invoiceNo||''),date:String(s.invoiceDate||''),customer:String(s.customer||''),lines:[],quantity:0,totalValue:0,priceComplete:true});
  const g=groups.get(key);
  g.lines.push(s);
  g.quantity+=num(s.quantity);
  const amount=sepidarLineTotal(s);
  if(amount===null)g.priceComplete=false;
  else g.totalValue+=num(amount);
 });
 const matches=[...groups.values()].filter(g=>!query||norm([g.number,g.date,g.customer].join(' ')).includes(query)||g.lines.some(s=>norm([s.product,s.fullPersianName,s.irc].join(' ')).includes(query)));
 matches.sort((a,b)=>((($('sepDateSort')?.value||'asc')==='desc'?-1:1)*(dateOrderValue(a.date)-dateOrderValue(b.date)))||a.number.localeCompare(b.number,'fa',{numeric:true})||a.customer.localeCompare(b.customer,'fa'));
 const totalPages=Math.max(1,Math.ceil(matches.length/sepPageSize));
 sepPage=Math.min(Math.max(1,sepPage),totalPages);
 const from=(sepPage-1)*sepPageSize,visible=matches.slice(from,from+sepPageSize);
 const totalLines=matches.reduce((n,g)=>n+g.lines.length,0);
 const summary='<div class="smalltext" aria-live="polite" style="margin:8px 0 12px">تعداد فاکتورهای یکتا: <b>'+faNum(matches.length)+'</b> | ردیف‌های کالا: <b>'+faNum(totalLines)+'</b> | نمایش '+faNum(visible.length?from+1:0)+' تا '+faNum(from+visible.length)+' | صفحه '+faNum(sepPage)+' از '+faNum(totalPages)+'</div>';
 el.innerHTML=summary+(visible.length?visible.map(g=>{
  const amountText=g.priceComplete?faNum(g.totalValue)+' ریال':'مبلغ بعضی ردیف‌ها نامشخص';
  return '<details class="card" style="margin:8px 0;padding:12px">'+
   '<summary style="cursor:pointer;line-height:1.9"><b>فاکتور '+esc(g.number||'بدون شماره')+'</b> — '+esc(g.date||'تاریخ نامشخص')+
   ' — '+esc(g.customer||'مشتری نامشخص')+
   ' <span class="smalltext">('+faNum(g.lines.length)+' ردیف کالا، '+faNum(g.quantity)+' واحد، '+esc(amountText)+')</span></summary>'+
   '<div class="table-wrap" style="margin-top:12px"><table><thead><tr><th>کالا</th><th>IRC</th><th>تعداد</th><th>فی ریالی</th><th>جمع ریالی</th></tr></thead><tbody>'+
   g.lines.map(s=>'<tr><td>'+esc(s.fullPersianName||s.product||'—')+'</td><td class="mono">'+esc(s.irc||'—')+'</td><td>'+faNum(s.quantity)+'</td><td>'+financialValue(s.unitPrice)+'</td><td>'+moneyOrDash(sepidarLineTotal(s))+(priceMismatch(s.quantity,s.unitPrice,s.totalAmount)?' ⚠️ اختلاف مبلغ':'')+'</td></tr>').join('')+
   '</tbody></table></div></details>';
 }).join(''):'<div class="empty">فاکتوری مطابق جست‌وجو پیدا نشد؛ فیلتر را پاک کن یا فایل سپیدار را وارد کن.</div>');
 const button=(page,label,disabled,active=false)=>'<button type="button" class="btn small'+(active?' primary':'')+'" data-sep-page="'+page+'" '+(disabled?'disabled':'')+' aria-label="'+esc(label)+'" '+(active?'aria-current="page"':'')+'>'+esc(label)+'</button>';
 let html=button(1,'اول',sepPage===1)+button(sepPage-1,'قبلی',sepPage===1);
 const start=Math.max(1,Math.min(sepPage-2,totalPages-4)),end=Math.min(totalPages,start+4);
 for(let n=start;n<=end;n++)html+=button(n,String(n),false,n===sepPage);
 html+=button(sepPage+1,'بعدی',sepPage===totalPages)+button(totalPages,'آخر',sepPage===totalPages);
 pager.innerHTML=matches.length?html:'';
}
$('distSearch').addEventListener('input',renderDist);
let sepSearchDebounce=null;
$('sepSearch').addEventListener('input',()=>{sepPage=1;clearTimeout(sepSearchDebounce);sepSearchDebounce=setTimeout(renderSep,180)});
$('sepPageSize').addEventListener('change',e=>{const value=Number(e.target.value);sepPageSize=value===10?10:7;sepPage=1;renderSep()});
$('sepDateSort').addEventListener('change',()=>{sepPage=1;renderSep()});
$('sepPager').addEventListener('click',e=>{const button=e.target.closest('button[data-sep-page]');if(!button||button.disabled)return;const n=Number(button.dataset.sepPage);if(!Number.isInteger(n)||n<1)return;sepPage=n;renderSep();$('sepTable').scrollIntoView({block:'start',behavior:'smooth'})});
$('deleteAllSepidar').onclick=async()=>{if(!state.sepidar.length)return toast('اطلاعات سپیدار خالی است');if(!confirm(`تمام ${faNum(state.sepidar.length)} ردیف سپیدار و همه تخصیص‌های قبلی حذف شوند؟ اسناد IMED و انبار مجازی باقی می‌مانند.`))return;const oldCount=state.sepidar.length;state.sepidar=[];state.allocations={};invalidateSepidarSearchIndex();await save();toast(`${faNum(oldCount)} ردیف سپیدار و تخصیص‌های وابسته حذف شدند؛ حالا فایل را دوباره وارد کن.`);goto('sepidar')};
function refreshDocOptions(){let el=$('reconcileDoc');if(!el)return;let prev=el.value||state.currentDoc;el.innerHTML='<option value="">انتخاب کنید</option>'+state.imed.slice().sort((a,b)=>dateOrderValue(a.distributionDate)-dateOrderValue(b.distributionDate)).map(d=>`<option value="${d.id}">${esc(d.distributionNo||'بدون شماره')} — ${esc(d.distributionDate||'بدون تاریخ')} — TypeID: ${esc(d.typeId||inferTypeId(d)||'نامشخص')} — ${esc(d.product||'بدون نام')} — ${faNum(d.quantity)}</option>`).join('');if(state.imed.some(d=>d.id===prev))el.value=prev;}
$('reconcileDoc').addEventListener('change',e=>openDoc(e.target.value));
function openDoc(docId){const changed=String(state.currentDoc||'')!==String(docId||'');state.currentDoc=docId;if(changed)persistCurrentDoc();let d=state.imed.find(x=>x.id===docId);if(!d){$('docPanel').classList.add('hidden');return}$('docPanel').classList.remove('hidden');$('docSummary').innerHTML=`<div class="item"><span class="smalltext">شماره سند توزیع</span><b>${esc(d.distributionNo||'—')}</b></div><div class="item"><span class="smalltext">تاریخ سند</span><b>${esc(d.distributionDate||'—')}</b></div><div class="item"><span class="smalltext">کالا</span><b>${esc(d.product||'—')}</b></div><div class="item"><span class="smalltext">IRC</span><b class="mono">${esc(d.irc||'—')}</b></div><div class="item"><span class="smalltext">تعداد هدف</span><b>${faNum(d.quantity)}</b></div>`;renderAlloc();renderProgress()}
function renderProgress(){let d=state.imed.find(x=>x.id===state.currentDoc);if(!d)return;const auto=allAutoRows.find(x=>String(x.d?.id)===String(d.id));let t=target(d),s=auto?num(auto.total):totalAllocated(d.id),p=t?Math.min(100,s/t*100):0;$('qtyProgress').style.width=p+'%';$('qtyProgressText').innerHTML=`مقدار پوشش‌داده‌شده: <b>${faNum(s)}</b> از <b>${faNum(t)}</b> — ${statusTag(dashboardDocStatus(d))}`;$('reconcileStatus').innerHTML=statusMessage(d)}
function statusMessage(d){if(!activePositiveIrcs.has(norm(d.irc)))return'<div class="notice info">این IRC در Snapshot انبار مجازی مانده مثبت ندارد و از تطبیق خودکار جدید کنار گذاشته شده است. اطلاعات فروش و تخصیص‌های تاریخی حذف نشده‌اند.</div>';let t=target(d),auto=allAutoRows.find(x=>String(x.d?.id)===String(d.id)),s=auto?num(auto.total):totalAllocated(d.id);if(!t)return'<div class="notice bad">مقدار هدف این سند خالی یا صفر است. ستون «تعداد توزیع» را در فایل IMED بررسی کنید.</div>';if(auto&&auto.status==='کامل')return`<div class="notice good">موتور تطبیق برای این سند پیشنهاد کامل پیدا کرده است: ${faNum(s)} از ${faNum(t)} واحد. پیشنهادها هنوز در تخصیص‌های ذخیره‌شده ثبت نشده‌اند.</div>`;if(auto&&auto.planned?.length)return`<div class="notice info">موتور تطبیق ${faNum(auto.got)} واحد پیشنهاد داده است؛ ${faNum(auto.left)} واحد باقی مانده. پیشنهادها را در جدول جامع بررسی کن.</div>`;if(Math.abs(s-t)<.00001&&allocationsFor(d.id).length)return`<div class="notice good">جمع تخصیص‌های ذخیره‌شده دقیقاً با مقدار توزیع برابر است: ${faNum(t)} واحد.</div>`;if(s>t)return`<div class="notice bad">مقدار تخصیص‌یافته ${faNum(s-t)} واحد بیشتر از مقدار توزیع است. تخصیص‌ها را اصلاح کنید.</div>`;return`<div class="notice warn">هنوز ${faNum(t-s)} واحد تا تکمیل مقدار توزیع باقی مانده است. ردیف‌های فاکتور بیشتری اضافه کنید یا مقدار تخصیص‌ها را اصلاح کنید.</div>`}
function dateOrderValue(v){const a=(latin(String(v||'')).match(/\d+/g)||[]).map(Number);return a.length>=3?a[0]*10000+a[1]*100+a[2]:a.length===1?a[0]:0}
function renderAlloc(){
 let d=state.imed.find(x=>x.id===state.currentDoc),a=allocationsFor(state.currentDoc);
 const nd=norm(d?.product||''),irc=norm(d?.irc||'');
 const candidates=state.sepidar.filter(s=>{
   const ircOk=irc&&norm(s.irc)===irc;
   const sn=norm(s.product||'');
   const nameOk=nd&&sn&&(sn.includes(nd)||nd.includes(sn));
   return ircOk||nameOk;
 });
 $('allocTable').innerHTML=a.length?`<div class="notice info">اگر فاکتور اشتباه تطبیق داده شده، از ستون «تعویض فاکتور» فاکتور صحیح را انتخاب کن. تاریخ، مشتری، کالا و فی به‌صورت خودکار از ردیف جدید جایگزین می‌شوند.</div><div class="table-wrap"><table><thead><tr><th>شماره فاکتور</th><th>تعویض فاکتور</th><th>تاریخ فاکتور</th><th>مشتری</th><th>کالا</th><th>مقدار تخصیص</th><th>فی</th><th>جمع مبلغ</th><th></th></tr></thead><tbody>${a.map(x=>`<tr><td><b>${esc(x.invoiceNo)}</b></td><td><select data-replacealloc="${x.id}" style="min-width:260px;max-width:340px;padding:7px;border:1px solid var(--line);border-radius:7px"><option value="">انتخاب فاکتور جایگزین…</option>${candidates.slice().sort((a,b)=>dateOrderValue(a.invoiceDate)-dateOrderValue(b.invoiceDate)).map(s=>`<option value="${esc(s.id)}" ${String(x.sourceId)===String(s.id)?'selected':''}>${esc('فاکتور '+(s.invoiceNo||'—')+' | '+(s.invoiceDate||'—')+' | تعداد '+s.quantity+' | فی '+s.unitPrice+' | '+(s.customer||''))}</option>`).join('')}</select></td><td>${esc(x.invoiceDate||'—')}</td><td>${esc(x.customer||'—')}</td><td>${esc(x.product||'—')}</td><td><input type="number" min="0" step="0.01" value="${num(x.allocatedQty)}" data-allocqty="${x.id}" style="width:90px;padding:6px;border:1px solid var(--line);border-radius:7px"/></td><td>${money(x.unitPrice)}</td><td>${money(num(x.allocatedQty)*num(x.unitPrice))}</td><td><button class="btn danger small" data-removealloc="${x.id}">حذف</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">هنوز فاکتوری به این سند تخصیص داده نشده است.</div>';
 $('allocTable').querySelectorAll('[data-replacealloc]').forEach(sel=>sel.addEventListener('change',async()=>{
   const item=a.find(x=>x.id===sel.dataset.replacealloc),src=state.sepidar.find(x=>String(x.id)===String(sel.value));
   if(!item||!src)return;
   if(num(item.allocatedQty)>num(src.quantity)){toast('مقدار تخصیص از مقدار اصلی فاکتور جدید بیشتر است؛ ابتدا مقدار را اصلاح کن');sel.value=String(item.sourceId);return}
   Object.assign(item,{sourceId:src.id,invoiceNo:src.invoiceNo,invoiceDate:src.invoiceDate,customer:src.customer,product:src.product,irc:src.irc,unitPrice:src.unitPrice,sourceQty:src.quantity,inventoryId:''});
   renderAlloc();renderProgress();await save();toast('فاکتور جایگزین شد و در حافظه محلی ذخیره شد؛ InventoryID برای بررسی مجدد پاک شد');
 }));
 $('allocTable').querySelectorAll('[data-allocqty]').forEach(inp=>inp.addEventListener('change',async()=>{
   let item=a.find(x=>x.id===inp.dataset.allocqty);
   if(item){let v=Math.max(0,num(inp.value));if(v>num(item.sourceQty)){toast('مقدار تخصیص نمی‌تواند از مقدار اصلی فاکتور بیشتر باشد');v=num(item.sourceQty)}item.allocatedQty=v;item.inventoryId='';renderAlloc();renderProgress();await save();toast('مقدار تطبیق ذخیره شد')}
 }));
 $('allocTable').querySelectorAll('[data-removealloc]').forEach(b=>b.onclick=async()=>{state.allocations[state.currentDoc]=a.filter(x=>x.id!==b.dataset.removealloc);renderAlloc();renderProgress();await save();toast('تطبیق حذف‌شده در پایگاه داده محلی ثبت شد')});
 renderProgress()
}
function invoiceNums(){return latin($('invoiceFilter').value||'').split(/[^0-9]+/).filter(Boolean)}

function jalaliMonthKey(v){
 const x=latin(String(v||'')).match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
 if(!x)return null;
 const y=Number(x[1]),m=Number(x[2]);
 if(m<1||m>12)return null;
 return y*12+m;
}
const PRODUCT_TOKEN_CACHE=new Map(), PRODUCT_SIM_CACHE=new Map();
function productTokens(value){
 let raw=String(value||'').toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک');
 const cacheKey=raw;
 if(PRODUCT_TOKEN_CACHE.has(cacheKey))return PRODUCT_TOKEN_CACHE.get(cacheKey);
 // Normalize common Persian/English spellings used in IMED and Sepidar descriptions.
 raw=raw.replace(/ویتال ?تک|ویتالکت|ويتالكت|vital ?tec|vitaltec/g,' vitaltec ')
   .replace(/ساکشن|ساكشن|ساکشن/g,' suction ')
   .replace(/کتتر|کاتتر|کاتر/g,' catheter ')
   .replace(/تراکئوستومی|تراکستومی|تراکئوستومی/g,' tracheostomy ')
   .replace(/لوله\s*تراشه/g,' et tube ');
 const stop=new Set(['عدد','سایز','size','مدل','کالا','محصول','دستگاه','سیستم','بسته','مجموعه','with','for','and','the']);
 const result=[...new Set(raw.replace(/[^\u0600-\u06ffa-z0-9]+/g,' ').split(/\s+/).map(x=>x.trim()).filter(x=>x.length>1&&!stop.has(x)))];
 if(PRODUCT_TOKEN_CACHE.size>50000)PRODUCT_TOKEN_CACHE.clear();PRODUCT_TOKEN_CACHE.set(cacheKey,result);return result;
}
function productSimilarity(a,b){
 const x=norm(a),y=norm(b);if(!x||!y)return 0;if(x===y)return 1;if(x.includes(y)||y.includes(x))return .96;
 const key=x<y?x+'\u0001'+y:y+'\u0001'+x;if(PRODUCT_SIM_CACHE.has(key))return PRODUCT_SIM_CACHE.get(key);
 const A=new Set(productTokens(a)),B=new Set(productTokens(b));if(!A.size||!B.size)return 0;
 let common=0;A.forEach(t=>{if(B.has(t))common++});
 const score=Math.max((2*common)/(A.size+B.size),common/Math.max(1,Math.min(A.size,B.size))*.88);
 if(PRODUCT_SIM_CACHE.size>80000)PRODUCT_SIM_CACHE.clear();PRODUCT_SIM_CACHE.set(key,score);return score;
}
function dateOrderValue(v){const a=(latin(String(v||'')).match(/\d+/g)||[]).map(Number);return a.length>=3?a[0]*10000+a[1]*100+a[2]:0}
function jalaliMonthKey(v){const x=latin(String(v||'')).match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);if(!x)return null;const y=Number(x[1]),m=Number(x[2]);return m>=1&&m<=12?y*12+m:null}
function inventoryDescriptors(d){
 const di=norm(d.irc),dp=norm(d.product);
 const all=state.virtualInventory||[];
 let rows=di?all.filter(v=>norm(v.irc)===di):[];
 // An IRC may be missing or formatted differently in the virtual-inventory export.
 // In that case recover descriptors by product name instead of silently losing them.
 if(!rows.length&&dp){
   rows=all.filter(v=>{
     const vp=norm(v.persianName||v.product);
     return vp&&(productSimilarity(dp,vp)>=.38 ||
       (()=>{const a=new Set(productTokens(d.product)),b=new Set(productTokens(v.persianName||v.product));let n=0;a.forEach(t=>{if(b.has(t))n++});return n>=2&&n/Math.max(1,Math.min(a.size,b.size))>=.5})());
   });
 }
 const fields=['persianDistinction','persianName','product','model','mainGroup','subGroup','legalCompany','manufacturerCountry','mainSupplier'];
 const values=[];
 rows.forEach(v=>fields.forEach(k=>{const value=String(v[k]||'').trim();if(value&&!values.includes(value))values.push(value)}));
 return {rows,values,text:values.join(' ')};
}
function fullProductDetails(d){
 const refs=(MATCH_REFERENCE_ROWS||[]).filter(r=>norm(r.distributionNo)===norm(d?.distributionNo));
 let rows=inventoryDescriptors(d).rows||[];
 if(!rows.length&&refs.length)rows=refs.map(r=>({persianName:r.imedProduct||d.product,persianDistinction:r.distinction||'',irc:r.imedIrc||''}));
 const seen=new Set(),items=[];
 for(const v of rows){
   const group=String(v.persianName||v.product||v.mainGroup||d?.product||'').trim();
   const detail=String(v.persianDistinction||v.subGroup||v.model||'').trim();
   const name=[group,detail].filter((x,i,a)=>x&&a.indexOf(x)===i).join(' — ')||String(d?.product||'').trim();
   const irc=String(v.irc||'').trim(),key=norm(name)+'|'+norm(irc);
   if((!name&&!irc)||seen.has(key))continue;
   seen.add(key);items.push({name,irc});
 }
 if(!items.length)items.push({name:String(d?.product||'').trim(),irc:String(d?.irc||'').trim()});
 return items;
}
function fullProductDetailsHtml(d){
 return fullProductDetails(d).map(x=>'<div><b>'+esc(x.name||'نام کامل ثبت نشده')+'</b>'+(x.irc?'<div class="smalltext mono">IRC: '+esc(x.irc)+'</div>':'<div class="smalltext">IRC در Snapshot موجود نیست</div>')+'</div>').join('<hr style="border:0;border-top:1px solid var(--line);margin:5px 0">');
}
function compileDescriptors(descriptors){
 const terms=[...new Set((descriptors?.values||[]).flatMap(productTokens))];
 return {...(descriptors||{values:[]}),allTerms:terms,termSet:new Set(terms)};
}
function distinctiveScore(sepidarName,descriptors){
 if(!descriptors||!descriptors.values.length)return {score:0,matched:[],count:0,mismatch:false,sizeMatch:false};
 const target=productTokens(sepidarName),targetSet=new Set(target);
 const matched=target.filter(t=>descriptors.termSet.has(t));
 const ratio=descriptors.allTerms.length?matched.length/descriptors.allTerms.length:0;
 const targetRatio=target.length?matched.length/target.length:0;
 // Compare explicit size fields separately: a missing size in a short invoice label
 // is unknown, but an explicitly different size is a real technical mismatch.
 const sourceText=String(sepidarName||'').toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک');
 const descText=(descriptors.values||[]).join(' ').toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک');
 const sizeRx=/(?:سایز|سایز|size)\s*[:：-]?\s*(\d+(?:\.\d+)?)/g;
 const getSizes=t=>[...t.matchAll(sizeRx)].map(m=>m[1]);
 const ds=getSizes(descText),ss=getSizes(sourceText);
 const sizeMatch=ds.length>0&&ss.length>0&&ds.some(x=>ss.includes(x));
 const mismatch=ds.length>0&&ss.length>0&&!sizeMatch;
 let score=Math.min(1,Math.max(ratio,targetRatio*.9));
 if(sizeMatch)score=Math.min(1,score+.22);
 if(mismatch)score=Math.max(0,score-.55);
 // Two or more distinctive hits can validate a concise Sepidar label even when
 // it omits accessory details listed in the full IMED distinction.
 if(matched.length>=2&&!mismatch)score=Math.max(score,.42);
 return {score,matched,count:matched.length,mismatch,sizeMatch,descriptorSizes:ds,sourceSizes:ss};
}
const MATCH_REFERENCE_ROWS = [{"distributionNo":"93396793","invoiceNo":"414","imedIrc":"3597247749777793","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 10 و 13 200میلی لیتر","targetQty":30,"targetPrice":263900,"targetDate":"1397/10/30","customer":"بيمارستان فوق تخصصي ساسان","status":"تطبیق دقیق","sourceYear":"97","actualDate":"1397/10/30 12:00:00 ق.ظ","actualCustomer":"بيمارستان فوق تخصصي ساسان","actualProduct":"مخزن درن 10 و 13  200 ميلي ليتر - آسيا گلدمن","actualQty":30,"actualPrice":263900},{"distributionNo":"93396793","invoiceNo":"414","imedIrc":"8945817261364109","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 13","targetQty":30,"targetPrice":240500,"targetDate":"1397/10/30","customer":"بيمارستان فوق تخصصي ساسان","status":"تطبیق دقیق","sourceYear":"97","actualDate":"1397/10/30 12:00:00 ق.ظ","actualCustomer":"بيمارستان فوق تخصصي ساسان","actualProduct":"درن جكسون پرت فلت سايز 13 ـ آسيا گلدمن","actualQty":30,"actualPrice":240500},{"distributionNo":"75858115","invoiceNo":"382","imedIrc":"1705980560795122","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسمارت جکسون پرت راند سایز 19 با مکنده400 سی سی و بگ خروجی رزو","targetQty":30,"targetPrice":886923,"targetDate":"1397/10/09","customer":"بيمارستان عرفان نيايش","status":"تطبیق دقیق","sourceYear":"97","actualDate":"1397/10/09 12:00:00 ق.ظ","actualCustomer":"بيمارستان عرفان نيايش","actualProduct":"درن اسپرال جكسون پرت راند سايز 19 با مكنده 400 سي سي و بگ خروجي رزو  redax ايتاليا( مخصوص جراحي ها قلب و عروق و ساير) - آسيا گلدمن","actualQty":30,"actualPrice":886923},{"distributionNo":"75858115","invoiceNo":"382","imedIrc":"2285134975768718","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 13 با مکنده200 سی سی و بگ خروجی","targetQty":70,"targetPrice":618151,"targetDate":"1397/10/09","customer":"بيمارستان عرفان نيايش","status":"تطبیق دقیق","sourceYear":"97","actualDate":"1397/10/09 12:00:00 ق.ظ","actualCustomer":"بيمارستان عرفان نيايش","actualProduct":"درن جكسون پرت فلت سايز 13 با مكنده 200 سي سي و بگ خروجي/REDAX/ايتاليا - آسيا گلدمن","actualQty":70,"actualPrice":618151},{"distributionNo":"86807310","invoiceNo":"425","imedIrc":"3597247749777793","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 10 و 13 200میلی لیتر","targetQty":20,"targetPrice":263980,"targetDate":"1397/11/10","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"97","actualDate":"1397/11/10 12:00:00 ق.ظ","actualCustomer":"بيمارستان عرفان","actualProduct":"مخزن درن 10 و 13  200 ميلي ليتر - آسيا گلدمن","actualQty":20,"actualPrice":263980},{"distributionNo":"86807310","invoiceNo":"425","imedIrc":"2342265811906751","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 10","targetQty":20,"targetPrice":240535,"targetDate":"1397/11/10","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"97","actualDate":"1397/11/10 12:00:00 ق.ظ","actualCustomer":"بيمارستان عرفان","actualProduct":"درن جكسون پرت فلت سايز 10 - آسيا گلدمن","actualQty":20,"actualPrice":240535},{"distributionNo":"54720965","invoiceNo":"452","imedIrc":"2342265811906751","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 10","targetQty":100,"targetPrice":240535,"targetDate":"1397/12/01","customer":"بيمارستان عرفان","status":"تطبیق کالا/مشتری/فی","sourceYear":"97","actualDate":"1397/12/01 12:00:00 ق.ظ","actualCustomer":"بيمارستان عرفان","actualProduct":"درن جكسون پرت فلت سايز 10 - آسيا گلدمن","actualQty":50,"actualPrice":240535},{"distributionNo":"54720965","invoiceNo":"452","imedIrc":"3597247749777793","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 10 و 13 200میلی لیتر","targetQty":100,"targetPrice":263980,"targetDate":"1397/12/01","customer":"بيمارستان عرفان","status":"تطبیق کالا/مشتری/فی","sourceYear":"97","actualDate":"1397/12/01 12:00:00 ق.ظ","actualCustomer":"بيمارستان عرفان","actualProduct":"مخزن درن 10 و 13  200 ميلي ليتر - آسيا گلدمن","actualQty":50,"actualPrice":263980},{"distributionNo":"96549029","invoiceNo":"465","imedIrc":"8055138359721346","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 10 با مکنده200 سی سی و بگ خروجی","targetQty":27,"targetPrice":618151,"targetDate":"1397/12/11","customer":"بيمارستان فوق تخصصي ساسان","status":"تطبیق کالا/مشتری/فی","sourceYear":"97","actualDate":"1397/12/11 12:00:00 ق.ظ","actualCustomer":"بيمارستان فوق تخصصي ساسان","actualProduct":"درن جكسون پرت فلت سايز 10 با مكنده 200 سي سي و بگ خروجي/REDAX/ايتاليا - آسيا گلدمن","actualQty":28,"actualPrice":618151},{"distributionNo":"15810826","invoiceNo":"473","imedIrc":"1705980560795122","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسمارت جکسون پرت راند سایز 19 با مکنده400 سی سی و بگ خروجی رزو","targetQty":5,"targetPrice":886900,"targetDate":"1397/12/15","customer":"بيمارستان عرفان نيايش","status":"تطبیق دقیق","sourceYear":"97","actualDate":"1397/12/15 12:00:00 ق.ظ","actualCustomer":"بيمارستان عرفان نيايش","actualProduct":"درن اسپرال جكسون پرت راند سايز 19 با مكنده 400 سي سي و بگ خروجي رزو  redax ايتاليا( مخصوص جراحي ها قلب و عروق و ساير) - آسيا گلدمن","actualQty":5,"actualPrice":886900},{"distributionNo":"15810826","invoiceNo":"471","imedIrc":"8055138359721346","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 10 با مکنده200 سی سی و بگ خروجی","targetQty":70,"targetPrice":618100,"targetDate":"1397/12/15","customer":"بيمارستان عرفان","status":"تطبیق کالا/مشتری/فی","sourceYear":"97","actualDate":"1397/12/15 12:00:00 ق.ظ","actualCustomer":"بيمارستان عرفان","actualProduct":"درن جكسون پرت فلت سايز 10 با مكنده 200 سي سي و بگ خروجي/REDAX/ايتاليا - آسيا گلدمن","actualQty":30,"actualPrice":618100},{"distributionNo":"15810826","invoiceNo":"471","imedIrc":"3642882441448310","sepidarIrc":"","imedProduct":"لوله های درناژ","distinction":"دریچه هیملیخ","targetQty":10,"targetPrice":442900,"targetDate":"1397/12/15","customer":"بيمارستان عرفان","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"97","actualDate":"1397/12/15 12:00:00 ق.ظ","actualCustomer":"بيمارستان عرفان","actualProduct":"دريچه همليخ با بگ- آسيا گلدمن","actualQty":10,"actualPrice":442900},{"distributionNo":"72511578","invoiceNo":"5","imedIrc":"1705980560795122","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسمارت جکسون پرت راند سایز 19 با مکنده400 سی سی و بگ خروجی رزو","targetQty":50,"targetPrice":571182,"targetDate":"1398/01/21","customer":"بيمارستان عرفان نيايش","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/01/21","actualCustomer":"بيمارستان عرفان نيايش","actualProduct":"درن اسپرال جكسون پرت راند آزار بدون مكنده سايز 24( مخصوص جراحي قلب)- آسيا گلدمن","actualQty":50,"actualPrice":571182},{"distributionNo":"72511578","invoiceNo":"5","imedIrc":"2269533890707108","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"رزروار درن کاردیا سایز 24","targetQty":50,"targetPrice":376086,"targetDate":"1398/01/21","customer":"بيمارستان عرفان نيايش","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/01/21","actualCustomer":"بيمارستان عرفان نيايش","actualProduct":"رزروار درن كارديا - آسيا گلدمن","actualQty":50,"actualPrice":376086},{"distributionNo":"72511578","invoiceNo":"5","imedIrc":"3597247749777793","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 10 و 13 200میلی لیتر","targetQty":50,"targetPrice":241949,"targetDate":"1398/01/21","customer":"بيمارستان عرفان نيايش","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/01/21","actualCustomer":"بيمارستان عرفان نيايش","actualProduct":"مخزن درن 10 و 13  200 ميلي ليتر - آسيا گلدمن","actualQty":50,"actualPrice":241949},{"distributionNo":"72511578","invoiceNo":"5","imedIrc":"8945817261364109","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 13","targetQty":50,"targetPrice":785413,"targetDate":"1398/01/21","customer":"بيمارستان عرفان نيايش","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/01/21","actualCustomer":"بيمارستان عرفان نيايش","actualProduct":"درن اسپرال جكسون پرت راند سايز 19 با مكنده 400 سي سي و بگ خروجي رزو  redax ايتاليا( مخصوص جراحي ها قلب و عروق و ساير) - آسيا گلدمن","actualQty":50,"actualPrice":785413},{"distributionNo":"72511578","invoiceNo":"5","imedIrc":"9389142513399869","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسپرال جکسون پرت راند ازاد بدون مکنده سایز 24","targetQty":50,"targetPrice":228655,"targetDate":"1398/01/21","customer":"بيمارستان عرفان نيايش","status":"تطبیق کالا/مشتری/تعداد","sourceYear":"Sepidar_All","actualDate":"1398/01/21","actualCustomer":"بيمارستان عرفان نيايش","actualProduct":"درن اسپرال جكسون پرت راند آزار بدون مكنده سايز 24( مخصوص جراحي قلب)- آسيا گلدمن","actualQty":50,"actualPrice":571182},{"distributionNo":"83133276","invoiceNo":"451","imedIrc":"2277471631615039","sepidarIrc":"","imedProduct":"لوله تراکئوستومی کافدار","distinction":"لوله تراکیوستومی کافدار سایز 8","targetQty":40,"targetPrice":2200000,"targetDate":"1398/08/04","customer":"بيمارستان عرفان","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/08/04","actualCustomer":"بيمارستان عرفان","actualProduct":"سيستم ويتالتك تراكئوستومي - سايز 16- جهش","actualQty":40,"actualPrice":2200000},{"distributionNo":"26845862","invoiceNo":"12","imedIrc":"2342265811906751","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 10","targetQty":30,"targetPrice":228655,"targetDate":"1398/01/26","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/01/26","actualCustomer":"بيمارستان عرفان","actualProduct":"درن جكسون پرت فلت سايز 13 ـ آسيا گلدمن","actualQty":30,"actualPrice":228655},{"distributionNo":"26845862","invoiceNo":"12","imedIrc":"9241197325710034","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 7 100 میلی لیتر","targetQty":30,"targetPrice":222087,"targetDate":"1398/01/26","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/01/26","actualCustomer":"بيمارستان عرفان","actualProduct":"مخزن درن 7  100 ميلي ليتر - آسيا گلدمن","actualQty":30,"actualPrice":222087},{"distributionNo":"26845862","invoiceNo":"12","imedIrc":"1705980560795122","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسمارت جکسون پرت راند سایز 19 با مکنده400 سی سی و بگ خروجی رزو","targetQty":100,"targetPrice":785413,"targetDate":"1398/01/26","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/01/26","actualCustomer":"بيمارستان عرفان","actualProduct":"درن اسپرال جكسون پرت راند سايز 19 با مكنده 400 سي سي و بگ خروجي رزو  redax ايتاليا( مخصوص جراحي ها قلب و عروق و ساير) - آسيا گلدمن","actualQty":100,"actualPrice":785413},{"distributionNo":"26845862","invoiceNo":"12","imedIrc":"8945817261364109","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 13","targetQty":30,"targetPrice":571182,"targetDate":"1398/01/26","customer":"بيمارستان عرفان","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/01/26","actualCustomer":"بيمارستان عرفان","actualProduct":"درن اسپرال جكسون پرت راند آزار بدون مكنده سايز 24( مخصوص جراحي قلب)- آسيا گلدمن","actualQty":30,"actualPrice":571182},{"distributionNo":"26845862","invoiceNo":"12","imedIrc":"2269533890707108","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"رزروار درن کاردیا سایز 24","targetQty":30,"targetPrice":376086,"targetDate":"1398/01/26","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/01/26","actualCustomer":"بيمارستان عرفان","actualProduct":"رزروار درن كارديا - آسيا گلدمن","actualQty":30,"actualPrice":376086},{"distributionNo":"26845862","invoiceNo":"12","imedIrc":"3597247749777793","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 10 و 13 200میلی لیتر","targetQty":60,"targetPrice":241949,"targetDate":"1398/01/26","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/01/26","actualCustomer":"بيمارستان عرفان","actualProduct":"مخزن درن 10 و 13  200 ميلي ليتر - آسيا گلدمن","actualQty":60,"actualPrice":241949},{"distributionNo":"26845862","invoiceNo":"12","imedIrc":"9389142513399869","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسپرال جکسون پرت راند ازاد بدون مکنده سایز 24","targetQty":30,"targetPrice":240535,"targetDate":"1398/01/26","customer":"بيمارستان عرفان","status":"تطبیق کالا/مشتری/تعداد","sourceYear":"Sepidar_All","actualDate":"1398/01/26","actualCustomer":"بيمارستان عرفان","actualProduct":"درن اسپرال جكسون پرت راند آزار بدون مكنده سايز 24( مخصوص جراحي قلب)- آسيا گلدمن","actualQty":30,"actualPrice":571182},{"distributionNo":"26845862","invoiceNo":"12","imedIrc":"1494784740999253","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 7","targetQty":30,"targetPrice":211633,"targetDate":"1398/01/26","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/01/26","actualCustomer":"بيمارستان عرفان","actualProduct":"درن جكسون پرت فلت سايز 10 - آسيا گلدمن","actualQty":30,"actualPrice":211633},{"distributionNo":"47682860","invoiceNo":"47","imedIrc":"2342265811906751","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 10","targetQty":30,"targetPrice":211633,"targetDate":"1398/02/21","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/02/21","actualCustomer":"بيمارستان عرفان","actualProduct":"درن جكسون پرت فلت سايز 10 - آسيا گلدمن","actualQty":30,"actualPrice":211633},{"distributionNo":"47682860","invoiceNo":"47","imedIrc":"1705980560795122","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسمارت جکسون پرت راند سایز 19 با مکنده400 سی سی و بگ خروجی رزو","targetQty":40,"targetPrice":785413,"targetDate":"1398/02/21","customer":"بيمارستان عرفان","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/02/21","actualCustomer":"بيمارستان عرفان","actualProduct":"درن اسپرال جكسون پرت راند آزار بدون مكنده سايز 19( مخصوص جراحي قلب) - آسيا گلدمن","actualQty":40,"actualPrice":785413},{"distributionNo":"47682860","invoiceNo":"47","imedIrc":"9241197325710034","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 7 100 میلی لیتر","targetQty":30,"targetPrice":222087,"targetDate":"1398/02/21","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/02/21","actualCustomer":"بيمارستان عرفان","actualProduct":"مخزن درن 7  100 ميلي ليتر - آسيا گلدمن","actualQty":30,"actualPrice":222087},{"distributionNo":"47682860","invoiceNo":"47","imedIrc":"8945817261364109","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 13","targetQty":30,"targetPrice":228655,"targetDate":"1398/02/21","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/02/21","actualCustomer":"بيمارستان عرفان","actualProduct":"درن جكسون پرت فلت سايز 13 ـ آسيا گلدمن","actualQty":30,"actualPrice":228655},{"distributionNo":"47682860","invoiceNo":"47","imedIrc":"3642882441448310","sepidarIrc":"","imedProduct":"لوله های درناژ","distinction":"دریچه هیملیخ","targetQty":20,"targetPrice":442923,"targetDate":"1398/02/21","customer":"بيمارستان عرفان","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/02/21","actualCustomer":"بيمارستان عرفان","actualProduct":"دريچه همليخ با بگ- آسيا گلدمن","actualQty":20,"actualPrice":442923},{"distributionNo":"47682860","invoiceNo":"47","imedIrc":"2269533890707108","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"رزروار درن کاردیا سایز 24","targetQty":20,"targetPrice":376086,"targetDate":"1398/02/21","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/02/21","actualCustomer":"بيمارستان عرفان","actualProduct":"رزروار درن كارديا - آسيا گلدمن","actualQty":20,"actualPrice":376086},{"distributionNo":"47682860","invoiceNo":"47","imedIrc":"3597247749777793","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 10 و 13 200میلی لیتر","targetQty":60,"targetPrice":241949,"targetDate":"1398/02/21","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/02/21","actualCustomer":"بيمارستان عرفان","actualProduct":"مخزن درن 10 و 13  200 ميلي ليتر - آسيا گلدمن","actualQty":60,"actualPrice":241949},{"distributionNo":"10807943","invoiceNo":"51","imedIrc":"3597247749777793","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 10 و 13 200میلی لیتر","targetQty":5,"targetPrice":222087,"targetDate":"1398/02/22","customer":"شركت فياض درمان مركز جراحي آلفا","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/02/22","actualCustomer":"شركت فياض درمان مركز جراحي آلفا","actualProduct":"مخزن درن 7  100 ميلي ليتر - آسيا گلدمن","actualQty":5,"actualPrice":222087},{"distributionNo":"10807943","invoiceNo":"51","imedIrc":"2342265811906751","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 10","targetQty":5,"targetPrice":211633,"targetDate":"1398/02/22","customer":"شركت فياض درمان مركز جراحي آلفا","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/02/22","actualCustomer":"شركت فياض درمان مركز جراحي آلفا","actualProduct":"درن جكسون پرت فلت سايز 10 - آسيا گلدمن","actualQty":5,"actualPrice":211633},{"distributionNo":"10807943","invoiceNo":"51","imedIrc":"9241197325710034","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 7 100 میلی لیتر","targetQty":5,"targetPrice":241949,"targetDate":"1398/02/22","customer":"شركت فياض درمان مركز جراحي آلفا","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/02/22","actualCustomer":"شركت فياض درمان مركز جراحي آلفا","actualProduct":"مخزن درن 10 و 13  200 ميلي ليتر - آسيا گلدمن","actualQty":5,"actualPrice":241949},{"distributionNo":"60512314","invoiceNo":"64","imedIrc":"9241197325710034","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 7 100 میلی لیتر","targetQty":20,"targetPrice":222087,"targetDate":"1398/02/25","customer":"شركت فياض درمان مركز جراحي آلفا","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/02/25","actualCustomer":"شركت فياض درمان مركز جراحي آلفا","actualProduct":"مخزن درن 7  100 ميلي ليتر - آسيا گلدمن","actualQty":20,"actualPrice":222087},{"distributionNo":"60512314","invoiceNo":"64","imedIrc":"3597247749777793","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 10 و 13 200میلی لیتر","targetQty":20,"targetPrice":241949,"targetDate":"1398/02/25","customer":"شركت فياض درمان مركز جراحي آلفا","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/02/25","actualCustomer":"شركت فياض درمان مركز جراحي آلفا","actualProduct":"مخزن درن 10 و 13  200 ميلي ليتر - آسيا گلدمن","actualQty":20,"actualPrice":241949},{"distributionNo":"60512314","invoiceNo":"64","imedIrc":"2342265811906751","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 10","targetQty":20,"targetPrice":211633,"targetDate":"1398/02/25","customer":"شركت فياض درمان مركز جراحي آلفا","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/02/25","actualCustomer":"شركت فياض درمان مركز جراحي آلفا","actualProduct":"درن جكسون پرت فلت سايز 10 - آسيا گلدمن","actualQty":20,"actualPrice":211633},{"distributionNo":"20678234","invoiceNo":"148","imedIrc":"9389142513399869","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسپرال جکسون پرت راند ازاد بدون مکنده سایز 24","targetQty":50,"targetPrice":564089,"targetDate":"1398/04/03","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/04/03","actualCustomer":"بيمارستان عرفان","actualProduct":"درن اسپرال جكسون پرت راند آزار بدون مكنده سايز 24( مخصوص جراحي قلب)- آسيا گلدمن","actualQty":50,"actualPrice":564089},{"distributionNo":"20678234","invoiceNo":"148","imedIrc":"1705980560795122","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسمارت جکسون پرت راند سایز 19 با مکنده400 سی سی و بگ خروجی رزو","targetQty":150,"targetPrice":795074,"targetDate":"1398/04/03","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/04/03","actualCustomer":"بيمارستان عرفان","actualProduct":"درن اسمارت جكسون پرت راند سايز 19 با مكنده 400 سي سي و بگ خروجي رزو redax ايتاليا( براي كليه جراحي ها) - آسيا گلدمن","actualQty":150,"actualPrice":795074},{"distributionNo":"20678234","invoiceNo":"148","imedIrc":"2269533890707108","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"رزروار درن کاردیا سایز 24","targetQty":50,"targetPrice":386308,"targetDate":"1398/04/03","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/04/03","actualCustomer":"بيمارستان عرفان","actualProduct":"رزروار درن كارديا - آسيا گلدمن","actualQty":50,"actualPrice":386308},{"distributionNo":"80884391","invoiceNo":"165","imedIrc":"8945817261364109","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 13","targetQty":10,"targetPrice":229745,"targetDate":"1398/04/12","customer":"شركت احياء درمان دارو","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/04/12","actualCustomer":"شركت احياء درمان دارو","actualProduct":"درن جكسون پرت فلت سايز 13 ـ آسيا گلدمن","actualQty":10,"actualPrice":229745},{"distributionNo":"80884391","invoiceNo":"165","imedIrc":"2342265811906751","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 10","targetQty":5,"targetPrice":213160,"targetDate":"1398/04/12","customer":"شركت احياء درمان دارو","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/04/12","actualCustomer":"شركت احياء درمان دارو","actualProduct":"درن جكسون پرت فلت سايز 10 - آسيا گلدمن","actualQty":5,"actualPrice":213160},{"distributionNo":"80884391","invoiceNo":"165","imedIrc":"3597247749777793","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 10 و 13 200میلی لیتر","targetQty":15,"targetPrice":251339,"targetDate":"1398/04/12","customer":"شركت احياء درمان دارو","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/04/12","actualCustomer":"شركت احياء درمان دارو","actualProduct":"مخزن درن 10 و 13  200 ميلي ليتر - آسيا گلدمن","actualQty":15,"actualPrice":251339},{"distributionNo":"89466045","invoiceNo":"179","imedIrc":"3642882441448310","sepidarIrc":"","imedProduct":"لوله های درناژ","distinction":"دریچه هیملیخ","targetQty":3,"targetPrice":442923,"targetDate":"1398/04/16","customer":"بيمارستان عرفان نيايش","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/04/16","actualCustomer":"بيمارستان عرفان نيايش","actualProduct":"دريچه همليخ با بگ- آسيا گلدمن","actualQty":3,"actualPrice":442923},{"distributionNo":"83708883","invoiceNo":"188","imedIrc":"8945817261364109","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 13","targetQty":30,"targetPrice":213160,"targetDate":"1398/04/18","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/04/18","actualCustomer":"بيمارستان عرفان","actualProduct":"درن جكسون پرت فلت سايز 10 - آسيا گلدمن","actualQty":30,"actualPrice":213160},{"distributionNo":"83708883","invoiceNo":"188","imedIrc":"2342265811906751","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 10","targetQty":30,"targetPrice":229745,"targetDate":"1398/04/18","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/04/18","actualCustomer":"بيمارستان عرفان","actualProduct":"درن جكسون پرت فلت سايز 13 ـ آسيا گلدمن","actualQty":30,"actualPrice":229745},{"distributionNo":"83708883","invoiceNo":"188","imedIrc":"3597247749777793","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 10 و 13 200میلی لیتر","targetQty":60,"targetPrice":251339,"targetDate":"1398/04/18","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/04/18","actualCustomer":"بيمارستان عرفان","actualProduct":"مخزن درن 10 و 13  200 ميلي ليتر - آسيا گلدمن","actualQty":60,"actualPrice":251339},{"distributionNo":"83708883","invoiceNo":"188","imedIrc":"1705980560795122","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسمارت جکسون پرت راند سایز 19 با مکنده400 سی سی و بگ خروجی رزو","targetQty":20,"targetPrice":795074,"targetDate":"1398/04/18","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/04/18","actualCustomer":"بيمارستان عرفان","actualProduct":"درن اسپرال جكسون پرت راند سايز 19 با مكنده 400 سي سي و بگ خروجي رزو  redax ايتاليا( مخصوص جراحي ها قلب و عروق و ساير) - آسيا گلدمن","actualQty":20,"actualPrice":795074},{"distributionNo":"95650162","invoiceNo":"257","imedIrc":"3597247749777793","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 10 و 13 200میلی لیتر","targetQty":10,"targetPrice":251339,"targetDate":"1398/05/08","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/05/08","actualCustomer":"بيمارستان عرفان","actualProduct":"مخزن درن 10 و 13  200 ميلي ليتر - آسيا گلدمن","actualQty":10,"actualPrice":251339},{"distributionNo":"95650162","invoiceNo":"257","imedIrc":"8945817261364109","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 13","targetQty":10,"targetPrice":229745,"targetDate":"1398/05/08","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/05/08","actualCustomer":"بيمارستان عرفان","actualProduct":"درن جكسون پرت فلت سايز 13 ـ آسيا گلدمن","actualQty":10,"actualPrice":229745},{"distributionNo":"95650162","invoiceNo":"257","imedIrc":"1705980560795122","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسمارت جکسون پرت راند سایز 19 با مکنده400 سی سی و بگ خروجی رزو","targetQty":10,"targetPrice":795074,"targetDate":"1398/05/08","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/05/08","actualCustomer":"بيمارستان عرفان","actualProduct":"درن اسپرال جكسون پرت راند سايز 19 با مكنده 400 سي سي و بگ خروجي رزو  redax ايتاليا( مخصوص جراحي ها قلب و عروق و ساير) - آسيا گلدمن","actualQty":10,"actualPrice":795074},{"distributionNo":"82865048","invoiceNo":"276","imedIrc":"1705980560795122","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسمارت جکسون پرت راند سایز 19 با مکنده400 سی سی و بگ خروجی رزو","targetQty":40,"targetPrice":795074,"targetDate":"1398/05/22","customer":"بيمارستان عرفان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/05/22","actualCustomer":"بيمارستان عرفان","actualProduct":"درن اسپرال جكسون پرت راند سايز 19 با مكنده 400 سي سي و بگ خروجي رزو  redax ايتاليا( مخصوص جراحي ها قلب و عروق و ساير) - آسيا گلدمن","actualQty":40,"actualPrice":795074},{"distributionNo":"71230964","invoiceNo":"484","imedIrc":"1494784740999253","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 7","targetQty":30,"targetPrice":216428,"targetDate":"1398/08/21","customer":"بيمارستان كسري","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/08/21","actualCustomer":"بيمارستان كسري","actualProduct":"درن جكسون پرت فلت سايز 7 - آسيا گلدمن","actualQty":30,"actualPrice":216428},{"distributionNo":"71230964","invoiceNo":"484","imedIrc":"9241197325710034","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 7 100 میلی لیتر","targetQty":30,"targetPrice":229921,"targetDate":"1398/08/21","customer":"بيمارستان كسري","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/08/21","actualCustomer":"بيمارستان كسري","actualProduct":"مخزن درن 7  100 ميلي ليتر - آسيا گلدمن","actualQty":30,"actualPrice":229921},{"distributionNo":"70190213","invoiceNo":"614","imedIrc":"7104811247565035","sepidarIrc":"","imedProduct":"لوله تراکئوستومی کافدار","distinction":"لوله تراکیوستومی کافدار سایز 7","targetQty":12,"targetPrice":2200000,"targetDate":"1398/10/09","customer":"بيمارستان عرفان نيايش","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/10/09","actualCustomer":"بيمارستان عرفان نيايش","actualProduct":"سيستم ويتالتك تراكئوستومي - سايز 16- جهش","actualQty":20,"actualPrice":2200000},{"distributionNo":"78679858","invoiceNo":"539","imedIrc":"9621168037081238","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسپرال جکسون پرت راند سایز 15 با مکنده200 سی سی و بگ خروجی رزو","targetQty":2,"targetPrice":572199,"targetDate":"1398/09/16","customer":"بيمارستان مصطفي خميني","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/09/16","actualCustomer":"بيمارستان مصطفي خميني","actualProduct":"درن اسپرال جكسون پرت راند آزار بدون مكنده سايز 24( مخصوص جراحي قلب)- آسيا گلدمن","actualQty":2,"actualPrice":572199},{"distributionNo":"78679858","invoiceNo":"539","imedIrc":"1705980560795122","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسمارت جکسون پرت راند سایز 19 با مکنده400 سی سی و بگ خروجی رزو","targetQty":2,"targetPrice":807455,"targetDate":"1398/09/16","customer":"بيمارستان مصطفي خميني","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/09/16","actualCustomer":"بيمارستان مصطفي خميني","actualProduct":"درن اسپرال جكسون پرت راند سايز 19 با مكنده 400 سي سي و بگ خروجي رزو  redax ايتاليا( مخصوص جراحي ها قلب و عروق و ساير) - آسيا گلدمن","actualQty":2,"actualPrice":807455},{"distributionNo":"78679858","invoiceNo":"539","imedIrc":"9389142513399869","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسپرال جکسون پرت راند ازاد بدون مکنده سایز 24","targetQty":2,"targetPrice":807455,"targetDate":"1398/09/16","customer":"بيمارستان مصطفي خميني","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/09/16","actualCustomer":"بيمارستان مصطفي خميني","actualProduct":"درن اسپرال جكسون پرت راند سايز 15 با مكنده 200 سي سي و بگ خروجي رزو  redax ايتاليا( مخصوص جراحي ها قلب و عروق و ساير) - آسيا گلدمن","actualQty":2,"actualPrice":807455},{"distributionNo":"78679858","invoiceNo":"539","imedIrc":"2269533890707108","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"رزروار درن کاردیا سایز 24","targetQty":2,"targetPrice":392590,"targetDate":"1398/09/16","customer":"بيمارستان مصطفي خميني","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/09/16","actualCustomer":"بيمارستان مصطفي خميني","actualProduct":"رزروار درن كارديا - آسيا گلدمن","actualQty":2,"actualPrice":392590},{"distributionNo":"22232491","invoiceNo":"566","imedIrc":"1705980560795122","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسمارت جکسون پرت راند سایز 19 با مکنده400 سی سی و بگ خروجی رزو","targetQty":5,"targetPrice":572199,"targetDate":"1398/09/24","customer":"بيمارستان مصطفي خميني","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/09/24","actualCustomer":"بيمارستان مصطفي خميني","actualProduct":"درن اسپرال جكسون پرت راند آزار بدون مكنده سايز 24( مخصوص جراحي قلب)- آسيا گلدمن","actualQty":5,"actualPrice":572199},{"distributionNo":"22232491","invoiceNo":"566","imedIrc":"9389142513399869","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسپرال جکسون پرت راند ازاد بدون مکنده سایز 24","targetQty":5,"targetPrice":807455,"targetDate":"1398/09/24","customer":"بيمارستان مصطفي خميني","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/09/24","actualCustomer":"بيمارستان مصطفي خميني","actualProduct":"درن اسپرال جكسون پرت راند سايز 19 با مكنده 400 سي سي و بگ خروجي رزو  redax ايتاليا( مخصوص جراحي ها قلب و عروق و ساير) - آسيا گلدمن","actualQty":5,"actualPrice":807455},{"distributionNo":"22232491","invoiceNo":"566","imedIrc":"2269533890707108","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"رزروار درن کاردیا سایز 24","targetQty":5,"targetPrice":392590,"targetDate":"1398/09/24","customer":"بيمارستان مصطفي خميني","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/09/24","actualCustomer":"بيمارستان مصطفي خميني","actualProduct":"رزروار درن كارديا - آسيا گلدمن","actualQty":5,"actualPrice":392590},{"distributionNo":"98167109","invoiceNo":"581","imedIrc":"1494784740999253","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 7","targetQty":32,"targetPrice":572199,"targetDate":"1398/09/27","customer":"بيمارستان كسري","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/09/27","actualCustomer":"بيمارستان كسري","actualProduct":"درن اسپرال جكسون پرت راند آزار بدون مكنده سايز 24( مخصوص جراحي قلب)- آسيا گلدمن","actualQty":50,"actualPrice":572199},{"distributionNo":"98167109","invoiceNo":"581","imedIrc":"3527162936203403","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسپرال جکسون پرت راند سایز 10 با مکنده200 سی سی","targetQty":10,"targetPrice":762476,"targetDate":"1398/09/27","customer":"بيمارستان كسري","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/09/27","actualCustomer":"بيمارستان كسري","actualProduct":"درن اسپرال جكسون پرت راند سايز 10 با مكنده 200 سي سي redax ايتاليا( مخصوص جراحي ها قلب و عروق و ساير) - آسيا گلدمن","actualQty":10,"actualPrice":762476},{"distributionNo":"98167109","invoiceNo":"581","imedIrc":"2269533890707108","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"رزروار درن کاردیا سایز 24","targetQty":50,"targetPrice":392590,"targetDate":"1398/09/27","customer":"بيمارستان كسري","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/09/27","actualCustomer":"بيمارستان كسري","actualProduct":"رزروار درن كارديا - آسيا گلدمن","actualQty":50,"actualPrice":392590},{"distributionNo":"98167109","invoiceNo":"581","imedIrc":"9389142513399869","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن اسپرال جکسون پرت راند ازاد بدون مکنده سایز 24","targetQty":50,"targetPrice":216428,"targetDate":"1398/09/27","customer":"بيمارستان كسري","status":"تطبیق کالا/مشتری/تعداد","sourceYear":"Sepidar_All","actualDate":"1398/09/27","actualCustomer":"بيمارستان كسري","actualProduct":"درن اسپرال جكسون پرت راند آزار بدون مكنده سايز 24( مخصوص جراحي قلب)- آسيا گلدمن","actualQty":50,"actualPrice":572199},{"distributionNo":"98167109","invoiceNo":"581","imedIrc":"9241197325710034","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 7 100 میلی لیتر","targetQty":50,"targetPrice":229921,"targetDate":"1398/09/27","customer":"بيمارستان كسري","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/09/27","actualCustomer":"بيمارستان كسري","actualProduct":"مخزن درن 7  100 ميلي ليتر - آسيا گلدمن","actualQty":50,"actualPrice":229921},{"distributionNo":"43269693","invoiceNo":"587","imedIrc":"3642882441448310","sepidarIrc":"","imedProduct":"لوله های درناژ","distinction":"دریچه هیملیخ","targetQty":2,"targetPrice":392000,"targetDate":"1398/09/30","customer":"بيمارستان عرفان نيايش","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/09/30","actualCustomer":"بيمارستان عرفان نيايش","actualProduct":"دريچه همليخ با بگ- آسيا گلدمن","actualQty":2,"actualPrice":392000},{"distributionNo":"68645725","invoiceNo":"603","imedIrc":"3642882441448310","sepidarIrc":"","imedProduct":"لوله های درناژ","distinction":"دریچه هیملیخ","targetQty":5,"targetPrice":392000,"targetDate":"1398/10/07","customer":"بيمارستان عرفان نيايش","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/10/07","actualCustomer":"بيمارستان عرفان نيايش","actualProduct":"دريچه همليخ با بگ- آسيا گلدمن","actualQty":5,"actualPrice":392000},{"distributionNo":"76539890","invoiceNo":"649","imedIrc":"8945817261364109","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 13","targetQty":10,"targetPrice":233241,"targetDate":"1398/10/23","customer":"شركت بهستان پخش (بيمارستان محب مهر)","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/10/23","actualCustomer":"شركت بهستان پخش (بيمارستان محب مهر)","actualProduct":"درن جكسون پرت فلت سايز 13 ـ آسيا گلدمن","actualQty":10,"actualPrice":233241},{"distributionNo":"76539890","invoiceNo":"649","imedIrc":"3597247749777793","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 10 و 13 200میلی لیتر","targetQty":10,"targetPrice":255559,"targetDate":"1398/10/23","customer":"شركت بهستان پخش (بيمارستان محب مهر)","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/10/23","actualCustomer":"شركت بهستان پخش (بيمارستان محب مهر)","actualProduct":"مخزن درن 10 و 13  200 ميلي ليتر - آسيا گلدمن","actualQty":10,"actualPrice":255559},{"distributionNo":"36637400","invoiceNo":"655","imedIrc":"7104811247565035","sepidarIrc":"","imedProduct":"لوله تراکئوستومی کافدار","distinction":"لوله تراکیوستومی کافدار سایز 7","targetQty":2,"targetPrice":2200000,"targetDate":"1398/10/26","customer":"بيمارستان عرفان نيايش","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1398/10/26","actualCustomer":"بيمارستان عرفان نيايش","actualProduct":"سيستم ويتالتك تراكئوستومي - سايز 16- جهش","actualQty":10,"actualPrice":2200000},{"distributionNo":"63673666","invoiceNo":"707","imedIrc":"3597247749777793","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"مخزن درن 10 و 13 200میلی لیتر","targetQty":10,"targetPrice":255559,"targetDate":"1398/11/16","customer":"بيمارستان خيريه حضرت صديقه زهرا(س)","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/11/16","actualCustomer":"بيمارستان خيريه حضرت صديقه زهرا(س)","actualProduct":"مخزن درن 10 و 13  200 ميلي ليتر - آسيا گلدمن","actualQty":10,"actualPrice":255559},{"distributionNo":"63673666","invoiceNo":"707","imedIrc":"8945817261364109","sepidarIrc":"","imedProduct":"سیستم درناژ بسته","distinction":"درن جکسون پرت فلت سایز 13","targetQty":10,"targetPrice":233241,"targetDate":"1398/11/16","customer":"بيمارستان خيريه حضرت صديقه زهرا(س)","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1398/11/16","actualCustomer":"بيمارستان خيريه حضرت صديقه زهرا(س)","actualProduct":"درن جكسون پرت فلت سايز 13 ـ آسيا گلدمن","actualQty":10,"actualPrice":233241},{"distributionNo":"21119554","invoiceNo":"321","imedIrc":"1537860148813926","sepidarIrc":"","imedProduct":"آنژیوکت","distinction":"انژیوکت با پورت تزریق برند Provein , سایز 22G قطر خارجی سوزن 0 55 میلی متر","targetQty":3000,"targetPrice":10166,"targetDate":"1399/05/05","customer":"بيمارستان حضرت فاطمه الزهرا (س)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1399/05/05","actualCustomer":"بيمارستان حضرت فاطمه الزهرا (س)","actualProduct":"آنژيوكت آبي provein سايز 22- پرژيان","actualQty":300,"actualPrice":10166},{"distributionNo":"21119554","invoiceNo":"321","imedIrc":"1495086750845685","sepidarIrc":"","imedProduct":"آنژیوکت","distinction":"انژیوکت با پورت تزریق برند Provein , سایز 20G قطر خارجی سوزن 0 7 میلی متر","targetQty":2000,"targetPrice":10166,"targetDate":"1399/05/05","customer":"بيمارستان حضرت فاطمه الزهرا (س)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1399/05/05","actualCustomer":"بيمارستان حضرت فاطمه الزهرا (س)","actualProduct":"آنژيوكت صورتي provein سايز 20- پرژيان","actualQty":200,"actualPrice":10166},{"distributionNo":"24784691","invoiceNo":"75","imedIrc":"2277471631615039","sepidarIrc":"","imedProduct":"لوله تراکئوستومی کافدار","distinction":"لوله تراکیوستومی کافدار سایز 8","targetQty":35,"targetPrice":2361286,"targetDate":"1399/02/29","customer":"بيمارستان عرفان","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1399/02/29","actualCustomer":"بيمارستان عرفان","actualProduct":"سيستم ويتالتك تراكئوستومي - سايز 16- جهش","actualQty":40,"actualPrice":2361286},{"distributionNo":"36465985","invoiceNo":"75","imedIrc":"3047778113518323","sepidarIrc":"","imedProduct":"لوله تراکئوستومی کافدار","distinction":"لوله تراکستومی دوجداره قابل صحبت سایز 7","targetQty":10,"targetPrice":6077676,"targetDate":"1399/02/29","customer":"بيمارستان عرفان","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1399/02/29","actualCustomer":"بيمارستان عرفان","actualProduct":"لوله تراكستومي- سايز 8 دوجداره (rotathach) - جهش","actualQty":10,"actualPrice":6077676},{"distributionNo":"53910157","invoiceNo":"75","imedIrc":"6884897290960089","sepidarIrc":"","imedProduct":"لوله تراکئوستومی کافدار","distinction":"لوله تراکستومی دوجداره قابل صحبت سایز 8","targetQty":4,"targetPrice":6077676,"targetDate":"1399/02/29","customer":"بيمارستان عرفان","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1399/02/29","actualCustomer":"بيمارستان عرفان","actualProduct":"لوله تراكستومي- سايز 8 دوجداره (rotathach) - جهش","actualQty":10,"actualPrice":6077676},{"distributionNo":"71253194","invoiceNo":"291","imedIrc":"7104811247565035","sepidarIrc":"","imedProduct":"لوله تراکئوستومی کافدار","distinction":"لوله تراکیوستومی کافدار سایز 7","targetQty":10,"targetPrice":2361286,"targetDate":"1399/04/29","customer":"بيمارستان عرفان","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1399/04/29","actualCustomer":"بيمارستان عرفان","actualProduct":"سيستم ويتالتك تراكئوستومي - سايز 16- جهش","actualQty":50,"actualPrice":2361286},{"distributionNo":"87831460","invoiceNo":"602","imedIrc":"4981319443312663","sepidarIrc":"","imedProduct":"آنژیوکت","distinction":"انژیوکت با پورت تزریق برند Provein , سایز 17G قطر خارجی سوزن 1 05 میلی متر","targetQty":1000,"targetPrice":10166,"targetDate":"1399/07/20","customer":"پلي كلينيك شهيد دكتر مفتح","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1399/07/20","actualCustomer":"پلي كلينيك شهيد دكتر مفتح","actualProduct":"آنژيوكت آبي provein سايز 22- پرژيان","actualQty":300,"actualPrice":10166},{"distributionNo":"87831460","invoiceNo":"253","imedIrc":"5499896013926258","sepidarIrc":"","imedProduct":"آنژیوکت","distinction":"انژیوکت با پورت تزریق برند Vanosafe سایز 16G قطر خارجی سوزن 1 25 میلی متر","targetQty":1000,"targetPrice":8260,"targetDate":"1399/04/18","customer":"داروخانه شبانه روزي باهر","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1399/04/18","actualCustomer":"داروخانه شبانه روزي باهر","actualProduct":"سرنگ انسولين (1 سي سي) با سرسوزن  30- يزد سرنگ","actualQty":1000,"actualPrice":8360},{"distributionNo":"87831460","invoiceNo":"253","imedIrc":"5470886287941086","sepidarIrc":"","imedProduct":"آنژیوکت","distinction":"انژیوکت با پورت تزریق برند Vanosafe سایز 22G قطر خارجی سوزن 0 55 میلی متر","targetQty":1000,"targetPrice":9278,"targetDate":"1399/04/18","customer":"داروخانه شبانه روزي باهر","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1399/04/18","actualCustomer":"داروخانه شبانه روزي باهر","actualProduct":"آنژيوكت آبي vanosafe سايز 22- پرژيان","actualQty":100,"actualPrice":9278},{"distributionNo":"87831460","invoiceNo":"326","imedIrc":"1426250393192361","sepidarIrc":"","imedProduct":"آنژیوکت","distinction":"انژیوکت با پورت تزریق برند Vanosafe سایز 18G قطر خارجی سوزن 0 85 میلی متر","targetQty":1000,"targetPrice":9278,"targetDate":"1399/05/07","customer":"بيمارستان بابك (شركت رايان طب معاصر)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1399/05/07","actualCustomer":"بيمارستان بابك (شركت رايان طب معاصر)","actualProduct":"آنژيوكت صورتي vanosafe سايز 20- پرژيان","actualQty":100,"actualPrice":9278},{"distributionNo":"87831460","invoiceNo":"708","imedIrc":"4892918935748206","sepidarIrc":"","imedProduct":"آنژیوکت","distinction":"انژیوکت با پورت تزریق برند Provein , سایز 26G قطر خارجی سوزن 0 4 میلی متر","targetQty":1000,"targetPrice":10166,"targetDate":"1399/08/15","customer":"داروخانه  روزانه دكتر پناهي","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1399/08/15","actualCustomer":"داروخانه  روزانه دكتر پناهي","actualProduct":"آنژيوكت آبي provein سايز 22- پرژيان","actualQty":100,"actualPrice":10166},{"distributionNo":"87831460","invoiceNo":"326","imedIrc":"6815082912611428","sepidarIrc":"","imedProduct":"آنژیوکت","distinction":"انژیوکت با پورت تزریق برند Vanosafe سایز 14G قطر خارجی سوزن 1 5 میلی متر","targetQty":1000,"targetPrice":9278,"targetDate":"1399/05/07","customer":"بيمارستان بابك (شركت رايان طب معاصر)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1399/05/07","actualCustomer":"بيمارستان بابك (شركت رايان طب معاصر)","actualProduct":"آنژيوكت صورتي vanosafe سايز 20- پرژيان","actualQty":100,"actualPrice":9278},{"distributionNo":"87831460","invoiceNo":"329","imedIrc":"6381133533587227","sepidarIrc":"","imedProduct":"آنژیوکت","distinction":"انژیوکت با پورت تزریق برند Vanosafe سایز 20G قطر خارجی سوزن 0 7 میلی متر","targetQty":1000,"targetPrice":10166,"targetDate":"1399/05/07","customer":"درمانگاه صاحب كوثر","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1399/05/07","actualCustomer":"درمانگاه صاحب كوثر","actualProduct":"آنژيوكت صورتي vanosafe سايز 20- پرژيان","actualQty":100,"actualPrice":10166},{"distributionNo":"31423568","invoiceNo":"570","imedIrc":"8817925873682002","sepidarIrc":"","imedProduct":"لارنژیال ماسک","distinction":"یکبار مصرف چندبار مصرف یکبار مصرف سایز 5 جنس کاف PVC فنردار نیست جنس لوله PVC","targetQty":25,"targetPrice":65000,"targetDate":"1401/07/10","customer":"بيمارستان فوق تخصصي نور افشار","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1401/07/10","actualCustomer":"بيمارستان فوق تخصصي نور افشار","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":300,"actualPrice":65000},{"distributionNo":"31423568","invoiceNo":"577","imedIrc":"9474930915665651","sepidarIrc":"","imedProduct":"لارنژیال ماسک","distinction":"جنس کاف PVC جنس لوله PVC سایز 2 فنردار نیست یکبار مصرف چندبار مصرف یکبار مصرف","targetQty":24,"targetPrice":65000,"targetDate":"1401/07/11","customer":"بيمارستان فوق تخصصي نور افشار","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1401/07/11","actualCustomer":"بيمارستان فوق تخصصي نور افشار","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":250,"actualPrice":65000},{"distributionNo":"31423568","invoiceNo":"615","imedIrc":"3078637862180243","sepidarIrc":"","imedProduct":"لارنژیال ماسک","distinction":"یکبار مصرف چندبار مصرف یکبار مصرف جنس کاف PVC سایز 2 5 فنردار نیست جنس لوله PVC","targetQty":24,"targetPrice":65000,"targetDate":"1401/07/20","customer":"مركز جراحي محدود بهار(آتيه نگر اعتماد)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1401/07/20","actualCustomer":"مركز جراحي محدود بهار(آتيه نگر اعتماد)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":1000,"actualPrice":65000},{"distributionNo":"63601526","invoiceNo":"657","imedIrc":"9474930915665651","sepidarIrc":"","imedProduct":"لارنژیال ماسک","distinction":"جنس کاف PVC جنس لوله PVC سایز 2 فنردار نیست یکبار مصرف چندبار مصرف یکبار مصرف","targetQty":24,"targetPrice":528000,"targetDate":"1401/07/30","customer":"بيمارستان گلستان","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1401/07/30","actualCustomer":"بيمارستان گلستان","actualProduct":"ست بخيه (پانسمان)يكبار مصرف -14086-آسيا جراح پيشرو","actualQty":480,"actualPrice":528000},{"distributionNo":"63601526","invoiceNo":"614","imedIrc":"3078637862180243","sepidarIrc":"","imedProduct":"لارنژیال ماسک","distinction":"یکبار مصرف چندبار مصرف یکبار مصرف جنس کاف PVC سایز 2 5 فنردار نیست جنس لوله PVC","targetQty":24,"targetPrice":80795,"targetDate":"1401/07/20","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1401/07/20","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":910,"actualPrice":80795},{"distributionNo":"63601526","invoiceNo":"614","imedIrc":"8817925873682002","sepidarIrc":"","imedProduct":"لارنژیال ماسک","distinction":"یکبار مصرف چندبار مصرف یکبار مصرف سایز 5 جنس کاف PVC فنردار نیست جنس لوله PVC","targetQty":25,"targetPrice":80795,"targetDate":"1401/07/20","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1401/07/20","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":910,"actualPrice":80795},{"distributionNo":"99052241","invoiceNo":"128","imedIrc":"7327371415939123","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سرنگ یکبار مصرف 5 سی سی دو تکه لویر اسلیپ تعداد در کارتن 800 عدد","targetQty":24000,"targetPrice":22684,"targetDate":"1402/02/30","customer":"مركز قلب تهران","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/02/30","actualCustomer":"مركز قلب تهران","actualProduct":"سرنگ 5 سي سي سه تيكه  لوئراسليپ-وريد","actualQty":36000,"actualPrice":22684},{"distributionNo":"26038308","invoiceNo":"128","imedIrc":"9958380422673930","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز ۵cc تعداددر کارتن 800 عدد سوزن دارد","targetQty":36000,"targetPrice":22684,"targetDate":"1402/02/30","customer":"مركز قلب تهران","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/02/30","actualCustomer":"مركز قلب تهران","actualProduct":"سرنگ 5 سي سي سه تيكه  لوئراسليپ-وريد","actualQty":36000,"actualPrice":22684},{"distributionNo":"86172415","invoiceNo":"943","imedIrc":"3552550655613504","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف ۱۰ سی سی سه تکه لویر اسلیپ تعداد در کارتن 500 عدد سوزن دارد","targetQty":6500,"targetPrice":128260,"targetDate":"1402/10/03","customer":"شركت دارو تجهيز افلاك(بيمارستان پارسا)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/10/03","actualCustomer":"شركت دارو تجهيز افلاك(بيمارستان پارسا)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":250,"actualPrice":128260},{"distributionNo":"26388815","invoiceNo":"189","imedIrc":"7146880854864673","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئرلاک","distinction":"سرنگ 5 سی سی یکبار مصرف سه تکه لویرلاک","targetQty":4000,"targetPrice":24261,"targetDate":"1402/03/16","customer":"نوآوران حيات بخش ري(بيمارستان عدل قوه قضائيه)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/03/16","actualCustomer":"نوآوران حيات بخش ري(بيمارستان عدل قوه قضائيه)","actualProduct":"سرنگ 3 سي سي سه تيكه لوئرلاك -وريد","actualQty":6800,"actualPrice":24261},{"distributionNo":"51037054","invoiceNo":"946","imedIrc":"3552550655613504","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف ۱۰ سی سی سه تکه لویر اسلیپ تعداد در کارتن 500 عدد سوزن دارد","targetQty":20000,"targetPrice":145000,"targetDate":"1402/10/05","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/10/05","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":1820,"actualPrice":145000},{"distributionNo":"56959749","invoiceNo":"260","imedIrc":"9958380422673930","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز ۵cc تعداددر کارتن 800 عدد سوزن دارد","targetQty":16000,"targetPrice":119554,"targetDate":"1402/03/30","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/03/30","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":160,"actualPrice":119554},{"distributionNo":"72181489","invoiceNo":"946","imedIrc":"8343535877070023","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سرنگ یکبار مصرف 2 سی سی دو تکه لویر اسلیپ تعداد در کارتن 1300 عدد","targetQty":26000,"targetPrice":145000,"targetDate":"1402/10/05","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/10/05","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":1820,"actualPrice":145000},{"distributionNo":"76439735","invoiceNo":"1176","imedIrc":"8343535877070023","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سرنگ یکبار مصرف 2 سی سی دو تکه لویر اسلیپ تعداد در کارتن 1300 عدد","targetQty":3900,"targetPrice":155002,"targetDate":"1402/12/15","customer":"كاروفيدار تجهيز سلامت","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/12/15","actualCustomer":"كاروفيدار تجهيز سلامت","actualProduct":"سرنگ 50 سي سي سه تيكه لوئر اسليپ  -وريد","actualQty":1300,"actualPrice":155002},{"distributionNo":"77939333","invoiceNo":"260","imedIrc":"6261523070789274","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز 3cc تعداددر کارتن 1300عدد سوزن دارد","targetQty":29900,"targetPrice":119554,"targetDate":"1402/03/30","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/03/30","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":160,"actualPrice":119554},{"distributionNo":"89941240","invoiceNo":"423","imedIrc":"9958380422673930","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز ۵cc تعداددر کارتن 800 عدد سوزن دارد","targetQty":138400,"targetPrice":127350,"targetDate":"1402/05/15","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/05/15","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":227,"actualPrice":127350},{"distributionNo":"99155655","invoiceNo":"1170","imedIrc":"9081987941828561","sepidarIrc":"","imedProduct":"ماسک اکسیژن ساده","distinction":"سایز بزرگسال طول تیوب 2 جنس پی وی سی","targetQty":1000,"targetPrice":340000,"targetDate":"1402/12/14","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/12/14","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"ماسك نبولايزر بزرگسال_پرديس","actualQty":400,"actualPrice":340000},{"distributionNo":"79019246","invoiceNo":"701","imedIrc":"7675023388562245","sepidarIrc":"","imedProduct":"سرنگ انسولین سوزن متحرک لوئراسلیپ","distinction":"روش استریل ETO نوع سرنگ سه تکه نوع بسته بندی تکی فیلم و کاغذ سوزن دارد سایز سوزن گیج 27 سایز 1cc, U 100 کارتن 1500 عددی","targetQty":1500,"targetPrice":125825,"targetDate":"1402/07/19","customer":"بيمارستان وليعصر اقليد (شيراز)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/07/19","actualCustomer":"بيمارستان وليعصر اقليد (شيراز)","actualProduct":"گاز ساده 8 لا نخ نمره 20 10*10 (5 پدي) استريل- صانع طب","actualQty":23040,"actualPrice":125825},{"distributionNo":"89822027","invoiceNo":"1131","imedIrc":"3552550655613504","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف ۱۰ سی سی سه تکه لویر اسلیپ تعداد در کارتن 500 عدد سوزن دارد","targetQty":4000,"targetPrice":128260,"targetDate":"1402/12/05","customer":"شركت دارو تجهيز افلاك(بيمارستان پارسا)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/12/05","actualCustomer":"شركت دارو تجهيز افلاك(بيمارستان پارسا)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":750,"actualPrice":128260},{"distributionNo":"89822027","invoiceNo":"947","imedIrc":"3636778122632326","sepidarIrc":"","imedProduct":"سرنگ انسولین سوزن متحرک لوئراسلیپ","distinction":"سرنگ انسولین تعداد در جعبه و کارتن 1800","targetQty":1500,"targetPrice":33247,"targetDate":"1402/10/06","customer":"كلينيك دندانپزشكي مهرآويد","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1402/10/06","actualCustomer":"كلينيك دندانپزشكي مهرآويد","actualProduct":"سرنگ انسولين G30 داخلي -وريد","actualQty":1500,"actualPrice":33247},{"distributionNo":"15945563","invoiceNo":"339","imedIrc":"9081987941828561","sepidarIrc":"","imedProduct":"ماسک اکسیژن ساده","distinction":"سایز بزرگسال طول تیوب 2 جنس پی وی سی","targetQty":1000,"targetPrice":300000,"targetDate":"1403/04/17","customer":"صبا داروي ميلاد (بيمارستان محب مهر)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/04/17","actualCustomer":"صبا داروي ميلاد (بيمارستان محب مهر)","actualProduct":"پليت كوتر الكترو سرجيكال (دو لب بزرگسال 5 عددي)- فارمد پليمر رايان","actualQty":1000,"actualPrice":300000},{"distributionNo":"62187160","invoiceNo":"120","imedIrc":"8343535877070023","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سرنگ یکبار مصرف 2 سی سی دو تکه لویر اسلیپ تعداد در کارتن 1300 عدد","targetQty":39000,"targetPrice":45287,"targetDate":"1403/03/05","customer":"صبا داروي ميلاد (بيمارستان محب مهر)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/03/05","actualCustomer":"صبا داروي ميلاد (بيمارستان محب مهر)","actualProduct":"سرنگ 10 سي سي 3 تيكه  لوئراسليپ -وريد","actualQty":8000,"actualPrice":45287},{"distributionNo":"49022720","invoiceNo":"551","imedIrc":"9081987941828561","sepidarIrc":"","imedProduct":"ماسک اکسیژن ساده","distinction":"سایز بزرگسال طول تیوب 2 جنس پی وی سی","targetQty":3000,"targetPrice":400000,"targetDate":"1403/05/21","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/05/21","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"پليت كوتر دولبه بزرگسال 5 عددي-فارمد پليمر رايان(كد غيرفعال)","actualQty":3200,"actualPrice":400000},{"distributionNo":"49022720","invoiceNo":"396","imedIrc":"1037301553297623","sepidarIrc":"","imedProduct":"اکسیژن هوا آئروسل درمانی","distinction":"ماسک نبولایزر سایز بزرگسال با لوله رابط دو متری و محفظه 6 میلی لیتری","targetQty":1000,"targetPrice":350000,"targetDate":"1403/04/31","customer":"صبا داروي ميلاد(بيمارستان عرفان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/04/31","actualCustomer":"صبا داروي ميلاد(بيمارستان عرفان)","actualProduct":"ماسك اكسيژن ساده همراه با لوله رابط بزرگسال_پرديس","actualQty":1000,"actualPrice":350000},{"distributionNo":"25490865","invoiceNo":"206","imedIrc":"2314166648695637","sepidarIrc":"","imedProduct":"لارنژیال ماسک","distinction":"فنردار نیست یکبار مصرف چندبار مصرف یکبار مصرف جنس لوله Silicone جنس کاف سیلیکون مایع سایز 3","targetQty":20,"targetPrice":143000,"targetDate":"1403/03/24","customer":"مركزجراحي آذر","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/03/24","actualCustomer":"مركزجراحي آذر","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":500,"actualPrice":143000},{"distributionNo":"25490865","invoiceNo":"216","imedIrc":"2559071486577149","sepidarIrc":"","imedProduct":"لارنژیال ماسک","distinction":"جنس کاف سیلیکون مایع جنس لوله Silicone فنردار نیست یکبار مصرف چندبار مصرف یکبار مصرف سایز 4","targetQty":250,"targetPrice":143000,"targetDate":"1403/03/24","customer":"شركت دارو تجهيز افلاك(بيمارستان پارسا)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/03/24","actualCustomer":"شركت دارو تجهيز افلاك(بيمارستان پارسا)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":250,"actualPrice":143000},{"distributionNo":"56178627","invoiceNo":"328","imedIrc":"5195744288175677","sepidarIrc":"","imedProduct":"پانسمان عمومی","distinction":"چسب پانسمان اماده ضد اب سایز 10cmx10cm مدلPW1010","targetQty":800,"targetPrice":156000,"targetDate":"1403/04/14","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/04/14","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"پانسمان آماده 6*8 شيشه ايي - مديكس","actualQty":165,"actualPrice":156000},{"distributionNo":"59860283","invoiceNo":"1218","imedIrc":"1149205395887476","sepidarIrc":"","imedProduct":"سرنگ گاواژ","distinction":"سرنگ گاواژ 60 50 سی سی سه تکه","targetQty":32500,"targetPrice":178252,"targetDate":"1403/09/28","customer":"مركز آموزشي درماني شهيد دكتر بهشتي قم","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/09/28","actualCustomer":"مركز آموزشي درماني شهيد دكتر بهشتي قم","actualProduct":"سرنگ گاواژ- وريد","actualQty":1040,"actualPrice":178252},{"distributionNo":"79117634","invoiceNo":"327","imedIrc":"2481714688157166","sepidarIrc":"","imedProduct":"پانسمان پروانه ای","distinction":"چسب پانسمان انژوکت نان واون سایز 6cmx8cm مدل IV68n","targetQty":10000,"targetPrice":28000,"targetDate":"1403/04/14","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/04/14","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"صفربند آنژيوكت _طب گستران مهر افرند","actualQty":17200,"actualPrice":28000},{"distributionNo":"84636993","invoiceNo":"671","imedIrc":"3552550655613504","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف ۱۰ سی سی سه تکه لویر اسلیپ تعداد در کارتن 500 عدد سوزن دارد","targetQty":100000,"targetPrice":161590,"targetDate":"1403/06/17","customer":"صبا دارو ميلاد (داروخانه بيمارستان تهران)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/06/17","actualCustomer":"صبا دارو ميلاد (داروخانه بيمارستان تهران)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":227,"actualPrice":161590},{"distributionNo":"29224196","invoiceNo":"324","imedIrc":"7166515284495397","sepidarIrc":"","imedProduct":"مدار تنفسی ونتیلاتور","distinction":"سایز قطر 15 طول 160 چمبر چمبر ندارد جنس PVC یکبار مصرف چند بار مصرف یکبار مصرف سیم حرارت ندارد تعداد تله اب 2","targetQty":40,"targetPrice":123500,"targetDate":"1403/04/14","customer":"درمانگاه شبانه روزي اباصالح خاوران","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/04/14","actualCustomer":"درمانگاه شبانه روزي اباصالح خاوران","actualProduct":"دستكش يكبار مصرف سلفون- آلفا پلاست","actualQty":100,"actualPrice":123500},{"distributionNo":"29224196","invoiceNo":"396","imedIrc":"1037301553297623","sepidarIrc":"","imedProduct":"اکسیژن هوا آئروسل درمانی","distinction":"ماسک نبولایزر سایز بزرگسال با لوله رابط دو متری و محفظه 6 میلی لیتری","targetQty":1000,"targetPrice":690000,"targetDate":"1403/04/31","customer":"صبا داروي ميلاد(بيمارستان عرفان)","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1403/04/31","actualCustomer":"صبا داروي ميلاد(بيمارستان عرفان)","actualProduct":"ماسك نبولايزر بزرگسال_پرديس","actualQty":105,"actualPrice":690000},{"distributionNo":"95033768","invoiceNo":"671","imedIrc":"3552550655613504","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف ۱۰ سی سی سه تکه لویر اسلیپ تعداد در کارتن 500 عدد سوزن دارد","targetQty":100000,"targetPrice":161590,"targetDate":"1403/06/17","customer":"صبا دارو ميلاد (داروخانه بيمارستان تهران)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/06/17","actualCustomer":"صبا دارو ميلاد (داروخانه بيمارستان تهران)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":227,"actualPrice":161590},{"distributionNo":"51196945","invoiceNo":"572","imedIrc":"2369106074063831","sepidarIrc":"","imedProduct":"ماسک ونچوری","distinction":"طول تیوب 2 سایز بزرگسال تعداد کانکتورهای اکسیژن رسانی 6 جنس پی وی سی","targetQty":150,"targetPrice":348400,"targetDate":"1403/05/25","customer":"بيمارستان سوم شعبان دماوند","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/05/25","actualCustomer":"بيمارستان سوم شعبان دماوند","actualProduct":"پليت الكترو سرجيكال(تك لب بزرگسال )- فارمد پليمر رايان","actualQty":200,"actualPrice":348400},{"distributionNo":"19785864","invoiceNo":"711","imedIrc":"8343535877070023","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سرنگ یکبار مصرف 2 سی سی دو تکه لویر اسلیپ تعداد در کارتن 1300 عدد","targetQty":39000,"targetPrice":45287,"targetDate":"1403/06/25","customer":"برومند سعيد","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/06/25","actualCustomer":"برومند سعيد","actualProduct":"سرنگ10 سي سي سه تكه لوئرلاك-وريد","actualQty":2500,"actualPrice":45287},{"distributionNo":"35975823","invoiceNo":"716","imedIrc":"3552550655613504","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف ۱۰ سی سی سه تکه لویر اسلیپ تعداد در کارتن 500 عدد سوزن دارد","targetQty":100000,"targetPrice":178252,"targetDate":"1403/06/25","customer":"برومند سعيد","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/06/25","actualCustomer":"برومند سعيد","actualProduct":"سرنگ 50 سي سي  سه تيكه لوئرلاك - وريد","actualQty":650,"actualPrice":178252},{"distributionNo":"37990212","invoiceNo":"743","imedIrc":"9958380422673930","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز ۵cc تعداددر کارتن 800 عدد سوزن دارد","targetQty":32000,"targetPrice":161590,"targetDate":"1403/06/28","customer":"مهر درمان نيكان (بيمارستان نيكان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/06/28","actualCustomer":"مهر درمان نيكان (بيمارستان نيكان)","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":910,"actualPrice":161590},{"distributionNo":"51151751","invoiceNo":"1230","imedIrc":"9958380422673930","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز ۵cc تعداددر کارتن 800 عدد سوزن دارد","targetQty":24000,"targetPrice":32025,"targetDate":"1403/09/29","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/09/29","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 5 سي سي سه تيكه لوئرلاك-وريد","actualQty":6060,"actualPrice":32025},{"distributionNo":"31544014","invoiceNo":"849","imedIrc":"1037301553297623","sepidarIrc":"","imedProduct":"اکسیژن هوا آئروسل درمانی","distinction":"ماسک نبولایزر سایز بزرگسال با لوله رابط دو متری و محفظه 6 میلی لیتری","targetQty":150,"targetPrice":350000,"targetDate":"1403/07/16","customer":"صبا داروي ميلاد (بيمارستان محب مهر)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/07/16","actualCustomer":"صبا داروي ميلاد (بيمارستان محب مهر)","actualProduct":"ماسك اكسيژن ساده همراه با لوله رابط بزرگسال_پرديس","actualQty":214,"actualPrice":350000},{"distributionNo":"31544014","invoiceNo":"907","imedIrc":"1126168150059649","sepidarIrc":"","imedProduct":"تی پیس اکسی‍‍ژن/ریکاوری/ونچوری","distinction":"محصول با 6 دیلوتر 24% تا 50% و یک لوله رابط اکسیژن و قطعه تی شکل","targetQty":50,"targetPrice":280800,"targetDate":"1403/07/26","customer":"بيمارستان سوم شعبان دماوند","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/07/26","actualCustomer":"بيمارستان سوم شعبان دماوند","actualProduct":"ماسك اكسيژن ساده همراه با لوله رابط اطفال_پرديس","actualQty":100,"actualPrice":280800},{"distributionNo":"31544014","invoiceNo":"930","imedIrc":"2314166648695637","sepidarIrc":"","imedProduct":"لارنژیال ماسک","distinction":"فنردار نیست یکبار مصرف چندبار مصرف یکبار مصرف جنس لوله Silicone جنس کاف سیلیکون مایع سایز 3","targetQty":500,"targetPrice":143000,"targetDate":"1403/07/30","customer":"مركزجراحي آذر","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/07/30","actualCustomer":"مركزجراحي آذر","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":500,"actualPrice":143000},{"distributionNo":"31544014","invoiceNo":"917","imedIrc":"2369106074063831","sepidarIrc":"","imedProduct":"ماسک ونچوری","distinction":"طول تیوب 2 سایز بزرگسال تعداد کانکتورهای اکسیژن رسانی 6 جنس پی وی سی","targetQty":100,"targetPrice":350000,"targetDate":"1403/07/28","customer":"صبا داروي ميلاد (بيمارستان محب مهر)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/07/28","actualCustomer":"صبا داروي ميلاد (بيمارستان محب مهر)","actualProduct":"ماسك اكسيژن ساده بزرگسال - سرامد طب","actualQty":100,"actualPrice":350000},{"distributionNo":"31544014","invoiceNo":"862","imedIrc":"2559071486577149","sepidarIrc":"","imedProduct":"لارنژیال ماسک","distinction":"جنس کاف سیلیکون مایع جنس لوله Silicone فنردار نیست یکبار مصرف چندبار مصرف یکبار مصرف سایز 4","targetQty":500,"targetPrice":161590,"targetDate":"1403/07/16","customer":"داروخانه روزانه دكتر وهاب آقائي","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/07/16","actualCustomer":"داروخانه روزانه دكتر وهاب آقائي","actualProduct":"كاور دسته چراغ يكبار مصرف 1190 - آسيا جراح پيشرو","actualQty":682,"actualPrice":161590},{"distributionNo":"98377876","invoiceNo":"1093","imedIrc":"4747326544788685","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 7","targetQty":2450,"targetPrice":172000,"targetDate":"1403/08/28","customer":"بيمارستان امام رضا (ع) - قم","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1403/08/28","actualCustomer":"بيمارستان امام رضا (ع) - قم","actualProduct":"دستكش جراحي بدون پودر سايز 7 مدل NovaSoft- آتي پي","actualQty":3200,"actualPrice":172000},{"distributionNo":"97653723","invoiceNo":"1230","imedIrc":"9958380422673930","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز ۵cc تعداددر کارتن 800 عدد سوزن دارد","targetQty":24000,"targetPrice":32025,"targetDate":"1403/09/29","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/09/29","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 5 سي سي سه تيكه لوئرلاك-وريد","actualQty":6060,"actualPrice":32025},{"distributionNo":"20827538","invoiceNo":"1401","imedIrc":"2573478291422458","sepidarIrc":"","imedProduct":"کارتریج استپلر لاپاروسکوپی","distinction":"کارتریج با تیغه ی برش بدون تیغه ی برش کارتریج با تیغه ی برش قابلیت چرخش غیر قابل چرخش قابلیت چرخش ارتفاع سوزن باز 3 5 سایز طول کارتریج 60","targetQty":6,"targetPrice":30919598,"targetDate":"1403/11/16","customer":"صبا داروي ميلاد (بيمارستان محب مهر)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/11/16","actualCustomer":"صبا داروي ميلاد (بيمارستان محب مهر)","actualProduct":"كارتريج استپلر 60رنگ بنفش-SRC-DER60X4.0-نوآوران درمان اطلس","actualQty":300,"actualPrice":30919598},{"distributionNo":"52109243","invoiceNo":"1230","imedIrc":"9958380422673930","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز ۵cc تعداددر کارتن 800 عدد سوزن دارد","targetQty":24000,"targetPrice":45287,"targetDate":"1403/09/29","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/09/29","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 10 سي سي 3 تيكه  لوئراسليپ -وريد","actualQty":1893,"actualPrice":45287},{"distributionNo":"53053529","invoiceNo":"1230","imedIrc":"6261523070789274","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز 3cc تعداددر کارتن 1300عدد سوزن دارد","targetQty":13000,"targetPrice":45287,"targetDate":"1403/09/29","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/09/29","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 10 سي سي 3 تيكه  لوئراسليپ -وريد","actualQty":1893,"actualPrice":45287},{"distributionNo":"64126388","invoiceNo":"1230","imedIrc":"9958380422673930","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز ۵cc تعداددر کارتن 800 عدد سوزن دارد","targetQty":16000,"targetPrice":45287,"targetDate":"1403/09/29","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/09/29","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 10 سي سي 3 تيكه  لوئراسليپ -وريد","actualQty":1893,"actualPrice":45287},{"distributionNo":"48403737","invoiceNo":"1268","imedIrc":"8343535877070023","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سرنگ یکبار مصرف 2 سی سی دو تکه لویر اسلیپ تعداد در کارتن 1300 عدد","targetQty":6500,"targetPrice":84670,"targetDate":"1403/10/05","customer":"خدمات درماني آواي شفاياب (بيمارستان شهيد مفتح ورامين)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/10/05","actualCustomer":"خدمات درماني آواي شفاياب (بيمارستان شهيد مفتح ورامين)","actualProduct":"سرنگ 20 سي سي 3 تيكه  لوئرلاك -وريد","actualQty":250,"actualPrice":84670},{"distributionNo":"78364381","invoiceNo":"1230","imedIrc":"9958380422673930","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز ۵cc تعداددر کارتن 800 عدد سوزن دارد","targetQty":57600,"targetPrice":45287,"targetDate":"1403/09/29","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/09/29","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 10 سي سي 3 تيكه  لوئراسليپ -وريد","actualQty":1893,"actualPrice":45287},{"distributionNo":"92373750","invoiceNo":"1230","imedIrc":"6261523070789274","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز 3cc تعداددر کارتن 1300عدد سوزن دارد","targetQty":260000,"targetPrice":84670,"targetDate":"1403/09/29","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/09/29","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 20 سي سي 3 تيكه لوئر اسليپ- وريد","actualQty":454,"actualPrice":84670},{"distributionNo":"38825700","invoiceNo":"1230","imedIrc":"9958380422673930","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز ۵cc تعداددر کارتن 800 عدد سوزن دارد","targetQty":310400,"targetPrice":84670,"targetDate":"1403/09/29","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/09/29","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 20 سي سي 3 تيكه لوئر اسليپ- وريد","actualQty":454,"actualPrice":84670},{"distributionNo":"40092547","invoiceNo":"1236","imedIrc":"6833507659291561","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئرلاک","distinction":"سرنگ 3 سی سی یکبار مصرف سه تکه لویرلاک","targetQty":19500,"targetPrice":32025,"targetDate":"1403/09/29","customer":"صبا داروي ميلاد (بيمارستان محب مهر)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/09/29","actualCustomer":"صبا داروي ميلاد (بيمارستان محب مهر)","actualProduct":"سرنگ 5 سي سي سه تيكه لوئرلاك-وريد","actualQty":27272,"actualPrice":32025},{"distributionNo":"81680159","invoiceNo":"1268","imedIrc":"3552550655613504","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف ۱۰ سی سی سه تکه لویر اسلیپ تعداد در کارتن 500 عدد سوزن دارد","targetQty":47500,"targetPrice":84670,"targetDate":"1403/10/05","customer":"خدمات درماني آواي شفاياب (بيمارستان شهيد مفتح ورامين)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/10/05","actualCustomer":"خدمات درماني آواي شفاياب (بيمارستان شهيد مفتح ورامين)","actualProduct":"سرنگ 20 سي سي 3 تيكه  لوئرلاك -وريد","actualQty":250,"actualPrice":84670},{"distributionNo":"71950017","invoiceNo":"1268","imedIrc":"3552550655613504","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف ۱۰ سی سی سه تکه لویر اسلیپ تعداد در کارتن 500 عدد سوزن دارد","targetQty":400000,"targetPrice":84670,"targetDate":"1403/10/05","customer":"خدمات درماني آواي شفاياب (بيمارستان شهيد مفتح ورامين)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1403/10/05","actualCustomer":"خدمات درماني آواي شفاياب (بيمارستان شهيد مفتح ورامين)","actualProduct":"سرنگ 20 سي سي 3 تيكه  لوئرلاك -وريد","actualQty":250,"actualPrice":84670},{"distributionNo":"77358477","invoiceNo":"43","imedIrc":"9386557479526626","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 8","targetQty":2500,"targetPrice":250000,"targetDate":"1404/07/23","customer":"داروخانه بيمارستان بوعلي","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1404/07/23","actualCustomer":"داروخانه بيمارستان بوعلي","actualProduct":"دستكش جراحي لاتكس بدون پودر گاماتكس(50*8) سايز 7-حرير","actualQty":800,"actualPrice":250000},{"distributionNo":"80825763","invoiceNo":"43","imedIrc":"9386557479526626","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 8","targetQty":2500,"targetPrice":250000,"targetDate":"1404/07/23","customer":"داروخانه بيمارستان بوعلي","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1404/07/23","actualCustomer":"داروخانه بيمارستان بوعلي","actualProduct":"دستكش جراحي لاتكس بدون پودر گاماتكس(50*8) سايز 7-حرير","actualQty":800,"actualPrice":250000},{"distributionNo":"59420994","invoiceNo":"146","imedIrc":"1469709498048131","sepidarIrc":"","imedProduct":"ست سرم تحت سیستم جاذبه","distinction":"انتهای لویرلاک یا لویر اسلیپ لویرلاک سایز طول تیوب 150cm بسته بندی medical pe packing کانکتور لویرلاک یا لویر اسلیپ یا لویر روتیت لویرلاک","targetQty":64000,"targetPrice":114304,"targetDate":"1404/08/28","customer":"داروخانه بيمارستان هاجر","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/08/28","actualCustomer":"داروخانه بيمارستان هاجر","actualProduct":"سرنگ 20 سي سي 3 تيكه  لوئرلاك -وريد","actualQty":416,"actualPrice":114304},{"distributionNo":"42396439","invoiceNo":"146","imedIrc":"1469709498048131","sepidarIrc":"","imedProduct":"ست سرم تحت سیستم جاذبه","distinction":"انتهای لویرلاک یا لویر اسلیپ لویرلاک سایز طول تیوب 150cm بسته بندی medical pe packing کانکتور لویرلاک یا لویر اسلیپ یا لویر روتیت لویرلاک","targetQty":36000,"targetPrice":114304,"targetDate":"1404/08/28","customer":"داروخانه بيمارستان هاجر","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/08/28","actualCustomer":"داروخانه بيمارستان هاجر","actualProduct":"سرنگ 20 سي سي 3 تيكه  لوئرلاك -وريد","actualQty":416,"actualPrice":114304},{"distributionNo":"36593133","invoiceNo":"43","imedIrc":"5473225633113874","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 6 5","targetQty":1000,"targetPrice":250000,"targetDate":"1404/07/23","customer":"داروخانه بيمارستان بوعلي","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1404/07/23","actualCustomer":"داروخانه بيمارستان بوعلي","actualProduct":"دستكش جراحي لاتكس بدون پودر گاماتكس(50*8) سايز 7.5-حرير","actualQty":800,"actualPrice":250000},{"distributionNo":"36593133","invoiceNo":"52","imedIrc":"4747326544788685","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 7","targetQty":3000,"targetPrice":253750,"targetDate":"1404/07/26","customer":"خدمات درماني آواي شفاياب (بيمارستان لقمان)","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1404/07/26","actualCustomer":"خدمات درماني آواي شفاياب (بيمارستان لقمان)","actualProduct":"دستكش جراحي لاتكس بدون پودر گاماتكس(50*8) سايز 7-حرير","actualQty":4400,"actualPrice":253750},{"distributionNo":"36593133","invoiceNo":"52","imedIrc":"9386557479526626","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 8","targetQty":3000,"targetPrice":253750,"targetDate":"1404/07/26","customer":"خدمات درماني آواي شفاياب (بيمارستان لقمان)","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1404/07/26","actualCustomer":"خدمات درماني آواي شفاياب (بيمارستان لقمان)","actualProduct":"دستكش جراحي لاتكس بدون پودر گاماتكس(50*8) سايز 7-حرير","actualQty":4400,"actualPrice":253750},{"distributionNo":"36593133","invoiceNo":"52","imedIrc":"9700152275092681","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 7 5","targetQty":4000,"targetPrice":253750,"targetDate":"1404/07/26","customer":"خدمات درماني آواي شفاياب (بيمارستان لقمان)","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1404/07/26","actualCustomer":"خدمات درماني آواي شفاياب (بيمارستان لقمان)","actualProduct":"دستكش جراحي لاتكس بدون پودر گاماتكس(50*8) سايز 7.5-حرير","actualQty":2800,"actualPrice":253750},{"distributionNo":"10241368","invoiceNo":"52","imedIrc":"4747326544788685","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 7","targetQty":1500,"targetPrice":253750,"targetDate":"1404/07/26","customer":"خدمات درماني آواي شفاياب (بيمارستان لقمان)","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1404/07/26","actualCustomer":"خدمات درماني آواي شفاياب (بيمارستان لقمان)","actualProduct":"دستكش جراحي لاتكس بدون پودر گاماتكس(50*8) سايز 7-حرير","actualQty":4400,"actualPrice":253750},{"distributionNo":"10241368","invoiceNo":"1979","imedIrc":"9700152275092681","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 7 5","targetQty":1500,"targetPrice":374900,"targetDate":"1404/06/18","customer":"صبا داروي ميلاد (بيمارستان محب مهر)","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1404/06/18","actualCustomer":"صبا داروي ميلاد (بيمارستان محب مهر)","actualProduct":"دستكش جراحي بدون پودر سايز 7 مدل NovaSoft- آتي پي","actualQty":1500,"actualPrice":374900},{"distributionNo":"10241368","invoiceNo":"1979","imedIrc":"5473225633113874","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 6 5","targetQty":2500,"targetPrice":374900,"targetDate":"1404/06/18","customer":"صبا داروي ميلاد (بيمارستان محب مهر)","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1404/06/18","actualCustomer":"صبا داروي ميلاد (بيمارستان محب مهر)","actualProduct":"دستكش جراحي بدون پودر سايز 7.5 مدل NovaSoft- آتي پي","actualQty":3850,"actualPrice":374900},{"distributionNo":"10241368","invoiceNo":"1979","imedIrc":"9386557479526626","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 8","targetQty":1500,"targetPrice":374900,"targetDate":"1404/06/18","customer":"صبا داروي ميلاد (بيمارستان محب مهر)","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1404/06/18","actualCustomer":"صبا داروي ميلاد (بيمارستان محب مهر)","actualProduct":"دستكش جراحي بدون پودر سايز 8 Nova Soft- آتي پي","actualQty":1500,"actualPrice":374900},{"distributionNo":"24849648","invoiceNo":"113","imedIrc":"4747326544788685","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 7","targetQty":1500,"targetPrice":374900,"targetDate":"1404/08/14","customer":"بيمارستان فوق تخصصي ساسان","status":"تطبیق دقیق","sourceYear":"Sepidar_All","actualDate":"1404/08/14","actualCustomer":"بيمارستان فوق تخصصي ساسان","actualProduct":"دستكش جراحي بدون پودر سايز 7 مدل NovaSoft- آتي پي","actualQty":1500,"actualPrice":374900},{"distributionNo":"24849648","invoiceNo":"306","imedIrc":"9700152275092681","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 7 5","targetQty":1500,"targetPrice":295000,"targetDate":"1404/10/07","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1404/10/07","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"دستكش جراحي لاتكس- ديسپومد- سايز 6.5","actualQty":2000,"actualPrice":295000},{"distributionNo":"24849648","invoiceNo":"306","imedIrc":"9386557479526626","sepidarIrc":"","imedProduct":"دستکش جراحی لاتکس","distinction":"دستکش جراحی بدون پودر سایز 8","targetQty":1500,"targetPrice":295000,"targetDate":"1404/10/07","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1404/10/07","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"دستكش جراحي لاتكس ديسپومد- سايز 7","actualQty":2000,"actualPrice":295000},{"distributionNo":"69470209","invoiceNo":"146","imedIrc":"6591356984762860","sepidarIrc":"","imedProduct":"میکروست","distinction":"سایز 100 mil حجم بورت 100 کانکتور لویرلاک یا لویر اسلیپ لویرلاک طول تیوب 30cm+150cm+50cm=230cm","targetQty":2000,"targetPrice":61138,"targetDate":"1404/08/28","customer":"داروخانه بيمارستان هاجر","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/08/28","actualCustomer":"داروخانه بيمارستان هاجر","actualProduct":"سرنگ10 سي سي سه تكه لوئرلاك-وريد","actualQty":416,"actualPrice":61138},{"distributionNo":"31333909","invoiceNo":"122","imedIrc":"8382202231363431","sepidarIrc":"","imedProduct":"مش واژینال","distinction":"تامپون واژینال ساده بدون نشان رادیوگرافی","targetQty":200,"targetPrice":354000,"targetDate":"1404/08/19","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/08/19","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"مش واژينال استريل باريوم دار","actualQty":720,"actualPrice":354000},{"distributionNo":"31333909","invoiceNo":"542","imedIrc":"3115011993134206","sepidarIrc":"","imedProduct":"کاور دوربین","distinction":"This cover is used for all types of camera include laparoscopy, endoscopy, cyctoscopy , ,etc","targetQty":700,"targetPrice":836200,"targetDate":"1404/11/29","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/11/29","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"كاور دوربين اطلس","actualQty":454,"actualPrice":836200},{"distributionNo":"64347193","invoiceNo":"146","imedIrc":"6591356984762860","sepidarIrc":"","imedProduct":"میکروست","distinction":"سایز 100 mil حجم بورت 100 کانکتور لویرلاک یا لویر اسلیپ لویرلاک طول تیوب 30cm+150cm+50cm=230cm","targetQty":2600,"targetPrice":61138,"targetDate":"1404/08/28","customer":"داروخانه بيمارستان هاجر","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/08/28","actualCustomer":"داروخانه بيمارستان هاجر","actualProduct":"سرنگ10 سي سي سه تكه لوئرلاك-وريد","actualQty":416,"actualPrice":61138},{"distributionNo":"78403754","invoiceNo":"146","imedIrc":"6591356984762860","sepidarIrc":"","imedProduct":"میکروست","distinction":"سایز 100 mil حجم بورت 100 کانکتور لویرلاک یا لویر اسلیپ لویرلاک طول تیوب 30cm+150cm+50cm=230cm","targetQty":2600,"targetPrice":43233,"targetDate":"1404/08/28","customer":"داروخانه بيمارستان هاجر","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/08/28","actualCustomer":"داروخانه بيمارستان هاجر","actualProduct":"سرنگ 5 سي سي سه تيكه لوئرلاك-وريد","actualQty":416,"actualPrice":43233},{"distributionNo":"84934522","invoiceNo":"630","imedIrc":"3700055058542186","sepidarIrc":"","imedProduct":"الکترود یکبارمصرف الکتروکاردیوگرافی","distinction":"چست الکترود سایز 5 5 سانتی متر کمپانی بی اس اس","targetQty":50,"targetPrice":4657500,"targetDate":"1404/12/18","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/12/18","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"رول ملحفه ساده عرض 60 سانتي مترگرماژ 17- 40متري-فراز آسا تجارت پارس","actualQty":464,"actualPrice":4657500},{"distributionNo":"29514440","invoiceNo":"60","imedIrc":"1350533613963688","sepidarIrc":"","imedProduct":"ست سرم تحت سیستم جاذبه","distinction":"بسته بندی 1pc poly bag انتهای لویرلاک یا لویر اسلیپ لویرلاک کانکتور لویرلاک یا لویر اسلیپ یا لویر روتیت لویر اسلیپ سایز Fluid filter pore nominal diameter 15µm , air filter pore nominal diameter 0 5µm طول تیوب 150 cm","targetQty":50000,"targetPrice":34936,"targetDate":"1404/07/27","customer":"بيمارستان تخصصي و فوق تخصصي چشم پزشكي بينا","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/07/27","actualCustomer":"بيمارستان تخصصي و فوق تخصصي چشم پزشكي بينا","actualProduct":"سرنگ 2 سي سي دو تيكه لوئر اسليپ - وريد","actualQty":355,"actualPrice":34936},{"distributionNo":"83814334","invoiceNo":"60","imedIrc":"1350533613963688","sepidarIrc":"","imedProduct":"ست سرم تحت سیستم جاذبه","distinction":"بسته بندی 1pc poly bag انتهای لویرلاک یا لویر اسلیپ لویرلاک کانکتور لویرلاک یا لویر اسلیپ یا لویر روتیت لویر اسلیپ سایز Fluid filter pore nominal diameter 15µm , air filter pore nominal diameter 0 5µm طول تیوب 150 cm","targetQty":50000,"targetPrice":34936,"targetDate":"1404/07/27","customer":"بيمارستان تخصصي و فوق تخصصي چشم پزشكي بينا","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/07/27","actualCustomer":"بيمارستان تخصصي و فوق تخصصي چشم پزشكي بينا","actualProduct":"سرنگ 2 سي سي دو تيكه لوئر اسليپ - وريد","actualQty":355,"actualPrice":34936},{"distributionNo":"64002511","invoiceNo":"54","imedIrc":"6693329143658167","sepidarIrc":"","imedProduct":"آنژیوکت","distinction":"انژیوکت دارای بال و پورت تزریق سایز 20 G برند Provein","targetQty":1000,"targetPrice":129600,"targetDate":"1404/07/27","customer":"داروخانه روزانه ارم","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/07/27","actualCustomer":"داروخانه روزانه ارم","actualProduct":"آنژيوكت لارس provein صورتي سايز 20- سگال كالاي ياران","actualQty":1000,"actualPrice":129600},{"distributionNo":"48501768","invoiceNo":"146","imedIrc":"9440893851452797","sepidarIrc":"","imedProduct":"میکروست","distinction":"سایز 0 طول تیوب 210CM حجم بورت 100 کانکتور لویرلاک یا لویر اسلیپ لویرلاک","targetQty":5000,"targetPrice":43233,"targetDate":"1404/08/28","customer":"داروخانه بيمارستان هاجر","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/08/28","actualCustomer":"داروخانه بيمارستان هاجر","actualProduct":"سرنگ 5 سي سي سه تيكه لوئرلاك-وريد","actualQty":416,"actualPrice":43233},{"distributionNo":"97777260","invoiceNo":"146","imedIrc":"1238305487564687","sepidarIrc":"","imedProduct":"ست سرم تحت سیستم جاذبه","distinction":"سایز 150 cm کانکتور لویرلاک یا لویر اسلیپ یا لویر روتیت لویرلاک انتهای لویرلاک یا لویر اسلیپ لویرلاک طول تیوب 150 cm بسته بندی یک عدد در پک پلاستیکی استریل شده 210 در 88 میلی متر","targetQty":100000,"targetPrice":39303,"targetDate":"1404/08/28","customer":"داروخانه بيمارستان هاجر","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/08/28","actualCustomer":"داروخانه بيمارستان هاجر","actualProduct":"سرنگ 3 سي سي سه تيكه لوئرلاك -وريد","actualQty":416,"actualPrice":39303},{"distributionNo":"81521417","invoiceNo":"146","imedIrc":"9440893851452797","sepidarIrc":"","imedProduct":"میکروست","distinction":"سایز 0 طول تیوب 210CM حجم بورت 100 کانکتور لویرلاک یا لویر اسلیپ لویرلاک","targetQty":5000,"targetPrice":39303,"targetDate":"1404/08/28","customer":"داروخانه بيمارستان هاجر","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/08/28","actualCustomer":"داروخانه بيمارستان هاجر","actualProduct":"سرنگ 3 سي سي سه تيكه لوئرلاك -وريد","actualQty":416,"actualPrice":39303},{"distributionNo":"47903156","invoiceNo":"542","imedIrc":"3115011993134206","sepidarIrc":"","imedProduct":"کاور دوربین","distinction":"This cover is used for all types of camera include laparoscopy, endoscopy, cyctoscopy , ,etc","targetQty":1000,"targetPrice":836200,"targetDate":"1404/11/29","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/11/29","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"كاور دوربين اطلس","actualQty":454,"actualPrice":836200},{"distributionNo":"76111086","invoiceNo":"165","imedIrc":"6969088079628416","sepidarIrc":"","imedProduct":"کاور c-arm","distinction":"کاور یکبار مصرف فلوروسکوپی 2 تکه","targetQty":120,"targetPrice":561875,"targetDate":"1404/09/02","customer":"داروخانه روزانه دكتر عليرضا كرمي","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/09/02","actualCustomer":"داروخانه روزانه دكتر عليرضا كرمي","actualProduct":"گان تك بيمار يكبار مصرف گرماژ 38 قد 120- فراز آسا تجارت پارس","actualQty":400,"actualPrice":561875},{"distributionNo":"87433003","invoiceNo":"385","imedIrc":"6591356984762860","sepidarIrc":"","imedProduct":"میکروست","distinction":"سایز 100 mil حجم بورت 100 کانکتور لویرلاک یا لویر اسلیپ لویرلاک طول تیوب 30cm+150cm+50cm=230cm","targetQty":5000,"targetPrice":142880,"targetDate":"1404/10/22","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/10/22","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 20 سي سي 3 تيكه لوئر اسليپ- وريد","actualQty":480,"actualPrice":142880},{"distributionNo":"56695174","invoiceNo":"546","imedIrc":"9985520330661717","sepidarIrc":"","imedProduct":"ست سرم تحت سیستم جاذبه","distinction":"کانکتور لویرلاک یا لویر اسلیپ یا لویر روتیت لویرلاک انتهای لویرلاک یا لویر اسلیپ لویرلاک طول تیوب 1500mm بسته بندی یک عدد در بسته بندی تکی سترون شده 20 عدد بسته تکی در بسته بزرگ 500 بسته در کارتن سایز 21G","targetQty":10000,"targetPrice":142880,"targetDate":"1404/11/30","customer":"داروخانه روزانه داخلي بيمارستان تنديس","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/11/30","actualCustomer":"داروخانه روزانه داخلي بيمارستان تنديس","actualProduct":"سرنگ 20 سي سي 3 تيكه  لوئرلاك -وريد","actualQty":1636,"actualPrice":142880},{"distributionNo":"57044409","invoiceNo":"546","imedIrc":"9985520330661717","sepidarIrc":"","imedProduct":"ست سرم تحت سیستم جاذبه","distinction":"کانکتور لویرلاک یا لویر اسلیپ یا لویر روتیت لویرلاک انتهای لویرلاک یا لویر اسلیپ لویرلاک طول تیوب 1500mm بسته بندی یک عدد در بسته بندی تکی سترون شده 20 عدد بسته تکی در بسته بزرگ 500 بسته در کارتن سایز 21G","targetQty":10000,"targetPrice":142880,"targetDate":"1404/11/30","customer":"داروخانه روزانه داخلي بيمارستان تنديس","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/11/30","actualCustomer":"داروخانه روزانه داخلي بيمارستان تنديس","actualProduct":"سرنگ 20 سي سي 3 تيكه  لوئرلاك -وريد","actualQty":1636,"actualPrice":142880},{"distributionNo":"96839872","invoiceNo":"606","imedIrc":"9985520330661717","sepidarIrc":"","imedProduct":"ست سرم تحت سیستم جاذبه","distinction":"کانکتور لویرلاک یا لویر اسلیپ یا لویر روتیت لویرلاک انتهای لویرلاک یا لویر اسلیپ لویرلاک طول تیوب 1500mm بسته بندی یک عدد در بسته بندی تکی سترون شده 20 عدد بسته تکی در بسته بزرگ 500 بسته در کارتن سایز 21G","targetQty":10000,"targetPrice":49129,"targetDate":"1404/12/12","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1404/12/12","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"سرنگ 3 سي سي سه تيكه لوئر اسليپ-وريد","actualQty":20800,"actualPrice":49129},{"distributionNo":"20404933","invoiceNo":"23","imedIrc":"1149205395887476","sepidarIrc":"","imedProduct":"سرنگ گاواژ","distinction":"سرنگ گاواژ 60 50 سی سی سه تکه","targetQty":1300,"targetPrice":548208,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ گاواژ- وريد","actualQty":113,"actualPrice":548208},{"distributionNo":"20404933","invoiceNo":"23","imedIrc":"2230338178386753","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف ۲۰سی سی سه تکه لویر اسلیپ تعداد در کارتن 300عدد سوزن دارد","targetQty":11700,"targetPrice":103293,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 3 سي سي سه تيكه لوئر اسليپ-وريد","actualQty":1130,"actualPrice":103293},{"distributionNo":"20404933","invoiceNo":"23","imedIrc":"3552550655613504","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف ۱۰ سی سی سه تکه لویر اسلیپ تعداد در کارتن 500 عدد سوزن دارد","targetQty":11000,"targetPrice":103293,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 3 سي سي سه تيكه لوئر اسليپ-وريد","actualQty":1130,"actualPrice":103293},{"distributionNo":"20404933","invoiceNo":"327","imedIrc":"9022038840718104","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئرلاک","distinction":"سوزن دارد سایز سرنگ سوزن متحرک لویرلاک 10 سی سی 500عدد","targetQty":3500,"targetPrice":160677,"targetDate":"1405/08/12","customer":"شركت فياض درمان مركز جراحي آلفا","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/08/12","actualCustomer":"شركت فياض درمان مركز جراحي آلفا","actualProduct":"سرنگ10 سي سي سه تكه لوئرلاك-وريد","actualQty":500,"actualPrice":160677},{"distributionNo":"20404933","invoiceNo":"23","imedIrc":"9263084430061563","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سوزن دارد سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز 3cc تعداددر کارتن 1300عدد","targetQty":65000,"targetPrice":103293,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 3 سي سي سه تيكه لوئر اسليپ-وريد","actualQty":1130,"actualPrice":103293},{"distributionNo":"20404933","invoiceNo":"23","imedIrc":"7418874713871406","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز ۵cc تعداددر کارتن 800 عدد سوزن دارد","targetQty":93600,"targetPrice":103293,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 3 سي سي سه تيكه لوئر اسليپ-وريد","actualQty":1130,"actualPrice":103293},{"distributionNo":"20404933","invoiceNo":"23","imedIrc":"1149205395887476","sepidarIrc":"","imedProduct":"سرنگ گاواژ","distinction":"سرنگ گاواژ 60 50 سی سی سه تکه","targetQty":24700,"targetPrice":548208,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ گاواژ- وريد","actualQty":113,"actualPrice":548208},{"distributionNo":"20404933","invoiceNo":"23","imedIrc":"7418874713871406","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف سه تکه لویر اسلیپ سایز ۵cc تعداددر کارتن 800 عدد سوزن دارد","targetQty":56000,"targetPrice":160677,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 10 سي سي 3 تيكه  لوئراسليپ -وريد","actualQty":435,"actualPrice":160677},{"distributionNo":"20404933","invoiceNo":"23","imedIrc":"7327371415939123","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سرنگ یکبار مصرف 5 سی سی دو تکه لویر اسلیپ تعداد در کارتن 800 عدد","targetQty":1,"targetPrice":160677,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 10 سي سي 3 تيكه  لوئراسليپ -وريد","actualQty":435,"actualPrice":160677},{"distributionNo":"20404933","invoiceNo":"23","imedIrc":"6565163896145099","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف ۵۰ ۶۰ سی سی سه تکه لویر اسلیپ تعداد در کارتن ۱۴۰ عدد سوزن دارد","targetQty":7540,"targetPrice":160677,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ10 سي سي سه تكه لوئرلاك-وريد","actualQty":435,"actualPrice":160677},{"distributionNo":"20404933","invoiceNo":"23","imedIrc":"3552550655613504","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سایز سرنگ یکبار مصرف ۱۰ سی سی سه تکه لویر اسلیپ تعداد در کارتن 500 عدد سوزن دارد","targetQty":90500,"targetPrice":160677,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ10 سي سي سه تكه لوئرلاك-وريد","actualQty":435,"actualPrice":160677},{"distributionNo":"20404933","invoiceNo":"23","imedIrc":"7327371415939123","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئراسلیپ","distinction":"سرنگ یکبار مصرف 5 سی سی دو تکه لویر اسلیپ تعداد در کارتن 800 عدد","targetQty":12,"targetPrice":548208,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 50 سي سي سه تيكه لوئر اسليپ  -وريد","actualQty":113,"actualPrice":548208},{"distributionNo":"20404933","invoiceNo":"23","imedIrc":"9022038840718104","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئرلاک","distinction":"سوزن دارد سایز سرنگ سوزن متحرک لویرلاک 10 سی سی 500عدد","targetQty":21500,"targetPrice":548208,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ گاواژ- وريد","actualQty":113,"actualPrice":548208},{"distributionNo":"15086003","invoiceNo":"172","imedIrc":"5975067550981988","sepidarIrc":"","imedProduct":"مش بینی","distinction":"تامپون بینی ساده مش بینی","targetQty":300,"targetPrice":926780,"targetDate":"1405/07/22","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1405/07/22","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"تامپون نواري باريك (مش بيني) استريل-1500- آسيا جراح پيشرو","actualQty":250,"actualPrice":926780},{"distributionNo":"15086003","invoiceNo":"89","imedIrc":"1619654933788391","sepidarIrc":"","imedProduct":"کاور میکروسکوپ","distinction":".It's a cover for microscope with diameter of 65cm","targetQty":120,"targetPrice":14828486,"targetDate":"1405/07/14","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/14","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"كاور ميكروسكوپ زايس-1185 - آسيا جراح پيشرو","actualQty":100,"actualPrice":14828486},{"distributionNo":"15086003","invoiceNo":"91","imedIrc":"3115011993134206","sepidarIrc":"","imedProduct":"کاور دوربین","distinction":"This cover is used for all types of camera include laparoscopy, endoscopy, cyctoscopy , ,etc","targetQty":2000,"targetPrice":2471414,"targetDate":"1405/07/14","customer":"صبا داروي ميلاد(بيمارستان عرفان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/14","actualCustomer":"صبا داروي ميلاد(بيمارستان عرفان)","actualProduct":"كاوردوربين (لاپاراسكوپي)-1170 - آسيا جراح پيشرو","actualQty":417,"actualPrice":2471414},{"distributionNo":"15086003","invoiceNo":"181","imedIrc":"6969088079628416","sepidarIrc":"","imedProduct":"کاور c-arm","distinction":"کاور یکبار مصرف فلوروسکوپی 2 تکه","targetQty":200,"targetPrice":7026264,"targetDate":"1405/07/25","customer":"شركت احياء درمان دارو (بيمارستان پاستور نو)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/25","actualCustomer":"شركت احياء درمان دارو (بيمارستان پاستور نو)","actualProduct":"كاور carm (كاور فلوروسكوپي)-1180  -آسيا جراح پيشرو","actualQty":40,"actualPrice":7026264},{"distributionNo":"15086003","invoiceNo":"124","imedIrc":"5033290444369363","sepidarIrc":"","imedProduct":"مش واژینال","distinction":"تامپون واژینال دارای نشان رادیوگرافی","targetQty":200,"targetPrice":1062708,"targetDate":"1405/07/18","customer":"صبا داروي ميلاد(بيمارستان عرفان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/18","actualCustomer":"صبا داروي ميلاد(بيمارستان عرفان)","actualProduct":"تامپون نواري پهن (مش واژينال )راديو اپك و استريل-1800R-آسيا جراح پيشرو","actualQty":167,"actualPrice":1062708},{"distributionNo":"79322898","invoiceNo":"91","imedIrc":"3115011993134206","sepidarIrc":"","imedProduct":"کاور دوربین","distinction":"This cover is used for all types of camera include laparoscopy, endoscopy, cyctoscopy , ,etc","targetQty":200,"targetPrice":2471414,"targetDate":"1405/07/14","customer":"صبا داروي ميلاد(بيمارستان عرفان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/14","actualCustomer":"صبا داروي ميلاد(بيمارستان عرفان)","actualProduct":"كاوردوربين (لاپاراسكوپي)-1170 - آسيا جراح پيشرو","actualQty":417,"actualPrice":2471414},{"distributionNo":"35096888","invoiceNo":"24","imedIrc":"4801944368281767","sepidarIrc":"","imedProduct":"پانسمان بانداژهای چسبنده","distinction":"چسب حصیری 10 10","targetQty":420,"targetPrice":3333500,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان عرفان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان عرفان)","actualProduct":"چسب حصيري، سايز10*10- NOVAFIX - آتي پي","actualQty":145,"actualPrice":3333500},{"distributionNo":"85041984","invoiceNo":"172","imedIrc":"5975067550981988","sepidarIrc":"","imedProduct":"مش بینی","distinction":"تامپون بینی ساده مش بینی","targetQty":600,"targetPrice":926780,"targetDate":"1405/07/22","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1405/07/22","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"تامپون نواري باريك (مش بيني) استريل-1500- آسيا جراح پيشرو","actualQty":250,"actualPrice":926780},{"distributionNo":"85041984","invoiceNo":"103","imedIrc":"3115011993134206","sepidarIrc":"","imedProduct":"کاور دوربین","distinction":"This cover is used for all types of camera include laparoscopy, endoscopy, cyctoscopy , ,etc","targetQty":1700,"targetPrice":2471414,"targetDate":"1405/07/14","customer":"صبا داروي ميلاد (بيمارستان مردم)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/14","actualCustomer":"صبا داروي ميلاد (بيمارستان مردم)","actualProduct":"كاوردوربين (لاپاراسكوپي)-1170 - آسيا جراح پيشرو","actualQty":84,"actualPrice":2471414},{"distributionNo":"85041984","invoiceNo":"312","imedIrc":"6969088079628416","sepidarIrc":"","imedProduct":"کاور c-arm","distinction":"کاور یکبار مصرف فلوروسکوپی 2 تکه","targetQty":80,"targetPrice":9647055,"targetDate":"1405/08/11","customer":"داروخانه روزانه داخلي بيمارستان تنديس","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/08/11","actualCustomer":"داروخانه روزانه داخلي بيمارستان تنديس","actualProduct":"كاور carm (كاور فلوروسكوپي)-1180  -آسيا جراح پيشرو","actualQty":80,"actualPrice":9647055},{"distributionNo":"85041984","invoiceNo":"89","imedIrc":"1619654933788391","sepidarIrc":"","imedProduct":"کاور میکروسکوپ","distinction":".It's a cover for microscope with diameter of 65cm","targetQty":264,"targetPrice":14828486,"targetDate":"1405/07/14","customer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/14","actualCustomer":"صبا داروي ميلاد (بيمارستان عرفان نيايش)","actualProduct":"كاور ميكروسكوپ زايس-1185 - آسيا جراح پيشرو","actualQty":100,"actualPrice":14828486},{"distributionNo":"22716235","invoiceNo":"23","imedIrc":"7146880854864673","sepidarIrc":"","imedProduct":"سرنگ سوزن متحرک لوئرلاک","distinction":"سرنگ 5 سی سی یکبار مصرف سه تکه لویرلاک","targetQty":4000,"targetPrice":548208,"targetDate":"1405/07/06","customer":"صبا داروي ميلاد(بيمارستان كيان)","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1405/07/06","actualCustomer":"صبا داروي ميلاد(بيمارستان كيان)","actualProduct":"سرنگ 50 سي سي  سه تيكه لوئرلاك - وريد","actualQty":113,"actualPrice":548208},{"distributionNo":"66687579","invoiceNo":"124","imedIrc":"8382202231363431","sepidarIrc":"","imedProduct":"مش واژینال","distinction":"تامپون واژینال ساده بدون نشان رادیوگرافی","targetQty":200,"targetPrice":1062708,"targetDate":"1405/07/18","customer":"صبا داروي ميلاد(بيمارستان عرفان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/18","actualCustomer":"صبا داروي ميلاد(بيمارستان عرفان)","actualProduct":"تامپون نواري پهن (مش واژينال )راديو اپك و استريل-1800R-آسيا جراح پيشرو","actualQty":167,"actualPrice":1062708},{"distributionNo":"66687579","invoiceNo":"124","imedIrc":"5033290444369363","sepidarIrc":"","imedProduct":"مش واژینال","distinction":"تامپون واژینال دارای نشان رادیوگرافی","targetQty":200,"targetPrice":864995,"targetDate":"1405/07/18","customer":"صبا داروي ميلاد(بيمارستان عرفان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/18","actualCustomer":"صبا داروي ميلاد(بيمارستان عرفان)","actualProduct":"تامپون نواري باريك (مش لاپاراسكوپي)راديو اپك واستريل-1500R- آسيا جراح پيشرو","actualQty":108,"actualPrice":864995},{"distributionNo":"66687579","invoiceNo":"195","imedIrc":"5975067550981988","sepidarIrc":"","imedProduct":"مش بینی","distinction":"تامپون بینی ساده مش بینی","targetQty":900,"targetPrice":602784,"targetDate":"1405/07/26","customer":"شركت فياض درمان مركز جراحي آلفا","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1405/07/26","actualCustomer":"شركت فياض درمان مركز جراحي آلفا","actualProduct":"تامپون نواري باريك (مش بيني) استريل-1500- آسيا جراح پيشرو","actualQty":450,"actualPrice":602784},{"distributionNo":"12075391","invoiceNo":"103","imedIrc":"3115011993134206","sepidarIrc":"","imedProduct":"کاور دوربین","distinction":"This cover is used for all types of camera include laparoscopy, endoscopy, cyctoscopy , ,etc","targetQty":2000,"targetPrice":2471414,"targetDate":"1405/07/14","customer":"صبا داروي ميلاد (بيمارستان مردم)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/14","actualCustomer":"صبا داروي ميلاد (بيمارستان مردم)","actualProduct":"كاوردوربين (لاپاراسكوپي)-1170 - آسيا جراح پيشرو","actualQty":84,"actualPrice":2471414},{"distributionNo":"12075391","invoiceNo":"91","imedIrc":"1619654933788391","sepidarIrc":"","imedProduct":"کاور میکروسکوپ","distinction":".It's a cover for microscope with diameter of 65cm","targetQty":240,"targetPrice":14828486,"targetDate":"1405/07/14","customer":"صبا داروي ميلاد(بيمارستان عرفان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/14","actualCustomer":"صبا داروي ميلاد(بيمارستان عرفان)","actualProduct":"كاور ميكروسكوپ زايس-1185 - آسيا جراح پيشرو","actualQty":192,"actualPrice":14828486},{"distributionNo":"95776717","invoiceNo":"195","imedIrc":"3115011993134206","sepidarIrc":"","imedProduct":"کاور دوربین","distinction":"This cover is used for all types of camera include laparoscopy, endoscopy, cyctoscopy , ,etc","targetQty":1000,"targetPrice":2009280,"targetDate":"1405/07/26","customer":"شركت فياض درمان مركز جراحي آلفا","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/26","actualCustomer":"شركت فياض درمان مركز جراحي آلفا","actualProduct":"كاوردوربين (لاپاراسكوپي)-1170 - آسيا جراح پيشرو","actualQty":100,"actualPrice":2009280},{"distributionNo":"95776717","invoiceNo":"376","imedIrc":"5975067550981988","sepidarIrc":"","imedProduct":"مش بینی","distinction":"تامپون بینی ساده مش بینی","targetQty":3000,"targetPrice":553640,"targetDate":"1405/08/18","customer":"بيمارستان شهيد چمران","status":"تطبیق کالا/مشتری/فی","sourceYear":"Sepidar_All","actualDate":"1405/08/18","actualCustomer":"بيمارستان شهيد چمران","actualProduct":"تامپون نواري باريك (مش بيني) استريل-1500- آسيا جراح پيشرو","actualQty":150,"actualPrice":553640},{"distributionNo":"95776717","invoiceNo":"91","imedIrc":"1619654933788391","sepidarIrc":"","imedProduct":"کاور میکروسکوپ","distinction":".It's a cover for microscope with diameter of 65cm","targetQty":120,"targetPrice":14828486,"targetDate":"1405/07/14","customer":"صبا داروي ميلاد(بيمارستان عرفان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/14","actualCustomer":"صبا داروي ميلاد(بيمارستان عرفان)","actualProduct":"كاور ميكروسكوپ زايس-1185 - آسيا جراح پيشرو","actualQty":192,"actualPrice":14828486},{"distributionNo":"95776717","invoiceNo":"312","imedIrc":"6969088079628416","sepidarIrc":"","imedProduct":"کاور c-arm","distinction":"کاور یکبار مصرف فلوروسکوپی 2 تکه","targetQty":80,"targetPrice":1222000,"targetDate":"1405/08/11","customer":"داروخانه روزانه داخلي بيمارستان تنديس","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/08/11","actualCustomer":"داروخانه روزانه داخلي بيمارستان تنديس","actualProduct":"كاور carm (كاور فلوروسكوپي)-1180  -آسيا جراح پيشرو","actualQty":80,"actualPrice":9647055},{"distributionNo":"95776717","invoiceNo":"124","imedIrc":"5033290444369363","sepidarIrc":"","imedProduct":"مش واژینال","distinction":"تامپون واژینال دارای نشان رادیوگرافی","targetQty":200,"targetPrice":864995,"targetDate":"1405/07/18","customer":"صبا داروي ميلاد(بيمارستان عرفان)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/18","actualCustomer":"صبا داروي ميلاد(بيمارستان عرفان)","actualProduct":"تامپون نواري باريك (مش لاپاراسكوپي)راديو اپك واستريل-1500R- آسيا جراح پيشرو","actualQty":108,"actualPrice":864995},{"distributionNo":"44976608","invoiceNo":"181","imedIrc":"1619654933788391","sepidarIrc":"","imedProduct":"کاور میکروسکوپ","distinction":".It's a cover for microscope with diameter of 65cm","targetQty":216,"targetPrice":9783406,"targetDate":"1405/07/25","customer":"شركت احياء درمان دارو (بيمارستان پاستور نو)","status":"فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق","sourceYear":"Sepidar_All","actualDate":"1405/07/25","actualCustomer":"شركت احياء درمان دارو (بيمارستان پاستور نو)","actualProduct":"كاور ميكروسكوپ زايس-1185 - آسيا جراح پيشرو","actualQty":24,"actualPrice":9783406}];
const MATCH_REFERENCE_POSITIVE = new Set(['تطبیق دقیق','تطبیق کالا/مشتری/فی','تطبیق کالا/مشتری/تعداد']);
function referenceMatch(d,s,refsByDoc){
 const refs=refsByDoc.get(norm(d.distributionNo))||[];
 if(!refs.length)return null;
 const inv=norm(s.invoiceNo),prod=norm(s.product),cust=norm(s.customer);
 const day=dateOrderValue(s.invoiceDate);
 for(const r of refs){
   if(!inv||inv!==norm(r.invoiceNo))continue;
   const rp=norm(r.actualProduct),rc=norm(r.actualCustomer);
   if(!rp||!prod||(rp!==prod && !(rp.length>24&&prod.length>24&&(rp.includes(prod)||prod.includes(rp)))))continue;
   if(rc&&cust&&rc!==cust)continue;
   const rd=dateOrderValue(r.actualDate);if(day&&rd&&day!==rd)continue;
   const qOk=num(r.actualQty)<=0||Math.abs(num(s.quantity)-num(r.actualQty))<0.00001;
    // قیمت خرید/فروش معیار تطبیق نیست؛ فقط مقدار، مشتری و تاریخ بررسی می‌شوند.
   if(MATCH_REFERENCE_POSITIVE.has(r.status)){
     return {kind:'positive',status:r.status,exact:r.status==='تطبیق دقیق'&&qOk&&cust===rc&&day===rd,reference:r};
   }
   if(r.status==='فاکتور/تاریخ پیدا شد؛ وجه افتراق نامنطبق')return {kind:'rejected',status:r.status,reference:r};
 }
 return null;
}
function matchSignals(d,s,freeQty,preparedDescriptors=null){
 const di=norm(d.irc),si=norm(s.irc),ircMatch=!!di&&!!si&&di===si,ircConflict=!!di&&!!si&&di!==si;
 const nameScore=productSimilarity(d.product,s.product),exactName=!!norm(d.product)&&norm(d.product)===norm(s.product);
 const descriptors=preparedDescriptors||compileDescriptors(inventoryDescriptors(d)),distinctive=distinctiveScore(s.product,descriptors);
 const dm=jalaliMonthKey(d.distributionDate),sm=jalaliMonthKey(s.invoiceDate),dateGap=dm!==null&&sm!==null?sm-dm:null,dateValid=dm===null||sm===null||sm>=dm,dateKnown=dm!==null&&sm!==null;
 const free=Math.max(0,Number(freeQty??s.quantity)||0),qty=num(d.quantity),qtyExact=qty>0&&Math.abs(free-qty)<.00001,qtyCanCover=qty>0&&free>=qty;
 const customerScore=productSimilarity(d.receiver,s.customer);
 let score=0,signals=[];
 if(ircMatch){score+=120;signals.push('IRC دقیق')}
 if(ircConflict){score-=18;signals.push('IRC متفاوت؛ کنترل شود')}
 if(exactName){score+=65;signals.push('نام کالا دقیق')}else if(nameScore>=.5){score+=Math.round(nameScore*60);signals.push('شباهت نام '+Math.round(nameScore*100)+'٪')}
 if(distinctive.count){score+=Math.round(distinctive.score*85);signals.push('وجه افتراق فارسی: '+distinctive.matched.slice(0,6).join('، '))}
 if(qtyExact){score+=22;signals.push('مقدار دقیق')}else if(qtyCanCover){score+=12;signals.push('مانده فاکتور کافی')}else if(free>0){score+=4;signals.push('تخصیص جزئی')}
 if(dateValid&&dateKnown){score+=Math.max(0,15-Math.min(15,Math.abs(dateGap)));signals.push(dateGap===-1?'یک ماه قبل':dateGap===0?'همان ماه':'ماه‌های بعد')}else if(!dateKnown){score+=2;signals.push('تاریخ ناقص')}
 if(customerScore>=.7){score+=8;signals.push('شباهت مشتری و دریافت‌کننده')}
 if(!free||!dateValid)score=-999;
 if(distinctive.sizeMatch)signals.push('سایز فنی دقیق');
 if(distinctive.mismatch)signals.push('⚠ سایز وجه افتراق مغایر');
 const hasProductEvidence=nameScore>=.52||distinctive.score>=.35;
 const technicalMismatch=!!distinctive.mismatch;
 // Keep plausible low-confidence candidates ranked; a size mismatch is a warning, not an automatic exclusion.
 const plausible=ircMatch||hasProductEvidence||nameScore>=.25||distinctive.score>=.15;
 return {score,signals,ircMatch,ircConflict,nameScore,distinctiveScore:distinctive.score,distinctiveMatched:distinctive.matched,distinctiveSizeMatch:distinctive.sizeMatch,technicalMismatch,exactName,dateValid,dateKnown,dateGap,qtyExact,qtyCanCover,free,eligible:!!free&&dateValid&&plausible};
}
function remainingSepidarQty(sourceId,sourceQty){
 let used=0;
 Object.values(state.allocations||{}).forEach(list=>(list||[]).forEach(a=>{
   if(String(a.sourceId)===String(sourceId))used+=num(a.allocatedQty);
 }));
 return Math.max(0,num(sourceQty)-used);
}
let sepidarSearchIndex=null;
function invalidateSepidarSearchIndex(){sepidarSearchIndex=null}
function getSepidarSearchIndex(){
 if(sepidarSearchIndex&&sepidarSearchIndex.rows===state.sepidar)return sepidarSearchIndex;
 const idx={rows:state.sepidar,byIrc:new Map(),byToken:new Map(),byGram:new Map(),byInvoice:new Map(),byId:new Map()};
 const add=(map,key,i)=>{if(!key)return;let a=map.get(key);if(!a)map.set(key,a=[]);a.push(i)};
 const grams=value=>{const z=norm(value).replace(/[^\u0600-\u06ffa-z0-9]/g,'');const out=new Set();for(const n of [2,3])for(let j=0;j<=z.length-n;j++)out.add(z.slice(j,j+n));return out};
 state.sepidar.forEach((row,i)=>{idx.byId.set(String(row.id),i);const irc=norm(row.irc),inv=latin(row.invoiceNo).replace(/\D/g,'');add(idx.byIrc,irc,i);add(idx.byInvoice,inv,i);productTokens(row.product).forEach(t=>add(idx.byToken,t,i));grams(row.product).forEach(g=>add(idx.byGram,g,i))});
 idx.grams=grams;sepidarSearchIndex=idx;return idx;
}
function indexedSepidarCandidates(d,mode,invoiceNumbers){
 const idx=getSepidarSearchIndex();if(mode==='all')return state.sepidar;
 const wanted=new Set(),addList=a=>(a||[]).forEach(i=>wanted.add(i));
 const irc=norm(d.irc),tokens=productTokens(d.product);
 if(mode!=='name'&&irc)addList(idx.byIrc.get(irc));
 if(mode!=='irc'){
   tokens.forEach(t=>addList(idx.byToken.get(t)));
   const desc=inventoryDescriptors(d);(desc.values||[]).forEach(v=>productTokens(v).forEach(t=>addList(idx.byToken.get(t))));
   idx.grams([d.product,...(desc.values||[]).slice(0,30)].join(' ')).forEach(g=>addList(idx.byGram.get(g)));
 }
 let candidates=[...wanted].map(i=>state.sepidar[i]).filter(Boolean);
 if(invoiceNumbers.length){const matching=new Set();invoiceNumbers.forEach(n=>(idx.byInvoice.get(n)||[]).forEach(i=>matching.add(i)));candidates=(candidates.length?candidates:state.sepidar).filter(r=>matching.has(idx.byId.get(String(r.id))));}
 if(!candidates.length&&!invoiceNumbers.length)candidates=state.sepidar;
 return candidates;
}
$('autoMatchDoc').addEventListener('click',()=>{
 try{
 const d=state.imed.find(x=>x.id===state.currentDoc);if(!d)return toast('ابتدا سند توزیع را انتخاب کن');
 let needed=Math.max(0,num(d.quantity)-totalAllocated(d.id));if(needed<=0)return toast('مقدار این سند قبلاً کامل تخصیص داده شده است');
 const used=new Map();Object.values(state.allocations||{}).forEach(list=>(list||[]).forEach(a=>{const k=String(a.sourceId);used.set(k,(used.get(k)||0)+num(a.allocatedQty))}));
 const pool=indexedSepidarCandidates(d,$('productMatch')?.value||'auto',invoiceNums()).map(s=>{const free=Math.max(0,num(s.quantity)-(used.get(String(s.id))||0));return{s,free,...matchSignals(d,s,free)}})
 .filter(x=>x.eligible&&x.score>=20).sort((a,b)=>b.score-a.score||(a.dateGap??999)-(b.dateGap??999));
 if(!pool.length){$('candidateResults').innerHTML='<div class="notice warn">با معیارهای فعلی فاکتور مناسبی پیدا نشد. جست‌وجوی دستی را اجرا کن یا نام کالا، IRC، تاریخ و مقدار را کنترل کن.</div>';return toast('فاکتور واجد شرایط پیدا نشد')}
 let planned=[],left=needed;for(const c of pool){if(left<=0)break;const q=Math.min(left,c.free);if(q>0){planned.push({c,q});left-=q}}
 if(!planned.length)return toast('مقدار قابل تخصیص در فاکتورهای فروش پیدا نشد');
 const conflict=planned.some(x=>x.c.ircConflict),sum=planned.reduce((n,x)=>n+x.q,0);
 $('candidateResults').innerHTML=`<div class="notice ${left===0&&!conflict?'good':'warn'}">جست‌وجوی چندمعیاره بر اساس IRC، نام کالا، وجه افتراق فارسی انبار مجازی (تک‌ویژگی یا ترکیب چند ویژگی)، مقدار/مانده، تاریخ و مشتری: ${planned.length} ردیف، ${faNum(sum)} از ${faNum(needed)} واحد.${conflict?' موارد دارای IRC متفاوت قبل از تأیید حتماً کنترل شوند.':''} ${left>0?'هنوز '+faNum(left)+' واحد بدون فاکتور مانده است.':''}</div><div class="table-wrap"><table><thead><tr><th>فاکتور</th><th>تاریخ</th><th>مشتری</th><th>کالا</th><th>IRC</th><th>مقدار اصلی</th><th>مانده</th><th>پیشنهاد</th><th>امتیاز و دلایل</th><th>فی</th></tr></thead><tbody>${planned.map(({c,q})=>`<tr><td>${esc(c.s.invoiceNo||'—')}</td><td>${esc(c.s.invoiceDate||'—')}</td><td>${esc(c.s.customer||'—')}</td><td>${esc(c.s.product||'—')}</td><td>${esc(c.s.irc||'—')}</td><td>${faNum(c.s.quantity)}</td><td>${faNum(c.free)}</td><td><input type="number" min="0" max="${c.free}" step="0.01" value="${q}" data-autoq="${esc(c.s.id)}" style="width:90px;padding:6px;border:1px solid var(--line);border-radius:7px"></td><td>${faNum(c.score)} — ${esc(c.signals.join('، '))}</td><td>${money(c.s.unitPrice)}</td></tr>`).join('')}</tbody></table></div><div class="actions"><button class="btn primary" id="confirmAutoMatch">تأیید و ثبت این تطبیق‌ها</button><span class="smalltext">امتیاز فقط برای رتبه‌بندی است؛ موارد IRC متفاوت را دستی بررسی کن.</span></div>`;
 $('confirmAutoMatch').onclick=async()=>{const arr=allocationsFor(d.id).slice();let added=0;planned.forEach(({c})=>{const q=Math.max(0,Math.min(c.free,num($('candidateResults').querySelector(`[data-autoq="${CSS.escape(String(c.s.id))}"]`)?.value)));if(!q)return;arr.push({id:id(),sourceId:c.s.id,invoiceNo:c.s.invoiceNo,invoiceDate:c.s.invoiceDate,customer:c.s.customer,product:c.s.product,irc:c.s.irc,allocatedQty:q,unitPrice:c.s.unitPrice,sourceQty:c.s.quantity,inventoryId:''});added+=q});if(!added)return toast('مقدار پیشنهادی صفر است');state.allocations[d.id]=arr;renderAlloc();renderProgress();await save();toast('تطبیق‌های تأییدشده ذخیره شدند: '+faNum(added)+' واحد')};
 }catch(err){console.error('Auto-match error:',err);$('candidateResults').innerHTML=`<div class="notice bad">خطا در تطبیق خودکار: ${esc(err.message||String(err))}</div>`;toast('تطبیق خودکار متوقف شد')}
});
$('findCandidates').addEventListener('click',()=>{
 let d=state.imed.find(x=>x.id===state.currentDoc);if(!d)return toast('ابتدا سند توزیع را انتخاب کنید');
 let nums=invoiceNums(),mode=$('productMatch').value;
 const used=new Map();Object.values(state.allocations||{}).forEach(list=>(list||[]).forEach(a=>{const k=String(a.sourceId);used.set(k,(used.get(k)||0)+num(a.allocatedQty))}));
 let results=indexedSepidarCandidates(d,mode,nums).map(s=>{const free=Math.max(0,num(s.quantity)-(used.get(String(s.id))||0));return{s,free,...matchSignals(d,s,free)}})
 .filter(x=>(!nums.length||nums.includes(latin(x.s.invoiceNo).replace(/\D/g,'')))&&(
 mode==='all'||(mode==='irc'?x.ircMatch:mode==='name'?x.nameScore>=.45:x.eligible||x.ircMatch||x.nameScore>=.35)))
 .sort((a,b)=>b.score-a.score||(a.dateGap??999)-(b.dateGap??999));
 if(!results.length){$('candidateResults').innerHTML='<div class="empty">با فیلتر انتخاب‌شده موردی پیدا نشد. حالت چندمعیاره یا همه ردیف‌ها را امتحان کن.</div>';return}
 $('candidateResults').innerHTML=`<div class="section-head"><div><h2>نتایج جست‌وجوی چندمعیاره سپیدار</h2><p>${faNum(results.length)} نتیجه؛ مرتب‌شده بر اساس IRC، نام کالا، وجه افتراق فارسی و ترکیب چند ویژگی، تاریخ، مقدار و مشتری. IRC متفاوت نیازمند کنترل است.</p></div><button class="btn small" id="addChecked">افزودن ردیف‌های انتخاب‌شده</button></div><div class="table-wrap"><table><thead><tr><th></th><th>فاکتور</th><th>تاریخ</th><th>مشتری</th><th>کالا</th><th>IRC</th><th>مقدار اصلی</th><th>مانده آزاد</th><th>امتیاز / دلایل</th><th>تخصیص</th><th>فی</th></tr></thead><tbody>${results.map(x=>{let s=x.s,dup=allocationsFor(d.id).some(a=>a.sourceId===s.id);return `<tr><td><input type="checkbox" data-cand="${s.id}" ${dup||x.free<=0?'disabled':''}/></td><td>${esc(s.invoiceNo)}</td><td>${esc(s.invoiceDate||'—')}</td><td>${esc(s.customer||'—')}</td><td>${esc(s.product||'—')}</td><td>${esc(s.irc||'—')}${x.ircConflict?' ⚠️':''}</td><td>${faNum(s.quantity)}</td><td>${faNum(x.free)}</td><td>${faNum(x.score)} — ${esc(x.signals.join('، '))}</td><td><input type="number" min="0" max="${x.free}" step="0.01" value="${Math.min(x.free,Math.max(0,num(d.quantity)-totalAllocated(d.id)))}" data-candqty="${s.id}" style="width:95px;padding:6px;border:1px solid var(--line);border-radius:7px" ${dup||x.free<=0?'disabled':''}/></td><td>${money(s.unitPrice)}</td></tr>`}).join('')}</tbody></table></div>`;
 $('addChecked').onclick=async()=>{let chosen=[...$('candidateResults').querySelectorAll('[data-cand]:checked')];if(!chosen.length)return toast('هیچ ردیفی انتخاب نشده است');let arr=allocationsFor(d.id).slice();chosen.forEach(cb=>{let s=state.sepidar.find(x=>x.id===cb.dataset.cand);if(!s)return;let usedQty=arr.reduce((n,a)=>n+(String(a.sourceId)===String(s.id)?num(a.allocatedQty):0),0),free=Math.max(0,num(s.quantity)-usedQty),q=Math.max(0,Math.min(free,num($('candidateResults').querySelector(`[data-candqty="${CSS.escape(String(s.id))}"]`)?.value)));if(q>0)arr.push({id:id(),sourceId:s.id,invoiceNo:s.invoiceNo,invoiceDate:s.invoiceDate,customer:s.customer,product:s.product,irc:s.irc,allocatedQty:q,unitPrice:s.unitPrice,sourceQty:s.quantity,inventoryId:''})});state.allocations[d.id]=arr;renderAlloc();renderProgress();await save();toast('ردیف‌های انتخابی اضافه و در پایگاه داده محلی ذخیره شدند')};
});

async function matchCacheHash(value){
 const bytes=new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value));
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
async function matchCacheSaveRemote(baseHash,rows){
 if(!cloudEnabled||!rows.length)return;
 for(let i=0;i<rows.length;i+=50)await cloudRequest('/api/match-cache',{method:'POST',body:JSON.stringify({baseHash,rows:rows.slice(i,i+50)})});
}
// Positive remaining stock defines the scope of NEW matching proposals.
// Source invoices and historical allocations are retained unchanged.
function positiveInventoryByIrc(rows){
 const unique=new Map();
 for(const v of (rows||[])){
  const irc=norm(v.irc),inventoryId=String(v.inventoryId||'').trim(),remaining=num(v.remainingQty);
  if(!irc||!inventoryId)continue;
  // A later zero balance supersedes an older positive copy of the same record.
  unique.set(irc+'|'+inventoryId,{irc,remaining:Math.max(0,remaining)});
 }
 const balances=new Map();
 for(const v of unique.values())if(v.remaining>0)balances.set(v.irc,(balances.get(v.irc)||0)+v.remaining);
 return balances;
}
// Use only the most recent copy of each InventoryID/IRC pair. A later zero
// balance supersedes an earlier positive snapshot, never the other way round.
function latestPositiveVirtualInventoryRows(rows){
 const latest=new Map();
 for(const v of (rows||[])){
  const irc=norm(v.irc),inventoryId=String(v.inventoryId||'').trim();
  if(irc&&inventoryId)latest.set(irc+'|'+inventoryId,v);
 }
 return [...latest.values()].filter(v=>num(v.remainingQty)>0);
}
async function calculateAllAutoMatches(){
 // Build reusable indexes once. The previous version scored every Sepidar row
 // against every IMED document, even when product/IRC had no overlap.
 const usedBySource=new Map();
 Object.values(state.allocations||{}).forEach(list=>(list||[]).forEach(a=>{
   const k=String(a.sourceId);usedBySource.set(k,(usedBySource.get(k)||0)+num(a.allocatedQty));
 }));
 const freeById=new Map();
 const sepidarIndex=state.sepidar.map((s,i)=>{
   const free=Math.max(0,num(s.quantity)-(usedBySource.get(String(s.id))||0));
   freeById.set(String(s.id),free);
   return {s,i,irc:norm(s.irc),tokens:productTokens(s.product),month:jalaliMonthKey(s.invoiceDate)};
 });
 const byIrc=new Map(),byToken=new Map(),byGram=new Map();
 const add=(map,key,item)=>{if(!key)return;let a=map.get(key);if(!a)map.set(key,a=[]);a.push(item)};
 const grams=value=>{const z=norm(value).replace(/[^\u0600-\u06ffa-z0-9]/g,'');const out=new Set();for(let n of [2,3])for(let i=0;i<=z.length-n;i++)out.add(z.slice(i,i+n));return out};
 for(const x of sepidarIndex){
   if(x.irc)add(byIrc,x.irc,x);
   x.tokens.forEach(t=>add(byToken,t,x));
   grams(x.s.product).forEach(g=>add(byGram,g,x));
 }
 const rows=[];
 const remainingCapacityByIrc=positiveInventoryByIrc(effectiveVirtualInventory());
 // Declare the callback before the first progress event; otherwise the initial
 // matchProgress call hits the temporal dead zone for syncRemoteJob.
 let syncRemoteJob=async()=>{};
 const matchProgress=(percent,detail)=>{const el=$('allMatchStats');if(el)el.innerHTML=progressMarkup('پیشرفت پردازش اسناد IMED',percent,detail);const label='در حال محاسبه — '+faNum(Math.round(percent))+'٪';[$('runAllAutoMatches'),$('runAllAutoMatches2')].filter(Boolean).forEach(b=>{if(allMatchBusy)b.textContent=label});syncRemoteJob(percent,detail,percent>=100?'completed':'running').catch(()=>{});};
 matchProgress(0,'در حال آماده‌سازی شاخص‌های کالا، IRC و موجودی مجازی…');
 await new Promise(resolve=>setTimeout(resolve,0));
 // Pre-index virtual-inventory descriptors by IRC, so documents sharing an IRC
 // do not each rescan the entire inventory snapshot.
 const inventoryByIrc=new Map(),inventoryByToken=new Map();
 for(const v of latestPositiveVirtualInventoryRows(effectiveVirtualInventory())){
  if(num(v.remainingQty)<=0)continue;
   const k=norm(v.irc);if(k){let a=inventoryByIrc.get(k);if(!a)inventoryByIrc.set(k,a=[]);a.push(v)}
   // Index inventory descriptors once; avoid rescanning the full virtual inventory
   // for every IMED document that has no IRC.
   const text=[v.persianName,v.product,v.persianDistinction,v.model,v.mainGroup,v.subGroup].filter(Boolean).join(' ');
   for(const token of productTokens(text)){let a=inventoryByToken.get(token);if(!a)inventoryByToken.set(token,a=[]);a.push(v)}
 }
 const descriptorCache=new Map();
 const getPreparedDescriptors=d=>{
   const irc=norm(d.irc),productKey=norm(d.product);
   const k=irc||('product:'+productKey);if(descriptorCache.has(k))return descriptorCache.get(k);
   let invRows=irc?(inventoryByIrc.get(irc)||[]):[];
   if(!invRows.length&&productKey){
     const tokens=productTokens(d.product),counts=new Map();
     for(const token of tokens)for(const v of (inventoryByToken.get(token)||[]))counts.set(v,(counts.get(v)||0)+1);
     const minHits=tokens.length>2?2:1;
     invRows=[...counts].filter(([,hits])=>hits>=minHits).map(([v])=>v);
   }
   let desc;
   if(invRows.length){
     const fields=['persianDistinction','persianName','product','model','mainGroup','subGroup','legalCompany','manufacturerCountry','mainSupplier'];
     const values=new Set();for(const v of invRows)for(const f of fields){const value=String(v[f]||'').trim();if(value)values.add(value)}
     desc={rows:invRows,values:[...values],text:[...values].join(' ')};
   }else desc={rows:[],values:[],text:''};
   const prepared=compileDescriptors(desc);descriptorCache.set(k,prepared);return prepared;
 };
 const refsByDoc=new Map();
 for(const r of MATCH_REFERENCE_ROWS){const k=norm(r.distributionNo);if(!k)continue;let a=refsByDoc.get(k);if(!a)refsByDoc.set(k,a=[]);a.push(r)}
 const byInvoice=new Map();
 for(const x of sepidarIndex){const k=norm(x.s.invoiceNo);if(k){let a=byInvoice.get(k);if(!a)byInvoice.set(k,a=[]);a.push(x)}}
 const docs=state.imed.filter(d=>remainingCapacityByIrc.has(norm(d.irc))).sort((a,b)=>dateOrderValue(a.distributionDate)-dateOrderValue(b.distributionDate));
 const baseHash=await matchCacheHash({matcherVersion:6,imed:state.imed,sepidar:state.sepidar,virtualInventory:state.virtualInventory,confirmedStockEvents:state.confirmedStockEvents,allocations:state.allocations,references:MATCH_REFERENCE_ROWS});
 let remoteMatchJob=null,lastRemoteJobUpdate=0;
 if(cloudEnabled){
   try{
     const started=await cloudRequest('/api/match-jobs',{method:'POST',body:JSON.stringify({baseHash,total:docs.length})});
     remoteMatchJob=started.job||null;
     if(remoteMatchJob&&remoteMatchJob.status==='completed'&&Number(remoteMatchJob.percent)>=100){
       console.info('Cloud matching job already completed; local cache will restore its results.');
     }
   }catch(err){console.warn('Cloud matching job could not be started; local checkpoint remains active:',err)}
 }
 syncRemoteJob=async(percent,detail,status='running',completed=Math.round(percent/100*docs.length))=>{
   if(!remoteMatchJob?.id||!cloudEnabled)return;
   const now=Date.now();if(status==='running'&&now-lastRemoteJobUpdate<1800)return;
   lastRemoteJobUpdate=now;
   try{await cloudRequest('/api/match-jobs/'+encodeURIComponent(remoteMatchJob.id),{method:'PATCH',body:JSON.stringify({percent,completed,status,detail})})}
   catch(err){console.warn('Cloud matching progress sync failed:',err)}
 };
 const remoteCache=new Map(),pendingRemote=[];
 if(cloudEnabled){try{const response=await cloudRequest('/api/match-cache?baseHash='+encodeURIComponent(baseHash));for(const row of response.data||[]){try{remoteCache.set(row.doc_key,JSON.parse(row.result_json))}catch(_){}}}catch(err){console.warn('Remote match cache unavailable; local resumable cache remains active',err)}}
 const sepidarById=new Map(sepidarIndex.map(x=>[String(x.s.id),x.s]));
 const checkpointKey='matchCheckpoint:'+baseHash;
 const checkpointRowKey=i=>'matchCheckpointRow:'+baseHash+':'+i;
 let chain=await matchCacheHash(baseHash+'|start'),reused=0,computed=0,startIndex=0;
 // Restore the last durable local checkpoint so Refresh resumes at the next document.
 try{
   const saved=await idbGet(checkpointKey);
   if(saved&&Number.isInteger(saved.nextIndex)&&saved.nextIndex>0&&saved.nextIndex<=docs.length&&Array.isArray(saved.freeById)){
     const restoredRows=[];let valid=true;
     const restoredCapacity=new Map(remainingCapacityByIrc);
     for(let i=0;i<saved.nextIndex;i++){
       const cachedRow=await idbGet(checkpointRowKey(i));if(!cachedRow||!Array.isArray(cachedRow.planned)){valid=false;break}
       const planned=[];for(const p of cachedRow.planned){const source=sepidarById.get(String(p.sourceId));if(!source){valid=false;break}planned.push({s:source,q:num(p.q),score:num(p.score),signals:Array.isArray(p.signals)?p.signals:[],ircConflict:!!p.ircConflict,inventoryId:String(p.inventoryId||'')})}if(!valid)break;
       const d=docs[i],irc=norm(d.irc),plannedQty=planned.reduce((n,p)=>n+p.q,0);
       if(plannedQty>num(restoredCapacity.get(irc))+0.00001){valid=false;break}
       restoredCapacity.set(irc,Math.max(0,num(restoredCapacity.get(irc))-plannedQty));
       restoredRows.push({d,already:num(cachedRow.already),target:num(cachedRow.target),got:num(cachedRow.got),left:num(cachedRow.left),total:num(cachedRow.total),status:String(cachedRow.status||'بدون تطبیق'),planned});
     }
     if(valid){remainingCapacityByIrc.clear();restoredCapacity.forEach((v,k)=>remainingCapacityByIrc.set(k,v));freeById.clear();saved.freeById.forEach(([k,v])=>freeById.set(String(k),num(v)));rows.push(...restoredRows);startIndex=saved.nextIndex;reused=startIndex;chain=String(saved.chain||chain);matchProgress((startIndex/Math.max(1,docs.length))*100,'ادامه از سند '+faNum(startIndex+1)+' از '+faNum(docs.length)+' — '+faNum(startIndex)+' سند قبلاً ذخیره شده؛ از ابتدا محاسبه نمی‌شود');}
   }
 }catch(err){console.warn('Could not restore matching checkpoint; falling back to saved per-document cache',err)}
 const saveCheckpoint=async(nextIndex,currentChain)=>{
   // A full inventory snapshot is comparatively large; checkpoint every five documents.
   // Results between checkpoints are still saved individually and replayed without matching.
   if(nextIndex%5!==0&&nextIndex!==docs.length)return;
   try{await idbPut(checkpointKey,{version:1,nextIndex,chain:currentChain,freeById:[...freeById.entries()]})}
   catch(err){console.warn('Matching checkpoint save failed',err)}
 };
 for(let docIndex=startIndex;docIndex<docs.length;docIndex++){
   const d=docs[docIndex];
   const docKey=await matchCacheHash({baseHash,chain,document:d});
   const localCacheKey='matchCache:'+baseHash+':'+docKey;
   let cached=remoteCache.get(docKey)||null;
   if(!cached){try{cached=await idbGet(localCacheKey)}catch(err){console.warn('Local match cache read failed',err)}}
   if(cached&&Array.isArray(cached.planned)){
     const restored=[];let valid=true;
     for(const p of cached.planned){const source=sepidarById.get(String(p.sourceId)),free=freeById.get(String(p.sourceId))||0,q=num(p.q);if(!source||q<=0||q>free+0.00001){valid=false;break}restored.push({s:source,q,score:num(p.score),signals:Array.isArray(p.signals)?p.signals:[],ircConflict:!!p.ircConflict})}
     const cachedIrc=norm(d.irc),cachedQty=restored.reduce((n,p)=>n+p.q,0);
     if(valid&&cachedQty<=num(remainingCapacityByIrc.get(cachedIrc))+0.00001){
       remainingCapacityByIrc.set(cachedIrc,Math.max(0,num(remainingCapacityByIrc.get(cachedIrc))-cachedQty));
       restored.forEach(p=>freeById.set(String(p.s.id),Math.max(0,(freeById.get(String(p.s.id))||0)-p.q)));
       const restoredRow={d,already:num(cached.already),target:num(cached.target),got:num(cached.got),left:num(cached.left),total:num(cached.total),status:String(cached.status||'بدون تطبیق'),planned:restored};
       rows.push(restoredRow);reused++;chain=await matchCacheHash({previous:chain,result:cached});
       try{await idbPut(checkpointRowKey(docIndex),cached)}catch(err){console.warn('Checkpoint row save failed',err)}
       await saveCheckpoint(docIndex+1,chain);
       if(docIndex%4===0)matchProgress(Math.floor(((docIndex+1)/Math.max(1,docs.length))*100),'بازیابی نتیجه ذخیره‌شده سند '+faNum(docIndex+1)+' از '+faNum(docs.length)+' — بدون محاسبه مجدد');
       continue;
     }
   }
   if(docIndex%4===0){
     matchProgress(docs.length?Math.floor((docIndex/Math.max(1,docs.length))*100):0,'در حال بررسی سند '+faNum(docIndex+1)+' از '+faNum(docs.length));
     await new Promise(resolve=>setTimeout(resolve,0));
   }
   const already=totalAllocated(d.id),target=Math.max(0,num(d.quantity)),need=Math.max(0,target-already);
   let left=need,planned=[];
   const inventoryIrc=norm(d.irc);
   let stockRemaining=Math.max(0,num(remainingCapacityByIrc.get(inventoryIrc)));
   if(left>0&&stockRemaining>0){
     const descriptors=getPreparedDescriptors(d);
     const di=norm(d.irc),terms=new Set([...productTokens(d.product),...(descriptors.allTerms||[])]);
     const candidateMap=new Map();
     // IRC exact matches are always included; product or inventory distinguishing
     // tokens narrow the rest without losing plausible name/descriptor matches.
     (byIrc.get(di)||[]).forEach(x=>candidateMap.set(x.i,x));
     terms.forEach(t=>(byToken.get(t)||[]).forEach(x=>candidateMap.set(x.i,x)));
     // Add fuzzy character-gram candidates to catch spelling, spacing and half-space
     // differences that token-only indexing misses (e.g. alternate Persian spellings).
     const gramSet=grams([d.product,...(descriptors.values||[])].join(' '));
     gramSet.forEach(g=>(byGram.get(g)||[]).forEach(x=>candidateMap.set(x.i,x)));
     // A full Sepidar scan is only useful when the IMED row has no searchable
     // product/descriptor terms at all. With terms present, zero indexed overlap
     // also means the token/gram similarity scorer cannot produce a meaningful hit.
     if(candidateMap.size===0&&terms.size===0)sepidarIndex.forEach(x=>candidateMap.set(x.i,x));
     // Include Sepidar invoice lines explicitly recorded in the 214-row reference table.
     (refsByDoc.get(norm(d.distributionNo))||[]).forEach(r=>{
       (byInvoice.get(norm(r.invoiceNo))||[]).forEach(x=>candidateMap.set(x.i,x));
     });
     // Very short/empty names cannot be safely indexed; retain the complete pool.
     const candidates=candidateMap.size?candidateMap.values():sepidarIndex.values();
     const pool=[];let scannedCandidates=0;const candidateTotal=candidateMap.size||sepidarIndex.length;
     for(const x of candidates){
       if(++scannedCandidates%600===0){const fraction=Math.min(.95,scannedCandidates/Math.max(1,candidateTotal));const percent=((docIndex+fraction)/Math.max(1,docs.length))*100;matchProgress(percent,'سند '+faNum(docIndex+1)+' از '+faNum(docs.length)+' — بررسی '+faNum(scannedCandidates)+' از '+faNum(candidateTotal)+' فاکتور کاندیدا');await new Promise(resolve=>setTimeout(resolve,0));}
       const s=x.s,free=freeById.get(String(s.id))||0;if(free<=0)continue;
       // Reject different explicit IRCs even if product descriptions look similar.
       if(x.irc&&x.irc!==di)continue;
       const ref=referenceMatch(d,s,refsByDoc);
       if(ref?.kind==='rejected')continue; // The reference table explicitly flagged this distinction as mismatched.
       const signals=matchSignals(d,s,free,descriptors);
       if(ref?.kind==='positive'){
         signals.eligible=true;
         signals.score+=ref.exact?220:130;
         signals.signals.push(ref.exact?'تأیید در جدول تطبیق ۲۱۴ ردیفی':'کاندیدای تأییدشده در جدول تطبیق ۲۱۴ ردیفی');
       }
       if(signals.eligible&&signals.score>=20)pool.push({s,free,...signals,referenceStatus:ref?.status||''});
     }
     pool.sort((a,b)=>b.score-a.score||(a.dateGap??999)-(b.dateGap??999));
     for(const c of pool){if(left<=0||stockRemaining<=0)break;const q=Math.min(left,c.free,stockRemaining);if(q>0){planned.push({s:c.s,q,score:c.score,signals:c.signals,ircConflict:c.ircConflict});freeById.set(String(c.s.id),Math.max(0,c.free-q));left-=q;stockRemaining-=q}}
   }
   remainingCapacityByIrc.set(inventoryIrc,stockRemaining);
   const got=planned.reduce((n,x)=>n+x.q,0),total=already+got;
   const status=total>=target?'کامل':total>0?'ناقص':already>0?'دارای تخصیص قبلی':'بدون تطبیق';
   const row={d,already,target,got,left:Math.max(0,target-total),total,status,planned};rows.push(row);
   const cacheResult={already,target,got,left:Math.max(0,target-total),total,status,planned:planned.map(p=>({sourceId:String(p.s.id),q:p.q,score:p.score,signals:p.signals,ircConflict:!!p.ircConflict}))};
   chain=await matchCacheHash({previous:chain,result:cacheResult});
   try{await idbPut(localCacheKey,cacheResult)}catch(err){console.warn('Local match cache save failed',err)}
   try{await idbPut(checkpointRowKey(docIndex),cacheResult)}catch(err){console.warn('Checkpoint row save failed',err)}
   if(cloudEnabled)pendingRemote.push({docKey,result:cacheResult});
   computed++;
   if(pendingRemote.length>=10){try{await matchCacheSaveRemote(baseHash,pendingRemote.splice(0,pendingRemote.length))}catch(err){console.warn('Remote cache save deferred; local cache is safe',err)}}
   await saveCheckpoint(docIndex+1,chain);
   matchProgress(((docIndex+1)/Math.max(1,docs.length))*100,'ذخیره نتیجه سند '+faNum(docIndex+1)+' از '+faNum(docs.length)+' — بازیابی '+faNum(reused)+'، محاسبه جدید '+faNum(computed));
 }
 if(pendingRemote.length){try{await matchCacheSaveRemote(baseHash,pendingRemote.splice(0,pendingRemote.length))}catch(err){console.warn('Final remote match cache save failed; local cache is safe',err)}}
 try{await idbPut(checkpointKey,{version:1,nextIndex:docs.length,chain,freeById:[...freeById.entries()],completed:true})}catch(err){console.warn('Final matching checkpoint save failed',err)}
 matchProgress(100,'پایان تطبیق — '+faNum(reused)+' نتیجه بازیابی شد و '+faNum(computed)+' نتیجه جدید محاسبه شد.');
 await syncRemoteJob(100,'محاسبه کامل شد — '+faNum(docs.length)+' سند','completed',docs.length);
 return rows;
}
let allAutoRows=[];
let allMatchPage=1;
const selectedAllMatchDocIds=new Set();
function allMatchInvoiceRows(x){
 const saved=allocationsFor(x.d.id).map(a=>{
  const source=state.sepidar.find(z=>String(z.id)===String(a.sourceId));
  const s=source||{invoiceNo:a.invoiceNo,invoiceDate:a.invoiceDate,customer:a.customer,product:a.product,irc:a.irc,unitPrice:a.unitPrice};
  return {s,q:num(a.allocatedQty),score:null,signals:['تخصیص ثبت‌شده'],isExisting:true};
 });
 const proposed=(x.planned||[]).map(p=>({...p,isExisting:false}));
 return [...saved,...proposed];
}
async function currentMatchBaseHash(){return matchCacheHash({matcherVersion:6,imed:state.imed,sepidar:state.sepidar,virtualInventory:state.virtualInventory,confirmedStockEvents:state.confirmedStockEvents,allocations:state.allocations,references:MATCH_REFERENCE_ROWS})}
async function restoreSavedMatchProposals(){
 const saved=state.matchProposals;if(!saved||saved.version!==1||!Array.isArray(saved.rows))return null;
 const hash=await currentMatchBaseHash();if(saved.baseHash!==hash)return null;
 const docs=new Map(state.imed.map(d=>[String(d.id),d])),invoices=new Map(state.sepidar.map(x=>[String(x.id),x])),restored=[];
 for(const row of saved.rows){
  const d=docs.get(String(row.distributionId));if(!d)return null;
  const planned=[];for(const p of (row.planned||[])){const source=invoices.get(String(p.sourceId));if(!source)return null;planned.push({s:source,q:num(p.q),score:num(p.score),signals:Array.isArray(p.signals)?p.signals:[],ircConflict:!!p.ircConflict})}
  restored.push({d,already:num(row.already),target:num(row.target),got:num(row.got),left:num(row.left),total:num(row.total),status:String(row.status||'بدون تطبیق'),planned});
 }
 return restored;
}
async function persistMatchProposals(rows){
 const baseHash=await currentMatchBaseHash();
 state.matchProposals={version:1,baseHash,savedAt:new Date().toISOString(),rows:rows.map(x=>({distributionId:String(x.d.id),already:num(x.already),target:num(x.target),got:num(x.got),left:num(x.left),total:num(x.total),status:String(x.status||''),planned:(x.planned||[]).map(p=>({sourceId:String(p.s.id),q:num(p.q),score:num(p.score),signals:Array.isArray(p.signals)?p.signals:[],ircConflict:!!p.ircConflict,inventoryId:String(p.inventoryId||'')}))}))};
 await save();
 toast('پیشنهادهای تطبیق در همان پایگاه داده SQLite ذخیره شدند');
}
async function renderAllAutoMatches(){
 const restored=await restoreSavedMatchProposals();
 allAutoRows=restored||await calculateAllAutoMatches();
 if(!restored)await persistMatchProposals(allAutoRows);
 refresh();
 const complete=allAutoRows.filter(x=>x.status==='کامل').length,partial=allAutoRows.filter(x=>x.status==='ناقص').length,none=allAutoRows.filter(x=>x.status==='بدون تطبیق').length;
 const excludedDocs=state.imed.length-allAutoRows.length;
 const completeRate=allAutoRows.length?Math.round(complete/allAutoRows.length*100):0;$('allMatchStats').innerHTML=`محدوده: IRCهای دارای مانده مثبت | اسناد کنارگذاشته‌شده از جست‌وجو (صفر/فاقد Snapshot): <b>${faNum(excludedDocs)}</b> | تعداد اسناد در تطبیق: <b>${faNum(allAutoRows.length)}</b> | نرخ اسناد کامل: <b>${faNum(completeRate)}٪</b> (${faNum(complete)}) | ناقص: <b>${faNum(partial)}</b> | بدون تطبیق: <b>${faNum(none)}</b> | پیشنهاد جدید: <b>${faNum(allAutoRows.reduce((n,x)=>n+x.planned.length,0))}</b> ردیف فاکتور | مرجع: <b>${faNum(MATCH_REFERENCE_ROWS.length)}</b> ردیف جدول تطبیق (موارد وجه افتراق نامنطبق حذف می‌شوند)`;
 const sortedRows=allAutoRows.slice().sort((a,b)=>dateOrderValue(a.d?.distributionDate)-dateOrderValue(b.d?.distributionDate));
 const pageCount=Math.max(1,Math.ceil(sortedRows.length/5));allMatchPage=Math.min(allMatchPage,pageCount);
 const visibleRows=sortedRows.slice((allMatchPage-1)*5,allMatchPage*5);
 $('allMatchTable').innerHTML=allAutoRows.length?`${allAutoRows.length>visibleRows.length?`<div class="notice info">برای جلوگیری از هنگ مرورگر، فقط ۱۸۰ سند اول در صفحه نمایش داده می‌شود؛ خروجی CSV شامل همه ${faNum(allAutoRows.length)} سند است.</div>`:''}<div class="table-wrap"><table><thead><tr><th>انتخاب</th><th>شماره سند IMED</th><th>تاریخ</th><th>TypeID</th><th>دریافت‌کننده</th><th>گروه کالا</th><th>نام کامل کالا و وجه افتراق IMED / IRC</th><th>تعداد هدف</th><th>تخصیص قبلی</th><th>پیشنهاد جدید</th><th>باقیمانده</th><th>وضعیت</th><th>فاکتورهای سپیدار پیشنهادی و دلایل</th></tr></thead><tbody>${visibleRows.map(x=>`<tr><td><input type="checkbox" data-select-imed-doc="${esc(x.d.id)}" ${selectedAllMatchDocIds.has(String(x.d.id))?'checked':''}></td><td>${esc(x.d.distributionNo||'—')}</td><td>${esc(x.d.distributionDate||'—')}</td><td>${esc(x.d.typeId||inferTypeId(x.d)||'نامشخص')}</td><td>${esc(x.d.receiver||'—')}</td><td>${esc(x.d.mainGroup||x.d.productGroup||x.d.distributionType||'—')}</td><td>${esc(x.d.product||'—')}</td><td>${fullProductDetailsHtml(x.d)}</td><td>${faNum(x.target)}</td><td>${faNum(x.already)}</td><td>${faNum(x.got)}</td><td>${faNum(x.left)}</td><td><span class="tag ${x.status==='کامل'?'good':x.status==='بدون تطبیق'?'bad':'warn'}">${x.status}</span></td><td>${allMatchInvoiceRows(x).length?allMatchInvoiceRows(x).map(p=>`${p.isExisting?'✓ ثبت‌شده: ':'پیشنهادی: '}${esc(p.s.invoiceNo||'—')} (${esc(p.s.invoiceDate||'—')}) × ${faNum(p.q)}${p.score!==null&&p.score!==undefined?'؛ '+faNum(p.score)+' امتیاز':''}؛ ${esc((p.signals||[]).join('، '))}${p.ircConflict?' ⚠️ IRC متفاوت':''}`).join('<hr style="border:0;border-top:1px solid var(--line);margin:5px 0">'):'—'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">سندی برای تطبیق وجود ندارد.</div>';
 $('exportAllAutoMatches').disabled=!allAutoRows.length;
 const pager=$('allMatchPagination');if(pager) pager.innerHTML=`<button class="btn small" data-match-page="${Math.max(1,allMatchPage-1)}" ${allMatchPage<=1?'disabled':''}>قبلی</button><span class="smalltext">صفحه ${faNum(allMatchPage)} از ${faNum(pageCount)} — ${faNum(sortedRows.length)} سند</span><button class="btn small" data-match-page="${Math.min(pageCount,allMatchPage+1)}" ${allMatchPage>=pageCount?'disabled':''}>بعدی</button>`;
 renderUnmatchedMatches();
}
function getUnmatchedRows(){return allAutoRows.filter(x=>x.status==='بدون تطبیق')}
function renderUnmatchedMatches(){
 const q=norm($('unmatchedSearch')?.value||'');
 const rows=getUnmatchedRows().filter(x=>!q||norm([x.d.distributionNo,x.d.distributionDate,x.d.receiver,x.d.product,x.d.irc,x.status].join(' ')).includes(q)).sort((a,b)=>dateOrderValue(a.d?.distributionDate)-dateOrderValue(b.d?.distributionDate));
 const all=getUnmatchedRows();
 if($('unmatchedStats'))$('unmatchedStats').textContent=`${faNum(all.length)} سند نیازمند بررسی (${faNum(all.filter(x=>x.status==='ناقص').length)} ناقص، ${faNum(all.filter(x=>x.status==='بدون تطبیق').length)} بدون تطبیق) — ${faNum(rows.length)} نتیجه مطابق فیلتر`;
 if($('unmatchedTable'))$('unmatchedTable').innerHTML=rows.length?`<div class="table-wrap"><table><thead><tr><th>شماره سند</th><th>تاریخ</th><th>TypeID</th><th>دریافت‌کننده</th><th>گروه کالا</th><th>نام کامل کالا و وجه افتراق IMED / IRC</th><th>تعداد هدف</th><th>تخصیص قبلی</th><th>پیشنهاد جدید</th><th>باقیمانده</th><th>فاکتورهای پیشنهادی</th><th>وضعیت</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${esc(x.d.distributionNo||'—')}</td><td>${esc(x.d.distributionDate||'—')}</td><td>${esc(x.d.typeId||inferTypeId(x.d)||'نامشخص')}</td><td>${esc(x.d.receiver||'—')}</td><td>${esc(x.d.mainGroup||x.d.productGroup||x.d.distributionType||'—')}</td><td>${esc(x.d.product||'—')}</td><td>${fullProductDetailsHtml(x.d)}</td><td>${faNum(x.target)}</td><td>${faNum(x.already)}</td><td>${faNum(x.got)}</td><td><b>${faNum(x.left)}</b></td><td>${allMatchInvoiceRows(x).length?allMatchInvoiceRows(x).map(p=>`${p.isExisting?'✓ ثبت‌شده: ':'پیشنهادی: '}${esc(p.s.invoiceNo||'—')} × ${faNum(p.q)}${p.score!==null&&p.score!==undefined?' ('+faNum(p.score)+')':''}`).join('<br>'):'پیشنهاد قابل اتکا پیدا نشد'}</td><td><span class="tag ${x.status==='ناقص'?'warn':'bad'}">${x.status}</span></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">موردی با این جست‌وجو پیدا نشد.</div>';
 if($('exportUnmatched'))$('exportUnmatched').disabled=!all.length;
}
function exportUnmatched(){const rows=[['شماره سند','تاریخ','دریافت‌کننده','گروه کالا','نام کامل کالا و وجه افتراق IMED','IRCهای کالا','تعداد هدف','تخصیص قبلی','پیشنهاد جدید','باقیمانده','وضعیت','فاکتورهای پیشنهادی']];getUnmatchedRows().forEach(x=>rows.push([x.d.distributionNo,x.d.distributionDate,x.d.receiver,x.d.product,fullProductDetails(x.d).map(v=>v.name).join(' | '),fullProductDetails(x.d).map(v=>v.irc).filter(Boolean).join(' | '),x.target,x.already,x.got,x.left,x.status,x.planned.map(p=>`${p.s.invoiceNo} × ${p.q} (${p.score})`).join('؛ ')]));downloadCSV(rows,'IMED_Unmatched_Review.csv')}
async function ensureAutoMatchesReady(){if(!state.imed.length)throw Error('هیچ سند IMED وارد نشده است');await renderAllAutoMatches()}

async function exportAllAutoMatches(){
 try{
  await ensureAutoMatchesReady();
  const xmlRows=[],rejected=[],usedInventory={};
  for(const x of allAutoRows){
   const v=makeQuotaRows(x.d,false,false,usedInventory);
   if(v.errors.length){rejected.push(`${x.d.distributionNo||x.d.id}: ${v.errors.join('؛ ')}`);continue}
   xmlRows.push(...v.rows);
  }
  if(!xmlRows.length)throw Error('هیچ ردیف تخصیص‌یافته‌ای با TypeID، IRC، تعداد، فی، شماره/تاریخ فاکتور، InventoryID و اطلاعات گیرنده معتبر برای XML پیدا نشد.');
  const xml=quotaXml(xmlRows),parsed=new DOMParser().parseFromString(xml,'application/xml');
  if(parsed.querySelector('parsererror'))throw Error('ساختار XML معتبر نیست');
  downloadText(xml,'IMED_All_Matched_Invoices.xml','application/xml;charset=utf-8');
  const summary=`${faNum(xmlRows.length)} ردیف فاکتور معتبر در XML ساخته شد؛ ${faNum(rejected.length)} سند به‌دلیل خطای اطلاعات اجباری یا نبود تخصیص معتبر کنار گذاشته شد.`;
  toast(summary);
  if(rejected.length){
   console.warn('اسناد کنارگذاشته‌شده از XML:',rejected);
   downloadText('فهرست سندهای کنارگذاشته‌شده از XML\n'+rejected.join('\n'),'IMED_XML_Rejected_Documents.txt','text/plain;charset=utf-8');
  }
  return {downloaded:true,count:xmlRows.length,rejected:rejected.length};
 }catch(err){console.error(err);toast('ساخت XML کلی ناموفق بود: '+err.message);return {downloaded:false,error:err.message}}
}
let allMatchBusy=false;
async function refreshAutoMatchButtonState(){
 const buttons=[$('runAllAutoMatches'),$('runAllAutoMatches2')].filter(Boolean);if(!buttons.length||!state.imed.length)return;
 try{
  const baseHash=await matchCacheHash({matcherVersion:6,imed:state.imed,sepidar:state.sepidar,virtualInventory:state.virtualInventory,confirmedStockEvents:state.confirmedStockEvents,allocations:state.allocations,references:MATCH_REFERENCE_ROWS});
  const saved=await idbGet('matchCheckpoint:'+baseHash);
  if(cloudEnabled){
    try{
      const remote=await cloudRequest('/api/match-jobs?baseHash='+encodeURIComponent(baseHash));
      const job=remote.job;
      if(job&&job.status==='running'&&Number(job.percent)>0){
        const pct=Math.floor(Number(job.percent));
        buttons.forEach(b=>{if(!allMatchBusy){b.textContent='ادامه محاسبه از '+faNum(pct)+'٪';b.title='وضعیت ذخیره‌شده در Cloudflare Worker؛ '+(job.detail||'')}})
      }
    }catch(err){console.warn('Could not read Cloudflare matching job status',err)}
  }
  const next=Math.max(0,Math.min(state.imed.length,Number(saved?.nextIndex)||0));
  const percent=Math.floor(next/Math.max(1,state.imed.length)*100);
  const label=saved?.completed||next>=state.imed.length?'محاسبه مجدد':next>0?'ادامه محاسبه از '+faNum(percent)+'٪':'شروع محاسبه تطبیق';
  buttons.forEach(b=>{if(!allMatchBusy){b.textContent=label;b.title=next>0&&!saved?.completed?'ادامه از سند '+faNum(next+1)+'؛ '+faNum(next)+' سند قبلاً ذخیره شده':''}});
 }catch(err){console.warn('Could not refresh matching button state',err)}
}
async function runAllMatches(showView=true){
 if(allMatchBusy)return toast('محاسبه در حال انجام است؛ لطفاً صبر کن');
 allMatchBusy=true;const buttons=[$('runAllAutoMatches'),$('runAllAutoMatches2')].filter(Boolean);buttons.forEach(b=>{b.disabled=true;b.textContent='در حال محاسبه — ۰٪'});
 try{await renderAllAutoMatches();if(showView)document.querySelector('[data-view="allmatches"]')?.click();toast('محاسبه جدول تطبیق تمام شد')}
 catch(err){console.error(err);toast('محاسبه ناموفق بود: '+(err?.message||err))}
 finally{allMatchBusy=false;buttons.forEach(b=>{b.disabled=false});await refreshAutoMatchButtonState()}
}

const SERVER_MATCH_JOB_KEY='imedServerMatchJobId';
async function showServerMatchJob(){
 const jobId=localStorage.getItem(SERVER_MATCH_JOB_KEY),target=$('serverMatchJobStatus');
 if(!jobId){target.textContent='هنوز Job سمت سرور شروع نشده است.';return}
 if(!cloudEnabled){
  if(!cloudKey()){target.textContent='برای مشاهده Job، کلید اتصال Cloudflare را وارد کن.';return}
  try{await cloudRequest('/api/state')}catch(err){target.textContent='اتصال Cloudflare برقرار نشد: '+err.message;return}
 }
 const response=await cloudRequest('/api/server-match-jobs/'+encodeURIComponent(jobId));
 const job=response.job;
 target.textContent='Job '+job.id+' | '+job.status+' | '+faNum(job.completed)+' از '+faNum(job.total)+' سند'+(job.error?' | خطا: '+job.error:'');
 if(job.status==='completed'){
  const result=await cloudRequest('/api/server-match-jobs/'+encodeURIComponent(jobId)+'/results?offset=0');
  target.textContent+=' | '+faNum(result.results.length)+' نتیجه اول آماده بررسی است؛ هیچ تخصیصی خودکار ثبت نشده.';
 }
}
$('startServerMatchJob').addEventListener('click',async()=>{
 const button=$('startServerMatchJob');button.disabled=true;
 try{
  if(!cloudEnabled){
   if(!cloudKey())throw new Error('کلید اتصال Cloudflare در این مرورگر وارد نشده است. از بخش اتصال Cloudflare کلید را وارد کن.');
   await cloudRequest('/api/state');
   cloudStatus('اتصال Cloudflare تأیید شد؛ اطلاعات محلی و ابری بدون تغییر باقی می‌مانند.');
  }
  // Run against the existing cloud snapshot; uploading local data requires explicit confirmation.
  await saveQueue;
  const result=await cloudRequest('/api/server-match-jobs',{method:'POST',body:'{}'});
  localStorage.setItem(SERVER_MATCH_JOB_KEY,result.job.id);
  await showServerMatchJob();
  toast('Job سمت سرور ثبت شد. بعد از بستن مرورگر هم زمان‌بندی سرور ادامه می‌دهد.');
 }catch(err){toast('شروع Job ناموفق بود: '+err.message)}
 finally{button.disabled=false}
});
$('checkServerMatchJob').addEventListener('click',()=>showServerMatchJob().catch(err=>toast(err.message)));

$('runAllAutoMatches').addEventListener('click',()=>runAllMatches(true));
$('runAllAutoMatches2').addEventListener('click',()=>runAllMatches(false));
$('exportAllAutoMatches').addEventListener('click',exportAllAutoMatches);
$('unmatchedSearch').addEventListener('input',renderUnmatchedMatches);
$('exportUnmatched').addEventListener('click',exportUnmatched);

$('exportAudit').addEventListener('click',()=>{let d=state.imed.find(x=>x.id===state.currentDoc);if(!d)return;let rows=[['شماره سند توزیع','تاریخ سند','IRC','کالا','تعداد هدف','شماره فاکتور','تاریخ فاکتور','مشتری','مقدار تخصیص','فی','مبلغ']];allocationsFor(d.id).forEach(a=>rows.push([d.distributionNo,d.distributionDate,d.irc,d.product,d.quantity,a.invoiceNo,a.invoiceDate,a.customer,a.allocatedQty,a.unitPrice,num(a.allocatedQty)*num(a.unitPrice)]));downloadCSV(rows,`audit_${d.distributionNo||'distribution'}.csv`)});

// ------------------------------------------------------------------
// IMED live virtual inventory bridge, XML export and form autofill
// ------------------------------------------------------------------
function buildInventoryBridgeSource(){return String.raw`(()=>{
  const digits=s=>String(s??'').replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const norm=s=>digits(s).toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\u200c\s\-_/،,().:]/g,'');
  const num=s=>{const x=digits(s).replace(/[٬,\s]/g,'').replace(/[^0-9.-]/g,'');const n=Number(x);return Number.isFinite(n)?n:null};
  const aliases={inventoryId:['inventoryid','کدانبارمجازی','شناسهانبارمجازی','شناسهانبار','کدموجودی','شمارهانبارمجازی','کدانبار'],irc:['irc','کدirc','شناسهirc'],remainingQty:['تعدادباقیمانده','مقدارباقیمانده','ماندهتعداد','مانده','موجودیباقیمانده','remainingqty','remainingquantity'],initialQty:['تعداداولیه','مقداراولیه','تعدادورود','مقدارورود','initialqty','quantity'],product:['نامکالا','ناممحصول','شرحکالا','کالا','محصول','productname'],entryDate:['تاریخورود','تاریخثبت','تاریخایجاد','تاریخ','entrydate']};
  const pick=(h,a)=>h.findIndex(x=>a.some(y=>x===norm(y)||x.includes(norm(y))));
  const tables=[...document.querySelectorAll('table')];let found=[];
  for(const t of tables){const trs=[...t.querySelectorAll('tr')];for(let hr=0;hr<Math.min(trs.length,8);hr++){const hs=[...trs[hr].children].map(c=>norm(c.innerText));if(!hs.length)continue;const ix={};for(const k of Object.keys(aliases))ix[k]=pick(hs,aliases[k]);if(ix.inventoryId>=0&&ix.irc>=0&&ix.remainingQty>=0){let rows=[];for(const tr of trs.slice(hr+1)){const cells=[...tr.children].map(c=>c.innerText.trim());if(cells.length<=Math.max(ix.inventoryId,ix.irc,ix.remainingQty))continue;const inventoryId=digits(cells[ix.inventoryId]).trim(),irc=digits(cells[ix.irc]).replace(/\D/g,'');const remainingQty=num(cells[ix.remainingQty]);if(!inventoryId||!irc||remainingQty===null)continue;rows.push({inventoryId,irc,product:ix.product>=0?cells[ix.product]:'',initialQty:ix.initialQty>=0?num(cells[ix.initialQty]):null,remainingQty,entryDate:ix.entryDate>=0?cells[ix.entryDate]:'',rawCells:cells})}if(rows.length)found.push({table:t,headerRow:hr,rows,headers:hs,score:rows.length+10});}}
  }
  if(!found.length){console.error('IMED Inventory Sync: جدول مناسب پیدا نشد. باید جدول صفحه شامل ستون‌های InventoryID، IRC و مقدار باقیمانده باشد.');console.table(tables.map((t,i)=>({table:i,headers:[...t.querySelectorAll('tr:first-child th, tr:first-child td')].map(c=>c.innerText).join(' | ')})));return}
  found.sort((a,b)=>b.score-a.score);const best=found[0];
  const payload={schema:'imed-virtual-inventory/v1',fetchedAt:new Date().toISOString(),sourceUrl:location.href,pageTitle:document.title,tableCount:found.length,rows:best.rows};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='imed_virtual_inventory_'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
  console.log('IMED virtual inventory exported:',best.rows.length,'rows. Source:',location.href);
  const bodyText=document.body.innerText||'';if(/صفحه\s*\d+\s*(از|\/)\s*\d+|page\s*\d+\s*(of|\/)\s*\d+/i.test(bodyText))console.warn('احتمالاً جدول صفحه‌بندی دارد. اگر همه صفحات نمایش داده نشده‌اند، هر صفحه را جداگانه خروجی بگیر و Snapshotها را ادغام کن.');
  console.table(best.rows.slice(0,10));
})();`}
// One dashboard entry point for active-stock exports. All data stays in the browser.
function downloadCenterMessage(message){
 const target=$('downloadCenterStatus');
 if(target)target.textContent=message;
}
async function downloadPositiveStockExcel(){
 try{
  downloadCenterMessage('در حال تهیه اکسل از Snapshot انبار با مانده مثبت و پیشنهادهای جدید…');
  await ensureAutoMatchesReady();
  const active=latestPositiveVirtualInventoryRows(effectiveVirtualInventory());
  if(!active.length)throw Error('هیچ InventoryID با مانده مثبت در Snapshot فعلی پیدا نشد. ابتدا از IMED موجودی تازه دریافت کن.');
  if(!window.XLSX)await loadExternalScript(XLSX_JS_URL,'XLSX');
  if(!window.XLSX)throw Error('کتابخانه Excel بارگذاری نشد.');
  const stockRows=active.map(v=>({
   InventoryID:String(v.inventoryId||''),IRC:String(v.irc||''),RemainingQty:num(v.remainingQty),
   Product:String(v.persianName||v.product||''),Model:String(v.model||''),
   EntryDate:String(v.entryDate||''),SnapshotDate:String(state.virtualInventoryMeta?.fetchedAt||'')
  }));
  const suggestions=allAutoRows.flatMap(x=>(x.planned||[]).map(p=>({
   DistributionNo:String(x.d.distributionNo||''),IMED_IRC:String(x.d.irc||''),
   InvoiceNo:String(p.s?.invoiceNo||''),InvoiceDate:String(p.s?.invoiceDate||''),
   Customer:String(p.s?.customer||''),Product:String(p.s?.product||''),
   AllocatedCount:num(p.q),RialPrice:num(p.s?.unitPrice),
   AmountRial:num(p.q)*num(p.s?.unitPrice),
   RemainingIRC:positiveInventoryByIrc(effectiveVirtualInventory()).get(norm(x.d.irc))||0,
   ReviewStatus:'پیشنهاد تطبیق؛ پیش از ثبت تأیید شود'
  })));
  const book=XLSX.utils.book_new();
  const sheet=(rows,headers)=>XLSX.utils.json_to_sheet(rows.length?rows:[Object.fromEntries(headers.map(h=>[h,'']))],{header:headers});
  XLSX.utils.book_append_sheet(book,sheet(stockRows,['InventoryID','IRC','RemainingQty','Product','Model','EntryDate','SnapshotDate']),'Positive_Inventory');
  XLSX.utils.book_append_sheet(book,sheet(suggestions,['DistributionNo','IMED_IRC','InvoiceNo','InvoiceDate','Customer','Product','AllocatedCount','RialPrice','AmountRial','RemainingIRC','ReviewStatus']),'Match_Proposals');
  const exclusions=[{Reason:'IRC با مانده صفر/ناموجود خارج از دامنه فعلی',Count:state.imed.length-allAutoRows.length},{Reason:'اسناد در محدوده با مانده مثبت',Count:allAutoRows.length},{Reason:'ردیف‌های پیشنهاد تطبیق',Count:suggestions.length}];
  XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(exclusions),'Summary');
  XLSX.writeFile(book,'IMED_Positive_Inventory_Matches.xlsx');
  downloadCenterMessage('اکسل آماده شد: '+faNum(active.length)+' رکورد مانده مثبت؛ '+faNum(suggestions.length)+' ردیف پیشنهاد تطبیق. ثبت واقعی هنوز انجام نشده است.');
 }catch(err){console.error('Excel export failed',err);downloadCenterMessage('دانلود اکسل انجام نشد: '+err.message);toast('دانلود اکسل ناموفق: '+err.message)}
}
$('downloadReadyExcel')?.addEventListener('click',downloadPositiveStockExcel);
$('downloadReadyXml')?.addEventListener('click',async()=>{
 downloadCenterMessage('در حال بررسی ردیف‌های XML با مانده مثبت، کد دریافت‌کننده و InventoryID معتبر…');
 const result=await exportAllAutoMatches();
 downloadCenterMessage(result?.downloaded?'XML دریافت شد: '+faNum(result.count)+' ردیف معتبر؛ '+faNum(result.rejected)+' سند کنار گذاشته شده. قبل از آپلود، Snapshot و تطبیق‌ها را بررسی کن.':'XML آماده نشد: '+(result?.error||'اطلاعات کافی یا معتبر پیدا نشد.'));
});
$('downloadReadyJs')?.addEventListener('click',async()=>{
 downloadCenterMessage('در حال ساخت JavaScript دسته‌ای مخصوص Console برای فاکتورهای دارای مانده مثبت…');
 try{
  await buildAllDocumentsBatchScript();
  downloadCenterMessage('JavaScript دانلود شد. این نسخه فقط کمک‌فرم دسته‌ای است؛ ثبت نهایی و مرحله دوم به تأیید دستی نیاز دارند.');
 }catch(err){console.error('Console script export failed',err);downloadCenterMessage('JavaScript آماده نشد: '+err.message);toast('ساخت JavaScript ناموفق: '+err.message)}
});
// Receiver Coding workbook stays local in IndexedDB; only approved mappings are
// stored in SQLite/cloud state. This avoids uploading a huge 88k-row coding file.
let receiverCodingIndex=null,receiverReview=[],receiverCodingFileName='';
const RECEIVER_CODING_CACHE_KEY='receiverCodingRows:v1';
function receiverCodingStatus(message){if($('receiverCodingStatus'))$('receiverCodingStatus').textContent=message}
function receiverCodingSavedMapping(name){
 const key=window.IMEDReceiverMatcher?.norm(name);
 return key?(state.receiverMappings||{})[key]:null;
}
function receiverCodingNames(){
 const names=new Map();
 for(const s of state.sepidar||[])if(String(s.customer||'').trim())names.set(window.IMEDReceiverMatcher.norm(s.customer),String(s.customer).trim());
 for(const d of state.imed||[])if(String(d.receiver||'').trim())names.set(window.IMEDReceiverMatcher.norm(d.receiver),String(d.receiver).trim());
 return [...names.values()].sort((a,b)=>a.localeCompare(b,'fa'));
}
function receiverCodingRun(){
 const matcher=window.IMEDReceiverMatcher;
 if(!matcher||!receiverCodingIndex)throw Error('ابتدا فایل Coding را وارد کن.');
 const names=receiverCodingNames();
 if(!names.length)throw Error('ابتدا فاکتورهای سپیدار یا اسناد IMED را وارد کن.');
 receiverReview=names.map(name=>({name,match:matcher.find(receiverCodingIndex,name)}));
 const exact=receiverReview.filter(x=>x.match.status==='exact').length;
 const approved=receiverReview.filter(x=>x.match.status==='user_approved').length;
 const manual=receiverReview.filter(x=>x.match.status==='review').length;
 const missed=receiverReview.filter(x=>x.match.status==='not_found').length;
 receiverCodingStatus('جست‌وجو در '+faNum(receiverCodingIndex.sourceRows)+' رکورد Coding؛ '+faNum(names.length)+' نام مشتری | '+faNum(exact)+' تطبیق یکتای قابل‌اعمال | '+faNum(approved)+' تأیید مستقیم | '+faNum(manual)+' نیازمند بازبینی | '+faNum(missed)+' بدون تطبیق مطمئن.');
 const review=receiverReview.map((x,i)=>({...x,i})).filter(x=>x.match.status==='review').slice(0,45);
 const target=$('receiverCodingReview');
 if(target)target.innerHTML=review.length?'<div class="table-wrap"><table><thead><tr><th>مشتری سپیدار</th><th>نام و کدهای پیشنهادی Coding</th><th>انتخاب دقیق</th></tr></thead><tbody>'+
  review.map(x=>'<tr><td>'+esc(x.name)+'</td><td>'+((x.match.candidates||[]).slice(0,3).map(c=>esc(c.record.name)+' ('+esc(c.record.category)+', '+esc(c.record.city||'شهر نامشخص')+') — '+esc(c.record.code)).join('<br>')||'گزینه نزدیک پیدا نشد')+'</td><td><select data-receiver-pick="'+x.i+'" style="max-width:260px"><option value="">انتخاب دستی</option>'+x.match.candidates.map(c=>'<option value="'+esc(c.record.code)+'">'+esc(c.record.code+' | '+c.record.name+' | '+c.record.category+' | '+(c.record.city||'—'))+'</option>').join('')+'</select> <button class="btn small" data-receiver-confirm="'+x.i+'">تأیید همین کد</button></td></tr>').join('')+'</tbody></table></div><div class="smalltext">فقط ۴۵ مورد مبهم اول نمایش داده شده‌اند؛ فایل CSV شامل همه نتایج است.</div>':'<div class="smalltext">مورد مبهمی برای انتخاب دستی وجود ندارد.</div>';
 return receiverReview;
}
function receiverMappingFromEntry(e,source){
 const typeId=e.type==='medical'?'2':e.type==='distributor'?'15':'';
 return {code:String(e.code),typeId,category:e.category,codingName:e.name,city:e.city||'',source,verifiedAt:new Date().toISOString()};
}
async function receiverApplySafe(){
 if(!receiverReview.length)receiverCodingRun();
 let changed=0,conflicts=0,untyped=0;
 for(const x of receiverReview){
  if(!['exact','user_approved'].includes(x.match.status)||!x.match.code)continue;
  const e=x.match.candidates.find(c=>c.record.code===x.match.code)?.record;
  if(!e)continue;
  const mapped=receiverMappingFromEntry(e,x.match.status==='user_approved'?'user-approved-alias':'unique-coding-name');
  if(!mapped.typeId){untyped++;continue}
  const k=window.IMEDReceiverMatcher.norm(x.name);
  const prev=state.receiverMappings[k];
  if(prev&&prev.code!==mapped.code){conflicts++;continue}
  if(!prev){state.receiverMappings[k]=mapped;changed++}
 }
 if(changed)await save();
 receiverCodingStatus('کدهای قطعی ذخیره شدند: '+faNum(changed)+' نام جدید؛ '+faNum(conflicts)+' تضاد با نگاشت قبلی (بدون تغییر)؛ '+faNum(untyped)+' نوع مرکز بدون TypeID قطعی (برای بررسی). موارد مبهم خودکار اعمال نشدند.');
 toast(faNum(changed)+' نام مشتری با کد دریافت‌کننده قطعی ذخیره شد');
}
$('receiverCodingFile')?.addEventListener('change',async event=>{
 const f=event.target.files?.[0];if(!f)return;
 receiverCodingStatus('در حال خواندن کامل Excel و ساخت نمایه نام‌های دریافت‌کننده…');
 try{
  if(!window.XLSX)await loadExternalScript(XLSX_JS_URL,'XLSX');
  const workbook=XLSX.read(await f.arrayBuffer(),{type:'array',cellDates:false});
  const matcher=window.IMEDReceiverMatcher;
  if(!matcher)throw Error('ماژول جست‌وجوی کدینگ بارگذاری نشد؛ صفحه را تازه کن.');
  let records=[];
  for(const sheetName of workbook.SheetNames){
   const sheetRows=XLSX.utils.sheet_to_json(workbook.Sheets[sheetName],{header:1,raw:false,defval:''});
   try{const parsed=matcher.fromSheet(sheetRows);if(parsed.length>records.length)records=parsed}catch(_){}
  }
  if(records.length<1)throw Error('ردیف‌های Coding در اکسل پیدا نشدند.');
  receiverCodingIndex=matcher.buildIndex(records);
  receiverCodingFileName=f.name;
  await idbPut(RECEIVER_CODING_CACHE_KEY,records);
  receiverCodingStatus('فایل '+f.name+' بارگذاری شد؛ '+faNum(records.length)+' رکورد، '+faNum(receiverCodingIndex.entries.length)+' کد فعال قابل جست‌وجو. دکمه جست‌وجو را بزن.');
 }catch(err){console.error(err);receiverCodingStatus('خطای فایل Coding: '+err.message);toast('خطا: '+err.message)}
});
$('receiverCodingSearch')?.addEventListener('click',()=>{
 try{receiverCodingRun()}catch(err){receiverCodingStatus(err.message);toast(err.message)}
});
$('receiverCodingApplySafe')?.addEventListener('click',async()=>{
 try{await receiverApplySafe()}catch(err){receiverCodingStatus(err.message);toast(err.message)}
});
$('receiverCodingExport')?.addEventListener('click',()=>{
 try{
  if(!receiverReview.length)receiverCodingRun();
  const rows=[['نام مشتری','وضعیت','ReceiverCode قطعی','کد پیشنهادی اول','نام Coding اول','ماهیت اول','شهر اول','امتیاز اول','کد پیشنهادی دوم','نام Coding دوم','توضیح']];
  receiverReview.forEach(x=>{const a=x.match.candidates||[],c=a[0],d=a[1];rows.push([x.name,x.match.status,x.match.code||'',c?.record.code||'',c?.record.name||'',c?.record.category||'',c?.record.city||'',c?.score||'',d?.record.code||'',d?.record.name||'',x.match.reason||''])});
  downloadCSV(rows,'IMED_Receiver_Coding_Name_Match_Review.csv');
 }catch(err){receiverCodingStatus(err.message);toast(err.message)}
});
$('receiverCodingReview')?.addEventListener('click',async event=>{
 const btn=event.target.closest('[data-receiver-confirm]');if(!btn)return;
 const i=Number(btn.dataset.receiverConfirm),item=receiverReview[i];
 const selector=$('receiverCodingReview').querySelector('[data-receiver-pick="'+i+'"]'),code=selector?.value;
 if(!item||!code)return toast('ابتدا کد دریافت‌کننده موردنظر را انتخاب کن.');
 const record=item.match.candidates.find(c=>c.record.code===code)?.record;
 if(!record)return toast('کد انتخاب‌شده در فهرست پیشنهادها نیست.');
 if(!confirm('تطبیق این مشتری را تأیید می‌کنی؟\n'+item.name+'\n'+record.name+' | '+record.code+' | '+record.category+' | '+(record.city||'شهر نامشخص')))return;
 const k=window.IMEDReceiverMatcher.norm(item.name),previous=state.receiverMappings[k];
 if(previous&&previous.code!==code&&!confirm('این مشتری قبلاً کد متفاوتی داشت. نگاشت قبلی جایگزین شود؟'))return;
 state.receiverMappings[k]=receiverMappingFromEntry(record,'manual-reviewed');
 await save();
 toast('ReceiverCode انتخاب‌شده برای این نام مشتری ذخیره شد');
});
(async()=>{try{
 const records=await idbGet(RECEIVER_CODING_CACHE_KEY);
 if(Array.isArray(records)&&records.length&&window.IMEDReceiverMatcher){
  receiverCodingIndex=window.IMEDReceiverMatcher.buildIndex(records);
  receiverCodingStatus('فایل Coding قبلی از حافظه همین مرورگر بازیابی شد ('+faNum(records.length)+' رکورد). می‌توانی دوباره جست‌وجو کنی.');
 }
}catch(e){console.warn('Receiver Coding local cache unavailable',e)}})();
function downloadText(text,name,type='text/plain;charset=utf-8'){const blob=new Blob([text],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500)}
async function copyText(text){try{await navigator.clipboard.writeText(text);toast('کد در کلیپ‌بورد کپی شد')}catch(e){const ta=document.createElement('textarea');ta.value=text;document.body.appendChild(ta);ta.select();document.execCommand('copy');ta.remove();toast('کد کپی شد')}}
function renderInventory(){const q=norm($('inventorySearch')?.value||'');const stockInfo=confirmedStockSummary();const rows=(state.virtualInventory||[]).map(v=>({...v,officialRemainingQty:v.remainingQty,remainingQty:stockInfo.projected.has(window.IMEDConfirmedStock.key(v.irc,v.inventoryId))?stockInfo.projected.get(window.IMEDConfirmedStock.key(v.irc,v.inventoryId)):num(v.remainingQty),receiptReduction:num(v.remainingQty)-(stockInfo.projected.get(window.IMEDConfirmedStock.key(v.irc,v.inventoryId))??num(v.remainingQty))})).filter(v=>!q||norm(Object.values(v).join(' ')).includes(q));const meta=state.virtualInventoryMeta||{};if($('invRows'))$('invRows').textContent=faNum(state.virtualInventory.length);if($('invQty'))$('invQty').textContent=faNum(stockInfo.currentQty);if($('invIRC'))$('invIRC').textContent=faNum(new Set(state.virtualInventory.map(v=>v.irc).filter(Boolean)).size);if($('invWhen'))$('invWhen').textContent=meta.fetchedAt?new Date(meta.fetchedAt).toLocaleString('fa-IR'):'—';if($('inventorySyncInfo'))$('inventorySyncInfo').textContent=meta.fetchedAt?`آخرین Snapshot: ${new Date(meta.fetchedAt).toLocaleString('fa-IR')} | ${meta.pageTitle||''} | ${meta.sourceUrl||''}`:'هنوز Snapshot از IMED وارد نشده است.';if($('inventorySyncBadge')){$('inventorySyncBadge').textContent=meta.fetchedAt?'دریافت‌شده از IMED':'هنوز همگام‌سازی نشده';$('inventorySyncBadge').className='tag '+(meta.fetchedAt?'good':'warn')};if(!$('inventoryTable'))return;const cols=[['inventoryId','کد انبار مجازی'],['entryDate','تاریخ ورود به انبار مجازی'],['irc','IRC'],['mainGroup','گروه اصلی'],['subGroup','گروه فرعی'],['persianName','نام فارسی کامل کالا'],['persianDistinction','وجه افتراق فارسی'],['legalCompany','کمپانی قانونی'],['manufacturerCountry','کشور سازنده اصلی'],['mainSupplier','شرکت تامین کننده اصلی'],['model','مدل'],['distributedQty','تعداد توزیع'],['initialQty','تعداد کل موجودی اولیه'],['remainingQty','مانده محاسباتی پس از ثبت'],['officialRemainingQty','مانده رسمی IMED'],['receiptReduction','کاهش ثبت‌شده پس از Snapshot'],['supplierType','نوع تامین کننده'],['distributionIssuer','صادر کننده سند توزیع'],['declaration','اظهار'],['orderRegistration','ثبت سفارش'],['batchNo','شماره سری ساخت / بچ'],['strategicReserves','ذخایر استراتژیک'],['productionDate','تاریخ تولید'],['expiryDate','تاریخ انقضاء']];$('inventoryTable').innerHTML=rows.length?`<div class="table-wrap"><table><thead><tr>${cols.map(c=>`<th>${c[1]}</th>`).join('')}</tr></thead><tbody>${rows.slice(0,1000).map(v=>`<tr>${cols.map(([k])=>`<td>${esc((v[k]??(k==='persianName'?v.product:''))===''?'—':(v[k]??(k==='persianName'?v.product:'')))}</td>`).join('')}</tr>`).join('')}</tbody></table></div><div class="smalltext" style="margin-top:8px">نمایش ${faNum(Math.min(rows.length,1000))} ردیف از ${faNum(rows.length)} ردیف فیلترشده؛ جدول شامل تمام ۲۲ ستون فایل IMED است.</div>`:'<div class="empty">هنوز موجودی مجازی از IMED وارد نشده یا نتیجه‌ای با این جست‌وجو وجود ندارد.</div>'}
$('inventoryBridgeCode').value=buildInventoryBridgeSource();
$('downloadInventoryBridge').onclick=()=>downloadText(buildInventoryBridgeSource(),'IMED_Virtual_Inventory_Sync.js','text/javascript;charset=utf-8');
$('copyInventoryBridge').onclick=()=>copyText(buildInventoryBridgeSource());
$('inventorySearch').addEventListener('input',renderInventory);
$('inventorySnapshotInput').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;
 try{
   let rows=[],meta={};
   const ext=(f.name.split('.').pop()||'').toLowerCase();
   if(ext==='json'){
     const obj=JSON.parse(await f.text());rows=Array.isArray(obj)?obj:obj.rows;meta=obj;
     if(!Array.isArray(rows))throw Error('فایل JSON باید آرایه یا فیلد rows داشته باشد');
   }else{
     const aliases={
       inventoryId:['کد انبار مجازی','InventoryID','Inventory Id','شناسه انبار','شناسه موجودی','کد موجودی'],entryDate:['تاریخ ورود به انبار مجازی','تاریخ ورود','تاریخ ثبت','تاریخ رسید','EntryDate','Date'],irc:['IRC','کد IRC','شناسه IRC'],mainGroup:['گروه اصلی'],subGroup:['گروه فرعی'],persianName:['نام فارسی کامل کالا','نام فارسی کالا','نام کالا','کالا','نام محصول','شرح کالا','شرح کالا/خدمت','Product','ProductName'],persianDistinction:['وجه افتراق فارسی','وجه افتراق'],legalCompany:['کمپانی قانونی'],manufacturerCountry:['کشور سازنده اصلی','کشور سازنده'],mainSupplier:['شرکت تامین کننده اصلی','تامین کننده اصلی'],model:['مدل'],distributedQty:['تعداد توزیع'],initialQty:['تعداد کل موجودی اولیه','تعداد اولیه','مقدار اولیه','موجودی اولیه','InitialQty','Initial Quantity'],remainingQty:['تعداد باقیمانده در انبار مجازی','موجودی باقیمانده','تعداد باقیمانده','باقیمانده','مانده','مقدار باقیمانده','RemainingQty','Remaining Quantity','موجودی قابل توزیع'],supplierType:['نوع تامین کننده','نوع تأمین کننده'],distributionIssuer:['صادر کننده سند توزیع','صادرکننده سند توزیع'],declaration:['اظهار'],orderRegistration:['ثبت سفارش'],batchNo:['شماره سری ساخت / بچ','شماره سری ساخت','سری ساخت','بچ'],strategicReserves:['ذخایر استراتژیک','ذخایر راهبردی'],productionDate:['تاریخ تولید'],expiryDate:['تاریخ انقضاء','تاریخ انقضا']
     };
     const hn=v=>norm(v).replace(/تعداد|مقدار/g,'');
     const ab=await f.arrayBuffer(),sig=new Uint8Array(ab,0,Math.min(4,ab.byteLength));
     const htmlFile=(sig[0]===0xFF&&sig[1]===0xFE)||(sig[0]===0xFE&&sig[1]===0xFF)||sig[0]===0x3C||sig[0]===0xEF;
     if(htmlFile){
       let html;
       if(sig[0]===0xFF&&sig[1]===0xFE)html=new TextDecoder('utf-16le').decode(ab);
       else if(sig[0]===0xFE&&sig[1]===0xFF)html=new TextDecoder('utf-16be').decode(ab);
       else html=new TextDecoder('utf-8').decode(ab);
       const doc=new DOMParser().parseFromString(html,'text/html'),table=doc.querySelector('table');
       if(!table)throw Error('در فایل خروجی IMED جدول پیدا نشد');
       const trs=[...table.querySelectorAll('tr')].filter(tr=>tr.closest('table')===table);
       const cellText=tr=>[...tr.children].filter(el=>el.matches('td,th')).map(td=>(td.textContent||'').replace(/\\u00a0/g,' ').trim());
       if(!trs.length)throw Error('ردیف عنوان ستون‌ها در فایل پیدا نشد');
       const header=cellText(trs[0]),idx={};
       for(const [key,alts] of Object.entries(aliases)){const pos=header.findIndex(h=>alts.some(a=>hn(h)===hn(a)||hn(h).includes(hn(a))));if(pos>=0)idx[key]=pos}
       if(idx.inventoryId===undefined||idx.irc===undefined||idx.remainingQty===undefined)throw Error('ستون‌های کد انبار مجازی، IRC و تعداد باقیمانده در فایل پیدا نشد');
       rows=trs.slice(1).map(tr=>cellText(tr)).filter(r=>r.some(x=>x!=='')).map(r=>{const o={};for(const k of Object.keys(aliases))o[k]=idx[k]===undefined?'':(r[idx[k]]??'');o.product=o.persianName;return o});
       meta={pageTitle:'فایل انبار مجازی IMED',sourceUrl:'فایل آپلودشده: '+f.name,fetchedAt:new Date().toISOString()};
     }else{
        if(!window.XLSX)await loadExternalScript(XLSX_JS_URL,'XLSX');
        if(!window.XLSX)throw Error('کتابخانه Excel بارگذاری نشد؛ منابع جایگزین در دسترس نیستند. اتصال اینترنت را بررسی کن');
       const wb=XLSX.read(ab,{type:'array',cellDates:false});let best={score:0};
       for(const sn of wb.SheetNames){const mat=XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,defval:'',raw:false});for(let ri=0;ri<Math.min(mat.length,15);ri++){const h=(mat[ri]||[]).map(x=>String(x??'').trim()),found={};for(const [key,alts] of Object.entries(aliases)){const pos=h.findIndex(cell=>alts.some(a=>hn(cell)===hn(a)||hn(cell).includes(hn(a))));if(pos>=0)found[key]=pos}const score=Object.keys(found).length+(found.inventoryId!==undefined?3:0)+(found.irc!==undefined?3:0)+(found.remainingQty!==undefined?3:0);if(score>best.score)best={score,sn,mat,ri,found}}}
       if(!best.sn||best.found.inventoryId===undefined||best.found.irc===undefined||best.found.remainingQty===undefined)throw Error('ستون‌های کد انبار مجازی، IRC و موجودی باقیمانده پیدا نشد');
       rows=best.mat.slice(best.ri+1).filter(r=>r&&r.some(v=>String(v??'').trim())).map(r=>{const o={};for(const k of Object.keys(aliases))o[k]=best.found[k]===undefined?'':r[best.found[k]]??'';o.product=o.persianName;return o});
       meta={pageTitle:'فایل انبار مجازی IMED - '+best.sn,sourceUrl:'فایل آپلودشده: '+f.name,fetchedAt:new Date().toISOString()};
     }
   }
   const cleaned=rows.map(r=>{
     const rv=r.remainingQty??r.remaining_qty??r.remainQty??r.RemainingQty??r['تعداد باقیمانده در انبار مجازی']??r['موجودی باقیمانده'];
     return{id:id(),inventoryId:String(r.inventoryId??r.InventoryID??r.inventory_id??r['کد انبار مجازی']??'').trim(),entryDate:String(r.entryDate??r.date??r['تاریخ ورود به انبار مجازی']??r['تاریخ ورود']??''),irc:latin(r.irc??r.IRC??'').replace(/\D/g,''),mainGroup:String(r.mainGroup??r['گروه اصلی']??''),subGroup:String(r.subGroup??r['گروه فرعی']??''),persianName:String(r.persianName??r.product??r.productName??r.name??r['نام فارسی کالا']??r['نام کالا']??''),product:String(r.persianName??r.product??r.productName??r.name??r['نام فارسی کالا']??r['نام کالا']??''),persianDistinction:String(r.persianDistinction??r['وجه افتراق فارسی']??''),legalCompany:String(r.legalCompany??r['کمپانی قانونی']??''),manufacturerCountry:String(r.manufacturerCountry??r['کشور سازنده اصلی']??''),mainSupplier:String(r.mainSupplier??r['شرکت تامین کننده اصلی']??''),model:String(r.model??r['مدل']??''),distributedQty:r.distributedQty==null?num(r['تعداد توزیع']):num(r.distributedQty),initialQty:r.initialQty==null?num(r['تعداد کل موجودی اولیه']):num(r.initialQty),remainingQty:rv==null||String(rv).trim()===''?NaN:num(rv),supplierType:String(r.supplierType??r['نوع تامین کننده']??''),distributionIssuer:String(r.distributionIssuer??r['صادر کننده سند توزیع']??''),declaration:String(r.declaration??r['اظهار']??''),orderRegistration:String(r.orderRegistration??r['ثبت سفارش']??''),batchNo:String(r.batchNo??r['شماره سری ساخت / بچ']??r['شماره سری ساخت']??''),strategicReserves:String(r.strategicReserves??r['ذخایر استراتژیک']??''),productionDate:String(r.productionDate??r['تاریخ تولید']??''),expiryDate:String(r.expiryDate??r['تاریخ انقضاء']??r['تاریخ انقضا']??''),imedUnitPrice:r.imedUnitPrice??r.imedInvoiceUnitPrice??r.invoiceUnitPriceRial??r.unitPriceRial??r['فی ریالی']??r['قیمت واحد ریالی']??null,imedTotalAmount:r.imedTotalAmount??r.imedInvoiceTotalRial??r.invoiceTotalRial??null};
   }).filter(r=>r.inventoryId&&r.irc&&Number.isFinite(r.remainingQty));
   if(!cleaned.length)throw Error('ردیف معتبری با InventoryID، IRC و موجودی باقیمانده پیدا نشد؛ عنوان ستون‌ها و فایل را بررسی کن');
   const oldInventoryForReconcile=state.virtualInventory.slice();
   if($('mergeInventorySnapshots').checked){
     const m=new Map(state.virtualInventory.map(v=>[String(v.inventoryId),v]));
     cleaned.forEach(v=>m.set(String(v.inventoryId),v));state.virtualInventory=[...m.values()];
   }else state.virtualInventory=cleaned;
   const transitions=window.IMEDConfirmedStock.reconcileTransitions(oldInventoryForReconcile,state.virtualInventory,state.confirmedStockEvents);
   if(transitions.issued.length&&confirm('در Snapshot تازه کاهش متناظر با '+faNum(transitions.issued.length)+' ردیف دیده شده است. آیا کاهش را با شماره اسناد صادرشده در لیست رسمی IMED کنترل و تأیید می‌کنی؟')){
    const ids=new Set(transitions.issued),when=new Date().toISOString();
    state.confirmedStockEvents=state.confirmedStockEvents.map(e=>ids.has(e.id)?{...e,reflectedAt:when}:e);
   }
   if(transitions.returned.length&&confirm('در Snapshot تازه برگشت متناظر با '+faNum(transitions.returned.length)+' ردیف ردشده دیده شده است. آیا برگشت را با وضعیت رد در لیست رسمی IMED کنترل و تأیید می‌کنی؟')){
    const ids=new Set(transitions.returned),when=new Date().toISOString();
    state.confirmedStockEvents=state.confirmedStockEvents.map(e=>ids.has(e.id)?{...e,reversalReflectedAt:when}:e);
   }
   state.virtualInventoryMeta={fetchedAt:meta.fetchedAt||new Date().toISOString(),sourceUrl:meta.sourceUrl||'',pageTitle:meta.pageTitle||f.name,rowCount:state.virtualInventory.length,mergedPages:$('mergeInventorySnapshots').checked?(num(state.virtualInventoryMeta?.mergedPages)||1)+1:1};
   await save();renderInventory();toast(`${faNum(cleaned.length)} ردیف انبار مجازی IMED از فایل وارد شد`);
 }catch(err){console.error(err);toast('آپلود انبار مجازی ناموفق: '+err.message)}
 e.target.value='';
};
$('exportInventoryCSV').onclick=()=>{const cols=[['inventoryId','کد انبار مجازی'],['entryDate','تاریخ ورود به انبار مجازی'],['irc','IRC'],['mainGroup','گروه اصلی'],['subGroup','گروه فرعی'],['persianName','نام فارسی کالا'],['persianDistinction','وجه افتراق فارسی'],['legalCompany','کمپانی قانونی'],['manufacturerCountry','کشور سازنده اصلی'],['mainSupplier','شرکت تامین کننده اصلی'],['model','مدل'],['distributedQty','تعداد توزیع'],['initialQty','تعداد کل موجودی اولیه'],['remainingQty','تعداد باقیمانده در انبار مجازی'],['supplierType','نوع تامین کننده'],['distributionIssuer','صادر کننده سند توزیع'],['declaration','اظهار'],['orderRegistration','ثبت سفارش'],['batchNo','شماره سری ساخت / بچ'],['strategicReserves','ذخایر استراتژیک'],['productionDate','تاریخ تولید'],['expiryDate','تاریخ انقضاء']];downloadCSV([cols.map(c=>c[1]),...state.virtualInventory.map(v=>cols.map(([k])=>v[k]??''))],'imed_virtual_inventory.csv')};
function refreshXmlDocs(){const el=$('xmlDocSelect');if(!el)return;const prev=el.value||state.currentDoc;el.innerHTML='<option value="">انتخاب سند</option>'+state.imed.map(d=>`<option value="${esc(d.id)}">${esc(d.distributionNo)} — ${esc(d.product)} — ${faNum(d.quantity)}</option>`).join('');if(state.imed.some(d=>d.id===prev))el.value=prev;if(el.value)loadXmlDoc(el.value);}
const DISTRIBUTION_TYPE_IDS=Object.freeze({
 'تک نسخه ای':'1',
 'موسسات پزشکی و مراکز درمانی':'2',
 'آزمایشگاه':'4',
 'دندانپزشکی':'5',
 'داروخانه ها':'6',
 'مطب':'9',
 'عرضه کننده':'15',
 'تک نسخه ای بیمارستانی':'17',
 'موارد خاص':'18',
 'سازمان انتقال خون':'19',
 'انبار ذخیره استراتژیک در استان':'21'
});
const DISTRIBUTION_TYPE_ALIASES=Object.freeze({
 '1':['تک نسخه ای','تک نسخه‌ای'],
 '2':['موسسات پزشکی و مراکز درمانی','مؤسسات پزشکی و مراکز درمانی','موسسه پزشکی و مرکز درمانی','مؤسسه پزشکی و مرکز درمانی'],
 '4':['آزمایشگاه','آزمایشگاه ها','آزمایشگاه‌ها'],
 '5':['دندانپزشکی','دندان پزشکی'],
 '6':['داروخانه','داروخانه ها','داروخانه‌ها'],
 '9':['مطب'],
 '15':['عرضه کننده','عرضه‌کننده'],
 '17':['تک نسخه ای بیمارستانی','تک نسخه‌ای بیمارستانی'],
 '18':['موارد خاص'],
 '19':['سازمان انتقال خون'],
 '21':['انبار ذخیره استراتژیک در استان','انبار ذخیره راهبردی در استان']
});
const VALID_DISTRIBUTION_TYPE_IDS=new Set(Object.values(DISTRIBUTION_TYPE_IDS));
function inferTypeId(d){
 // Receiver nature is the primary source when supplied; distribution type is fallback only when nature is absent.
 const nature=String(d?.receiverNature||'').trim();
 let type=norm(nature||d?.distributionType||'');
 if(!type)return'2';
 type=type.replace(/^ماهیتدریافتکننده/,'').replace(/^نوعتوزیع/,'');
 for(const [typeId,aliases] of Object.entries(DISTRIBUTION_TYPE_ALIASES)){
  if(aliases.some(label=>norm(label)===type))return typeId;
 }
 const prefixed=type.match(/^(\\d{1,2})(.+)$/);
 if(prefixed&&VALID_DISTRIBUTION_TYPE_IDS.has(prefixed[1])){
  const suffix=prefixed[2];
  for(const [typeId,aliases] of Object.entries(DISTRIBUTION_TYPE_ALIASES)){
   if(typeId===prefixed[1]&&aliases.some(label=>norm(label)===suffix))return typeId;
  }
 }
 return '2';
}
function applyKnownTypeIds(){
 let changed=0,unresolved=0;
 for(const d of state.imed){
  const current=String(d.typeId||'').trim();
  if(current)continue;
  const inferred=inferTypeId(d);
  if(inferred){d.typeId=inferred;changed++}
  else if(!String(d.distributionType||'').trim())unresolved++;
 }
 return{changed,unresolved};
}
function loadXmlDoc(docId){
 const d=state.imed.find(x=>x.id===docId);if(!d)return;
 const mappedTypeId=inferTypeId(d);
 $('xmlTypeId').value=d.typeId||mappedTypeId;
 $('xmlReceiverCode').value=d.receiverCode||'';
 const typeSource=d.typeId?'TypeID ذخیره‌شده در سند':mappedTypeId?'نگاشت دقیق از نوع توزیع':'نوع توزیع نامشخص؛ TypeID را حدس نمی‌زنیم';
 $('xmlHeaderHint').textContent=`گیرنده: ${d.receiver||'—'} | نوع توزیع: ${d.distributionType||'ثبت نشده'} | ${typeSource}`;
 renderXmlRows();
}
$('xmlDocSelect').addEventListener('change',e=>loadXmlDoc(e.target.value));
$('saveXmlHeader').onclick=()=>{const d=state.imed.find(x=>x.id===$('xmlDocSelect').value);if(!d)return toast('سند توزیع را انتخاب کن');d.typeId=$('xmlTypeId').value.trim();d.receiverCode=$('xmlReceiverCode').value.trim();save();renderXmlRows();toast('مشخصات گیرنده ذخیره شد')};
function autoSaveXmlHeader(){const d=state.imed.find(x=>x.id===$('xmlDocSelect').value);if(!d)return;d.typeId=$('xmlTypeId').value.trim();d.receiverCode=$('xmlReceiverCode').value.trim();save()}$('xmlTypeId').addEventListener('change',autoSaveXmlHeader);$('xmlReceiverCode').addEventListener('change',autoSaveXmlHeader);
function stockCandidates(d,a){const irc=norm(d.irc||a.irc||'');return latestPositiveVirtualInventoryRows(effectiveVirtualInventory()).filter(v=>norm(v.irc)===irc)}
function resolveStock(d,a,used={}){const c=stockCandidates(d,a);const ok=v=>num(v.remainingQty)-num(used[v.inventoryId]||0)>=num(a.allocatedQty);if(a.inventoryId){const v=c.find(x=>String(x.inventoryId)===String(a.inventoryId));if(v&&ok(v))return{row:v,reason:'انتخاب‌شده'};return{row:null,reason:'InventoryID انتخاب‌شده موجودی کافی ندارد یا در Snapshot نیست'}}const eligible=c.filter(ok);const exact=eligible.filter(v=>Math.abs(num(v.remainingQty)-num(used[v.inventoryId]||0)-num(a.allocatedQty))<0.00001);if(exact.length===1)return{row:exact[0],reason:'تطبیق یکتای مقدار با باقیمانده'};if(exact.length>1)return{row:null,reason:'چند InventoryID با باقیمانده برابر پیدا شد؛ انتخاب دستی لازم است'};if(eligible.length===1)return{row:eligible[0],reason:'تنها InventoryID دارای موجودی کافی'};if(!eligible.length)return{row:null,reason:c.length?'موجودی باقیمانده کافی نیست':'IRC در Snapshot انبار پیدا نشد'};const sorted=eligible.slice().sort((a,b)=>(num(a.remainingQty)-num(used[a.inventoryId]||0))-(num(b.remainingQty)-num(used[b.inventoryId]||0))||String(a.inventoryId).localeCompare(String(b.inventoryId)));return{row:sorted[0],reason:'کمترین مانده کافی برای همان IRC؛ از Snapshot موجودی'}}
function quotaAllocationsFor(d){
 const saved=allocationsFor(d.id);
 const autoRow=allAutoRows.find(x=>String(x.d?.id)===String(d.id));
 const proposed=(autoRow?.planned||[]).filter(p=>num(p.q)>0&&p.s).map(p=>({id:'proposal:'+String(p.s.id),sourceId:p.s.id,allocatedQty:num(p.q),invoiceNo:p.s.invoiceNo,invoiceDate:p.s.invoiceDate,customer:p.s.customer,product:p.s.product,irc:p.s.irc,unitPrice:p.s.unitPrice,inventoryId:String(p.inventoryId||''),_proposal:p}));
 const key=a=>a.sourceId?'id:'+String(a.sourceId):'invoice:'+norm(a.invoiceNo)+'|'+norm(a.invoiceDate)+'|'+norm(a.product);
 const savedKeys=new Set(saved.map(key));
 return [...saved,...proposed.filter(a=>!savedKeys.has(key(a)))];
}
function renderXmlRows(){
 const did=$('xmlDocSelect')?.value,d=state.imed.find(x=>x.id===did);
 if(!d||!$('xmlRecordsTable'))return;
 const alloc=quotaAllocationsFor(d);
 if(!alloc.length){$('xmlRecordsTable').innerHTML='<div class="empty">برای این سند هنوز تخصیص یا پیشنهاد تطبیق محاسبه‌شده‌ای وجود ندارد.</div>';$('xmlValidation').innerHTML='';return}
 let used={},rows=[];
 for(const a of alloc){const r=resolveStock(d,a,used),stock=r.row;if(stock)used[stock.inventoryId]=(used[stock.inventoryId]||0)+num(a.allocatedQty);rows.push({a,stock,reason:r.reason,candidates:stockCandidates(d,a)})}
 $('xmlRecordsTable').innerHTML=`<div class="section-head"><div><h2>تخصیص‌ها و انتخاب موجودی مجازی</h2><p>تخصیص‌های ثبت‌شده و پیشنهادهای خودکار نمایش داده می‌شوند؛ موجودی فقط از IRC همان کالا در Snapshot گرفته می‌شود.</p></div><span class="tag neutral">${faNum(alloc.length)} ردیف</span></div><div class="table-wrap"><table><thead><tr><th>فاکتور فروش</th><th>تاریخ</th><th>تعداد XML</th><th>فی ریالی سپیدار</th><th>مبلغ تخصیص (ریال)</th><th>InventoryID از IMED</th><th>وضعیت</th></tr></thead><tbody>${rows.map(({a,stock,reason,candidates})=>`<tr><td>${esc(a.invoiceNo)}${a._proposal?'<div class="smalltext">پیشنهاد خودکار</div>':''}</td><td>${esc(a.invoiceDate||'—')}</td><td>${faNum(a.allocatedQty)}</td><td>${financialValue(a.unitPrice)}</td><td>${moneyOrDash(computedLineTotal(a.allocatedQty,a.unitPrice))}</td><td><select data-stockalloc="${esc(a.id)}" style="min-width:230px;padding:7px;border:1px solid var(--line);border-radius:7px"><option value="">انتخاب دستی / نامشخص</option>${candidates.map(v=>`<option value="${esc(v.inventoryId)}" ${String(a.inventoryId||stock?.inventoryId||'')===String(v.inventoryId)?'selected':''}>${esc(v.inventoryId)} — مانده ${faNum(v.remainingQty)} — ${esc(v.product||'')}</option>`).join('')}</select></td><td>${stock?'<span class="tag good">قابل استفاده</span>':`<span class="tag warn">${esc(reason)}</span>`}</td></tr>`).join('')}</tbody></table></div>`;
 $('xmlRecordsTable').querySelectorAll('[data-stockalloc]').forEach(sel=>sel.onchange=()=>{
  const a=alloc.find(x=>String(x.id)===sel.dataset.stockalloc);if(!a)return;
  if(a._proposal){a._proposal.inventoryId=sel.value;persistMatchProposals(allAutoRows).then(renderXmlRows).catch(err=>toast('ذخیره InventoryID پیشنهاد ناموفق بود: '+err.message))}
  else{a.inventoryId=sel.value;save();renderXmlRows()}
 });
 validateXmlDoc(d,false)
}
function makeQuotaRows(d,checkXmlTotal=true,forForm=false,sharedInventoryUsed=null){let used=sharedInventoryUsed||{},rows=[],errors=[],skipped=[];if(!d)return{rows,errors:['سندی انتخاب نشده است'],total:0,skipped};
 const inventoryIrc=norm(d.irc),inventoryCapacity=num(positiveInventoryByIrc(effectiveVirtualInventory()).get(inventoryIrc));
 if(inventoryCapacity<=0)return{rows,errors:['این IRC موجودی مجازی با مانده مثبت ندارد؛ در اولویت فعلی ثبت نیست.'],total:0,skipped};
 const docAllocations=quotaAllocationsFor(d);
 const formIrcKey='irc:'+inventoryIrc;
 const availableForForm=inventoryCapacity-num(used[formIrcKey]||0);
 const requestedForForm=docAllocations.reduce((sum,a)=>sum+Math.max(0,num(a.allocatedQty)),0);
 if(forForm&&requestedForForm>availableForForm+0.00001)return{rows,errors:['جمع تعداد فاکتور از مانده مثبت قابل استفاده این IRC بیشتر است؛ اسکریپت فرم ساخته نمی‌شود.'],total:0,skipped};/* تطبیق ناقص به‌تنهایی مانع ساخت اسکریپت ثبت نیست؛ فقط ردیف‌های پیشنهادی با تعداد مثبت ارسال می‌شوند. */const rawTypeId=String(d.typeId||'').trim();const mappedTypeId=inferTypeId(d);const hasTypeSource=String(d.receiverNature||d.distributionType||'').trim();const typeId=rawTypeId||mappedTypeId;const receiverCode=String(d.receiverCode||'').trim();if(rawTypeId&&hasTypeSource&&mappedTypeId&&rawTypeId!==mappedTypeId)errors.push(`TypeID ذخیره‌شده (${rawTypeId}) با نوع توزیع «${d.distributionType||'—'}» و نگاشت مرجع (${mappedTypeId}) مغایرت دارد.`);for(const a of docAllocations){const r=forForm?{row:null,reason:'فیلدهای درخواستی خالی گذاشته شدند'}:resolveStock(d,a,used);const inv=r.row;
 const customerNameForCoding=a.customer||d.receiver||'';
 const approvedReceiverCode=approvedReceiverCodeForCustomer(customerNameForCoding);
 const approvedTypeId=state.receiverMappings?.[window.IMEDReceiverMatcher?.norm(customerNameForCoding)||norm(customerNameForCoding)]?.typeId||'';
 if(approvedTypeId&&rawTypeId&&String(rawTypeId)!==String(approvedTypeId))errors.push('TypeID صریح سند با ماهیت کدینگ تأییدشده این مشتری سازگار نیست؛ قبل از خروجی اصلاح شود.');
 const selectedReceiverCode=approvedReceiverCode||receiverCode;
 const row={TypeID:approvedTypeId||(approvedReceiverCode&&APPROVED_RECEIVER_CODING_ALIASES.has(norm(customerNameForCoding))?'2':typeId),IRC:String(d.irc||a.irc||''),Count:num(a.allocatedQty),RialPrice:num(a.unitPrice),InvoiceNo:String(a.invoiceNo||''),InvoiceDate:String(a.invoiceDate||''),InventoryID:forForm?'':(inv?String(inv.inventoryId):String(a.inventoryId||'')),ReceiverCode:forForm?'':selectedReceiverCode,ReceiverName:forForm?'':String(approvedReceiverCode?(a.customer||d.receiver):d.receiver||'')};let miss=[];const required=forForm?['TypeID','IRC','Count','RialPrice','InvoiceNo','InvoiceDate']:['TypeID','IRC','Count','RialPrice','InvoiceNo','InvoiceDate','InventoryID','ReceiverCode','ReceiverName'];for(const k of required){if(row[k]===''||row[k]===0||row[k]==null)miss.push(k)}if(!forForm&&!inv)miss.push('InventoryID/موجودی قابل تأیید');if(inv)used[inv.inventoryId]=(used[inv.inventoryId]||0)+row.Count;if(miss.length){const message=`فاکتور ${row.InvoiceNo||'؟'}: فیلدهای ضروری ناقص یا نامعتبر: ${[...new Set(miss)].join('، ')} (${r.reason})`;errors.push(message);continue}else rows.push(row)}const total=rows.reduce((s,x)=>s+x.Count,0);if(total>num(d.quantity)+0.00001)errors.push(`تعداد تخصیص‌یافته (${faNum(total)}) از مقدار سند IMED (${faNum(d.quantity)}) بیشتر است؛ ابتدا تخصیص اضافی را اصلاح کن.`);else if(checkXmlTotal&&total+0.00001<num(d.quantity))skipped.push(`تطبیق ناقص: تعداد تخصیص‌یافته ${faNum(total)} از مقدار سند IMED (${faNum(d.quantity)}) کمتر است؛ XML با مقدار واقعی تخصیص‌یافته ساخته می‌شود.`);if(!docAllocations.length)errors.push('هیچ فاکتور فروشی به این سند تخصیص داده نشده یا پیشنهاد تطبیقی محاسبه نشده است.');if(forForm&&!rows.length&&!errors.length)errors.push('هیچ ردیفی با فیلدهای اجباری کافی برای ارسال به فرم IMED باقی نماند.');if(forForm&&!errors.length&&rows.length)used[formIrcKey]=num(used[formIrcKey]||0)+total;return{rows,errors,total,skipped}}
function xmlEsc(s){return String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;')}
function quotaXml(rows){return `<?xml version="1.0" encoding="UTF-8"?>\n<QuotaList>\n${rows.map(r=>'  <Quota>\n'+Object.entries(r).map(([k,v])=>`    <${k}>${xmlEsc(v)}</${k}>`).join('\n')+'\n  </Quota>').join('\n')}\n</QuotaList>\n`}
function validateXmlDoc(d,show=true){
 const v=makeQuotaRows(d);
 if(show&&$('xmlValidation')){
  const errors=v.errors.length?'<div class="notice warn"><b>'+faNum(v.rows.length)+' ردیف آماده، '+faNum(v.errors.length)+' خطای ضروری</b><ul>'+v.errors.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>':'';
  const warnings=v.skipped.length?'<div class="notice warn"><b>هشدار تعداد / تخصیص</b><ul>'+v.skipped.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul><p>XML در صورت نبود خطای ضروری، فقط برای همین ردیف‌های معتبر و با تعداد واقعی تخصیص‌یافته ساخته می‌شود؛ این پیام به معنی تکمیل مقدار کل سند نیست.</p></div>':'';
  const success=!v.errors.length&&!v.skipped.length?'<div class="notice good">اعتبارسنجی موفق: '+faNum(v.rows.length)+' ردیف XML؛ جمع تعداد '+faNum(v.total)+' با مقدار سند برابر است.</div>':'';
  $('xmlValidation').innerHTML=errors+warnings+success;
 }
 return v
}
$('resolveInventoryIds').onclick=()=>{const d=state.imed.find(x=>x.id===$('xmlDocSelect').value);if(!d)return toast('سند انتخاب نشده');let used={},alloc=quotaAllocationsFor(d);for(const a of alloc){const r=resolveStock(d,a,used);if(r.row){if(!a.inventoryId)a.inventoryId=r.row.inventoryId;used[r.row.inventoryId]=(used[r.row.inventoryId]||0)+num(a.allocatedQty)}}if(alloc.some(a=>a._proposal))persistMatchProposals(allAutoRows).then(renderXmlRows).catch(err=>toast('ذخیره پیشنهادهای InventoryID ناموفق بود: '+err.message));else{save();renderXmlRows()}toast('پیشنهادهای یکتای InventoryID اعمال شدند؛ موارد مبهم را دستی انتخاب کن')};
$('buildXml').onclick=()=>{const d=state.imed.find(x=>x.id===$('xmlDocSelect').value);if(!d)return toast('سند انتخاب نشده');d.typeId=$('xmlTypeId').value.trim();d.receiverCode=$('xmlReceiverCode').value.trim();const v=validateXmlDoc(d,true);if(v.errors.length){$('xmlOutputPanel').style.display='none';toast('ساخت XML متوقف شد؛ ابتدا خطاهای ضروری ردیف‌ها را اصلاح کن');return}if(!v.rows.length){$('xmlOutputPanel').style.display='none';toast('برای این سند هیچ ردیف تخصیصی یا پیشنهادی وجود ندارد');return}const xml=quotaXml(v.rows);const parsed=new DOMParser().parseFromString(xml,'application/xml');if(parsed.querySelector('parsererror'))return toast('خطای ساختار XML');$('xmlOutput').value=xml;$('xmlOutputPanel').style.display='block';state.lastXml={distributionId:d.id,rows:v.rows,xml,createdAt:new Date().toISOString()};save();refreshScriptDocs();$('xmlOutputPanel').scrollIntoView({behavior:'smooth',block:'start'});toast('XML آماده است؛ از دکمه کپی استفاده کن')};
$('copyXml').onclick=async()=>{const el=$('xmlOutput');if(!el?.value)return toast('ابتدا XML را بساز');try{await navigator.clipboard.writeText(el.value);toast('XML کپی شد')}catch(e){el.focus();el.select();toast('متن انتخاب شد؛ Copy را بزن')}};
let selectedScriptInvoice=null;
let scriptDocSearchPage=1;
async function refreshScriptDocs(){
 const el=$('scriptDocSelect');if(!el)return;
 const prev=el.value||'';
 el.innerHTML='<option value="">انتخاب سند</option>'+state.imed.filter(d=>positiveInventoryByIrc(effectiveVirtualInventory()).has(norm(d.irc))).map(d=>`<option value="${esc(d.id)}">${esc(d.distributionNo)} — ${esc(d.product)}</option>`).join('');
 if(state.imed.some(d=>d.id===prev))el.value=prev;
 try{
  await ensureAutoMatchesReady();
  renderScriptDocSearch();
  if(el.value)renderScriptReady();
 }catch(err){
  $('scriptDocSearchResults').innerHTML='<div class="notice warn">'+esc(err.message||'بارگذاری تطبیق‌ها ناموفق بود')+'</div>';
 }
}
function renderScriptDocSearch(){
 const input=$('scriptDocSearch'),box=$('scriptDocSearchResults');if(!input||!box)return;
 const q=norm(input.value||'');
 const rows=[];
 for(const match of allAutoRows){
  for(const item of allMatchInvoiceRows(match)){
   const s=item.s;if(!s||!item.q||item.q<=0)continue;
   rows.push({doc:match.d,s,q:item.q,score:item.score,signals:item.signals||[],existing:!!item.isExisting});
  }
 }
 const unique=new Map();
 rows.forEach(x=>{const key=String(x.doc.id)+'|'+String(x.s.id||x.s.invoiceNo)+'|'+norm(x.s.invoiceDate);if(!unique.has(key))unique.set(key,x)});
 const list=[...unique.values()].filter(x=>!q||[x.s.invoiceNo,x.s.invoiceDate,x.s.customer,x.s.product,x.s.irc,x.doc.distributionNo].some(v=>norm(v||'').includes(q))).sort((a,b)=>dateOrderValue(a.s.invoiceDate)-dateOrderValue(b.s.invoiceDate));
 if(!list.length){scriptDocSearchPage=1;box.innerHTML='<div class="empty">'+(allAutoRows.length?'فاکتور سپیداری با این جست‌وجو در تطبیق‌های ثبت‌شده یا پیشنهادی پیدا نشد.':'ابتدا تطبیق خودکار را در بخش «تطبیق و ردیابی» اجرا کن تا فاکتورهای پیدا‌شده اینجا فهرست شوند.')+'</div>';return}
 const pageSize=4,pageCount=Math.max(1,Math.ceil(list.length/pageSize));
 scriptDocSearchPage=Math.min(Math.max(1,scriptDocSearchPage),pageCount);
 const visible=list.slice((scriptDocSearchPage-1)*pageSize,scriptDocSearchPage*pageSize);
 box.innerHTML='<div class="smalltext" style="margin-bottom:7px">'+faNum(list.length)+' ردیف فاکتور سپیدارِ تطبیق‌شده یا پیشنهادی — نمایش '+faNum(visible.length)+' ردیف در هر صفحه</div><div class="script-doc-results-viewport"><div class="smalltext script-table-hint">برای دیدن ستون‌های بعدی و چک‌باکس انتخاب، نوار افقی پایین جدول را بکش یا جدول را به چپ و راست حرکت بده.</div><div class="table-wrap script-doc-table-scroll" tabindex="0" role="region" aria-label="جدول فاکتورهای سپیدار؛ قابل پیمایش افقی"><table><thead><tr><th>شماره فاکتور سپیدار</th><th>تاریخ</th><th>مشتری</th><th>کالا</th><th>تعداد تخصیص</th><th>فی ریالی سپیدار</th><th>مبلغ تخصیص (ریال)</th><th>سند توزیع مرتبط</th><th>وضعیت</th><th></th></tr></thead><tbody>'+visible.map(x=>'<tr><td><b>'+esc(x.s.invoiceNo||'—')+'</b></td><td>'+esc(x.s.invoiceDate||'—')+'</td><td>'+esc(x.s.customer||'—')+'</td><td>'+esc(x.s.product||'—')+'</td><td>'+faNum(x.q)+'</td><td>'+financialValue(x.s.unitPrice)+'</td><td>'+moneyOrDash(computedLineTotal(x.q,x.s.unitPrice))+'</td><td>'+esc(x.doc.distributionNo||'—')+'</td><td><span class="tag '+(x.existing?'good':'warn')+'">'+(x.existing?'تخصیص ثبت‌شده':'پیشنهاد تطبیق')+'</span></td><td><div class="actions" style="margin:0"><label class="smalltext" style="display:inline-flex;align-items:center;gap:6px;white-space:nowrap"><input type="checkbox" data-script-select="'+esc(x.doc.id)+'" data-script-invoice="'+esc(x.s.invoiceNo||'')+'" data-script-date="'+esc(x.s.invoiceDate||'')+'" '+(selectedScriptInvoice&&String(selectedScriptInvoice.docId)===String(x.doc.id)&&String(selectedScriptInvoice.invoiceNo||'')===String(x.s.invoiceNo||'')&&String(selectedScriptInvoice.invoiceDate||'')===String(x.s.invoiceDate||'')?'checked':'')+'> انتخاب برای ساخت اسکریپت</label><button class="btn small" data-script-review="'+esc(x.doc.id)+'">جزئیات تطبیق</button></div></td></tr>').join('')+'</tbody></table></div></div><div class="actions" id="scriptDocSearchPagination" style="justify-content:flex-end;margin-top:10px"><button class="btn small" data-script-page="'+Math.max(1,scriptDocSearchPage-1)+'" '+(scriptDocSearchPage<=1?'disabled':'')+'>قبلی</button><span class="smalltext">صفحه '+faNum(scriptDocSearchPage)+' از '+faNum(pageCount)+'</span><button class="btn small" data-script-page="'+Math.min(pageCount,scriptDocSearchPage+1)+'" '+(scriptDocSearchPage>=pageCount?'disabled':'')+'>بعدی</button></div>';
}
$('scriptDocSearch')?.addEventListener('input',()=>{scriptDocSearchPage=1;renderScriptDocSearch()});
$('scriptDocSearchResults')?.addEventListener('click',e=>{const b=e.target.closest('[data-script-page]');if(!b)return;scriptDocSearchPage=Number(b.dataset.scriptPage)||1;renderScriptDocSearch()});
$('scriptDocSearchResults')?.addEventListener('change',e=>{
 const select=e.target.closest('[data-script-select]');if(!select)return;
 if(select.checked){
  selectedScriptInvoice={docId:select.dataset.scriptSelect,invoiceNo:select.dataset.scriptInvoice||'',invoiceDate:select.dataset.scriptDate||''};
  $('scriptDocSelect').value=selectedScriptInvoice.docId;
 }else if(selectedScriptInvoice&&String(selectedScriptInvoice.docId)===String(select.dataset.scriptSelect)&&String(selectedScriptInvoice.invoiceNo||'')===String(select.dataset.scriptInvoice||'')&&String(selectedScriptInvoice.invoiceDate||'')===String(select.dataset.scriptDate||'')){
  selectedScriptInvoice=null;
 }
 renderScriptDocSearch();
 renderScriptReady();
 if(selectedScriptInvoice)$('scriptReadyStatus').scrollIntoView({behavior:'smooth',block:'center'});
 toast(selectedScriptInvoice?'فاکتور انتخاب شد؛ اسکریپت همین فاکتور آماده شد.':'انتخاب فاکتور برداشته شد.');
});
$('scriptDocSearchResults')?.addEventListener('click',e=>{
 const review=e.target.closest('[data-script-review]');if(!review)return;
 const docId=review.dataset.scriptReview;
 goto('reconcile');refreshDocOptions();$('reconcileDoc').value=docId;openDoc(docId);
 $('invoiceFilter').value='';$('productMatch').value='auto';
 $('findCandidates').click();
 $('candidateResults').scrollIntoView({behavior:'smooth',block:'center'});
});
function buildFormAutofillSource(d,rows){
 const data=JSON.stringify(rows);
 return `/* IMED multi-product helper — distribution ${String(d.distributionNo||'')}
   Each run handles ONE invoice group (invoice number + date), selected in a prompt when needed.
   Phase 1: paste on IMED form; fills header and checks all matching IRC products.
   Then click "افزودن به سند توزیع" manually; after reload paste the same code and choose the SAME invoice group for Phase 2.
   Phase 2: after the page reloads and products appear in the lower grid, paste the SAME code again.
   It fills per-product sold quantities and attempts unit prices when the price column can be identified.
   It never clicks final submit. */
(async()=>{
'use strict';
const ALL_ROWS=${data};
let ROWS=ALL_ROWS;
const FORM={date:'ctl00_MainContent_Date_InvoiceDate',invoice:'ctl00_MainContent_txt_InvoiceNo',radio:'ctl00_MainContent_rbtnCenterTypeLevel1',add:'ctl00_MainContent_Btn_Add',temp:'ctl00_MainContent_btn_Temp'};
const norm=s=>String(s??'').toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\\u200c\\s_\\-،,().]/g,'').replace(/٫/g,'.');
const digits=s=>String(s??'').replace(/[۰-۹]/g,c=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g,c=>'٠١٢٣٤٥٦٧٨٩'.indexOf(c));
const ircOf=r=>digits(r.IRC??r.irc??'').replace(/\\D/g,'');
const unique=a=>[...new Set(a.filter(Boolean).map(String))];
const groupKey=r=>digits(r.InvoiceNo??'').trim()+'||'+digits(r.InvoiceDate??'').trim();
const groupMap=new Map();
for(const r of ALL_ROWS){const k=groupKey(r);if(!groupMap.has(k))groupMap.set(k,[]);groupMap.get(k).push(r)}
const GROUPS=[...groupMap.entries()].map(([key,rows])=>({key,rows,invoice:digits(rows[0].InvoiceNo??'').trim(),date:digits(rows[0].InvoiceDate??'').trim()}));
if(GROUPS.length>1){const choices=GROUPS.map((g,i)=>(i+1)+') فاکتور '+(g.invoice||'—')+' | تاریخ '+(g.date||'—')+' | '+g.rows.length+' ردیف').join('\\n');const answer=prompt('چند فاکتور در این سند وجود دارد. فقط یکی را برای این نوبت انتخاب کن؛ پس از بررسی و ثبت موقت، همین کد را دوباره اجرا کن و فاکتور بعدی را انتخاب کن.\\n\\n'+choices+'\\n\\nشماره فاکتور موردنظر را وارد کن:','1');if(answer===null){console.info('[IMED helper] انتخاب فاکتور لغو شد');return}const n=Number(digits(answer).trim());if(!Number.isInteger(n)||n<1||n>GROUPS.length){alert('شماره انتخابی معتبر نیست.');return}ROWS=GROUPS[n-1].rows;}
const ircs=unique(ROWS.map(ircOf));
const invoices=unique(ROWS.map(r=>digits(r.InvoiceNo??'').trim()));
const dates=unique(ROWS.map(r=>digits(r.InvoiceDate??'').trim()));
const types=unique(ROWS.map(r=>String(r.TypeID??'').trim()));
const log=(...x)=>console.log('[IMED helper]',...x);
function setValue(el,v){if(!el)return false;const proto=el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;const setter=Object.getOwnPropertyDescriptor(proto,'value')?.set;if(setter)setter.call(el,String(v??''));else el.value=String(v??'');el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new KeyboardEvent('keyup',{bubbles:true,key:' ',code:'Space'}));el.dispatchEvent(new Event('change',{bubbles:true}));return true}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function exactCellHasIrc(tr,irc){return [...tr.querySelectorAll('td')].some(td=>digits(td.textContent).replace(/\\D/g,'')===irc)}
function setRadio(type){const el=document.querySelector('input[name="ctl00$MainContent$rbtnCenterTypeLevel1"][value="'+CSS.escape(type)+'"]');if(!el)return false;el.click();return true}
function makePanel(message){let p=document.getElementById('imedMultiHelperPanel');if(!p){p=document.createElement('div');p.id='imedMultiHelperPanel';p.dir='rtl';p.style.cssText='position:fixed;z-index:2147483647;top:14px;right:14px;width:340px;max-width:calc(100vw - 36px);background:#fff;color:#172b43;border:1px solid #8ca6c4;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.22);padding:12px;font:13px Tahoma,sans-serif;line-height:1.8';document.body.appendChild(p)}p.innerHTML='<b>IMED — ثبت چندکالایی</b><div style="margin:8px 0">'+message+'</div><button id="imedMultiClose" style="padding:6px 12px">بستن</button>';p.querySelector('#imedMultiClose').onclick=()=>p.remove()}
if(!ROWS.length){makePanel('هیچ ردیف تخصیصی در کد وجود ندارد.');return}
if(invoices.length>1||dates.length>1){makePanel('این سند شامل بیش از یک شماره فاکتور یا تاریخ است. چون سربرگ ایمد فقط یک شماره و تاریخ دارد، اجرای خودکار متوقف شد. فاکتورها را جداگانه به سندهای مستقل تقسیم کنید.');console.error('Mixed invoice header values',invoices,dates);return}
const validTypes=['1','2','4','5','6','9','15','17','18','19','21'];
if(!ircs.length||ircs.some(x=>!/^\\d+$/.test(x))){makePanel('کد IRC معتبر برای همه ردیف‌ها موجود نیست؛ هیچ تغییری در فرم انجام نشد.');return}
if(invoices.length!==1||!invoices[0]||dates.length!==1||!dates[0]){makePanel('شماره فاکتور و تاریخ باید برای این گروه مشخص و یکتا باشند؛ هیچ تغییری در فرم انجام نشد.');return}
if(types.length!==1||!validTypes.includes(types[0])){makePanel('TypeID معتبر و یکتا در داده‌های این گروه پیدا نشد. نوع گیرنده/توزیع را در برنامه اصلاح کن؛ هیچ تغییری در فرم انجام نشد.');console.error('Invalid TypeID:',types);return}
if(ROWS.some(r=>!Number.isFinite(Number(r.Count))||Number(r.Count)<=0||!Number.isFinite(Number(r.RialPrice))||Number(r.RialPrice)<=0)){makePanel('تعداد یا فی قیمت در یک یا چند ردیف معتبر نیست. داده‌ها را در برنامه اصلاح کن؛ هیچ تغییری در فرم انجام نشد.');return}
const date=document.getElementById(FORM.date),invoice=document.getElementById(FORM.invoice);
if(!date||!invoice){makePanel('فیلد تاریخ یا شماره فاکتور در فرم پیدا نشد؛ ساختار صفحه ممکن است تغییر کرده باشد. هیچ تغییری انجام نشد.');return}
const radioElement=document.querySelector('input[name="ctl00$MainContent$rbtnCenterTypeLevel1"][value="'+CSS.escape(types[0])+'"]');
if(!radioElement){makePanel('گزینه TypeID '+types[0]+' در فرم پیدا نشد؛ هیچ تغییری انجام نشد.');return}
setValue(date,dates[0]);
setValue(invoice,invoices[0]);
const radioOk=setRadio(types[0]);
const lowerQty=[...document.querySelectorAll('input[id*="GV_transfer"][id$="txt_comment"]')];
if(lowerQty.length){
 // Phase 2: product rows are already in the lower transfer grid.
 const grouped=new Map();
 for(const r of ROWS){const k=ircOf(r);if(!k)continue;const old=grouped.get(k)||{irc:k,qty:0,prices:[]};old.qty+=Number(r.Count||0);old.prices.push(Number(r.RialPrice||0));grouped.set(k,old)}
 const report=[];
 for(const [irc,rec] of grouped){
   const tr=lowerQty.map(q=>q.closest('tr')).find(t=>t&&exactCellHasIrc(t,irc));
   if(!tr){report.push('IRC '+irc+': ردیف پایین پیدا نشد');continue}
   const q=tr.querySelector('input[id*="txt_comment"]');if(q)setValue(q,rec.qty);
   let priceDone=false;
   const priceVals=unique(rec.prices.map(x=>String(x)));
   if(priceVals.length===1){
     const table=tr.closest('table');const cells=[...tr.children].filter(x=>x.matches('td,th'));
     let priceIndex=-1;
     if(table){const headers=[...table.querySelectorAll('tr')].filter(x=>x.querySelector('th')).flatMap(x=>[...x.children].filter(c=>c.matches('th,td')));priceIndex=headers.findIndex(c=>norm(c.textContent).includes(norm('فی قیمت'))||norm(c.textContent).includes(norm('فی')));}
     if(priceIndex>=0&&cells[priceIndex]){const inp=cells[priceIndex].querySelector('input:not([type=hidden])');if(inp){setValue(inp,priceVals[0]);priceDone=true}}
   }
   report.push('IRC '+irc+': تعداد '+rec.qty+(priceDone?'، فی قیمت وارد شد':priceVals.length>1?'، چند فی قیمت متفاوت؛ فی را دستی بررسی کن':'، فی قیمت پیدا/وارد نشد؛ دستی کنترل کن'));
 }
 makePanel('مرحله دوم فاکتور '+(invoices[0]||'—')+' انجام شد. تعدادها در ردیف‌های پایین وارد شدند. '+report.join(' | ')+'<br><b>اکنون ذخیره موقت را دستی بزنید و نتیجه را کنترل کنید. صدور نهایی خودکار نیست.</b>');
 log('Phase 2 report',report);return;
}
// Phase 1: exact IRC field, exactly ONE trailing space, then explicitly
// click the page's search button before reading the refreshed product grid.
const checked=[],missing=[];
const ircInput=document.getElementById('ctl00_MainContent_txt_IRC');
function findIrcSearchButton(input){
 const isSearchLabel=el=>/جست.?وجو|جستجو|search|اعمال فیلتر/i.test(String(el.innerText||el.value||el.getAttribute('title')||el.getAttribute('aria-label')||'').replace(/\s+/g,' ').trim());
 let scope=input?.closest('tr, fieldset, .form-group, .row, table, form')||input?.parentElement?.parentElement||document;
 for(let depth=0;scope&&depth<5;depth++,scope=scope.parentElement){
   const candidates=[...scope.querySelectorAll('button,input[type="button"],input[type="submit"],a')];
   const found=candidates.find(el=>isSearchLabel(el)&&!el.disabled);
   if(found)return found;
 }
 return [...document.querySelectorAll('button,input[type="button"],input[type="submit"],a')].find(el=>isSearchLabel(el)&&!el.disabled)||null;
}
for(const irc of ircs){
 if(!ircInput){missing.push(irc+' (فیلد جست‌وجوی IRC با ID دقیق پیدا نشد)');continue}
 setValue(ircInput,irc+' ');
 ircInput.focus();
 await wait(150);
 const searchButton=findIrcSearchButton(ircInput);
 if(!searchButton){missing.push(irc+' (دکمه جست‌وجو پیدا نشد)');continue}
 searchButton.click();
 await wait(500);
 let trs=[];
 const deadline=Date.now()+6000;
 do{
   trs=[...document.querySelectorAll('tr')].filter(tr=>tr.querySelector('input[type="checkbox"][id*="GV_IRC"][id$="CHBox"]')&&exactCellHasIrc(tr,irc));
   if(trs.length)break;
   await wait(300);
 }while(Date.now()<deadline);
 if(trs.length!==1){missing.push(irc+' ('+trs.length+' ردیف پس از کلیک جست‌وجو پیدا شد)');continue}
 const cb=trs[0].querySelector('input[type="checkbox"][id*="GV_IRC"][id$="CHBox"]');
 if(!cb.checked)cb.click();checked.push(irc);
}
const headerOk=!!date&&!!invoice&&!!radioOk;
const msg='مرحله اول: '+checked.length+' کالا از '+ircs.length+' IRC انتخاب شد. '+(missing.length?'موارد پیدا نشده/مبهم: '+missing.join('، '):'همه IRCها پیدا شدند.')+'<br>شماره فاکتور، تاریخ و TypeID وارد شدند: '+(headerOk?'بله':'خیر؛ سربرگ را بررسی کن')+'<br><b>اگر حتی یک IRC پیدا نشده یا TypeID درست نیست، افزودن را نزن. در غیر این صورت دکمه «افزودن به سند توزیع» را دستی بزنید. پس از بارگذاری مجدد صفحه، همین کد را دوباره اجرا کنید.</b>';
makePanel(msg);log('Phase 1 checked IRCs',checked,'missing',missing,'headerOk',headerOk);
})();`;
}

function renderScriptReady(){
 const d=state.imed.find(x=>x.id===$('scriptDocSelect')?.value);if(!d)return;
 const v=makeQuotaRows(d,false,true);
 if(selectedScriptInvoice&&String(selectedScriptInvoice.docId)===String(d.id)){
  v.rows=v.rows.filter(r=>String(r.InvoiceNo||'')===String(selectedScriptInvoice.invoiceNo||'')&&String(r.InvoiceDate||'')===String(selectedScriptInvoice.invoiceDate||''));
  v.total=v.rows.reduce((n,r)=>n+num(r.Count),0);
 }else selectedScriptInvoice=null;
 const blocked=!v.rows.length||v.errors.length>0,partial=v.total+0.00001<num(d.quantity),warnings=[...v.errors,...v.skipped];
 $('scriptReadyStatus').textContent=blocked?'هیچ ردیفی برای ساخت اسکریپت آماده نیست':`${faNum(v.rows.length)} ردیف آماده | تعداد ${faNum(v.total)}${selectedScriptInvoice?' | فاکتور '+selectedScriptInvoice.invoiceNo+' | '+selectedScriptInvoice.invoiceDate:' از '+faNum(d.quantity)}${partial?' | تطبیق جزئی':''}${warnings.length?' | '+faNum(warnings.length)+' هشدار':''}`;
 $('scriptReadyStatus').className='tag '+(blocked||warnings.length?'warn':'good');
 $('formScriptCode').value=blocked?'برای این سند هیچ ردیف معتبر با مانده مثبت جهت ساخت اسکریپت پیدا نشد.':buildFormAutofillSource(d,v.rows);
 if(warnings.length)console.warn('IMED form script preflight:',d.distributionNo,warnings);
}
async function refreshSingleFormScript(){try{await ensureAutoMatchesReady();renderScriptReady()}catch(err){$('scriptReadyStatus').textContent=err.message;$('scriptReadyStatus').className='tag warn';$('formScriptCode').value=''}}
$('downloadFormScript').onclick=async()=>{await refreshSingleFormScript();const code=$('formScriptCode').value;if(!code||code.startsWith('برای این سند هیچ'))return toast('برای این سند ردیف قابل ارسال وجود ندارد');downloadText(code,`IMED_Form_Autofill_${$('scriptDocSelect').value}.js`,'text/javascript;charset=utf-8');toast('اسکریپت فرم IMED دانلود شد')};
$('copyFormScript').onclick=async()=>{await refreshSingleFormScript();const code=$('formScriptCode').value;if(!code||code.startsWith('برای این سند هیچ'))return toast('برای این سند ردیف قابل ارسال وجود ندارد');copyText(code)};
const IMED_DISTRIBUTION_FORM_URL='https://register.imed.ir/SaleDistribution/Dist/Dist_QuotaDistribution.aspx';
function openImedBridgeTab(d,preopenedTab=null){
 const v=makeQuotaRows(d,false,true);
 const rows=selectedScriptInvoice&&String(selectedScriptInvoice.docId)===String(d.id)?v.rows.filter(r=>String(r.InvoiceNo||'')===String(selectedScriptInvoice.invoiceNo||'')&&String(r.InvoiceDate||'')===String(selectedScriptInvoice.invoiceDate||'')):v.rows;
 if(!rows.length||v.errors.length){if(preopenedTab&&!preopenedTab.closed)preopenedTab.close();toast('داده فاکتور معتبر نیست؛ خطاهای آماده‌سازی را اصلاح کن.');return false}
 const payload=encodeURIComponent(JSON.stringify(rows));
 const hash='#imed-manager-v1='+payload;
 if(hash.length>110000){if(preopenedTab&&!preopenedTab.closed)preopenedTab.close();toast('تعداد ردیف‌ها زیاد است؛ از دانلود اسکریپت و اجرای دستی استفاده کن.');return false}
 const tab=preopenedTab&&!preopenedTab.closed?preopenedTab:window.open(IMED_DISTRIBUTION_FORM_URL+hash,'_blank');
  if(preopenedTab&&!preopenedTab.closed)preopenedTab.location.replace(IMED_DISTRIBUTION_FORM_URL+hash);
 if(!tab){toast('صفحه IMED باز نشد؛ Pop-up را مجاز کن.');return false}
 toast('فاکتور به تب IMED فرستاده شد؛ اسکریپت IMED Manager Bridge را نصب و دکمه اجرای کمک‌فرم را بزن.');
 return true;
}
$('sendToImed').onclick=async()=>{const preopenedTab=window.open('about:blank','_blank');if(!preopenedTab)return toast('Firefox/Browser popup blocked; allow pop-ups for IMED Manager.');try{await refreshSingleFormScript();const d=state.imed.find(x=>x.id===$('scriptDocSelect').value);if(!d){preopenedTab.close();return toast('سند انتخاب نشده');}openImedBridgeTab(d,preopenedTab)}catch(err){preopenedTab.close();console.error(err);toast('IMED bridge failed: '+err.message)}};
$('scriptDocSelect').addEventListener('change',refreshSingleFormScript);
$('allMatchPagination')?.addEventListener('click',e=>{const b=e.target.closest('[data-match-page]');if(!b)return;allMatchPage=Number(b.dataset.matchPage)||1;renderAllAutoMatches()});
$('allMatchTable')?.addEventListener('change',e=>{const c=e.target.closest('[data-select-imed-doc]');if(!c)return;const id=String(c.dataset.selectImedDoc);if(c.checked)selectedAllMatchDocIds.add(id);else selectedAllMatchDocIds.delete(id);const status=$('allMatchSelectionStatus');if(status)status.textContent=faNum(selectedAllMatchDocIds.size)+' سند انتخاب شده است.';const send=$('sendSelectedMatchedDocToImed');if(send)send.disabled=selectedAllMatchDocIds.size!==1});
$('sendSelectedMatchedDocToImed')?.addEventListener('click',async()=>{
 if(selectedAllMatchDocIds.size!==1)return toast('برای ارسال آزمایشی فقط یک سند را انتخاب کن.');
 const docId=[...selectedAllMatchDocIds][0],doc=state.imed.find(d=>String(d.id)===docId);
 if(!doc)return toast('سند انتخاب‌شده در اطلاعات فعلی پیدا نشد.');
 const tab=window.open('about:blank','_blank');if(!tab)return toast('پنجره جدید باز نشد؛ اجازه Popup را فعال کن.');
 $('scriptDocSelect').value=docId;
 await refreshSingleFormScript();
 const code=$('formScriptCode').value;
 if(!code||code.startsWith('برای این سند هیچ')){tab.close();return toast('برای این سند اسکریپت معتبر آماده نشد؛ وضعیت آماده‌سازی را بررسی کن.')}
   openImedBridgeTab(doc,tab);
});
async function buildAllDocumentsBatchScript(){
 await ensureAutoMatchesReady();
 const jobs=[],diagnostics=[],fieldCounts={};
 const inScope=positiveInventoryByIrc(effectiveVirtualInventory()),usedByIrc={};
 for(const d of state.imed.filter(d=>inScope.has(norm(d.irc)))){
  const match=allAutoRows.find(x=>String(x.d?.id)===String(d.id));
  const v=makeQuotaRows(d,false,true,usedByIrc);
  if(v.rows.length&&!v.errors.length){
   jobs.push({label:`سند ${d.distributionNo||d.id} — ${d.product||''} — ${v.rows.length} ردیف`,code:buildFormAutofillSource(d,v.rows)});
  }else{
   const reasons=v.errors.length?v.errors:['هیچ ردیف فاکتوری برای این سند تولید نشد'];
   reasons.forEach(reason=>{const key=reason.includes('TypeID')?'TypeID':reason.includes('IRC')?'IRC':reason.includes('RialPrice')?'فی قیمت':reason.includes('InvoiceNo')?'شماره فاکتور':reason.includes('InvoiceDate')?'تاریخ فاکتور':reason.includes('Count')?'تعداد':reason.includes('هیچ فاکتور فروشی')?'بدون تخصیص/پیشنهاد':'سایر';fieldCounts[key]=(fieldCounts[key]||0)+1});
   diagnostics.push({doc:d,match,reasons});
  }
 }
 if(!jobs.length){
  const lines=['گزارش علت آماده نشدن ثبت دسته‌ای IMED','تعداد اسناد IMED: '+state.imed.length,'تعداد فاکتورهای سپیدار: '+state.sepidar.length,'تعداد اسناد دارای پیشنهاد تطبیق: '+allAutoRows.filter(x=>(x.planned||[]).length).length,'تعداد اسناد دارای تخصیص ثبت‌شده: '+state.imed.filter(d=>allocationsFor(d.id).length).length,'','علت‌های پرتکرار:'];
  Object.entries(fieldCounts).forEach(([k,n])=>lines.push(k+': '+n));
  lines.push('','جزئیات هر سند:');
  diagnostics.slice(0,500).forEach(({doc,match,reasons})=>lines.push('سند '+(doc.distributionNo||doc.id)+' | کالا: '+(doc.product||'')+' | نوع توزیع: '+(doc.distributionType||'ثبت نشده')+' | TypeID: '+(doc.typeId||inferTypeId(doc)||'نامشخص')+' | IRC: '+(doc.irc||'')+' | وضعیت تطبیق: '+(match?.status||'محاسبه‌نشده')+' | پیشنهاد: '+(match?.planned?.length||0)+' | تخصیص قبلی: '+allocationsFor(doc.id).length+' | '+reasons.join(' ؛ ')));
  downloadText(lines.join('\\n'),'IMED_Batch_Diagnostics.txt','text/plain;charset=utf-8');
  throw Error('هیچ سندی آماده ثبت نیست؛ گزارش علت‌ها دانلود شد. معمولاً TypeID، تاریخ/شماره فاکتور یا نبود پیشنهاد تطبیق مانع است.');
 }
 const source=`/* IMED batch assistant: choose one distribution document per run. Final saving remains under your control. */\\n(()=>{const jobs=${JSON.stringify(jobs)};const menu=jobs.map((j,i)=>(i+1)+') '+j.label).join('\\\\n');const raw=prompt('شماره سندی را که می‌خواهی در این نوبت در IMED تکمیل شود وارد کن:\\\\n\\\\n'+menu);if(raw===null)return;const i=Number(raw)-1;if(!Number.isInteger(i)||i<0||i>=jobs.length){alert('شماره انتخاب‌شده معتبر نیست');return}console.info('IMED batch assistant:',jobs[i].label);(0,eval)(jobs[i].code)})();`;
 downloadText(source,'IMED_Batch_All_Distributions.js','text/javascript;charset=utf-8');
 toast(`${faNum(jobs.length)} سند آماده اسکریپت دسته‌ای شد؛ ${faNum(diagnostics.length)} سند به‌دلیل نقص اطلاعات کنار گذاشته شد. ثبت هر سند جداگانه کنترل می‌شود.`);
}
$('bulkRegisterAll').onclick=async()=>{try{await buildAllDocumentsBatchScript()}catch(err){toast(err.message)}};

// Import workbook and map columns
let workbook=null,activeMatrix=[];
const fields={imed:[['distributionNo','شماره سند توزیع',['شماره سند','شماره سند توزیع','شماره سند2','شماره']],['distributionDate','تاریخ سند',['تاریخ صدور','تاریخ سند','تاریخ']],['receiver','دریافت‌کننده',['دریافت کننده','نام دریافت کننده','مشتری']],['product','نام فارسی کامل کالا',['نام فارسی کامل کالا','نام فارسی کالا','نام کالا','کالا خدمت','کالا/خدمت','شرح کالا','شرح کالا/خدمت','شرح کالا خدمت','کالا']],['irc','IRC',['irc']],['quantity','تعداد توزیع',['تعداد توزیع','تعداد','مقدار']],['imedUnitPrice','فی ریالی سند IMED',['فی ریالی سند','فی ریالی','فی واحد ریالی','قیمت واحد ریالی','فی واحد','فی','قیمت واحد','نرخ واحد','مبلغ واحد','قیمت واحد (ریال)','قیمت واحد(ریال)']],['imedTotalAmount','مبلغ کل ردیف IMED',['مبلغ کل ردیف','جمع مبلغ ردیف','مبلغ ریالی ردیف','مبلغ کل','جمع کل','مبلغ ردیف','مبلغ کل (ریال)','مبلغ کل(ریال)']],['supplier','صادرکننده / تأمین‌کننده',['صادرکننده سند','تامین کننده','کمپانی قانونی']],['distributionType','نوع توزیع',['نوع توزیع']],['receiverNature','ماهیت دریافت‌کننده',['ماهیت دریافت کننده','ماهیت دریافت‌کننده','ماهیت مشتری','ماهیت']],['typeId','TypeID / کد نوع توزیع',['typeid','کد نوع توزیع']],['receiverCode','کد دریافت‌کننده',['receivercode','کد دریافت کننده','کد مشتری']]],sepidar:[['invoiceNo','شماره فاکتور',['شماره فاکتور','شماره','شماره سند']],['invoiceDate','تاریخ فاکتور',['تاریخ فاکتور','تاریخ']],['customer','مشتری',['نام مشتری','مشتری']],['product','نام فارسی کامل کالا / شرح کالا و خدمت',['نام فارسی کامل کالا','نام فارسی کالا','کالا خدمت','کالا/خدمت','شرح کالا','شرح کالا/خدمت','شرح کالا خدمت','نام کالا','کالا']],['irc','IRC',['irc']],['quantity','مقدار اصلی',['مقدار اصلی','مقداراصلی','مقدار']],['unitPrice','فی واحد سپیدار (ریال)',['فی','فی واحد','فی قیمت','في','قیمت واحد']],['totalAmount','مبلغ کل ردیف سپیدار (ریال)',['مبلغ کل ردیف','جمع ردیف','مبلغ ردیف']]]};
function columnOptions(){return activeMatrix[0].map((h,i)=>({i,label:`${String.fromCharCode(65+i)} — ${String(h??'').trim()||'بدون عنوان'}`}))}
function autoColumn(headers,alts){let nh=headers.map(h=>norm(h));for(let a of alts){let n=norm(a),idx=nh.findIndex(h=>h===n||h.includes(n));if(idx>=0)return idx}return -1}
function buildMapping(){let mode=$('importMode').value,defs=fields[mode],headers=activeMatrix[0]||[];const saved=state.importSources?.[mode]?.map||{};let opts='<option value="">— انتخاب نشده —</option>'+columnOptions().map(o=>`<option value="${o.i}">${esc(o.label)}</option>`).join('');$('mappingGrid').innerHTML=defs.map(([key,label,alts])=>{let v=Number.isInteger(saved[key])?saved[key]:autoColumn(headers,alts);return `<div class="field"><label>${label}</label><select data-map="${key}">${opts}</select></div>`}).join('');$('mappingGrid').querySelectorAll('[data-map]').forEach(sel=>{let def=defs.find(x=>x[0]===sel.dataset.map);let v=Number.isInteger(saved[def[0]])?saved[def[0]]:autoColumn(headers,def[2]);sel.value=v>=0?String(v):''});$('mappingArea').classList.remove('hidden');$('previewArea').classList.add('hidden');$('sourceRows').textContent=faNum(Math.max(0,activeMatrix.length-1))+' ردیف'}
$('importMode').addEventListener('change',()=>{if(activeMatrix.length)buildMapping()});
$('editSavedMapping').onclick=()=>{const mode=$('savedMappingMode').value,src=state.importSources?.[mode];if(!src?.matrix?.length){$('importMode').value=mode;$('fileInput').value='';$('fileInput').click();toast('فایل منبع قبلی ذخیره نشده است؛ همان فایل IMED را دوباره انتخاب کن تا ستون‌ها را تنظیم کنی. اطلاعات قبلی حفظ می‌شود.');return;}$('importMode').value=mode;$('sheetSelect').innerHTML='<option value="'+esc(src.sheet||'ذخیره‌شده')+'">'+esc(src.sheet||'منبع ذخیره‌شده')+'</option>';$('sheetSelect').disabled=true;$('headerRow').value=src.headerRow||1;state.importName=src.name||'منبع ذخیره‌شده';activeMatrix=src.matrix;buildMapping();toast('ستون‌ها را تغییر بده و پیش‌نمایش بگیر؛ نیازی به آپلود مجدد نیست')};

$('fileInput').addEventListener('change',async e=>{let file=e.target.files[0];if(!file)return;try{if(!window.XLSX)await loadExternalScript(XLSX_JS_URL,'XLSX');if(!window.XLSX)throw Error('کتابخانه Excel بارگذاری نشد؛ اتصال اینترنت را بررسی کنید.');let buf=await file.arrayBuffer();workbook=XLSX.read(buf,{type:'array',cellDates:false});$('sheetSelect').disabled=false;$('sheetSelect').innerHTML=workbook.SheetNames.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');state.importName=file.name;loadSheet();}catch(err){toast('خواندن فایل ناموفق بود: '+err.message)}});
$('sheetSelect').addEventListener('change',loadSheet);$('headerRow').addEventListener('change',loadSheet);
function loadSheet(){if(!workbook)return;let sh=workbook.Sheets[$('sheetSelect').value],matrix=XLSX.utils.sheet_to_json(sh,{header:1,defval:'',raw:false});let hr=Math.max(1,num($('headerRow').value))-1;activeMatrix=matrix.slice(hr);if(!activeMatrix.length){toast('ردیف عنوان پیدا نشد');return}buildMapping()}
$('previewImport').addEventListener('click',()=>{let mode=$('importMode').value,maps={};$('mappingGrid').querySelectorAll('[data-map]').forEach(s=>maps[s.dataset.map]=s.value===''?-1:Number(s.value));let required=mode==='imed'?['distributionNo','quantity']:['invoiceNo','quantity'];if(required.some(k=>maps[k]<0)){toast('حداقل شماره سند/فاکتور و ستون تعداد را مشخص کنید');return}let keys=fields[mode].map(x=>x[0]);let raw=activeMatrix.slice(1).filter(r=>r.some(v=>String(v).trim()!==''));let records=raw.map((r,idx)=>{let o={_row:idx+2};keys.forEach(k=>{let col=maps[k];o[k]=col>=0?r[col]:''});o.quantity=num(o.quantity);if(mode==='sepidar'){o.unitPrice=num(o.unitPrice);o.totalAmount=num(o.totalAmount)}else{o.imedUnitPrice=num(o.imedUnitPrice);o.imedTotalAmount=num(o.imedTotalAmount)}return o}).filter(o=>mode==='imed'?o.distributionNo||o.product:o.invoiceNo||o.product);state.preview=records;state.importMode=mode;state.importMap=maps;state.importSources=state.importSources||{};state.importSources[mode]={name:state.importName||state.importSources[mode]?.name||'منبع ذخیره‌شده',sheet:$('sheetSelect').value||'',headerRow:num($('headerRow').value)||1,matrix:activeMatrix,map:maps,savedAt:new Date().toISOString()};$('previewCount').textContent=faNum(records.length)+' ردیف';$('previewTable').innerHTML=`<div class="table-wrap"><table><thead><tr>${fields[mode].map(f=>`<th>${f[1]}</th>`).join('')}</tr></thead><tbody>${records.slice(0,8).map(o=>`<tr>${keys.map(k=>`<td>${esc(o[k]??'')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;$('previewArea').classList.remove('hidden')});
$('cancelImport').onclick=()=>{$('mappingArea').classList.add('hidden');$('previewArea').classList.add('hidden');$('fileInput').value='';workbook=null;activeMatrix=[]};$('backMapping').onclick=()=>$('previewArea').classList.add('hidden');
$('confirmImport').onclick=()=>{let mode=state.importMode,records=state.preview;if(!records.length)return;let added=0;if(mode==='imed'){records.forEach(o=>{let d={id:id(),distributionNo:String(o.distributionNo||'').trim(),distributionDate:String(o.distributionDate||'').trim(),receiver:String(o.receiver||'').trim(),product:String(o.product||'').trim(),irc:String(o.irc||'').trim(),quantity:num(o.quantity),supplier:String(o.supplier||'').trim(),distributionType:String(o.distributionType||'').trim(),receiverNature:String(o.receiverNature||'').trim(),typeId:String(o.typeId||'').trim()||inferTypeId({receiverNature:o.receiverNature,distributionType:o.distributionType}),receiverCode:String(o.receiverCode||'').trim()};if((state.importMap?.imedUnitPrice??-1)>=0&&hasRialAmount(o.imedUnitPrice))d.imedUnitPrice=num(o.imedUnitPrice);if((state.importMap?.imedTotalAmount??-1)>=0&&hasRialAmount(o.imedTotalAmount))d.imedTotalAmount=num(o.imedTotalAmount);let existing=state.imed.find(x=>x.distributionNo===d.distributionNo&&norm(x.product)===norm(d.product)&&norm(x.supplier)===norm(d.supplier)&&(d.irc?x.irc===d.irc:x.receiver===d.receiver));if(existing){const keepId=existing.id;const previousUnit=existing.imedUnitPrice,previousTotal=existing.imedTotalAmount;Object.assign(existing,d,{id:keepId});if(!hasRialAmount(d.imedUnitPrice)&&hasRialAmount(previousUnit))existing.imedUnitPrice=previousUnit;if(!hasRialAmount(d.imedTotalAmount)&&hasRialAmount(previousTotal))existing.imedTotalAmount=previousTotal;added++}else{state.imed.push(d);added++}})}else{records.forEach(o=>{let row={invoiceNo:String(o.invoiceNo||'').trim(),invoiceDate:String(o.invoiceDate||'').trim(),customer:String(o.customer||'').trim(),product:String(o.product||'').trim(),fullPersianName:String(o.product||'').trim(),irc:String(o.irc||'').trim(),quantity:num(o.quantity),unitPrice:num(o.unitPrice)};if((state.importMap?.totalAmount??-1)>=0)row.totalAmount=num(o.totalAmount);let existing=state.sepidar.find(x=>x.invoiceNo===row.invoiceNo&&x.invoiceDate===row.invoiceDate&&x.customer===row.customer&&norm(x.product)===norm(row.product)&&String(x.irc||'')===String(row.irc||'')&&num(x.unitPrice)===num(row.unitPrice));if(existing){Object.assign(existing,row,{id:existing.id});}else state.sepidar.push({id:id(),...row});added++})}invalidateSepidarSearchIndex();state.importSources=state.importSources||{};state.importSources[mode]={...(state.importSources[mode]||{}),name:state.importName||state.importSources[mode]?.name||'فایل واردشده',sheet:$('sheetSelect').value||'',headerRow:num($('headerRow').value)||1,matrix:activeMatrix,map:state.importMap||{},savedAt:new Date().toISOString()};save();toast(`${faNum(added)} ردیف وارد شد`);$('cancelImport').click();goto(mode==='imed'?'distributions':'sepidar')};

function toCSV(rows){return '\ufeff'+rows.map(r=>r.map(x=>'"'+String(x??'').replace(/"/g,'""')+'"').join(',')).join('\r\n')}
function downloadCSV(rows,name){let blob=new Blob([toCSV(rows)],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();URL.revokeObjectURL(url)}
$('exportDist').onclick=()=>downloadCSV([['شماره سند','تاریخ','دریافت‌کننده','کالا','IRC','تعداد','تأمین‌کننده','نوع توزیع','فی ریالی IMED','مبلغ منبع IMED','مبلغ قابل محاسبه (ریال)','اختلاف مبلغ','وضعیت'],...state.imed.map(d=>[d.distributionNo,d.distributionDate,d.receiver,d.product,d.irc,d.quantity,d.supplier,d.distributionType,d.imedUnitPrice??'',d.imedTotalAmount??'',imedLineTotal(d)??'',priceMismatch(d.quantity,d.imedUnitPrice,d.imedTotalAmount)?'اختلاف':'',dashboardDocStatus(d)])],'imed_distributions.csv');
$('exportSep').onclick=()=>downloadCSV([['شماره فاکتور','تاریخ','مشتری','نام فارسی کامل کالا','IRC','مقدار اصلی','فی ریالی سپیدار','مبلغ ردیف (ریال)','اختلاف مبلغ'],...state.sepidar.map(s=>[s.invoiceNo,s.invoiceDate,s.customer,s.product,s.irc,s.quantity,s.unitPrice,sepidarLineTotal(s)??'',priceMismatch(s.quantity,s.unitPrice,s.totalAmount)?'اختلاف':''])],'sepidar_rows.csv');
function backup(){let data={app:'سامانه توسعه سلامت میهن',version:3,exportedAt:new Date().toISOString(),imed:state.imed,sepidar:state.sepidar,allocations:state.allocations,virtualInventory:state.virtualInventory,virtualInventoryMeta:state.virtualInventoryMeta,matchProposals:state.matchProposals||null,importSources:state.importSources||{},confirmedStockEvents:state.confirmedStockEvents||[]};let b=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download='imed_manager_backup.json';a.click();URL.revokeObjectURL(u);toast('فایل پشتیبان آماده شد')}
if($('exportBackup'))$('exportBackup').onclick=backup;$('exportBackup2').onclick=backup;
$('exportSqlite').onclick=exportSQLiteFile;$('exportSqliteTop').onclick=exportSQLiteFile;
$('restoreSqliteInput').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;
 let nextDB=null,previousState=null;
 try{
  if(!SQL)throw Error('موتور SQLite هنوز آماده نیست');
  if(!confirm('پایگاه داده فعلی با فایل SQLite انتخاب‌شده جایگزین شود؟'))return;
  await saveQueue;
  const bytes=new Uint8Array(await f.arrayBuffer());
  nextDB=new SQL.Database(bytes);
  const tableResult=nextDB.exec("SELECT name FROM sqlite_master WHERE type='table'");
  const tables=new Set((tableResult[0]?.values||[]).map(row=>String(row[0])));
  for(const required of ['imed_distributions','sepidar_rows','allocations']){
   if(!tables.has(required))throw Error('فایل انتخاب‌شده پایگاه داده IMED Manager نیست؛ جدول '+required+' پیدا نشد.');
  }
  previousState=JSON.parse(JSON.stringify(state));
  if(state.confirmedStockEvents.length&&!tables.has('confirmed_stock_events'))throw Error('نسخه SQLite انتخاب‌شده دفتر رسیدها ندارد؛ داده‌های فعلی حفظ شد.');
  loadStateFromSQLite(nextDB);
  state.confirmedStockEvents=mergeConfirmedReceiptEvents(previousState.confirmedStockEvents,state.confirmedStockEvents);
  if(!Array.isArray(state.imed)||!Array.isArray(state.sepidar)||!Array.isArray(state.virtualInventory)||!state.allocations||typeof state.allocations!=='object')throw Error('ساختار داده‌های SQLite معتبر نیست');
  if(state.imed.some(x=>!x||typeof x!=='object')||state.sepidar.some(x=>!x||typeof x!=='object'))throw Error('رکورد نامعتبر در فایل SQLite وجود دارد');
  if(!state.currentDoc&&state.imed.length)state.currentDoc=state.imed[0].id;
  const exported=nextDB.export();
  const copy=exported.buffer.slice(exported.byteOffset,exported.byteOffset+exported.byteLength);
  await idbPut('main',copy);
  const oldDB=sqliteDB;sqliteDB=nextDB;nextDB=null;
  if(oldDB)oldDB.close();
  invalidateSepidarSearchIndex();
  refresh();
  if(state.currentDoc)openDoc(state.currentDoc);
  toast('پایگاه داده SQLite بازیابی شد');
 }catch(err){
  if(previousState)Object.assign(state,previousState);
  if(nextDB){try{nextDB.close()}catch(_){}}
  console.error(err);
  toast('بازکردن SQLite ناموفق بود: '+err.message);
 }finally{e.target.value=''}
};
$('restoreInput').onchange=async e=>{let f=e.target.files[0];if(!f)return;try{let x=JSON.parse(await f.text());if(!Array.isArray(x.imed)||!Array.isArray(x.sepidar))throw Error('ساختار فایل معتبر نیست');if(!confirm('اطلاعات فعلی با اطلاعات پشتیبان جایگزین شود؟'))return;const restoredReceipts=mergeConfirmedReceiptEvents(state.confirmedStockEvents,x.confirmedStockEvents);state.imed=x.imed;state.sepidar=x.sepidar;invalidateSepidarSearchIndex();state.allocations=x.allocations||{};state.virtualInventory=x.virtualInventory||[];state.virtualInventoryMeta=x.virtualInventoryMeta||{};state.matchProposals=x.matchProposals||null;state.confirmedStockEvents=restoredReceipts;state.importSources=x.importSources||{};allAutoRows=[];await save();const restored=await restoreSavedMatchProposals();if(restored){allAutoRows=restored;refresh();toast('پشتیبان و '+faNum(restored.length)+' نتیجه تطبیق بازیابی شد؛ محاسبه مجدد لازم نیست')}else toast('پشتیبان بازیابی شد؛ نتایج تطبیق ذخیره‌شده‌ای در فایل وجود ندارد یا با داده‌ها سازگار نیست')}catch(err){toast('بازیابی ناموفق: '+err.message)}e.target.value=''};
$('clearAll').onclick=()=>{if(confirm('تمام داده‌ها شامل رسیدهای رسمی IMED و دفتر کسر موجودی حذف شوند؟ ابتدا نسخه پشتیبان بگیر.')){state.imed=[];state.sepidar=[];invalidateSepidarSearchIndex();state.allocations={};state.virtualInventory=[];state.virtualInventoryMeta={};state.confirmedStockEvents=[];save();$('docPanel').classList.add('hidden');toast('اطلاعات پایگاه داده پاک شد')}};
$('cloudConnect').onclick=async()=>{const key=$('cloudApiKey').value.trim()||cloudKey();if(!key)return toast('کد اتصال خصوصی را وارد کن');const previous=cloudKey();localStorage.setItem(CLOUD_KEY_STORAGE,key);cloudEnabled=false;try{await cloudRequest('/api/state');$('cloudApiKey').value='';cloudStatus('اتصال Cloudflare تأیید شد؛ اطلاعات محلی و ابری بدون تغییر باقی می‌مانند.');toast('اتصال برقرار شد؛ Job سمت سرور آماده است.')}catch(err){if(previous)localStorage.setItem(CLOUD_KEY_STORAGE,previous);else localStorage.removeItem(CLOUD_KEY_STORAGE);cloudStatus('اتصال ناموفق: '+err.message);toast('اتصال ناموفق: '+err.message)}};
$('cloudUploadLocal').onclick=async()=>{if(!cloudKey())return toast('ابتدا اتصال را برقرار کن');if(!state.imed.length&&!state.sepidar.length&&!state.virtualInventory.length&&!Object.keys(state.allocations||{}).length)return toast('اطلاعات محلی خالی است؛ برای جلوگیری از پاک‌شدن نسخه ابری، ارسال انجام نشد.');if(!confirm('ارسال اطلاعات این دستگاه و جایگزینی نسخه ابری؟ IMED: '+faNum(state.imed.length)+'، سپیدار: '+faNum(state.sepidar.length)+'، انبار: '+faNum(state.virtualInventory.length)))return;cloudEnabled=true;try{await cloudPushSnapshot();toast('اطلاعات در Cloudflare D1 ذخیره شد')}catch(err){cloudEnabled=false;toast('ارسال به ابر ناموفق بود: '+err.message)}};
$('cloudDownload').onclick=async()=>{if(!cloudKey())return toast('ابتدا اتصال را برقرار کن');try{const remote=await cloudRequest('/api/state');const d=remote.data||{};const counts='IMED: '+faNum(d.imed?.length||0)+'، سپیدار: '+faNum(d.sepidar?.length||0)+'، انبار: '+faNum(d.virtualInventory?.length||0);if(!confirm('دریافت نسخه ابری ('+counts+') و جایگزینی اطلاعات این دستگاه؟'))return;await cloudApplySnapshot(d,{allowShrink:true});cloudEnabled=true;cloudStatus('همگام‌سازی ابری فعال است — '+(remote.updatedAt||''));toast('اطلاعات ابری بازیابی شد')}catch(err){cloudEnabled=false;toast('دریافت انجام نشد؛ اطلاعات فعلی حفظ شد: '+err.message)}};
$('cloudDisconnect').onclick=()=>{localStorage.removeItem(CLOUD_KEY_STORAGE);cloudEnabled=false;$('cloudApiKey').value='';cloudStatus('اتصال ابری غیرفعال شد؛ ذخیره محلی ادامه دارد.');toast('از Cloudflare خارج شدی')};
initApp();
})();