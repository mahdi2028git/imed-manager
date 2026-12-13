(()=>{'use strict';
const e=id=>document.getElementById(id),make=(tag,text)=>{const a=document.createElement(tag);if(text!==undefined)a.textContent=text;return a};
const norm=v=>String(v??'').trim().replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,' ');
const number=v=>{const s=norm(v).replace(/[,٬]/g,'');return /^\d+$/.test(s)?Number(s):NaN};
const nice=v=>Number.isFinite(Number(v))&&v!==''&&v!==null?Number(v).toLocaleString('fa-IR'):String(v??'—');
const labelKey=k=>String(k).replace(':','_');
let lines=[],keys=[],receipts=[],duplicates=[],busy=false,supplierStatus='',lastCheck='',readModel=null;
const msg=s=>e('drStatus').textContent=s;
const call=async b=>{const r=await fetch('/api/mihan-document-review',{credentials:'same-origin',cache:'no-store',...(b?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}:{})});const j=await r.json();if(!r.ok)throw Error(j.error||'ارتباط ناموفق');return j};
const fields=[['irc','IRC'],['name','نام کالا'],['party','شرکت / صادرکننده'],['date','تاریخ توزیع'],['qty','تعداد'],['price','فی ریالی']];
const rowText=r=>labelKey(r.receipt_key)+' | '+r.item_name+' | کد کالا '+r.product_code+' | '+nice(r.quantity)+' عدد | '+nice(r.unit_price_rial)+' ریال | '+r.date+' | '+r.counterparty;
const supplierInput=()=>({document_no:e('drNo').value,supplier_code:e('drSupplier').value,original_invoice_no:e('drOriginalInvoice').value,header_checked:e('drHeaderChecked').checked,issuer_name:e('drIssuer').value,issuer_mapping_checked:e('drIssuerMappingChecked').checked,issuer_mapping_reason:e('drIssuerMappingReason').value});
const inputKey=()=>JSON.stringify(supplierInput());
function invalidateSupplier(){supplierStatus='';lastCheck='';e('drSupplierStatus').textContent='شماره فاکتور اصلی را بررسی کنید.';reset()}
function update(){e('drConfirm').disabled=busy||supplierStatus!=='pending'||lastCheck!==inputKey()||!e('drHeaderChecked').checked||!keys.length||!receipts.length||!!duplicates.length||!lines.length||!e('drChecked').checked||lines.some(l=>!l.source_id||!l.identity_checked)||new Set(lines.map(l=>l.source_id)).size!==lines.length||lines.length!==receipts.length}
function reset(){e('drChecked').checked=false;update()}
function button(t,fn){const b=make('button',t);b.type='button';b.onclick=fn;return b}
function compare(l,r){const dif=[];if(norm(l.name)!==norm(r.item_name))dif.push('عنوان');if(norm(l.party)!==norm(r.counterparty))dif.push('شرکت');if(norm(l.date)!==norm(r.date))dif.push('تاریخ');if(number(l.qty)!==Number(r.quantity))dif.push('تعداد');if(number(l.price)!==Number(r.unit_price_rial))dif.push('فی ریالی');return dif}
function draw(){
 const host=e('drLines');host.replaceChildren();
 lines.forEach((l,i)=>{const card=make('article');card.style.cssText='padding:12px;border:1px solid #dce5ef;border-radius:10px;margin:12px 0';card.append(make('strong','ردیف آیمد '+(i+1)));const grid=make('div');grid.className='grid';const detail=make('p');
 const refresh=()=>{const r=receipts.find(x=>x._id===l.source_id);if(!r){detail.textContent='معادل انبار انتخاب نشده';return}const dif=compare(l,r);detail.textContent=rowText(r)+' — '+(dif.length?'اختلاف: '+dif.join('، '):'فیلدهای بررسی‌شده برابرند')+'؛ IRC باید از اصل مدرک کالا کنترل شود.'};
 for(const [k,t] of fields){const label=make('label',t),input=make('input');input.value=l[k]??'';input.setAttribute('aria-label',t+' ردیف '+(i+1));input.oninput=()=>{l[k]=input.value;l.identity_checked=false;check.checked=false;reset();refresh()};label.append(input);grid.append(label)}
 card.append(grid);
 const label=make('label','ردیف معادل در رسید انبار'),sel=make('select');sel.style.maxWidth='100%';const placeholder=make('option','انتخاب کنید');placeholder.value='';sel.append(placeholder);for(const r of receipts){const opt=make('option',rowText(r));opt.value=r._id;sel.append(opt)}sel.value=l.source_id||'';sel.onchange=()=>{l.source_id=sel.value;l.identity_checked=false;check.checked=false;reset();refresh()};label.append(sel);card.append(label,detail);
 const reasonLabel=make('label','شرح مستند اختلاف، در صورت وجود'),reason=make('input');reason.maxLength=500;reason.value=l.reason||'';reason.oninput=()=>{l.reason=reason.value;reset()};reasonLabel.append(reason);card.append(reasonLabel);
 const checkLabel=make('label'),check=make('input');check.type='checkbox';check.checked=!!l.identity_checked;check.onchange=()=>{l.identity_checked=check.checked;reset()};checkLabel.append(check,document.createTextNode(' هویت کالا و IRC این ردیف را از اصل مدرک تأیید کردم.'));card.append(checkLabel,button('حذف ردیف',()=>{lines.splice(i,1);reset();draw()}));host.append(card);refresh()
 });update()
}
function add(r={}){lines.push({irc:r.irc||'',name:r.name||'',party:r.party||e('drIssuer').value||'',date:r.date||'',qty:r.qty??'',price:r.price??'',source_id:'',identity_checked:false,reason:''});reset();draw()}
async function selectKeys(next){
 if(busy)return;busy=true;update();try{const j=next.length?await call({op:'receipt',keys:next}):{rows:[],duplicates:[]};keys=next;receipts=j.rows;duplicates=j.duplicates;lines.forEach(l=>{if(!receipts.some(r=>r._id===l.source_id)){l.source_id='';l.identity_checked=false}});const host=e('drSelected');host.replaceChildren();for(const k of keys){const box=make('div');box.className='record';box.append(make('strong','رسید '+labelKey(k)+' | '+receipts.filter(r=>r.receipt_key===k).length+' ردیف'),button('حذف رسید',()=>selectKeys(keys.filter(x=>x!==k))));for(const r of receipts.filter(x=>x.receipt_key===k))box.append(make('p',rowText(r)));host.append(box)}e('drDuplicates').textContent=duplicates.length?'تکراری — قبلاً با سند آیمد '+duplicates.map(x=>x.document_no).join('، ')+' تطبیق داده شده؛ دوباره تأیید نکنید.':'';e('drDuplicates').style.color='#9b2626';reset();draw()}catch(x){msg(x.message)}finally{busy=false;update()}
}
async function search(){
 try{const j=await call({op:'search',query:e('drQuery').value}),host=e('drResults');host.replaceChildren(make('p',j.rows.length+' رسید پیدا شد'+(j.truncated?'؛ عبارت جست‌وجو را دقیق‌تر کنید.':'')));for(const r of j.rows){const box=make('div');box.className='record';box.append(make('p','رسید '+labelKey(r.receipt_key)+' | '+r.document_date+' | '+r.counterparty),make('strong',r.previous_imed_no?'قبلاً تأیید داخلی شده — آیمد '+r.previous_imed_no:'در فهرست تأییدها یافت نشد'));const b=button(r.previous_imed_no?'مشاهده رسید تکراری':'انتخاب رسید',()=>{if(keys.includes(r.receipt_key))return;if(keys.length>=10){msg('حداکثر ۱۰ رسید انتخاب شود.');return}selectKeys([...keys,r.receipt_key])});box.append(b);host.append(box)}}catch(x){msg(x.message)}
}

function displayStatus(s){return {matched:'تطبیق‌شده',pending:'در انتظار تطبیق',duplicate:'تکراری — تأیید نکنید'}[s]||'بررسی نشده'}
function makeTable(headers,rows){const t=make('table'),head=make('thead'),hr=make('tr'),body=make('tbody');headers.forEach(x=>hr.append(make('th',x)));head.append(hr);t.append(head,body);for(const row of rows){const tr=make('tr');for(const v of row)tr.append(make('td',String(v??'—')));body.append(tr)}return t}
function renderLinks(j){
 const rows=j.links||[],host=e('drHistory');
 const table=makeTable(['شماره سند آیمد','تأمین‌کننده','شماره فاکتور معادل در سند آیمد','شماره فاکتور انبار سپیدار','وضعیت','سند قبلی آیمد'],rows.map(d=>[d.imed_document_no,d.issuer_name||d.supplier_name||'نامشخص',d.original_invoice_no,JSON.parse(d.receipt_keys||'[]').map(labelKey).join('، ')||'—',displayStatus(d.status),d.previous_imed_no||'—']));
 host.replaceChildren(rows.length?table:make('p','هنوز سابقه ثبت نشده است.'));
 const copy=e('drInboundLinks');if(copy)copy.replaceChildren(table.cloneNode(true));
}
function dailyNotice(j){
 const byKind=new Map((j.files||[]).map(x=>[x.kind,x.updated_at]));
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const isToday=v=>v&&new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v))===today;
 const groups=[['انبار مجازی',['daily_stock_1','daily_stock_2','daily_stock_3']],['اسناد دریافتی آیمد',['daily_inbound']],['فاکتورها و رسیدهای سپیدار',['daily_sepidar']],['نتایج ثبت XML',['daily_xml_results']]];
 const stale=groups.filter(g=>g[1].some(k=>!isToday(byKind.get(k)))).map(g=>g[0]);
 e('drDailyNotice').textContent=stale.length?'یادآوری بررسی روزانه: '+stale.join('، ')+' — اگر داده تغییر کرده، فایل تازه را در همین صفحه وارد کنید.':'فایل‌های موردنیاز امروز ذخیره شده‌اند؛ اعمال تغییرات جداگانه بررسی می‌شود.';
}
let supplierList=[];
function supplierSearchKey(v){return norm(v).toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[\s‌]+/g,'');}
function supplierMatches(s,q){const k=supplierSearchKey(q);return !k||supplierSearchKey(s.supplier_name).includes(k)||supplierSearchKey(s.supplier_code).includes(k)}
function filterSuppliers(){const sel=e('drSupplier'),old=sel.value,q=e('drSupplierSearch').value;const found=supplierList.filter(s=>supplierMatches(s,q));sel.replaceChildren();const blank=make('option',found.length?'انتخاب تأمین‌کننده':'تأمین‌کننده‌ای یافت نشد');blank.value='';sel.append(blank);for(const s of found){const o=make('option',s.supplier_name+' — '+s.supplier_code);o.value=s.supplier_code;sel.append(o)}if(old&&!found.some(s=>s.supplier_code===old)){const s=supplierList.find(s=>s.supplier_code===old);if(s){const o=make('option','انتخاب فعلی: '+s.supplier_name+' — '+s.supplier_code);o.value=old;sel.append(o)}}sel.value=old;if(old&&sel.value!==old)invalidateSupplier();e('drSupplierCount').textContent=nice(found.length)+' از '+nice(supplierList.length)+' تأمین‌کننده';}
e('drSupplierSearch').oninput=filterSuppliers;
e('drSupplierSearch').onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();const hits=supplierList.filter(s=>supplierMatches(s,e('drSupplierSearch').value));if(hits.length===1){const sel=e('drSupplier');sel.value=hits[0].supplier_code;invalidateSupplier();sel.focus()}}};
let issuerFromDocument=false;
function syncIssuer(clearChoice=false){
 const name=norm(e('drIssuer').value),sel=e('drSupplier'),exact=supplierList.filter(s=>norm(s.supplier_name)===name);
 if(clearChoice){e('drIssuerMappingChecked').checked=false;e('drIssuerMappingReason').value='';sel.value='';e('drSupplierSearch').value=name;filterSuppliers()}
 if(name&&exact.length===1){const code=exact[0].supplier_code;if(!Array.from(sel.options).some(o=>o.value===code)){e('drSupplierSearch').value='';filterSuppliers()}sel.value=code;sel.disabled=true;e('drSupplierSearch').disabled=true;e('drIssuerMapping').hidden=true;e('drIssuerStatus').textContent='تأمین‌کننده در سپیدار شناسایی شد.'}
 else {sel.disabled=false;e('drSupplierSearch').disabled=false;e('drIssuerMapping').hidden=!name;e('drIssuerStatus').textContent=name?'نام تأمین‌کننده در سپیدار متفاوت است؛ معادل آن را بررسی کنید.':'ابتدا صادرکننده را از سند آیمد مشخص کنید.'}
 e('drSupplierAlias').hidden=!name||exact.length===1;
 e('drIssuer').readOnly=issuerFromDocument;
}
e('drIssuer').oninput=()=>{syncIssuer(true);invalidateSupplier()};
e('drIssuerMappingChecked').onchange=invalidateSupplier;
e('drIssuerMappingReason').oninput=invalidateSupplier;
async function history(){try{const j=await call();readModel=j;e('drCoverage').textContent='مرجع ذخیره‌شده: '+nice(j.source.rows)+' ردیف، '+nice(j.source.receipts)+' رسید؛ آخرین تاریخ رسید '+j.source.newest+' (فایل‌های جدیدتر نیاز به به‌روزرسانی دارند).';supplierList=j.suppliers||[];filterSuppliers();const dl=e('drIssuerList');dl.replaceChildren();for(const name of j.issuers||[]){const o=make('option');o.value=name;dl.append(o)}syncIssuer(false);renderLinks(j);dailyNotice(j);window.imedSupplierLinks=j.links||[];window.dispatchEvent(new CustomEvent('imed-supplier-links',{detail:window.imedSupplierLinks}));}catch(x){msg(x.message)}}
async function checkSupplier(){
 if(!e('drHeaderChecked').checked){msg('ابتدا شماره فاکتور روی سربرگ را بررسی و تأیید کنید.');return}
 const check=inputKey();try{const j=await call({op:'save-check',...supplierInput()});if(check!==inputKey())return;supplierStatus=j.status;lastCheck=check;e('drSupplierStatus').textContent=displayStatus(j.status)+(j.previous_imed_no?' | سند آیمد قبلی: '+j.previous_imed_no:'');e('drSupplierStatus').style.color=j.status==='duplicate'?'#9b2626':'#175f98';reset();await history()}catch(x){invalidateSupplier();msg(x.message)}
}
e('drCheckSupplier').onclick=checkSupplier;e('drSupplier').onchange=invalidateSupplier;e('drOriginalInvoice').oninput=invalidateSupplier;e('drHeaderChecked').onchange=invalidateSupplier;
e('drAdd').onclick=()=>add();e('drNo').oninput=()=>{issuerFromDocument=false;e('drIssuer').value='';e('drHeaderChecked').checked=false;lines=[];syncIssuer(true);invalidateSupplier();draw()};e('drChecked').onchange=update;e('drSearch').onclick=search;e('drQuery').onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();search()}};
e('drLookup').onclick=async()=>{const requested=e('drNo').value;try{const j=await call({op:'inbound-document',document_no:requested});if(e('drNo').value!==requested)return;if(j.existing){msg('این شماره سند قبلاً تأیید داخلی شده است.');reset();return}if(!j.rows.length){issuerFromDocument=false;syncIssuer(false);msg('سند در گزارش ذخیره‌شده نیست؛ صادرکننده و ردیف‌های اصل سند جدید را وارد کنید.');return}const issuers=[...new Set(j.rows.map(r=>norm(r.issuer)))];if(issuers.length!==1||!issuers[0]){msg('صادرکننده سند نامشخص یا متعارض است؛ اصل سند را بررسی کنید.');return}issuerFromDocument=true;e('drIssuer').value=issuers[0];e('drHeaderChecked').checked=false;syncIssuer(true);invalidateSupplier();lines=j.rows.map(r=>({irc:r.irc,name:r.product_name,party:r.issuer,date:r.distribution_date_status==='issue_date_fallback_1405'?'':r.distribution_date,qty:r.qty,price:r.unit_price_rial,source_id:'',identity_checked:false,reason:''}));reset();draw();msg('ردیف‌های گزارش ذخیره‌شده بازیابی شد. اصل سند را بررسی کنید.');if(lines[0]?.name){e('drQuery').value=lines[0].name;search()}}catch(x){msg(x.message)}};
e('drConfirm').onclick=async()=>{if(e('drConfirm').disabled)return;if(!confirm('تطبیق داخلی ثبت و رسیدهای انتخابی برای تأیید مجدد قفل می‌شوند. ادامه می‌دهید؟'))return;busy=true;update();try{const j=await call({op:'confirm',...supplierInput(),keys,checked:true,lines:lines.map(l=>({...l,qty:number(l.qty),price:number(l.price)}))});if(!j.ok)throw Error('تأیید ناموفق');msg('سند '+j.document_no+' تأیید داخلی شد. این رسیدها دیگر قابل تأیید مجدد نیستند. تأیید در سایت رسمی آیمد را جداگانه انجام دهید.');duplicates=j.receipts.map(k=>({document_no:j.document_no,claim_key:k}));e('drDuplicates').textContent='این رسیدها اکنون ثبت شده‌اند و تأیید مجدد مجاز نیست.';reset();await history()}catch(x){msg(x.message);reset()}finally{busy=false;update()}};

let receiptOffset=0,receiptMore=false,receiptBusy=false;
async function receiptList(resetPage=false){
 if(receiptBusy)return;if(resetPage)receiptOffset=0;receiptBusy=true;
 const status=e('receiptListStatus');status.textContent='در حال دریافت فاکتورها…';
 try{const j=await call({op:'list-receipts',query:e('receiptListQuery').value,offset:receiptOffset});receiptMore=j.more;const rows=j.rows.map(r=>[labelKey(r.receipt_key),r.document_date,r.counterparty,nice(r.lines),nice(r.qty),r.previous_imed_no?'تطبیق‌شده':'بررسی نشده',r.previous_imed_no||'—']);e('receiptListTable').replaceChildren(makeTable(['شماره فاکتور انبار سپیدار','تاریخ','تأمین‌کننده','ردیف کالا','تعداد کل','وضعیت فاکتور','شماره سند معادل آیمد'],rows));status.textContent='صفحه '+(receiptOffset/50+1)+' | '+rows.length+' فاکتور';e('receiptPrev').disabled=receiptOffset===0;e('receiptNext').disabled=!receiptMore;}catch(x){status.textContent=x.message}finally{receiptBusy=false}
}
e('receiptListSearch').onclick=()=>receiptList(true);e('receiptListQuery').onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();receiptList(true)}};e('receiptPrev').onclick=()=>{if(receiptOffset>=50){receiptOffset-=50;receiptList()}};e('receiptNext').onclick=()=>{if(receiptMore){receiptOffset+=50;receiptList()}};
window.addEventListener('imed-tab-changed',ev=>{if(ev.detail==='inbound')receiptList(true);if(ev.detail==='import'||ev.detail==='inboundTab')history()});
if(new URL(location.href).searchParams.get('tab')==='inbound')receiptList(true);
e('drReload').onclick=history;document.querySelector('[data-tab="import"]')?.addEventListener('click',history);document.querySelector('[data-tab="inboundTab"]')?.addEventListener('click',history);history();add();
})();