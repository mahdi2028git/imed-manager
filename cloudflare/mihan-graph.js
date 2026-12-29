(()=>{'use strict';

// Allocate IMED distribution documents across ALL positive stock codes, not just
// the currently viewed one. One IMED source line cannot be reused in two roots.
const inboundPlanCache=new WeakMap();

// Jalali date adapter for the fiscal years used by these Sepidar/IMED reports.
// Reject unparseable dates rather than treating them as day zero. Actual
// leap transition years in 1390–1413 include 1391, 1395, 1399, 1403 and 1408.
function jalaliDayNumber(value){
  const digits=String(value??'').replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
  const match=digits.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if(!match)return null;
  const y=+match[1],m=+match[2],d=+match[3];
  if(y<1390||y>1413||m<1||m>12)return null;
  const leap=y=>[1,5,9,13,17,22,26,30].includes(y%33);
  const monthDays=m<=6?31:m<=11?30:leap(y)?30:29;
  if(d<1||d>monthDays)return null;
  let serial=0;
  for(let year=1390;year<y;year++)serial+=leap(year)?366:365;
  return serial+(m<=6?(m-1)*31:186+(m-7)*30)+d-1;
}
function invoiceDateLabel(value){const s=String(value??'').trim();return 'تاریخ: '+(s||'نامشخص');}
function saleDistributionLag(saleDate,distributionDate){
 const sale=jalaliDayNumber(saleDate),distribution=jalaliDayNumber(distributionDate);
 return sale===null||distribution===null?null:sale-distribution;
}
const SaleDateSpecification=Object.freeze({
 admissible(lag){return lag===null||lag>=-2;},
 grade(lag){return lag===null?4:lag>=0&&lag<=2?0:lag>=-2&&lag<0?1:lag>=3&&lag<=7?2:3;},
 state(lag){return lag===null?'تاریخ نامشخص':lag< -2?'فروش بیش از دو روز قبل از توزیع':
   lag<0?'فروش ۱–۲ روز قبل از توزیع (استثنا)':'فروش هم‌تاریخ یا بعد از توزیع';}
});


// Adapter: the Sepidar source column «مقدار-اصلي» (normalized as
// «مقدار» in factors_all.xlsx) is available in Mongo/D1 as original_qty.
// Never substitute the sum of sales invoices for a receipt's actual entry.
const ReceiptQuantityAdapter=Object.freeze({
  resolve(report,receiptId,receipt){
    const row=report.receipt_original_qty?.[String(receiptId)];
    const raw=row?.original_qty ?? receipt?.original_qty ??
      receipt?.receipt_qty ?? receipt?.quantity ?? receipt?.reserved_initial;
    const n=raw===null||raw===undefined||raw===''?null:Number(raw);
    const quantity=Number.isFinite(n)&&n>0?n:null;
    const authoritative=!!row&&quantity!==null&&row.source==='STORE';
    return {quantity,authoritative,source:authoritative?'سپیدار · مقدار اصلی':
      quantity!==null?'گزارش قبلی؛ منبع اصلی هنوز تأیید نشده':'فاقد مقدار اصلی'};
  }
});
const MatchingState=Object.freeze({PERFECT:'perfect',BALANCED:'best',ALTERNATIVE:'alternative'});

// Source-based receiver reference, separate from IMED's live eligibility
// checks for the particular distributor, product, patient, or document.
// Graph-only date working copies. TypeID is resolved only during XML validation.
const graphDateOverrides=new Map();
const graphNorm=v=>String(v??'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\u200c\s]+/g,' ').trim();
function graphWorkingReport(base){
 if(!graphDateOverrides.size)return base;
 return {...base,inbound_documents:(base.inbound_documents||[]).map(d=>{
 const key=String(d._id),entry=graphDateOverrides.get(key);
 if(!entry||entry.original!==String(d.distribution_date??'')||entry.document!==String(d.document_no??''))return d;
 return {...d,distribution_date:entry.date,graph_original_distribution_date:d.distribution_date,graph_date_override:true};})};
}
function graphRecompute(){if(storedReport)refresh(storedReport,storedRoots);}
function graphDateEditor(panel,detail){
 const fields=Object.fromEntries(detail.fields||[]),key=String(fields['شناسه ردیف']??'');
 const base=(liveReport||storedReport)?.inbound_documents?.find(x=>String(x._id)===key);
 if(!base)return;
 const form=el('form'),input=el('input'),save=el('button','اعمال تاریخ در گراف'),reset=el('button','بازگشت به تاریخ اصلی'),msg=el('p','تاریخ اصلی: '+fa(base.distribution_date)+'؛ تغییر فقط در همین نشست گراف است.');
 input.placeholder='1405/09/19';input.value=graphDateOverrides.get(key)?.date||base.distribution_date||base.issue_date||'';input.required=true;input.setAttribute('aria-label','تاریخ توزیع پیشنهادی');save.type='submit';reset.type='button';
 form.append(el('strong','ویرایش تاریخ توزیع'),msg,input,save,reset);
 form.onsubmit=e=>{e.preventDefault();const date=graphNorm(input.value).replace(/-/g,'/');if(jalaliDayNumber(date)===null){msg.textContent='تاریخ شمسی معتبر وارد کنید.';return;}graphDateOverrides.set(key,{date,original:String(base.distribution_date??''),document:String(base.document_no??'')});graphRecompute();};
 reset.onclick=()=>{graphDateOverrides.delete(key);graphRecompute();};panel.append(form);
}
function fiscalInvoiceDate(value){
 const m=graphNorm(value).match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);if(!m)return '';
 const y=+m[1],mo=+m[2],d=+m[3];if(y<1390||y>1450||mo<1||mo>12||d<1||d>(mo<=6?31:mo<=11?30:([1,5,9,13,17,22,26,30].includes(y%33)?30:29)))return '';
 return m[1]+'/'+m[2].padStart(2,'0')+'/'+m[3].padStart(2,'0');
}
function fiscalInvoice(number,value){
 const raw=graphNorm(number),date=fiscalInvoiceDate(value),m=raw.match(/^(?:(\d{4})_)?(\d+)$/),year=date.slice(0,4);
 const id=date&&m&&!/^0+$/.test(m[2])?year+'_'+m[2]:'';
 return {id,date,year,raw,conflict:!!(id&&m[1]&&m[1]!==year)};
}
function fiscalInvoiceKey(a){const info=fiscalInvoice(a.invoice_no,a.invoice_date);return info.id||'نامشخص:'+JSON.stringify([info.raw,graphNorm(a.invoice_date)]);}
function fiscalInvoiceDisplay(number,value){const info=fiscalInvoice(number,value);return info.id||(info.raw&&!/factors[_ -]?all/i.test(info.raw)?info.raw:'نامشخص')+' (دوره یا شماره نامشخص)';}
function sepidarPublicNumber(...values){return values.map(graphNorm).find(v=>v&&!/factors[_ -]?all/i.test(v)&&v!=='نامشخص')||'نامشخص';}
function sepidarPublicText(value){return String(value??'نامشخص').replace(/factors[_ -]?all[_ -](\d+)/gi,'ردیف مرجع سپیدار $1').replace(/factors[_ -]?all(?:\.xlsx?)?/gi,'فاکتورها و رسیدهای سپیدار');}

function computeMatchCycle(report,reference){
 const norm=x=>String(x??'').trim().replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\u200c\s]+/g,' ');
 const date=fiscalInvoiceDate;
 const positive=x=>Number.isSafeInteger(Number(x))&&Number(x)>0;
 const types=new Set((reference.types||[]).map(x=>norm(x.type_id))),codes=new Map((reference.receivers||[]).map(x=>[norm(x.receiver_code),x]));
 const valid=c=>c&&Number(c.eligible_reference)===1&&c.status==='فعال'&&types.has(norm(c.type_id_candidate))&&/^\d+$/.test(norm(c.receiver_code))&&!/^0+$/.test(norm(c.receiver_code));
 const exact=new Map();for(const c of codes.values())if(valid(c)){for(const k of new Set([norm(c.name),norm(c.name_key)])){if(!k)continue;if(!exact.has(k))exact.set(k,[]);exact.get(k).push(c)}}
 const overrides=new Map();for(const o of report.overrides||[]){const k=norm(o.customer_key||o.customer_name);if(!overrides.has(k))overrides.set(k,[]);overrides.get(k).push(o)}
 const stocks=new Map(),used=new Map(),ambiguous=new Set();
 for(const s of report.stock||[]){const id=norm(s.inventory_code);if(!id)continue;const old=stocks.get(id);if(old&&norm(old.irc)!==norm(s.irc))ambiguous.add(id);if(!old||Number(s.remaining)<Number(old.remaining))stocks.set(id,s)}
 const byCustomer=new Map(),byInvoice=new Map(),grouped=new Map(),seenPaths=new Set(),duplicates=new Set();
 for(const a of report.allocation||[]){if(a._id!==undefined){const k=String(a._id);if(seenPaths.has(k))duplicates.add(k);seenPaths.add(k)}}
 for(const a of report.allocation||[]){const inv=fiscalInvoiceKey(a),customer=norm(a.customer),key=JSON.stringify([inv,fiscalInvoiceDate(a.invoice_date)||norm(a.invoice_date),customer,norm(a.irc),norm(a.inventory_code),String(a.unit_price_rial)]);if(!grouped.has(key))grouped.set(key,{a,qty:0,pathIssues:new Set(),historical:new Set(),paths:0});const g=grouped.get(key);g.paths++;if(fiscalInvoice(a.invoice_no,a.invoice_date).conflict)g.pathIssues.add('پیشوند دوره مالی منبع با تاریخ فاکتور ناسازگار است؛ شماره از تاریخ استخراج شد');if(!positive(a.qty))g.pathIssues.add('تعداد مسیر تطبیق نامعتبر است');else g.qty+=Number(a.qty);if(!a.receipt_id||!a.sale_line_id)g.pathIssues.add('ارتباط رسید و فاکتور فروش ناقص است');if(a._id!==undefined&&duplicates.has(String(a._id)))g.pathIssues.add('شناسه مسیر تکراری است');if(a.receiver_code)g.historical.add(norm(a.receiver_code));}
 for(const g of grouped.values()){const a=g.a,customer=norm(a.customer);if(!byCustomer.has(customer))byCustomer.set(customer,{customer,qty:0,invoices:new Set(),historical:new Set(),issues:[],choice:null,source:''});const c=byCustomer.get(customer);c.qty+=g.qty;c.invoices.add(fiscalInvoiceKey(a));for(const code of g.historical)c.historical.add(code);}
 for(const c of byCustomer.values()){const ov=overrides.get(c.customer)||[],choices=exact.get(c.customer)||[];let ref=null;if(ov.length){const distinct=new Map(ov.map(o=>[norm(o.type_id)+'|'+norm(o.receiver_code),o]));if(distinct.size!==1)c.issues.push('بیش از یک انتخاب مدیر؛ تعیین گیرنده یکتا لازم است');else{const o=[...distinct.values()][0],r=codes.get(norm(o.receiver_code));if(!valid(r)||norm(r.type_id_candidate)!==norm(o.type_id)||!norm(o.evidence))c.issues.push('انتخاب قبلی با کدینگ فعلی سازگار نیست');else{ref=r;c.source='انتخاب مستند مدیر'}}}else if(choices.length===1){ref=choices[0];c.source='تطابق یکتای نام در کدینگ'}else c.issues.push(choices.length>1?'چند گیرنده با نام یکسان در کدینگ':'گیرنده نیازمند تعیین کد و نوع توزیع مستند است');if(!c.customer)c.issues.push('نام مشتری در سند سپیدار خالی است');c.choice=ref;c.candidates=[...new Map([...choices,...[...c.historical].map(k=>codes.get(k)).filter(Boolean),...ov.map(o=>codes.get(norm(o.receiver_code))).filter(Boolean)].filter(valid).map(r=>[r.receiver_code,r])).values()];}
 for(const g of grouped.values()){const a=g.a,inv=fiscalInvoiceKey(a),customer=norm(a.customer),id=norm(a.inventory_code),irc=norm(a.irc),d=date(a.invoice_date),s=stocks.get(id),c=byCustomer.get(customer),errors=[...g.pathIssues,...c.issues];const fields={TypeID:c.choice?norm(c.choice.type_id_candidate):'',ReceiverCode:c.choice?norm(c.choice.receiver_code):'',IRC:irc,Count:g.qty,RialPrice:Number(a.unit_price_rial),InvoiceNo:fiscalInvoice(a.invoice_no,a.invoice_date).id,InvoiceDate:d,InventoryID:id};
 if(!fields.InvoiceNo||!d||!positive(g.qty)||!positive(a.unit_price_rial)||!/^\d{16}$/.test(irc)||!/^\d+$/.test(id))errors.push('شماره، تاریخ، IRC، تعداد، فی یا کد انبار نامعتبر است');
 if(!s||ambiguous.has(id)||!positive(s.remaining)||norm(s.irc)!==irc)errors.push('کد انبار، IRC یا باقیمانده معتبر نیست');
 if(s&&!date(s.entry_date))errors.push('تاریخ ورود انبار نامشخص یا نامعتبر است');
 if(s&&date(s.entry_date)&&d&&d<date(s.entry_date))errors.push('تاریخ فروش قبل از ورود انبار است');
 const row={fields,customer,paths:g.paths,errors,remaining:s?.remaining??null};if(!byInvoice.has(inv))byInvoice.set(inv,[]);byInvoice.get(inv).push(row);if(!used.has(id))used.set(id,[]);used.get(id).push(row);}
 for(const [id,rows] of used){const st=stocks.get(id);if(st&&positive(st.remaining)&&rows.reduce((n,r)=>n+r.fields.Count,0)>Number(st.remaining))for(const r of rows)r.errors.push('جمع تخصیص بیش از باقیمانده فعلی انبار است');}
 const invoices=[];for(const [inv,rows] of byInvoice){if(new Set(rows.map(r=>[r.fields.InvoiceDate,r.customer,r.fields.TypeID,r.fields.ReceiverCode].join('|'))).size>1)for(const r of rows)r.errors.push('تاریخ یا گیرنده در یک فاکتور ناسازگار است');const errors=[...new Set(rows.flatMap(r=>r.errors))];invoices.push({invoice:inv,customer:rows[0].customer,rows,qty:rows.reduce((n,r)=>n+r.fields.Count,0),errors,ready:errors.length===0});}
 const unmatched=[...stocks.entries()].filter(([id,s])=>positive(s.remaining)&&!used.has(id)).map(([id,s])=>({inventory:id,item:s.item_name,remaining:s.remaining}));
 const partial=[...stocks.entries()].filter(([id,s])=>positive(s.remaining)&&used.has(id)).map(([id,s])=>({inventory:id,item:s.item_name,remaining:Number(s.remaining)-used.get(id).reduce((n,r)=>n+r.fields.Count,0)})).filter(s=>s.remaining>0);
 return {invoices,customers:[...byCustomer.values()].map(c=>({...c,invoices:c.invoices.size,historical:[...c.historical]})),unmatched,partial};
}

function graphXmlSplit(base,full,reviewData,reference){
 const visible=new Set(full.elements.filter(e=>e.group==='nodes'&&e.data.kind==='sale').map(e=>e.data.id.slice(5)));
 const selected=new Map((full.exportClaims||[]).map(x=>[x.sale.slice(5),x]));
 const source=(base.allocation||[]).filter(a=>visible.has(String(a.sale_line_id)));
 const groups=new Map();for(const a of source){const k=String(a.sale_line_id);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(a);}
 const allocation=[],issues=new Map();
 const addIssue=(inv,s)=>{if(!issues.has(inv))issues.set(inv,new Set());issues.get(inv).add(s);};
 for(const [id,rows] of groups){const claim=selected.get(id);
   const matching=claim?rows.filter(a=>String(a.stock_id)===claim.stock_id&&String(a.receipt_id)===claim.receipt.slice(8)&&Number(a.qty)===claim.qty):[];
   if(matching.length===1){allocation.push(matching[0]);}
   else {allocation.push(...rows);for(const a of rows)addIssue(fiscalInvoiceKey(a),claim?'مسیر منتخب با ردیف اصلی یکتا نیست':'فروش در گراف نیازمند بررسی / بدون تخصیص منتخب');}
 }
 // A partially visible invoice must never be offered as a complete clean invoice.
 const represented=new Set(allocation.map(a=>String(a.sale_line_id)));
 const includedInvoices=new Set(allocation.map(fiscalInvoiceKey));
 for(const a of base.allocation||[])if(includedInvoices.has(fiscalInvoiceKey(a))&&!represented.has(String(a.sale_line_id)))addIssue(fiscalInvoiceKey(a),'بخشی از فاکتور خارج از مسیرهای نمایش داده شده است');
 const result=computeMatchCycle({...reviewData,stock:base.stock,allocation},reference);
 for(const inv of result.invoices){
  const err=issues.get(inv.invoice);
  if(err){inv.ready=false;inv.errors=[...new Set([...inv.errors,...err])];for(const r of inv.rows)r.errors=[...new Set([...r.errors,...err])];}
 }
 return result.invoices;
}
function graphXmlSerialize(invoices,review){
 const esc=x=>String(x??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
 const comment=x=>String(x).replace(/--/g,'—').replace(/-$/,'—').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
 const keys=['TypeID','ReceiverCode','IRC','Count','RialPrice','InvoiceNo','InvoiceDate','InventoryID'];
 return '<?xml version="1.0" encoding="UTF-8"?>\n<QoutaList>\n'+(review?'<!-- فقط بررسی؛ برای آپلود آیمد استفاده نشود -->\n':'')+invoices.flatMap(inv=>inv.rows.map(r=>(review?'<!-- '+comment('فاکتور '+inv.invoice+'؛ '+[...new Set([...inv.errors,...r.errors])].join('؛ '))+' -->\n':'')+'<Qouta>'+keys.map(k=>'<'+k+'>'+esc(r.fields[k])+'</'+k+'>').join('')+'</Qouta>')).join('\n')+'\n</QoutaList>';
}

function graphXmlFileCheck(invoices,review,maxRows=3000,maxBytes=2000000){
 const rows=invoices.reduce((n,i)=>n+(i.rows?.length||0),0),xml=graphXmlSerialize(invoices,review),bytes=new TextEncoder().encode(xml).length;
 if(!rows||rows>maxRows||bytes>maxBytes)throw Error('فایل از سقف '+fa(maxRows)+' ردیف یا '+fa(maxBytes)+' بایت عبور می‌کند؛ از تقسیم فایل استفاده کنید.');
 return {xml,rows,bytes};
}
function graphXmlBatchPlan(invoices,maxFiles=8,maxRows=3000,maxBytes=2000000){
 if(!Number.isInteger(maxFiles)||maxFiles<1||maxFiles>8)throw Error('تعداد فایل نامعتبر است');
 const ids=new Set(),enc=new TextEncoder(),groups=[[],[]];
 for(const inv of invoices){
  if(!inv.invoice||ids.has(inv.invoice)||!inv.rows?.length)throw Error('فاکتور تکراری یا ناقص');
  ids.add(inv.invoice);const review=!inv.ready;
  const xml=graphXmlSerialize([inv],true),bytes=enc.encode(xml).length;
  if(inv.rows.length>maxRows||bytes>maxBytes)throw Error('یک فاکتور از سقف فایل بزرگ‌تر است: '+inv.invoice);
  const errors=new Set([...(inv.errors||[]),...inv.rows.flatMap(r=>r.errors||[])]);
  const qty=inv.rows.reduce((n,r)=>n+(Number(r.fields?.Count)||0),0);
  groups[review?1:0].push({inv,bytes,rows:inv.rows.length,risk:errors.size,qty});
 }
 for(const g of groups)g.sort((a,b)=>a.risk-b.risk||b.qty-a.qty||String(a.inv.invoice).localeCompare(String(b.inv.invoice)));
 const pack=(group,target)=>{
  const bins=[];let bin=[],rows=0,bytes=0;
  for(let i=0;i<group.length;i++){
   const x=group[i];if(bin.length&&(bin.length>=Math.ceil(group.length/target)||rows+x.rows>maxRows||bytes+x.bytes>maxBytes)){bins.push(bin);bin=[];rows=0;bytes=0;}
   bin.push(x);rows+=x.rows;bytes+=x.bytes;
  }if(bin.length)bins.push(bin);return bins;
 };
 const nonempty=groups.filter(g=>g.length).length;if(!nonempty)return [];
 const count=Math.min(maxFiles,invoices.length);if(count<nonempty)throw Error('گروه‌های بررسی باید جدا باشند');
 let chosen=null;
 for(let a=0;a<=count;a++){
  const b=count-a;if((groups[0].length&&a===0)||(groups[1].length&&b===0)||(!groups[0].length&&a!==0)||(!groups[1].length&&b!==0))continue;
  const first=groups[0].length?pack(groups[0],a):[],second=groups[1].length?pack(groups[1],b):[];
  if(first.length+second.length>count)continue;
  const all=[...first.map(x=>({items:x,review:false})),...second.map(x=>({items:x,review:true}))];
  const score=all.length*1000000-Math.max(...all.map(x=>x.items.length));
  if(!chosen||score>chosen.score)chosen={score,all};
 }
 if(!chosen)throw Error('سقف هشت فایل کافی نیست؛ خروجی ناقص ساخته نشد');
 return chosen.all.map(({items,review})=>({review,invoices:items.map(x=>x.inv),rows:items.reduce((n,x)=>n+x.rows,0)}));
}


const stockTotalsCache=new WeakMap();
function graphStockTotals(data,full){
 const stocks=new Map();for(const s of data.stock||[]){const qty=Number(s.remaining),id=String(s._id??'');if(id&&Number.isFinite(qty)&&qty>0&&!stocks.has(id))stocks.set(id,qty);}
 const balance=[...stocks.values()].reduce((a,b)=>a+b,0),found=new Set(),unknown=new Set(),selectedInvoices=new Set(),seen=new Set(),used=new Map();
 const details=full.details||{},key=id=>{const fields=details[id]?.fields||[];return graphInvoiceIdentity(fields);};
 const nodes=new Set((full.elements||[]).filter(n=>n.group==='nodes'&&n.data.kind==='sale').map(n=>n.data.id));
 for(const id of nodes){const invoice=key(id);if(invoice)found.add(invoice);else unknown.add(id);}
 let reduction=0,invalidClaims=0;
 for(const c of full.exportClaims||[]){const qty=Number(c.qty),sid=String(c.stock_id),invoice=key(c.sale);if(!nodes.has(c.sale)||seen.has(c.sale)||!Number.isSafeInteger(qty)||qty<=0||!stocks.has(sid)||(used.get(sid)||0)+qty>stocks.get(sid)){invalidClaims++;continue;}
  seen.add(c.sale);used.set(sid,(used.get(sid)||0)+qty);reduction+=qty;if(invoice)selectedInvoices.add(invoice);
 }
 return {stockCount:stocks.size,balance,invoices:found.size,unknown:unknown.size,selectedInvoices:selectedInvoices.size,reduction,remaining:balance-reduction,percent:balance>0?100*reduction/balance:0,invalidClaims};
}
function graphStockSummaryRender(data,full){
 const box=E('graphStockTotals');if(!box)return;
 if(!data){box.replaceChildren(el('p','ابتدا گزارش انبار را دریافت کنید.'));return;}
 try{
  let stats=stockTotalsCache.get(data);if(full||!stats){stats=graphStockTotals(data,full||matchingGraphFor(data));stockTotalsCache.set(data,stats);}
  const h=el('h3','خلاصه کل انبار مجازی و فاکتورهای درخت');h.style.cssText='font-size:16px;margin:0 0 10px';
  const grid=el('div');grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px';
  for(const [label,value] of [['مانده کل انبار مجازی',fa(stats.balance)+' عدد'],['فاکتورهای یکتای پیدا شده',fa(stats.invoices)+' فاکتور'],['کاهش پیشنهادی انبار',fa(stats.reduction)+' عدد'],['درصد کاهش پیشنهادی',stats.percent.toLocaleString('fa-IR',{maximumFractionDigits:2})+'٪'],['مانده پس از کاهش',fa(stats.remaining)+' عدد'],['فاکتورهای دارای مسیر منتخب',fa(stats.selectedInvoices)+' فاکتور']]){
   const card=el('div');card.style.cssText='border:1px solid #dce5ef;border-radius:9px;padding:12px;background:#f7faff;min-width:0';const title=el('small',label),v=el('strong',value);title.style.cssText='display:block;color:#52677d;font-size:12px';v.style.cssText='display:block;margin-top:8px;font-size:19px;color:#174e91;overflow-wrap:anywhere';card.append(title,v);grid.append(card);
  }
  const note=el('p','مبنای گزارش: '+(data.summary?.snapshot||'نامشخص')+' | '+fa(stats.stockCount)+' انبار با مانده مثبت. کاهش فقط از مسیرهای منتخب بدون تکرار محاسبه شده؛ به معنی ثبت یا تأیید آیمد نیست.'+(stats.unknown?' '+fa(stats.unknown)+' ردیف با شماره/دوره نامشخص در تعداد فاکتورهای یکتا محاسبه نشده.':'')+(stats.invalidClaims?' هشدار: '+fa(stats.invalidClaims)+' مسیر ناسازگار از جمع کاهش حذف شد.':''));
  note.style.cssText='font-size:12px;color:#52677d;margin:10px 0 0;line-height:1.9';box.replaceChildren(h,grid,note);
 }catch(e){box.replaceChildren(el('p','محاسبه خلاصه انبار ممکن نشد: '+e.message));}
}
let graphTotalsTimer=0;
function scheduleGraphStockTotals(data){
 const box=E('graphStockTotals');if(!box)return;clearTimeout(graphTotalsTimer);
 if(stockTotalsCache.has(data)){graphStockSummaryRender(data);return;}
 box.replaceChildren(el('p','در حال محاسبه خلاصه کل انبار و مسیرهای منتخب…'));
 graphTotalsTimer=setTimeout(()=>{if((liveReport||storedReport)===data)graphStockSummaryRender(data);},150);
}

function graphXmlFooter(){
 const panel=E('graphPanel');if(!panel||E('graphXmlFooter'))return;
 const box=el('section'),good=el('button','دریافت XML بدون خطای محلی'),bad=el('button','دریافت XML برای بررسی'),batch=el('button','آماده‌سازی تا ۸ XML بررسی'),links=el('div'),status=el('p','خروجی کل درختواره (همه انبارها)؛ تأیید زنده آیمد انجام نشده است.');
 box.id='graphXmlFooter';box.style.cssText='margin-top:12px;padding:12px;border:1px solid #dce5ef;border-radius:10px;display:flex;gap:10px;flex-wrap:wrap;align-items:center';good.type=bad.type=batch.type='button';links.style.cssText='width:100%;display:flex;flex-wrap:wrap;gap:12px';status.style.cssText='width:100%;margin:0';status.setAttribute('role','status');
 async function run(review){
   if(!report){status.textContent='ابتدا گزارش درختواره را بارگذاری کنید.';return;}
   good.disabled=bad.disabled=batch.disabled=true;for(const a of links.querySelectorAll('a'))URL.revokeObjectURL(a.href);links.replaceChildren();status.textContent='در حال اعتبارسنجی فاکتورها و کدینگ گیرنده…';
   try{
    const base=liveReport||storedReport;if(!base)throw Error('گزارش مبنا یافت نشد');
    // Export uses original report and original dates; graph-only edits do not rewrite XML.
    const full=matchingGraphFor(base);graphStockSummaryRender(base,full);
    const call=async(url,body)=>{const res=await fetch(url,{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});const j=await res.json();if(!res.ok)throw Error(j.error||'دریافت مرجع ناموفق');return j;};
    const freshness=await call('/api/mihan-daily-files');const sameRun=String(base.run_id||base.summary?.run_id||'')===String(freshness.run_id||'')&&String(base.summary?.snapshot||'')===String(freshness.snapshot||'');if(review===false&&(!freshness.ready_for_daily_xml||!sameRun)){status.textContent=freshness.message+(sameRun?'':' گزارش گراف با نسخه فعال یکسان نیست؛ آن را دوباره دریافت کنید.');return;}const dailyWarning=freshness.ready_for_daily_xml&&sameRun?'':' | فقط بررسی گزارش قدیمی/اعمال‌نشده';
    const current=await call('/api/mihan-xml-review');
    const names=[...new Set((base.allocation||[]).map(a=>graphNorm(a.customer)).filter(Boolean))],codes=[...new Set([...(base.allocation||[]).map(a=>graphNorm(a.receiver_code)),...(current.overrides||[]).map(o=>graphNorm(o.receiver_code))].filter(x=>/^\d{1,20}$/.test(x)))];
    const reference={receivers:[],types:[]};for(let i=0;i<Math.max(names.length,codes.length,1);i+=400){const j=await call('/api/mihan-cycle-reference',{names:names.slice(i,i+400),codes:codes.slice(i,i+400)});reference.receivers.push(...(j.receivers||[]));reference.types.push(...(j.types||[]));}
    reference.receivers=[...new Map(reference.receivers.map(x=>[String(x.receiver_code),x])).values()];
    const inv=graphXmlSplit(base,full,current,reference),ready=inv.filter(x=>x.ready),hold=inv.filter(x=>!x.ready),chosen=review?hold:ready;
    status.textContent=fa(ready.length)+' فاکتور بدون خطای محلی | '+fa(hold.length)+' فاکتور برای بررسی؛ مجوز و سابقه زنده آیمد تأیید نشده.'+dailyWarning;
    if(review==='batch'){
     const batches=graphXmlBatchPlan(inv);
     if(!batches.length){status.textContent+=' هیچ فاکتوری برای خروجی وجود ندارد.';return;}
     const prepared=batches.map((b,i)=>{const {xml}=graphXmlFileCheck(b.invoices,true),doc=new DOMParser().parseFromString(xml,'application/xml');if(doc.querySelector('parsererror'))throw Error('ساختار XML نامعتبر است');return {b,i,xml};});
     for(const {b,i,xml} of prepared){const a=el('a',(i+1)+' · '+fa(b.invoices.length)+' فاکتور · '+fa(b.rows)+' ردیف');a.href=URL.createObjectURL(new Blob([xml],{type:'application/xml;charset=utf-8'}));a.download='MIHAN_'+String(i+1).padStart(2,'0')+'_REVIEW_ONLY.xml';links.append(a);}
     status.textContent+=' | '+fa(batches.length)+' فایل برای بررسی بر مبنای گزارش '+(base.summary?.snapshot||'بدون تاریخ')+'؛ این فایل‌ها برای آپلود تأیید نشده‌اند.';return;
    }
    if(!chosen.length){status.textContent+=' این گروه فاکتوری ندارد.';return;}
    const {xml}=graphXmlFileCheck(chosen,review);const doc=new DOMParser().parseFromString(xml,'application/xml');if(doc.querySelector('parsererror'))throw Error('ساختار XML نامعتبر است');
    if(!confirm(review?'فایل بررسی ممکن است کد گیرنده ناقص یا تخصیص نامعتبر داشته باشد؛ در آیمد آپلود نکنید. دانلود شود؟':'فایل فقط بدون خطای محلی است؛ موجودی، مجوز عرضه و سابقه ثبت زنده کنترل نشده‌اند. دانلود شود؟'))return;
    const url=URL.createObjectURL(new Blob([xml],{type:'application/xml;charset=utf-8'}));const a=el('a');a.href=url;a.download=review?'MIHAN_GRAPH_REVIEW_ONLY.xml':'MIHAN_GRAPH_PRECHECK.xml';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   }catch(e){status.textContent='خروجی تولید نشد: '+(e.message||'خطای بررسی');}finally{good.disabled=bad.disabled=batch.disabled=false;}
 }
 good.onclick=()=>run(false);bad.onclick=()=>run(true);batch.onclick=()=>run('batch');const totals=el('section');totals.id='graphStockTotals';totals.style.cssText='width:100%;margin-top:8px;border-top:1px solid #dce5ef;padding-top:12px;direction:rtl';totals.append(el('p','ابتدا گزارش انبار را دریافت کنید.'));box.append(good,bad,batch,status,links,totals);panel.append(box);
}

const ReceiverReferenceSpecification=Object.freeze({
 evaluate(report,receiverCode){
   const code=String(receiverCode??'').trim();
   if(!code)return {state:'missing',label:'کد گیرنده ثبت نشده'};
   const row=report.receiver_reference?.[code];
   if(!row)return {state:'unverified',label:'کد در اطلاعات مرجع بارگذاری‌شده تأیید نشده'};
   if(Number(row.eligible_reference)===1&&String(row.status||'').trim()==='فعال')
     return {state:'verified',label:'کد گیرنده در مرجع فعال و واجد شرایط است',name:row.name};
   return {state:'invalid',label:'کد گیرنده در مرجع غیرفعال یا فاقد شرایط است',name:row.name};
 }
});

// Strategy: choose the strongest IMED document by four-way quantity
// equality first, then model/name/supplier/IRC evidence.
const InboundMatchingStrategy=Object.freeze({
 score({qty,max,receiptEqual,fourEqual,sameName,supplier,modelMatch,supplierMatch,ircEqual,approved}){
  return (fourEqual?50000:0)+(qty===max&&receiptEqual?10000:0)+
    (qty===max?2000:0)+(receiptEqual?1200:0)+(sameName?100:0)+
    (supplier?40:0)+(modelMatch?35:0)+(supplierMatch?20:0)+
    (ircEqual?50:0)+(approved?15:0);
 }
});
// Factory + Composite Builder: all graph nodes/links use one immutable shape.
const GraphElementFactory=Object.freeze({
 node(id,label,kind,classes){
  return {group:'nodes',data:{id,label,kind},classes};
 },
 edge(id,source,target,classes){
  return {group:'edges',data:{id,source,target},classes};
 }
});

// Specification: matching rules are distinct from rendering and XML validation.
const StockQuantitySpecification=Object.freeze({
  admissible(distribution,remaining){
    return Number.isFinite(distribution)&&distribution>0&&distribution<=remaining;
  },
  fullyCovered(stock,distributed,receipts,sales){
    return Number(stock)===Number(distributed)&&Number(distributed)===Number(receipts)&&
      Number(receipts)===Number(sales)&&Number(stock)>0;
  }
});

// Read-model index / repository: build once for a report and reuse in graph,
// search, and audit. Does not change or cache across distinct report objects.
const salesIndexCache=new WeakMap();
function getSalesIndex(report){
  if(salesIndexCache.has(report))return salesIndexCache.get(report);
  const byStock=new Map(),quantityByStock=new Map();
  for(const row of report.allocation||[]){
    const key=String(row.stock_id);
    if(!byStock.has(key))byStock.set(key,[]);
    byStock.get(key).push(row);
    quantityByStock.set(key,(quantityByStock.get(key)||0)+(Number(row.qty)||0));
  }
  const index={byStock,quantityByStock};
  salesIndexCache.set(report,index);
  return index;
}

// Select as many REAL Sepidar sale lines as can fit an IMED/receipt target.
// An exact subset (including several different invoices) wins. Never invent
// quantities, split a source line without evidence, or reuse its source row.
function chooseSaleInvoices(rows,target,distributionDate=null){
  const max=Number(target);
  if(!Number.isSafeInteger(max)||max<=0)return {chosen:[],total:0,remaining:max,unselected:rows||[],duplicateCount:0,complete:false};
  const seen=new Set(),items=[],invalid=[];
  let duplicateCount=0;
  for(const row of rows||[]){
    const amount=Number(row.qty);
    if(!Number.isSafeInteger(amount)||amount<=0){invalid.push(row);continue;}
    const sourceId=row.sale_line_id??row.source_line_id??row._id;
    if(sourceId!==undefined&&sourceId!==null&&String(sourceId).trim()){
      const key=String(sourceId).trim();
      if(seen.has(key)){duplicateCount++;invalid.push(row);continue;}
      seen.add(key);
    }
    items.push(row);
  }
  items.sort((a,b)=>{
    const lagA=saleDistributionLag(a.invoice_date,distributionDate),
      lagB=saleDistributionLag(b.invoice_date,distributionDate);
    return (distributionDate!==null?
      SaleDateSpecification.grade(lagA)-SaleDateSpecification.grade(lagB):0)||
      String(a.invoice_date||'').localeCompare(String(b.invoice_date||''))||
      String(a.invoice_no||'').localeCompare(String(b.invoice_no||''));
  });
  const entire=items.reduce((n,x)=>n+x.qty,0);
  if(entire<=max)return {chosen:items,total:entire,remaining:max-entire,unselected:invalid,
    duplicateCount,complete:entire===max,limited:false};
  const single=items.find(x=>x.qty===max);
  if(single)return {chosen:[single],total:max,remaining:0,
    unselected:items.filter(x=>x!==single).concat(invalid),duplicateCount,complete:true,limited:false};
  // Bounded dynamic subset-sum search. Best achievable integer sum not above cap.
  // All candidates are inspected, even when the frontier is compacted.
  const frontier=new Map([[0,[]]]);let limited=false;
  for(let i=0;i<items.length;i++){
    const amount=items[i].qty;
    if(amount>max)continue;
    for(const [sum,picked] of [...frontier.entries()]){
      const next=sum+amount;
      if(next>max||frontier.has(next))continue;
      frontier.set(next,[...picked,i]);
    }
    if(frontier.has(max))break;
    if(frontier.size>6000){
      limited=true;
      const top=[...frontier].sort((a,b)=>b[0]-a[0]);
      frontier.clear();
      // Keep the best totals as well as some low totals for later combinations.
      for(const [sum,ids] of top.slice(0,4500))frontier.set(sum,ids);
      for(const [sum,ids] of top.slice(-1500))frontier.set(sum,ids);
    }
  }
  const best=Math.max(...frontier.keys());
  const indexes=new Set(frontier.get(best)||[]);
  const chosen=items.filter((_,i)=>indexes.has(i));
  return {chosen,total:best,remaining:max-best,
    unselected:items.filter((_,i)=>!indexes.has(i)).concat(invalid),
    duplicateCount,complete:best===max,limited};
}

function selectInboundByStock(report){
  if(inboundPlanCache.has(report))return inboundPlanCache.get(report);
  const source=new Map((report.inbound_documents||[]).map(x=>[String(x._id),x]));
  const links=report.inbound_by_stock||{};
  const roots=(report.stock||[]).filter(s=>Number(s.remaining)>0);
  const receiptQtyByStock=new Map(),perfectQtyByStock=new Map(),saleGroups=new Map();
  const stockLookup=new Map((report.stock||[]).map(s=>[String(s._id),s]));
  for(const row of report.allocation||[]){
    const key=String(row.stock_id),receiptKey=String(row.receipt_id||[row.purchase_no,row.purchase_date].filter(Boolean).join('|'));
    const stockReceipt=stockLookup.get(key)?.receipt;
    const sourceReceiptId=String(stockReceipt?.rid||stockReceipt?.receipt_id||stockReceipt?._id||'');
    const fallbackReceipt=receiptKey===sourceReceiptId?stockReceipt:null;
    const receiptQuantity=ReceiptQuantityAdapter.resolve(report,receiptKey,
      {original_qty:row.original_qty,receipt_qty:row.receipt_qty,
       quantity:fallbackReceipt?.quantity,reserved_initial:fallbackReceipt?.reserved_initial,
       ...(fallbackReceipt?.receipt_qty!==undefined?{receipt_qty:row.receipt_qty??fallbackReceipt.receipt_qty}:{})}).quantity;
    const n=Number(receiptQuantity),sale=Number(row.qty);
    if(!receiptKey||receiptQuantity===null||receiptQuantity===undefined||receiptQuantity===''||!Number.isFinite(n)||n<=0)continue;
    if(!receiptQtyByStock.has(key))receiptQtyByStock.set(key,new Set());
    receiptQtyByStock.get(key).add(n);
    if(!Number.isFinite(sale)||sale<=0)continue;
    if(!saleGroups.has(key))saleGroups.set(key,new Map());
    const group=saleGroups.get(key),prev=group.get(receiptKey);
    group.set(receiptKey,{receipt:n,sales:[...(prev?.sales||[]),row]});
  }
  for(const [key,groups] of saleGroups){
    const cap=Number(stockLookup.get(key)?.remaining||0);
    const exactReceipts=[...groups.values()].filter(g=>chooseSaleInvoices(g.sales,g.receipt).complete);
    // A single IMED distribution can map to several Sepidar inbound receipts;
    // each receipt in turn may contain multiple sales invoices.
    let totals=new Set([0]);
    for(const receipt of exactReceipts){
      const next=new Set(totals);
      for(const n of totals){
        const total=n+receipt.receipt;
        if(total>0&&total<=cap)next.add(total);
      }
      totals=next;
    }
    totals.delete(0);
    perfectQtyByStock.set(key,totals);
  }
  function options(stock){
    const max=Number(stock.remaining),unique=new Map();
    for(const link of links[String(stock._id)]||[]){
      const id=String(link.inbound_line_id||''),doc=source.get(id)||{};
      const qty=Number(link.qty??doc.qty);
      // IMED distributed count must be EQUAL TO OR LESS THAN positive remaining.
      if(!id||!Number.isFinite(qty)||qty<=0||qty>max||doc.approved===false)continue;
      const norm=v=>String(v||'').toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک')
        .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
      const name=norm(doc.product_name||link.product_name),ref=norm(stock.item_name);
      const sameName=!!name&&!!ref&&(name===ref||name.includes(ref)||ref.includes(name));
      const supplier=!!norm(doc.issuer)&&norm(doc.issuer)===norm(stock.issuer);
      const receiptEqual=receiptQtyByStock.get(String(stock._id))?.has(qty)===true;
      const fourEqual=qty===max&&perfectQtyByStock.get(String(stock._id))?.has(qty)===true;
      const groups=saleGroups.get(String(stock._id))||new Map();
      const singleInvoice=qty===max&&[...groups.values()].some(g=>g.receipt===qty&&
        g.sales.some(row=>Number(row.qty)===qty));
      const singleReceipt=qty===max&&[...groups.values()].some(g=>g.receipt===qty&&
        chooseSaleInvoices(g.sales,qty).complete);
      // First priority: stock = IMED = Sepidar receipt = sum of sales.
      // Smaller IMED distributions remain valid when source totals reconcile.
      const score=InboundMatchingStrategy.score({
        qty,max,receiptEqual,fourEqual,sameName,supplier,
        modelMatch:link.model_match===true,supplierMatch:link.supplier_match===true,
        ircEqual:String(stock.irc||'')===String(doc.irc||link.irc||''),
        approved:doc.approved===true
      })+(fourEqual&&singleInvoice?200000:fourEqual&&singleReceipt?100000:0);
      if(!unique.has(id)||score>unique.get(id).score)
        unique.set(id,{...link,inbound_line_id:id,qty,score,receiptEqual,fourEqual,singleReceipt,singleInvoice});
    }
    return [...unique.values()].sort((a,b)=>b.score-a.score||b.qty-a.qty);
  }
  const ranked=roots.map(stock=>({stock,candidates:options(stock)}));
  // Lexicographic priority: four-count equality first, then exact IMED
  // quantity, then fewer ambiguous choices. Greedy ordering is provisional;
  // a global optimizer must still settle inter-stock conflicts.
  ranked.sort((a,b)=>Number(b.candidates.some(c=>c.fourEqual))-
    Number(a.candidates.some(c=>c.fourEqual))||
    Number(b.candidates.some(c=>c.qty===Number(b.stock.remaining)))-
    Number(a.candidates.some(c=>c.qty===Number(a.stock.remaining)))||
    a.candidates.length-b.candidates.length||
    Number(b.stock.remaining)-Number(a.stock.remaining));
  const used=new Set(),reserved=new Map(),chosen=new Map();
  for(const {stock,candidates} of ranked){
    const max=Number(stock.remaining),free=candidates.filter(c=>!used.has(c.inbound_line_id));
    const direct=free.find(c=>c.qty===max);
    let picks=direct?[direct]:[];
    if(!direct&&free.length){
      // Bounded knapsack covers smaller IMED documents, without exceeding stock.
      // One source distribution line cannot be selected for two separate roots.
      let states=[{sum:0,score:0,ids:[]}];
      for(const candidate of free.slice(0,60)){
        const byTotal=new Map();
        for(const old of states){
          const alternatives=[old];
          if(old.sum+candidate.qty<=max)alternatives.push({
            sum:old.sum+candidate.qty,score:old.score+candidate.score,
            ids:[...old.ids,candidate.inbound_line_id]});
          for(const next of alternatives){
            const previous=byTotal.get(next.sum);
            if(!previous||next.score>previous.score)byTotal.set(next.sum,next);
          }
        }
        states=[...byTotal.values()].sort((a,b)=>b.sum-a.sum||b.score-a.score).slice(0,200);
      }
      states.sort((a,b)=>b.sum-a.sum||b.score-a.score);
      const ids=new Set(states[0]?.ids||[]);
      picks=free.filter(c=>ids.has(c.inbound_line_id));
    }
    for(const c of picks){used.add(c.inbound_line_id);reserved.set(c.inbound_line_id,c.qty);}
    chosen.set(String(stock._id),picks);
  }
  const result={chosen,source,reserved};
  inboundPlanCache.set(report,result);return result;
}
function buildMihanGraph(report, stock, collapsed) {
  // Evidence graph: selected (green) means best local match, never IMED acceptance.
  // Preserve all alternative IMED documents and all actual sales, even when a
  // complete four-level path has not yet been reconciled.
  const elements=[],details={},ids=new Set(),closed=collapsed||new Set();
  const fmt=v=>v===null||v===undefined||v===''?'نامشخص':String(v);
  const qty=v=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))?Number(v):null;
  const normalized=v=>String(v??'').toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const similarity=(a,b)=>{
    const x=normalized(a),y=normalized(b);
    if(!x||!y)return 0;
    if(x===y)return 1;
    if(x.length>5&&y.includes(x)||y.length>5&&x.includes(y))return .9;
    const A=new Set(x.split(' ').filter(t=>t.length>1)),
          B=new Set(y.split(' ').filter(t=>t.length>1));
    return [...A].filter(t=>B.has(t)).length/Math.max(1,new Set([...A,...B]).size);
  };
  const day=s=>{
    const m=String(s||'').match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
    if(!m)return null;
    const y=+m[1],mon=+m[2],d=+m[3];
    if(mon<1||mon>12||d<1||d>31)return null;
    return (y-1300)*366+(mon<=6?(mon-1)*31:(mon-1)*30+6)+d;
  };
  const add=(id,label,kind,fields,parent,classes='candidate')=>{
    if(ids.has(id))return id;
    ids.add(id);details[id]={label,kind,fields};
    elements.push(GraphElementFactory.node(id,label,kind,classes==='best'?'best':classes==='alternative'?'alternative':''));
    if(parent)elements.push(GraphElementFactory.edge('edge:'+id,parent,id,classes));
    return id;
  };
  const edge=(source,target,classes)=>{
    const id='edge:alt:'+source+':'+target;
    if(!ids.has(id)){ids.add(id);elements.push(GraphElementFactory.edge(id,source,target,classes));}
  };
  // Direct equality is local evidence, not official IMED approval. Only an
  // allocated child may turn light green; other candidate branches stay gray.
  // A completed four-level reconciliation later upgrades the same node to
  // strong green ("perfect").
  const markEqualParent=(childId,parentId,childQuantity,parentQuantity,selectedPath)=>{
    if(!selectedPath||childQuantity===null||parentQuantity===null||
       !Number.isFinite(childQuantity)||!Number.isFinite(parentQuantity)||
       childQuantity<=0||childQuantity!==parentQuantity)return false;
    const child=elements.find(x=>x.group==='nodes'&&x.data.id===childId);
    const link=elements.find(x=>x.group==='edges'&&
      x.data.source===parentId&&x.data.target===childId);
    if(!child||!link)return false;
    if(child.classes!=='perfect'&&child.classes!=='best')child.classes='equal-parent';
    if(link.classes!=='perfect'&&link.classes!=='best')link.classes='equal-parent';
    if(details[childId])details[childId].fields.push(
      ['تطبیق مقدار با پدر','برابر: '+fmt(childQuantity)+' عدد؛ فقط تطبیق محلی']);
    return true;
  };
  const stockId=String(stock._id),remaining=Number(stock.remaining);
  const plan=selectInboundByStock(report),selected=plan.chosen.get(stockId)||[];
  const selectedIds=new Set(selected.map(x=>String(x.inbound_line_id)));
  const source=plan.source,rawLinks=(report.inbound_by_stock||{})[stockId]||[];
  const links=new Map();
  for(const link of [...selected,...rawLinks]){
    const id=String(link.inbound_line_id||'');
    if(!id)continue;
    const full=source.get(id)||{};
    const count=qty(link.qty??full.qty);
    const previously=links.get(id);
    if(!previously||(!previously.document_no&&link.document_no))
      links.set(id,{...link,inbound_line_id:id,qty:count,full});
  }
  const docs=[...selected.map(x=>links.get(String(x.inbound_line_id))||{...x,full:source.get(String(x.inbound_line_id))||{}}),
    ...[...links.values()].filter(x=>!selectedIds.has(x.inbound_line_id))];
  if(!docs.length)docs.push({inbound_line_id:'unresolved',document_no:'سند آیمد یافت نشد',qty:null,full:{}});
  const allocations=getSalesIndex(report).byStock.get(stockId)||[];
  const salesTotal=allocations.reduce((n,a)=>n+(Number(a.qty)||0),0);
  const distributionTotal=selected.reduce((n,x)=>n+(Number(x.qty)||0),0);
  add('stock','انبار مجازی\n'+fmt(stock.item_name)+'\nمانده '+fmt(remaining),'stock',
    [['کد انبار',stock.inventory_code],['IRC',stock.irc],['نام کالا',stock.item_name],
     ['تأمین‌کننده',stock.issuer],['تاریخ ورود',stock.entry_date],
     ['مانده فعلی',remaining],['تعداد سند آیمد منتخب',distributionTotal],
     ['تعداد اسناد منتخب',selected.length],['تعداد سندهای نامزد',links.size],
     ['جمع فروش‌های پیشنهادی',salesTotal],['مبنای انتخاب',
       'اولویت اول: مانده = توزیع آیمد = مجموع رسید(های) سپیدار = مجموع فروش(های) واقعی؛ سپس مسیرهای کوچکتر با برابری مجموع‌ها'],
     ['راهنمای رنگ سبز','مسیر دارای بهترین اتصال پیشنهادی چهار سطح؛ تأیید نهایی آیمد نیست']]);
  if(closed.has('stock'))return {elements,details,summary:{bestRoutes:0,alternatives:0,distributionTotal}};
  const docIndex=new Map(),usedByDoc=new Map(),usedReceiptByDoc=new Map(),
    receiptGroups=new Map(),structural=new Set(),takenSaleSourceIds=new Set();
  for(let i=0;i<docs.length;i++){
    const doc=docs[i],full=doc.full||{},number=qty(doc.qty??full.qty);
    const valid=number!==null&&StockQuantitySpecification.admissible(number,remaining)&&full.approved!==false;
    const selectedDocument=selectedIds.has(doc.inbound_line_id),id='inbound:'+i;
    docIndex.set(doc.inbound_line_id,i);
    const state=selectedDocument?'سند منتخب تخصیص':'جایگزین؛ در تخصیص فعلی انتخاب نشده';
    add(id,'سند آیمد\n'+fmt(doc.document_no||full.document_no)+'\nتعداد '+fmt(number),
      selectedDocument?'inbound':'review',
      [['شماره سند',doc.document_no||full.document_no],['شناسه ردیف',doc.inbound_line_id],
       ['نام کالا',full.product_name],['مدل',full.model],['برند/شرکت',full.legal_company],
       ['تأمین‌کننده',full.issuer],['تاریخ توزیع',full.distribution_date],
       ['تاریخ توزیع اصلی',full.graph_date_override?full.graph_original_distribution_date:full.distribution_date],['تاریخ اصلاحی گراف',full.graph_date_override?full.distribution_date:'بدون تغییر'],['تاریخ صدور',full.issue_date],['تعداد توزیع',number],
       ['فی ریالی',full.unit_price_rial],['IRC',full.irc],['وضعیت سند',full.status||doc.status],
       ['موقعیت',state],['توزیع آیمد ≤ مانده انبار',valid?'بله':'خیر']],
      'stock','alternative');
    markEqualParent(id,'stock',number,remaining,selectedDocument&&valid);
  }
  // Receipt candidates are real source IDs; sales are real allocated lines only.
  const receipts=new Map(),salesByReceipt=new Map(),unlinked=[];
  const putReceipt=(key,info)=>{
    if(!key)return;
    const original=report.receipt_original_qty?.[String(key)];
    receipts.set(String(key),{...(receipts.get(String(key))||{}),...info,
      ...(original?.source==='STORE'?{original_qty:original.original_qty,
        original_qty_source:'سپیدار · مقدار اصلی',
        original_source_file:original.source_file,original_document_no:original.document_no}:{}),
      receipt_id:String(key)});
  };
  if(stock.receipt){
    const receipt=stock.receipt,key=receipt.receipt_id||receipt.rid||receipt._id||receipt.purchase_no;
    putReceipt(key,{...receipt,purchase_no:receipt.purchase_no||receipt.doc?.[2],
      purchase_date:receipt.purchase_date||receipt.doc?.[1]});
  }
  for(const key of stock.candidate_receipt_ids||[])putReceipt(key,{});
  for(const sale of allocations){
    const key=String(sale.receipt_id||[sale.purchase_no,sale.purchase_date].filter(Boolean).join('|'));
    if(!key){unlinked.push(sale);continue;}
    putReceipt(key,{purchase_no:sale.purchase_no,purchase_date:sale.purchase_date,
      product_code:sale.product_code,product_name:sale.product_name,receipt_qty:sale.receipt_qty});
    if(!salesByReceipt.has(key))salesByReceipt.set(key,[]);
    salesByReceipt.get(key).push(sale);
  }
  function scoreReceipt(receipt,doc){
    const full=doc.full||{};
    const count=qty(doc.qty??full.qty);
    const receiptCount=ReceiptQuantityAdapter.resolve(report,receipt.receipt_id,receipt).quantity;
    let score=0,criteria=[];
    const item=Math.max(similarity(full.product_name,receipt.product_name||receipt.item_name),
      similarity(stock.item_name,receipt.product_name||receipt.item_name));
    score+=40*item;if(item>=.5)criteria.push('شرح کالا');
    const model=similarity(full.model||full.distinction,receipt.product_name||receipt.item_name);
    score+=18*model;if(model>=.55)criteria.push('مدل/ویژگی');
    const supplier=similarity(full.issuer||stock.issuer,
      receipt.supplier||receipt.counterparty||receipt.doc?.[0]);
    score+=12*supplier;if(supplier>=.55)criteria.push('تأمین‌کننده');
    const imed=day(full.distribution_date||full.issue_date),
      sep=day(receipt.purchase_date||receipt.date||receipt.doc?.[1]);
    if(imed!==null&&sep!==null){
      const difference=Math.abs(imed-sep);
      if(difference<=2){score+=20-(difference*4);criteria.push('تاریخ ±۲ روز');}
      else if(difference<=7)score+=3;
    }
    if(count!==null&&receiptCount!==null&&count>0&&receiptCount>0){
      if(count===receiptCount){score+=280;criteria.push('توزیع آیمد = رسید سپیدار');}
      else score+=12*Math.min(count,receiptCount)/Math.max(count,receiptCount);
    }
    return {score,criteria:criteria.length?criteria.join('، '):'بهترین تطبیق ترکیبی در داده‌های موجود'};
  }
  let bestRoutes=0,perfectRoutes=0,alternativePaths=0,usedStockSales=0,selectedSalesTotal=0;
  for(const [key,receipt] of receipts){
    const sales=salesByReceipt.get(key)||[],
      allSalesTotal=sales.reduce((n,s)=>n+(Number(s.qty)||0),0),
      receiptCount=ReceiptQuantityAdapter.resolve(report,key,receipt).quantity;
    const newSales=sales.filter(x=>{
      const id=x.sale_line_id??x.source_line_id??x._id;
      return id===null||id===undefined||!takenSaleSourceIds.has(String(id));
    });
    const candidates=docs.map((doc,i)=>{
      const rank=scoreReceipt(receipt,doc);
      const number=qty(doc.qty??doc.full?.qty);
      // Reserve original receipt quantity, not only sales, to prevent several
      // receipts from oversubscribing the one underlying IMED document.
      const free=number===null?null:number-(usedReceiptByDoc.get(i)||0);
      const target=free===null||receiptCount===null?0:Math.min(
        free,receiptCount,remaining-usedStockSales);
      const distributionDate=doc.full?.distribution_date||doc.full?.issue_date;
      const admissibleSales=newSales.filter(row=>
        SaleDateSpecification.admissible(saleDistributionLag(row.invoice_date,distributionDate)));
      const subset=chooseSaleInvoices(admissibleSales,target,distributionDate);
      const exactReceipt=number!==null&&receiptCount!==null&&number===receiptCount;
      const fourEqual=exactReceipt&&number===remaining&&subset.complete;
      const tripleEqual=exactReceipt&&subset.complete;
      return {i,score:rank.score,criteria:rank.criteria,subset,
        allowed:doc.inbound_line_id!=='unresolved'&&number!==null&&number>0&&number<=remaining&&
          doc.full?.approved!==false&&receiptCount!==null&&receiptCount>0&&receiptCount<=remaining,
        capacity:free!==null&&free>=receiptCount&&subset.total>0&&
          subset.total<=receiptCount&&usedStockSales+subset.total<=remaining,
        fourEqual,tripleEqual,exact:subset.complete,
        selected:selectedIds.has(doc.inbound_line_id)};
    }).sort((a,b)=>Number(b.selected&&b.allowed&&b.capacity&&b.fourEqual)-
        Number(a.selected&&a.allowed&&a.capacity&&a.fourEqual)||
      Number(b.selected&&b.allowed&&b.capacity&&b.tripleEqual)-
        Number(a.selected&&a.allowed&&a.capacity&&a.tripleEqual)||
      Number(b.selected&&b.allowed&&b.capacity)-
        Number(a.selected&&a.allowed&&a.capacity)||
      Number(b.exact&&b.selected)-Number(a.exact&&a.selected)||
      (b.subset?.total||0)-(a.subset?.total||0)||
      b.score-a.score||a.i-b.i);
    const winner=candidates.find(c=>c.selected&&c.allowed&&c.capacity)||null;
    const fallback=candidates.find(c=>c.allowed&&c.capacity)||candidates[0]||null;
    const match=winner||fallback;
    const chosenSales=winner?.subset?.chosen||[],chosenSet=new Set(chosenSales),
      count=winner?.subset?.total||0;
    const idx=match?.i??0,parent='inbound:'+idx,hasRealSale=chosenSales.length>0&&count>0;
    const matched=!!winner&&hasRealSale;
    if(winner){
      usedByDoc.set(idx,(usedByDoc.get(idx)||0)+count);
      usedReceiptByDoc.set(idx,(usedReceiptByDoc.get(idx)||0)+receiptCount);
      for(const sale of chosenSales){
        const id=sale.sale_line_id??sale.source_line_id??sale._id;
        if(id!==null&&id!==undefined)takenSaleSourceIds.add(String(id));
      }
      usedStockSales+=count;
      selectedSalesTotal+=count;
    }
    if(matched){
      if(!receiptGroups.has(idx))receiptGroups.set(idx,[]);
      receiptGroups.get(idx).push({key,saleIndices:sales.flatMap((x,i)=>chosenSet.has(x)?[i]:[]),
        saleCount:chosenSales.length,receiptQty:receiptCount});
    }
    const receiptId='receipt:'+key;
    if(!closed.has(parent)){
      structural.add(idx);
      add(receiptId,'رسید سپیدار '+sepidarPublicNumber(receipt.purchase_no,receipt.original_document_no,receipt.doc?.[2])+'\n'+invoiceDateLabel(receipt.purchase_date||receipt.doc?.[1])+
        '\nمقدار اصلی (دریافتی): '+fmt(receiptCount)+
        '\nجمع فروش: '+fmt(count)+
        '\nمانده رسید: '+(receiptCount===null?'نامشخص':fmt(receiptCount-count)),'receipt',
        [['شماره رسید',sepidarPublicNumber(receipt.purchase_no,receipt.original_document_no,receipt.doc?.[2])],
         ['تاریخ رسید سپیدار',receipt.purchase_date||receipt.doc?.[1]],
         ['شرح کالا',receipt.product_name||receipt.item_name],
         ['کد کالا',receipt.product_code],['مقدار اصلی (دریافتی سپیدار)',receiptCount],
         ['منبع مقدار اصلی',ReceiptQuantityAdapter.resolve(report,key,receipt).source],
         ['فایل مرجع ورود',receipt.original_source_file||'نامشخص'],
         ['تعداد دریافتی واقعی سپیدار',receiptCount],
         ['تعداد رسید',receiptCount],
         ['جمع فروش‌های متصل',count],
         ['جمع کل فروش‌های نامزد',allSalesTotal],
         ['تعداد ردیف فروش منتخب',chosenSales.length],
         ['تعداد ردیف فروش کنارگذاشته‌شده',sales.length-chosenSales.length],
         ['مانده رسید پس از فروش منتخب',receiptCount===null?'نامشخص':receiptCount-count],
         ['تعداد ردیف تکراری',winner?.subset?.duplicateCount||0],
         ['جستجوی محدود احتمالی',winner?.subset?.limited?'بله؛ نیازمند محاسبه دقیق‌تر':'خیر'],
         ['اختلاف رسید و فروش',receiptCount===null?'نامشخص':receiptCount-count],
         ['تعداد رسید ≤ مانده انبار',receiptCount!==null&&receiptCount<=remaining?'بله':'خیر یا نامشخص'],
         ['توزیع آیمد = ورود سپیدار',match?.i!==undefined&&receiptCount!==null&&
           qty(docs[match.i]?.qty??docs[match.i]?.full?.qty)===receiptCount?'برابر':'نابرابر یا نامشخص'],
         ['توزیع آیمد ≤ مانده انبار',match?.i!==undefined&&
           (qty(docs[match.i]?.qty??docs[match.i]?.full?.qty)||Infinity)<=remaining?'بله':'خیر یا نامشخص'],
         ['توضیح انتخاب',match?.criteria||'فاقد شاهد کامل'],
         ['امتیاز تطبیق',match?.score??0],
         ['وضعیت',matched?(winner.subset.complete?'جمع فاکتورها به تعداد هدف رسید':'فروش‌های انتخاب‌شده هنوز تعداد هدف را کامل نمی‌کنند'):
           'مسیر جایگزین/ناقص؛ نیازمند بررسی تعداد و اسناد']],
        parent,'alternative');
      markEqualParent(receiptId,parent,receiptCount,
        qty(docs[idx]?.qty??docs[idx]?.full?.qty),matched);
      if(!closed.has(receiptId)){
        if(!sales.length)
          add('sale:empty:'+key,'فاکتور فروش پیدا نشد','review',
            [['وضعیت','فاکتور فروش واقعی برای این رسید تخصیص داده نشده']],receiptId,'alternative');
        else for(let j=0;j<sales.length;j++){
          const sale=sales[j],isChosen=!!winner&&chosenSet.has(sale);
          add('sale:'+key+':'+j,'فاکتور فروش\n'+fiscalInvoiceDisplay(sale.invoice_no,sale.invoice_date)+'\n'+invoiceDateLabel(sale.invoice_date)+
            '\nتعداد '+fmt(sale.qty),'sale',
            [['شماره فاکتور',sale.invoice_no],['تاریخ فروش',sale.invoice_date],
             ['خریدار',sale.customer],['کد گیرنده',sale.receiver_code],
             ['تعداد تخصیص',sale.qty],['فی ریالی',sale.unit_price_rial],
             ['ردیف سپیدار',sale.sale_line_id],
             ['جایگاه در پوشش تعداد',isChosen?'در جمع فاکتورهای منتخب':'فاکتور جایگزین؛ فعلاً تخصیص داده نشده'],
             ['وضعیت',isChosen?'منتخب پیشنهادی؛ کنترل برابری کل در پایان':'جایگزین/تکراری/خارج از سقف']],
            receiptId,'alternative');
          markEqualParent('sale:'+key+':'+j,receiptId,qty(sale.qty),
            receiptCount,isChosen);
        }
      }
    }
    // Every other candidate remains visible as a dashed cross-link. These are
    // evidence edges, NOT additional allocations or extra counted sales.
    for(const option of candidates){
      if(option.i===idx||docs[option.i].inbound_line_id==='unresolved')continue;
      const sourceId='inbound:'+option.i;
      if(!closed.has(sourceId)&&ids.has(receiptId)){
        edge(sourceId,receiptId,'alternative-link');
        alternativePaths++;
      }
    }
  }
  // All IMED docs stay in the four-level view even without a usable receipt.
  for(let i=0;i<docs.length;i++){
    const node='inbound:'+i,doc=docs[i],
      distribution=qty(doc.qty??doc.full?.qty),
      assigned=usedByDoc.get(i)||0,delta=distribution===null?null:distribution-assigned;
    details[node].fields.push(['جمع تعداد رسیدهای سپیدار این سند',usedReceiptByDoc.get(i)||0],
      ['تعداد رسیدهای سپیدار منتخب',receiptGroups.get(i)?.length||0],
      ['مجموع فروش/تخصیص زیرشاخه',assigned],
      ['اختلاف تعداد سند توزیع با فروش',delta===null?'نامشخص':delta],
      ['کنترل ظرفیت سند',distribution!==null&&distribution>0&&distribution<=remaining&&assigned<=distribution?
        'مجاز':'بیش از سقف یا نامشخص'],
      ['راهنما','بهترین مسیر: توزیع آیمد = رسید سپیدار = مجموع فروش زیرشاخه؛ توزیع می‌تواند کمتر از مانده باشد']);
    const datum=elements.find(x=>x.group==='nodes'&&x.data.id===node);
    if(datum)datum.data.label+='\nفروش '+fmt(assigned);
    // Green means matching positive IMED distribution, Sepidar receipt and allocated sale totals; IMED may be below remaining.
    const matchedReceipts=receiptGroups.get(i)||[];
    const fullReceipts=matchedReceipts.reduce((sum,x)=>sum+(Number(x.receiptQty)||0),0);
    const balanced=selectedIds.has(doc.inbound_line_id)&&distribution!==null&&
      distribution>0&&distribution<=remaining&&assigned===distribution&&
      fullReceipts===distribution&&matchedReceipts.every(x=>x.receiptQty>0&&x.receiptQty<=remaining);
    if(balanced){
      const perfect=matchedReceipts.length>0&&
        StockQuantitySpecification.fullyCovered(remaining,distribution,fullReceipts,assigned);
      const choice=perfect?MatchingState.PERFECT:MatchingState.BALANCED;
      if(perfect){
        perfectRoutes+=matchedReceipts.reduce((n,x)=>n+x.saleCount,0);
        details[node].fields.push(['برابری چهار مقدار','✓ مانده انبار مجازی = توزیع آیمد = رسید سپیدار = مجموع فروش']);
        if(datum)datum.data.label+='\n★ چهار تعداد برابر';
      }
      if(datum)datum.classes=choice;
      const connecting=elements.find(x=>x.group==='edges'&&x.data.source==='stock'&&x.data.target===node);
      if(connecting)connecting.classes=choice;
      for(const {key,saleCount} of receiptGroups.get(i)||[]){
        const receiptId='receipt:'+key;
        for(const e of elements){
          if(e.group==='nodes'&&e.data.id===receiptId ||
             e.group==='edges'&&e.data.target===receiptId&&e.data.source===node)
            e.classes=choice;
        }
        const matchedInfo=(receiptGroups.get(i)||[]).find(x=>x.key===key);
        for(const k of matchedInfo?.saleIndices||[]){
          const saleId='sale:'+key+':'+k;
          for(const e of elements){
            if(e.group==='nodes'&&e.data.id===saleId ||
               e.group==='edges'&&e.data.target===saleId&&e.data.source===receiptId)
              e.classes=choice;
          }
        }
        bestRoutes+=saleCount;
      }
    }
    if(!structural.has(i)&&!closed.has(node)){
      const placeholder='receipt:missing:'+i;
      add(placeholder,'رسید سپیدار مرتبط پیدا نشد','review',
        [['وضعیت','این سند آیمد در مسیر منتخب فروش رسید مرتبط ندارد']],node,'alternative');
      add('sale:missing:'+i,'فاکتور فروش مرتبط پیدا نشد','review',
        [['وضعیت','سند واقعی فروش تخصیص داده نشده']],placeholder,'alternative');
    }
  }
  // Keep sales without a receipt ID visible, never invent a receipt.
  if(unlinked.length&&!closed.has('stock')){
    const parent='inbound:unmatched-sales';
    add(parent,'سند آیمد مرتبط با فروش‌های بدون رسید مشخص نیست','review',
      [['تعداد ردیف‌ها',unlinked.length]],'stock','alternative');
    const receipt='receipt:unresolved';
    add(receipt,'رسید سپیدار نامشخص','review',
      [['وضعیت','فاکتور فروش وجود دارد ولی شناسه رسید ندارد']],parent,'alternative');
    unlinked.forEach((sale,j)=>add('sale:unresolved:'+j,
      'فاکتور '+fiscalInvoiceDisplay(sale.invoice_no,sale.invoice_date)+'\n'+invoiceDateLabel(sale.invoice_date)+'\nتعداد '+fmt(sale.qty),'sale',
      [['شماره فاکتور',sale.invoice_no],['تاریخ فروش',sale.invoice_date],['تعداد تخصیص',sale.qty],
       ['نام خریدار',sale.customer],['کد گیرنده',sale.receiver_code]],receipt,'alternative'));
  }
  const stockNode=elements.find(e=>e.group==='nodes'&&e.data.id==='stock');
  if(stockNode&&perfectRoutes)stockNode.classes='perfect';
  else if(stockNode&&bestRoutes)stockNode.classes='best';
  details.stock.fields.push(['جمع تعداد فروش‌های منتخب',selectedSalesTotal],
    ['مانده بعد از جمع فاکتورهای منتخب',Math.max(0,remaining-selectedSalesTotal)],
    ['تعداد ردیف فروش در مسیرهای منتخب',bestRoutes],
    ['تعداد ردیف فروش در تطبیق کامل چهار مقدار',perfectRoutes],
    ['تعداد ارتباط‌های جایگزین قابل مشاهده',alternativePaths]);
  return {elements,details,summary:{bestRoutes,perfectRoutes,alternatives:alternativePaths,
    selectedDocuments:selected.length,candidateDocuments:links.size,distributionTotal}};
}
function buildOverviewGraph(stocks) {
  const els=[], details={}, amount=stocks.reduce((n,s)=>n+Number(s.remaining||0),0);
  const total=stocks.length;
  const put=(id,label,kind,fields,parent)=>{
    details[id]={label,kind,fields};els.push({group:'nodes',data:{id,label,kind}});
    if(parent)els.push({group:'edges',data:{id:'edge:'+id,source:parent,target:id},classes:'candidate'});
  };
  put('overview:root','نمای کلی انبارهای مجازی\n'+total+' کد با مانده مثبت','group',
      [['تعداد کد انبار',total],['جمع باقیمانده',amount],['مبنای انتخاب','فقط باقیمانده بیشتر از صفر'],
       ['راهنما','روی هر کد انبار بزنید تا درخت چهارسطحی همان کد باز شود']]);
  const buckets=new Map();
  for(const stock of stocks){
    const supplier=String(stock.issuer||stock.supplier||'تأمین‌کننده نامشخص').trim();
    if(!buckets.has(supplier))buckets.set(supplier,[]);
    buckets.get(supplier).push(stock);
  }
  let g=0;
  for(const [supplier,children] of [...buckets].sort((a,b)=>a[0].localeCompare(b[0],'fa'))){
    const key='overview:supplier:'+(g++);
    const subtotal=children.reduce((n,s)=>n+Number(s.remaining||0),0);
    put(key,supplier+'\n'+children.length+' کد','group',
      [['تأمین‌کننده',supplier],['تعداد کدها',children.length],['جمع مانده',subtotal]],'overview:root');
    for(const s of children){
      const id='overview:stock:'+String(s._id);
      put(id,String(s.inventory_code)+'\n'+String(s.item_name||'')+'\nمانده '+Number(s.remaining||0),
        Number(s.allocated||0)>0?(Number(s.projected_remaining||0)===0?'stockzero':'stock'):'review',
        [['کد انبار مجازی',s.inventory_code],['نام کالا',s.item_name],['IRC',s.irc],
         ['تأمین‌کننده',supplier],['باقیمانده',s.remaining],['تخصیص پیشنهادی',s.allocated||0],
         ['راهنما','برای باز کردن چهار سطح این کد، روی گره کلیک کنید']],key);
    }
  }
  return {elements:els,details};
}

// Document and recipient evidence are loaded from the authenticated report.
// No private invoices or customer names are embedded in the client script.
const E=id=>document.getElementById(id);
let cy=null,report=null,roots=[],allRoots=[],selected='',overview=true,closed=new Set(),selectedNode='',graphData=null,resizeObserver=null,liveReport=null,storedReport=null,storedRoots=[],liveAttempted=false,livePending=false,globalSelectedOnly=true;
const fa=v=>v===null||v===undefined||v===''?'نامشخص':typeof v==='number'?v.toLocaleString('fa-IR'):String(v);
const el=(tag,t)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;return e};
function layout(){
  if(!cy)return;
  cy.resize();
  const nodes=graphData.elements.filter(e=>e.group==='nodes');
  const children=new Map(nodes.map(n=>[n.data.id,[]])),positions=new Map();
  for(const edge of graphData.elements.filter(e=>e.group==='edges'&&e.classes!=='alternative-link')){
    if(children.has(edge.data.source))children.get(edge.data.source).push(edge.data.target);
  }
  let leaf=0;
  function visit(id,depth){
    if(positions.has(id))return positions.get(id).y;
    const kids=children.get(id)||[];
    const ys=kids.map(child=>visit(child,depth+1));
    const y=ys.length?(Math.min(...ys)+Math.max(...ys))/2:110+(leaf++)*140;
    // Root stays on the far right; every arrow travels right -> left toward its child.
    // Exactly four business levels: stock(0), IMED(1), receipt(2), sale(3).
    positions.set(id,{x:1100-300*Math.min(depth,3),y});
    return y;
  }
  visit('stock',0);
  cy.layout({name:'preset',fit:false,positions:n=>positions.get(n.id())||{x:1100,y:110},animate:false}).run();
  const count=nodes.length;
  if(count<=18)cy.fit(undefined,35);
  else {cy.zoom(.75);cy.center(cy.getElementById('stock'));}
}
function addProblemChildren(part){
  const nodes=part.elements.filter(e=>e.group==='nodes');
  for(const node of nodes){
    if(!(node.data.issueCount>0))continue;
    const parent=node.data.id,detail=part.details[parent],groups=new Map();
    if(!detail)continue;
    for(const [field,reason] of detail.fields){
      const m=String(field).match(/^علت\s+\d+\s+ـ\s+(.+)$/);
      if(!m)continue;
      if(!groups.has(m[1]))groups.set(m[1],[]);
      groups.get(m[1]).push(String(reason||'نیازمند بررسی'));
    }
    let index=0;
    for(const [category,reasons] of groups){
      const child='issue:'+parent+':'+index++;
      part.elements.push({group:'nodes',data:{id:child,kind:'issue',issueCount:reasons.length,label:'⚠ '+category}});
      part.elements.push({group:'edges',data:{id:'edge:'+child,source:parent,target:child},classes:'problem'});
      part.details[child]={label:'⚠ '+category,kind:'issue',fields:[['نوع مشکل',category],...reasons.map((r,i)=>['علت '+(i+1),r])]};
    }
  }
}
// One global, four-layer directed acyclic graph (DAG), not a forest of
// stock-prefixed duplicates. Stable source identifiers are the only keys.
// Matching is a read-only proposal; a green path never means IMED approval.

// Fallback strategy: if one sale line cannot close an IMED/Sepidar quantity,
// use the exact or best lower-bound SUM of distinct REAL Sepidar invoice rows.
// Links must originate in the inventory's actual IMED/receipt candidate graph;
// no missing sale, receipt quantity, receiver or date is manufactured.
function compositeSalesFallback(report,stock,sourceNodes,sourceLinks){
  const sid=String(stock._id),stockQty=Number(stock.remaining),result=[];
  const qty=n=>Number.isSafeInteger(Number(n))&&Number(n)>0?Number(n):null;
  if(!qty(stockQty))return result;
  const docs=new Map((report.inbound_documents||[]).map(d=>[String(d._id),d]));
  const imed=(report.inbound_by_stock?.[sid]||[])
    .map(x=>({link:x,doc:docs.get(String(x.inbound_line_id))}))
    .filter(x=>x.doc?.approved===true&&qty(x.doc.qty)&&
      qty(x.doc.qty)<=stockQty&&String(x.doc.irc||'')===String(stock.irc||''));
  const byReceipt=new Map();
  for(const row of report.allocation||[]){
    if(String(row.stock_id)!==sid||!qty(row.qty)||!row.sale_line_id)continue;
    const rid=String(row.receipt_id||'');
    const original=report.receipt_original_qty?.[rid];
    if(!rid||original?.source!=='STORE'||!qty(original.original_qty))continue;
    if(qty(row.product_code)&&qty(stock.product_code)&&
       String(row.product_code)!==String(stock.product_code))continue;
    const saleNode='sale:'+String(row.sale_line_id);
    if(!sourceNodes.has(saleNode))continue;
    const receiver=ReceiverReferenceSpecification.evaluate(report,row.receiver_code);
    if(receiver.state!=='verified')continue;
    if(!byReceipt.has(rid))byReceipt.set(rid,[]);
    byReceipt.get(rid).push(row);
  }
  for(const {doc} of imed){
    for(const [rid,sales]of byReceipt){
      const documentNode='imed:'+String(doc._id),receiptNode='receipt:'+rid;
      const isConnected=sourceNodes.has(documentNode)&&sourceNodes.has(receiptNode)&&
        sourceLinks.has('stock:'+sid+'\u0001'+documentNode)&&
        sourceLinks.has(documentNode+'\u0001'+receiptNode);
      if(!isConnected)continue;
      const receiptQty=qty(report.receipt_original_qty?.[rid]?.original_qty);
      const target=Math.min(stockQty,qty(doc.qty),receiptQty);
      const date=doc.distribution_date||doc.issue_date||null;
      const validSales=sales.filter(row=>{
        const lag=saleDistributionLag(row.invoice_date,date);
        return lag!==null&&SaleDateSpecification.admissible(lag)&&
          sourceLinks.has(receiptNode+'\u0001'+'sale:'+String(row.sale_line_id));
      });
      if(!validSales.length)continue;
      const pick=chooseSaleInvoices(validSales,target,date);
      if(!(pick.total>0))continue;
      // Preserve ALL chosen invoice rows of the subset (never split quantities).
      // A receipt may later be shared across stocks, but the global capacity and
      // used-sale ledger settle that conflict once per source identifier.
      const sourceDate=date;
      for(const row of pick.chosen){
        const lag=saleDistributionLag(row.invoice_date,sourceDate);
        const receiver=ReceiverReferenceSpecification.evaluate(report,row.receiver_code);
        result.push({
          stock_id:sid,root:'stock:'+sid,imed:documentNode,receipt:receiptNode,
          sale:'sale:'+String(row.sale_line_id),qty:Number(row.qty),
          dateLag:lag,dateReview:SaleDateSpecification.state(lag),
          receiverState:receiver.state,receiverLabel:receiver.label,
          receiverName:receiver.name||null,
          perfect:false,originalClass:'alternative',docs:imed.length,
          fallbackSum:true,invoicesInSubset:pick.chosen.length,
          receiptTarget:target,receiptCovered:pick.total,
          exactReceiptSubset:pick.complete,
          source_verified:true
        });
      }
    }
  }
  return result;
}


let matchingAttempt=0;const matchingBest=new Map();
const matchingGraphCache=new WeakMap();
function matchingClaimKey(c){return JSON.stringify([c.root,c.imed,c.receipt,c.sale,c.qty]);}
function improveGraphClaims(claims,capacity,invoiceOf,attempt,previous=[]){
 const unique=new Map();for(const c of claims){if(!Number.isSafeInteger(c.qty)||c.qty<=0||![c.root,c.imed,c.receipt,c.sale].every(id=>Number.isFinite(capacity.get(id))&&capacity.get(id)>=c.qty))continue;const k=matchingClaimKey(c);if(!unique.has(k))unique.set(k,c);}
 const list=[...unique.values()],keys=new Map(list.map(c=>[matchingClaimKey(c),c]));
 const resources=c=>[c.root,c.imed,c.receipt,c.sale];
 const stats=paths=>({invoices:new Set(paths.map(c=>invoiceOf(c.sale)).filter(Boolean)).size,qty:paths.reduce((n,c)=>n+c.qty,0),rows:paths.length,perfect:paths.filter(c=>c.perfect).length});
 const pack=(order,seed=[],preferCover=false)=>{
  const used=new Map(),sales=new Set(),covered=new Set(),out=[];
  const add=c=>{if(!c||sales.has(c.sale)||!resources(c).every(id=>(used.get(id)||0)+c.qty<=capacity.get(id)))return;for(const id of resources(c))used.set(id,(used.get(id)||0)+c.qty);sales.add(c.sale);covered.add(c.root);out.push(c);};
  seed.forEach(add);if(preferCover){order.filter(c=>c.perfect).forEach(add);for(const c of order)if(!covered.has(c.root))add(c);}
  order.forEach(add);return out;
 };
 const retained=previous.length?pack([],previous.map(k=>keys.get(k)).filter(Boolean)):[];
 let best=retained.length?retained:pack(list,[],true),score=stats(best);
 const accept=p=>{const s=stats(p);if(s.invoices>=score.invoices&&s.qty>=score.qty&&(s.invoices>score.invoices||s.qty>score.qty||s.rows>score.rows||(s.rows===score.rows&&s.perfect>score.perfect))){best=p;score=s;}};
 if(retained.length)accept(pack(list,[],true));
 const baseline={...score};if(attempt<=0)return {paths:best,score,baseline,trials:0};
 const options=new Map();for(const c of list)options.set(c.sale,(options.get(c.sale)||0)+1);
 let seed=(Math.imul(attempt,2654435761)>>>0)||1;const rand=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)/4294967296;};
 const randomOrder=()=>{const a=list.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
 const invFreq=new Map();for(const c of list){const k=invoiceOf(c.sale);if(k)invFreq.set(k,(invFreq.get(k)||0)+1);}
 const orders=[list.slice().sort((a,b)=>a.qty-b.qty),list.slice().sort((a,b)=>b.qty-a.qty),list.slice().sort((a,b)=>(options.get(a.sale)||0)-(options.get(b.sale)||0)||a.qty-b.qty),list.slice().sort((a,b)=>(invFreq.get(invoiceOf(a.sale))||0)-(invFreq.get(invoiceOf(b.sale))||0)||a.qty-b.qty)];
 for(const order of orders)accept(pack(order));
 // Bounded multi-start search: keep only Pareto improvements over incumbent.
 for(let i=0;i<12;i++){const order=randomOrder();accept(pack(order));const retained=best.filter(()=>rand()>.20);accept(pack(order,retained));}
 return {paths:best,score,baseline,trials:28};
}
function matchingGraphFor(data){let full=matchingGraphCache.get(data);if(!full){full=buildAllStockGraph(data,(data.stock||[]).filter(s=>Number(s.remaining)>0));matchingGraphCache.set(data,full);}return full;}
function applyMatchingPlanToStock(part,stock,full){
 const sid=String(stock._id),claims=(full.exportClaims||[]).filter(c=>String(c.stock_id)===sid),selected=new Set(),selectedEdges=new Set(),globalToLocal=new Map();
 const globalId=n=>{const id=n.data.id,fields=part.details[id]?.fields||[],v=k=>fields.find(x=>x[0]===k)?.[1];if(id==='stock')return 'stock:'+sid;if(id.startsWith('inbound:')&&v('شناسه ردیف'))return 'imed:'+String(v('شناسه ردیف'));if(id.startsWith('receipt:'))return id;if(id.startsWith('sale:')&&v('ردیف سپیدار'))return 'sale:'+String(v('ردیف سپیدار'));return null;};
 for(const n of part.elements.filter(e=>e.group==='nodes')){const g=globalId(n);if(g&&!globalToLocal.has(g))globalToLocal.set(g,n.data.id);}
 for(const c of claims){const chain=[c.root,c.imed,c.receipt,c.sale];for(const g of chain){if(!globalToLocal.has(g))continue;selected.add(globalToLocal.get(g));}
  for(let i=1;i<chain.length;i++){const a=globalToLocal.get(chain[i-1]),b=globalToLocal.get(chain[i]);if(a&&b)selectedEdges.add(JSON.stringify([a,b]));}}
 const edges=new Set(part.elements.filter(e=>e.group==='edges').map(e=>JSON.stringify([e.data.source,e.data.target])));
 for(const key of selectedEdges)if(!edges.has(key)){const [source,target]=JSON.parse(key);part.elements.push({group:'edges',data:{id:'selected-path:'+key,source,target},classes:'best'});}
 for(const e of part.elements){if(e.group==='edges'){if(selectedEdges.has(JSON.stringify([e.data.source,e.data.target])))e.classes='best';else if(['best','perfect','equal-parent'].includes(e.classes))e.classes='alternative';}
 else if(e.group==='nodes'){if(selected.has(e.data.id))e.classes='best';else if(['best','perfect','equal-parent'].includes(e.classes))e.classes='alternative';}}
 const root=part.details.stock;if(root)root.fields.push(['فاکتورهای منتخب در تطبیق سراسری',new Set(claims.map(c=>graphInvoiceIdentity(full.details[c.sale]?.fields)).filter(Boolean)).size],['کاهش پیشنهادی غیرتکراری',claims.reduce((n,c)=>n+c.qty,0)]);
 return part;
}

function buildAllStockGraph(data,stocks){
  const out={elements:[],details:{},roots:[],stockCount:0,problems:0,categories:{},
    saleNodes:0,sharedNodes:0,duplicateReferences:0,conflicts:0,selectedSales:0,
    proposedReduction:0,uniqueNodes:0,alternativeEdges:0};
  const nodes=new Map(),links=new Map(),claims=[],localEqualLinks=[];
  const parentStocks=new Map(),index=getSalesIndex(data);
  const approved=new Map((data.inbound_documents||[]).map(d=>[String(d._id),d]));
  const remaining=new Map();
  const sourcePrice=new Map();
  const kindLevel={stock:0,stockzero:0,inbound:1,receipt:2,sale:3,review:3,issue:3};
  const clsRank={perfect:5,best:4,'equal-parent':3,candidate:1,alternative:0,'alternative-link':0,problem:0};
  const hasValue=v=>v!==undefined&&v!==null&&String(v).trim()!=='';
  const field=(fields,key)=>Array.isArray(fields)?fields.find(x=>x[0]===key)?.[1]:undefined;
  const qty=v=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
  const ordered=stocks.filter(x=>Number(x.remaining)>0).slice().sort((a,b)=>
    String(a.inventory_code||'').localeCompare(String(b.inventory_code||''),'fa',{numeric:true}));
  const identities=(stock,part)=>{
    const sid=String(stock._id),table=new Map();
    for(const item of part.elements){
      if(item.group!=='nodes')continue;
      const local=item.data.id,meta=part.details[local]||{},fields=meta.fields||[];
      let globalId,kind=item.data.kind,level;
      if(local==='stock'){
        globalId='stock:'+sid;kind='stock';level=0;
      }else if(local.startsWith('inbound:')){
        const source=field(fields,'شناسه ردیف');
        if(hasValue(source)&&String(source)!=='unresolved'){
          globalId='imed:'+String(source);kind='inbound';level=1;
        }else{globalId='review:'+sid+':'+local;kind='review';level=1;}
      }else if(local.startsWith('receipt:')){
        const source=local.slice('receipt:'.length);
        if(source&&!source.startsWith('missing:')&&source!=='unresolved'){
          globalId='receipt:'+source;kind='receipt';level=2;
        }else{globalId='review:'+sid+':'+local;kind='review';level=2;}
      }else if(local.startsWith('sale:')){
        const source=field(fields,'ردیف سپیدار');
        if(hasValue(source)){
          globalId='sale:'+String(source);kind='sale';level=3;
        }else{globalId='review:'+sid+':'+local;level=3;}
      }else{
        globalId='review:'+sid+':'+local;level=3;
      }
      table.set(local,{globalId,kind,level,local,fields,item});
    }
    return table;
  };
  const addNode=(global,original,stock)=>{
    let node=nodes.get(global.globalId);
    if(node){
      out.duplicateReferences++;
      const existing=out.details[global.globalId];
      if(existing&&!existing.stock_ids.includes(String(stock._id)))
        existing.stock_ids.push(String(stock._id));
      node.data.issueCount=Math.max(Number(node.data.issueCount||0),
        Number(original.data.issueCount||0));
      return;
    }
    const id=global.globalId,meta={...(original.data||{})};
    const source=id.slice(id.indexOf(':')+1);
    let cap=null,reference='',doc,kind=global.kind;
    if(kind==='stock'){
      cap=qty(stock.remaining);reference=stock.inventory_code;
    }else if(kind==='inbound'){
      doc=approved.get(source);
      cap=qty(doc?.qty??field(global.fields,'تعداد توزیع'));
      reference=doc?.document_no||field(global.fields,'شماره سند')||source;
    }else if(kind==='receipt'){
      const src=data.receipt_original_qty?.[source];
      cap=src?.source==='STORE'?qty(src.original_qty):null;
      reference=src?.document_no||field(global.fields,'شماره رسید')||source;
    }else if(kind==='sale'){
      cap=qty(field(global.fields,'تعداد تخصیص'));
      reference=field(global.fields,'شماره فاکتور')||source;
      sourcePrice.set(id,field(global.fields,'فی ریالی'));
    }
    nodes.set(id,{group:'nodes',data:{...meta,id,kind,level:global.level,
      issueCount:Number(meta.issueCount||0),originalQty:cap,consumedQty:0,residualQty:cap,
      label:meta.label||id},classes:kind==='stock'?'':'alternative'});
    remaining.set(id,cap);
    out.details[id]={label:meta.label||id,kind,fields:[...(global.fields||[])],
      stock_ids:[String(stock._id)],source_id:source,original_qty:cap};
    if(kind==='stock')out.roots.push(id);
  };
  const addLink=(a,b,kind='alternative')=>{
    if(!nodes.has(a)||!nodes.has(b)||a===b)return;
    const key=a+'\u0001'+b,prior=links.get(key);
    if(prior){out.duplicateReferences++;return;}
    links.set(key,{group:'edges',data:{id:'edge:'+links.size,source:a,target:b},
      classes:kind});
  };
  for(const stock of ordered){
    const sid=String(stock._id),part=buildMihanGraph(data,stock,new Set());
    const audit=auditStockGraph(data,stock,part);
    addProblemChildren(part);
    const ids=identities(stock,part);
    parentStocks.set(sid,{stock,part,ids,summary:part.summary});
    for(const original of part.elements){
      if(original.group!=='nodes')continue;
      const id=ids.get(original.data.id);
      if(id)addNode(id,original,stock);
    }
    for(const edge of part.elements){
      if(edge.group!=='edges')continue;
      const from=ids.get(edge.data.source),to=ids.get(edge.data.target);
      if(!from||!to)continue;
      addLink(from.globalId,to.globalId);
      if(edge.classes==='equal-parent')
        localEqualLinks.push({stock_id:sid,from:from.globalId,to:to.globalId});
    }
    // The original graph marks a sale green only once its entire local
    // IMED + receipt + sales batch is quantity-balanced. Work only with
    // those traceable, real sale source lines; others remain visible grey.
    const parents=new Map();
    for(const edge of part.elements){
      if(edge.group==='edges'&&edge.classes!=='alternative-link')
        parents.set(edge.data.target,edge.data.source);
    }
    for(const item of part.elements){
      if(item.group!=='nodes'||item.data.kind!=='sale'||
         !['best','perfect','equal-parent'].includes(item.classes))continue;
      const local=item.data.id,rLocal=parents.get(local),dLocal=parents.get(rLocal);
      const sale=ids.get(local),receipt=ids.get(rLocal),imed=ids.get(dLocal);
      if(!sale||!receipt||!imed||sale.kind!=='sale'||
         receipt.kind!=='receipt'||imed.kind!=='inbound')continue;
      const n=qty(field(sale.fields,'تعداد تخصیص'));
      if(n===null)continue;
      const receiver=ReceiverReferenceSpecification.evaluate(data,field(sale.fields,'کد گیرنده'));
      const sourceDocument=approved.get(imed.globalId.slice('imed:'.length));
      const lag=saleDistributionLag(field(sale.fields,'تاریخ فروش'),
        sourceDocument?.distribution_date||sourceDocument?.issue_date);
      if(!SaleDateSpecification.admissible(lag)){
        out.dateRejected=(out.dateRejected||0)+1;
        const detail=out.details[sale.globalId];
        if(detail)detail.fields.push(['اختلاف تاریخ','فروش بیش از دو روز قبل از توزیع؛ غیرقابل انتخاب']);
        continue;
      }
      claims.push({stock_id:sid,sale:sale.globalId,receipt:receipt.globalId,
        imed:imed.globalId,root:'stock:'+sid,qty:n,
        perfect:item.classes==='perfect'&&part.summary?.perfectRoutes>0,
        originalClass:item.classes,goodSource:hasValue(field(sale.fields,'ردیف سپیدار')),
        docs:part.summary?.selectedDocuments||0,dateLag:lag,
        dateReview:SaleDateSpecification.state(lag),
        receiverState:receiver.state,receiverLabel:receiver.label,
        receiverName:receiver.name||null});
    }
    out.stockCount++;out.problems+=audit.count;
    for(const [category,n] of Object.entries(audit.categories))
      out.categories[category]=(out.categories[category]||0)+n;
  }
  // Composite fallback is performed after local one-to-one matching has
  // produced its exact candidates. Do not duplicate the same full path.
  const primary=new Set(claims.map(c=>[c.stock_id,c.imed,c.receipt,c.sale].join('|')));
  let compositeCandidates=0;
  for(const stock of ordered){
    for(const c of compositeSalesFallback(data,stock,nodes,links)){
      const key=[c.stock_id,c.imed,c.receipt,c.sale].join('|');
      if(primary.has(key))continue;
      primary.add(key);
      claims.push(c);compositeCandidates++;
    }
  }
  out.compositeCandidates=compositeCandidates;
  // Resolve cross-stock collisions before assigning any green edge.
  // A provisional greedy allocation is NOT represented as a globally
  // certified CP-SAT optimum; the separate solver may later supersede it.
  const consumed=new Map(),takenSales=new Set(),chosenClaims=[];
  const used=id=>consumed.get(id)||0;
  const canUse=(id,n)=>{
    const cap=remaining.get(id);
    return cap!==null&&Number.isFinite(cap)&&used(id)+n<=cap;
  };
  claims.sort((a,b)=>Number(b.perfect)-Number(a.perfect)||
    Number(b.exactReceiptSubset)-Number(a.exactReceiptSubset)||
    Number(b.docs===1)-Number(a.docs===1)||
    Number(b.receiverState==='verified')-Number(a.receiverState==='verified')||
    SaleDateSpecification.grade(a.dateLag)-SaleDateSpecification.grade(b.dateLag)||
    Number((a.invoicesInSubset||1)>1)-Number((b.invoicesInSubset||1)>1)||
    b.qty-a.qty||a.stock_id.localeCompare(b.stock_id)||
    a.sale.localeCompare(b.sale));
  // Lexicographic capacity-aware selection:
  // (1) preserve four-way-equal complete paths, (2) give each remaining
  // inventory at least one real verified sale when possible, (3) use spare
  // source capacity to maximize total reduction. Every sale is indivisible.
  // Unknown receiver or unverified date is review evidence, not inventory
  // reduction; it must not reserve capacity away from another real sale.
  const eligibleClaims=claims.filter(c=>c.receiverState==='verified'&&
    c.dateLag!==null&&SaleDateSpecification.admissible(c.dateLag));
  const coveredStocks=new Set();
  const invOf=id=>graphInvoiceIdentity(out.details[id]?.fields);
  const scope=String(data.run_id||data.summary?.run_id||'')+'|'+String(data.summary?.snapshot||'');
  const signature=JSON.stringify([scope,[...remaining.entries()].sort((a,b)=>a[0].localeCompare(b[0])),eligibleClaims.map(c=>[matchingClaimKey(c),invOf(c.sale),!!c.perfect]).sort((a,b)=>a[0].localeCompare(b[0]))]);
  const prior=matchingBest.get(signature)||[];
  const result=improveGraphClaims(eligibleClaims,remaining,invOf,matchingAttempt,prior);
  matchingBest.delete(signature);matchingBest.set(signature,result.paths.map(matchingClaimKey));while(matchingBest.size>4)matchingBest.delete(matchingBest.keys().next().value);
  for(const c of result.paths){takenSales.add(c.sale);for(const id of [c.root,c.imed,c.receipt,c.sale])consumed.set(id,used(id)+c.qty);chosenClaims.push(c);coveredStocks.add(c.root);}
  out.matchingSearch={attempt:matchingAttempt,trials:result.trials,score:result.score,baseline:result.baseline};
  out.eligibleRealSaleCandidates=eligibleClaims.length;
  out.unverifiedCandidates=claims.length-eligibleClaims.length;
  out.coveredStockCount=coveredStocks.size;
  const perStock=new Map(),perDoc=new Map(),perReceipt=new Map();
  for(const c of chosenClaims){
    if(!perStock.has(c.root))perStock.set(c.root,[]);
    perStock.get(c.root).push(c);
    const group=(map,key)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(c);};
    group(perDoc,c.imed);group(perReceipt,c.receipt);
  }
  // A completed four-level path requires exact totals of each DISTINCT
  // source document/receipt, not multiply-counting their shared originals.
  const stateForStock=new Map();
  for(const [root,paths] of perStock){
    const stockAmount=remaining.get(root),saleTotal=used(root);
    const imedIds=new Set(paths.map(x=>x.imed)),
          receiptIds=new Set(paths.map(x=>x.receipt));
    const imedTotal=[...imedIds].reduce((n,id)=>n+(remaining.get(id)||0),0),
          receiptTotal=[...receiptIds].reduce((n,id)=>n+(remaining.get(id)||0),0);
    const full=stockAmount===saleTotal&&saleTotal===imedTotal&&saleTotal===receiptTotal;
    const balanced=saleTotal>0&&saleTotal===imedTotal&&saleTotal===receiptTotal;
    stateForStock.set(root,{full,balanced,saleTotal,imedTotal,receiptTotal});
  }
  const precedence={alternative:0,'equal-parent':1,best:2,perfect:3};
  const green=(from,to,clazz)=>{
    const e=links.get(from+'\u0001'+to);
    if(e&&(precedence[clazz]||0)>(precedence[e.classes]||0))
      e.classes=clazz;
    const node=nodes.get(to);
    if(node&&node.data.kind!=='stock'){
      if((precedence[clazz]||0)>(precedence[node.classes]||0))
        node.classes=clazz;
    }
  };
  for(const c of chosenClaims){
    const info=stateForStock.get(c.root);
    const cls=info?.full?'perfect':info?.balanced?'best':'equal-parent';
    green(c.root,c.imed,cls);green(c.imed,c.receipt,cls);
    // Only a receiver code confirmed ACTIVE and eligible in the official
    // reference can make this selected sales node green. Missing or unchecked
    // codes do not inherit the green status from a balanced quantity path.
    if(c.receiverState==='verified'&&c.dateLag!==null)green(c.receipt,c.sale,cls);
    else {
      const issue=c.receiverState==='missing'||c.receiverState==='invalid';
      const cls=issue?'receiver-invalid':'receiver-review';
      const edge=links.get(c.receipt+'\u0001'+c.sale);
      if(edge)edge.classes=cls;
      const node=nodes.get(c.sale);
      if(node){
        node.classes=cls;
        if(issue)node.data.issueCount=Math.max(1,Number(node.data.issueCount||0));
      }
    }
    const detail=out.details[c.sale];
    if(detail){
      detail.fields.push(['کنترل کد گیرنده',c.receiverLabel],
        ['گیرنده مرجع',c.receiverName||'نامشخص'],
        ['اختلاف تاریخ فروش از توزیع (روز)',c.dateLag===null?'نامشخص':c.dateLag],
        ['وضعیت تاریخ فروش',c.dateReview]);
    }
  }
  // Selected IMED nodes whose quantity matches their blue parent remain
  // locally green even when no full sale batch has been confirmed, provided
  // the source capacity has not been consumed by a competing stock.
  for(const c of localEqualLinks){
    if(!c.from.startsWith('stock:')||!c.to.startsWith('imed:'))continue;
    const inUse=(perDoc.get(c.to)||[]).some(x=>x.stock_id!==c.stock_id);
    if(inUse||!canUse(c.to,0))continue;
    const parent=nodes.get(c.from),child=nodes.get(c.to);
    if(parent&&child&&parent.data.originalQty===child.data.originalQty)
      green(c.from,c.to,'equal-parent');
  }
  for(const [id,node] of nodes){
    const meta=out.details[id];
    const original=remaining.get(id),spent=used(id);
    node.data.consumedQty=spent;
    node.data.residualQty=original===null?null:Math.max(0,original-spent);
    meta.fields.push(['شناسه یکتای سند/ردیف',meta.source_id],
      ['تعداد اصلی/مانده مرجع',original===null?'نامشخص':original],
      ['مصرف پیشنهادی غیرتکراری',spent],
      ['مانده قابل تخصیص',node.data.residualQty===null?'نامشخص':node.data.residualQty],
      ['تعداد انبارهای مرتبط',meta.stock_ids.length]);
    const fa=n=>n===null?'نامشخص':Number(n).toLocaleString('fa-IR');
    const reference=meta.fields.find(x=>['کد انبار','شماره سند','شماره رسید','شماره فاکتور'].includes(x[0]))?.[1]||meta.source_id;
    if(node.data.kind==='stock'){
      node.data.label='انبار مجازی '+String(reference)+'\nمانده '+fa(original)+
        '\nمصرف پیشنهادی '+fa(spent)+'\nمانده بعد '+fa(node.data.residualQty);
    }else if(node.data.kind==='inbound'){
      node.data.label='سند آیمد '+String(reference)+'\nتوزیع '+fa(original)+
        '\nتخصیص '+fa(spent)+'\nمانده '+fa(node.data.residualQty);
    }else if(node.data.kind==='receipt'){
      node.data.label='رسید سپیدار '+String(reference)+'\n'+invoiceDateLabel(field(meta.fields,'تاریخ رسید سپیدار'))+'\nمقدار اصلی '+fa(original)+
        '\nتخصیص '+fa(spent)+'\nمانده '+fa(node.data.residualQty);
    }else if(node.data.kind==='sale'){
      node.data.label='فروش '+String(reference)+'\n'+invoiceDateLabel(field(meta.fields,'تاریخ فروش'))+'\nتعداد '+fa(original)+
        '\nتخصیص '+fa(spent)+'\nمانده '+fa(node.data.residualQty);
    }
    if(node.data.kind==='sale'){
      const rc=ReceiverReferenceSpecification.evaluate(data,field(meta.fields,'کد گیرنده'));
      node.data.receiverState=rc.state;
      meta.fields.push(['وضعیت کد گیرنده',rc.label]);
      if(rc.state!=='verified'){
        node.classes=rc.state==='missing'||rc.state==='invalid'?'receiver-invalid':'receiver-review';
        meta.fields.push(['وضعیت تخصیص','فقط نامزد بررسی؛ از موجودی کسر نشده']);
      }
      node.data.label='فروش '+String(reference)+'\n'+invoiceDateLabel(field(meta.fields,'تاریخ فروش'))+'\nتعداد '+fa(original)+'\n'+(rc.state!=='verified'?'کد گیرنده مشکل دارد':'تخصیص '+fa(spent));
    }
    meta.label=node.data.label;
  }
  // Keep all alternative source links, but never count their quantities.
  out.elements=[...nodes.values(),...links.values()];
  out.uniqueNodes=nodes.size;
  out.saleNodes=[...nodes.values()].filter(x=>x.data.kind==='sale').length;
  out.sharedNodes=[...out.details && Object.values(out.details)].filter(x=>x.stock_ids.length>1).length;
  out.alternativeEdges=[...links.values()].filter(x=>x.classes==='alternative').length;
  out.selectedSales=chosenClaims.length;out.exportClaims=chosenClaims.map(x=>({...x}));
  out.receiverVerified=chosenClaims.filter(x=>x.receiverState==='verified').length;
  out.receiverMissing=chosenClaims.filter(x=>x.receiverState==='missing').length;
  out.receiverUnverified=chosenClaims.filter(x=>x.receiverState==='unverified').length;
  out.receiverInvalid=chosenClaims.filter(x=>x.receiverState==='invalid').length;
  out.proposedReduction=chosenClaims.reduce((n,x)=>n+x.qty,0);
  out.graphType='global-dag';out.levels=4;
  return out;
}
function layoutAllStocks(){
  if(!cy||!graphData?.roots?.length)return;
  const children=new Map(),kinds=new Map(),positions=new Map();
  for(const e of graphData.elements)if(e.group==='nodes'){children.set(e.data.id,[]);kinds.set(e.data.id,e.data.kind)}
  for(const e of graphData.elements)if(e.group==='edges'&&e.classes!=='alternative-link')children.get(e.data.source)?.push(e.data.target);
  const x={stock:1360,stockzero:1360,review:1360,inbound:1030,receipt:700,sale:370};
  let leaves=0;
  function place(id,parentX=1360){
    const ys=(children.get(id)||[]).map(child=>place(child,x[kinds.get(id)]??parentX));
    const y=ys.length?(ys[0]+ys[ys.length-1])/2:105+(leaves++)*108;
    const kind=kinds.get(id),nx=kind==='issue'?parentX-150:(x[kind]??1360);
    positions.set(id,{x:nx,y});return y;
  }
  for(const root of graphData.roots){place(root);leaves+=1}
  cy.layout({name:'preset',animate:false,fit:false,positions:node=>positions.get(node.id())||{x:1360,y:100}}).run();
  cy.fit(undefined,36);
}

// Keep only four-level, source-backed chains that end in a selected sale
// with a reference-verified receiver and a checked sale/IMED date. All other
// candidate links, orphaned documents and unresolved roots are hidden in
// the global overview, never fabricated or silently treated as confirmed.
function solvedHorizontalSubgraph(fullGraph){
  const successful=new Set(['perfect','best','equal-parent']);
  const nodeById=new Map(fullGraph.elements.filter(e=>e.group==='nodes').map(e=>[e.data.id,e]));
  const allEdges=fullGraph.elements.filter(e=>e.group==='edges');
  const incoming=new Map(),outgoing=new Map();
  for(const edge of allEdges){
    const from=edge.data.source,to=edge.data.target;
    if(!incoming.has(to))incoming.set(to,[]);
    if(!outgoing.has(from))outgoing.set(from,[]);
    incoming.get(to).push(edge);outgoing.get(from).push(edge);
  }
  const keepNodes=new Set(),keepEdges=new Set(),solvedStocks=new Set();
  const validSales=new Set();
  // Existing real, source-verified sale paths are retained with their unique
  // document/receipt/line IDs; alternative links do not count as consumption.
  for(const sale of nodeById.values()){
    if(sale.data.kind!=='sale'||!successful.has(sale.classes)||
       !(Number(sale.data.consumedQty)>0)||Number(sale.data.issueCount)>0)continue;
    let found=false;
    for(const edge3 of incoming.get(sale.data.id)||[]){
      if(!successful.has(edge3.classes))continue;
      const receipt=nodeById.get(edge3.data.source);
      if(receipt?.data.kind!=='receipt')continue;
      for(const edge2 of incoming.get(receipt.data.id)||[]){
        if(!successful.has(edge2.classes))continue;
        const imed=nodeById.get(edge2.data.source);
        if(imed?.data.kind!=='inbound')continue;
        for(const edge1 of incoming.get(imed.data.id)||[]){
          if(!successful.has(edge1.classes))continue;
          const stock=nodeById.get(edge1.data.source);
          if(stock?.data.kind!=='stock'||!(Number(stock.data.consumedQty)>0))continue;
          found=true;solvedStocks.add(stock.data.id);
          for(const node of [stock,imed,receipt,sale])keepNodes.add(node.data.id);
          for(const edge of [edge1,edge2,edge3])keepEdges.add(edge.data.id);
        }
      }
    }
    if(found)validSales.add(sale.data.id);
  }

  const reviewSales=new Set(),candidateStocks=new Set(),reviewEdgeClasses=new Map();
  for(const sale of nodeById.values()){
    if(sale.data.kind!=='sale'||validSales.has(sale.data.id))continue;
    const visited=new Set(),stack=[sale.data.id];
    reviewSales.add(sale.data.id);keepNodes.add(sale.data.id);
    while(stack.length){const id=stack.pop();if(visited.has(id))continue;visited.add(id);
      const node=nodeById.get(id);if(!node)continue;keepNodes.add(id);
      if(node.data.kind==='stock'){candidateStocks.add(id);continue;}
      for(const edge of incoming.get(id)||[]){const parent=nodeById.get(edge.data.source);if(!parent||Number(parent.data.level)>=Number(node.data.level))continue;
        if(!keepEdges.has(edge.data.id))reviewEdgeClasses.set(edge.data.id,sale.data.receiverState==='missing'||sale.data.receiverState==='invalid'?'receiver-invalid':'receiver-review');
        keepEdges.add(edge.data.id);stack.push(parent.data.id);}
    }
  }
  // Every positive virtual-inventory stock MUST have one visible outcome:
  // a complete real sale chain if one exists, otherwise ONE compact
  // evidence-backed review answer with its uncovered quantity. Never
  // fabricate a Sepidar sale, assign a receiver, or call a review node green.
  const statusNodes=[],statusEdges=[],outcomes=[];
  for(const stock of nodeById.values()){
    if(stock.data.kind!=='stock'||!(Number(stock.data.originalQty)>0))continue;
    const sid=stock.data.id,original=Number(stock.data.originalQty);
    keepNodes.add(sid);
    const covered=solvedStocks.has(sid);
    if(covered){
      outcomes.push({stock_id:sid,state:'matched',uncovered:Math.max(0,
        original-Number(stock.data.consumedQty||0))});
      continue;
    }
    if(candidateStocks.has(sid)){outcomes.push({stock_id:sid,state:'needs-review',uncovered:original,reason:'فروش واقعی نامزد؛ بدون تخصیص معتبر'});continue;}
    const options=(outgoing.get(sid)||[]).map(edge=>({
      edge,imed:nodeById.get(edge.data.target)
    })).filter(x=>x.imed?.data.kind==='inbound'&&Number(x.imed.data.originalQty)>0);
    options.sort((a,b)=>{
      const aq=Number(a.imed.data.originalQty),bq=Number(b.imed.data.originalQty);
      return Number(bq===original)-Number(aq===original)||
        Number(bq<=original)-Number(aq<=original)||
        Math.abs(original-aq)-Math.abs(original-bq)||
        a.imed.data.id.localeCompare(b.imed.data.id);
    });
    const candidate=options[0];
    const sourceSales=[...nodeById.values()].filter(e=>e.data.kind==='sale'&&
      (fullGraph.details[e.data.id]?.stock_ids||[]).includes(sid));
    const reason=sourceSales.length?
      'فروش نامزد وجود دارد؛ تطبیق گیرنده، تاریخ یا تعداد هنوز کامل نیست':
      'فروش مستندِ قابل انتخاب برای این انبار پیدا نشده';
    const target='review:'+sid.slice('stock:'.length)+':outcome';
    const details={
      kind:'review',source_id:target,stock_ids:[sid.slice('stock:'.length)],
      fields:[
        ['نتیجه تطبیق','نیازمند بررسی؛ مسیر فروش معتبر انتخاب نشد'],
        ['مانده فعلی انبار',original],
        ['کسری پوشش معتبر',original],
        ['تعداد فاکتورهای نامزد',sourceSales.length],
        ['شناسه سند آیمد نامزد',candidate?.imed.data.id||'نامشخص'],
        ['تعداد سند آیمد نامزد',candidate?.imed.data.originalQty??'نامشخص'],
        ['علت',reason],
        ['نوع نتیجه','پیشنهاد بررسی؛ نه فاکتور واقعی و نه تأیید آیمد']
      ]
    };
    const label='نیازمند بررسی\n'+reason+
      '\nمانده بدون پوشش: '+original.toLocaleString('fa-IR');
    const status={group:'nodes',data:{
      id:target,label,kind:'review',level:candidate?2:1,
      originalQty:original,consumedQty:0,residualQty:original,issueCount:0,
    },classes:'needs-review'};
    statusNodes.push(status);
    fullGraph.details[target]={...details,label};
    keepNodes.add(target);
    if(candidate){
      keepNodes.add(candidate.imed.data.id);
      // The unselected candidate is NOT a successful quantity match.
      // Show its own amber review link, even when another inventory uses
      // the same real IMED document in a green selected path.
      statusEdges.push({group:'edges',data:{
        id:'edge:review-candidate:'+sid,source:sid,target:candidate.imed.data.id
      },classes:'needs-review'});
    }
    const parent=candidate?.imed.data.id||sid;
    statusEdges.push({group:'edges',data:{
      id:'edge:status:'+sid,source:parent,target
    },classes:'needs-review'});
    outcomes.push({stock_id:sid,state:'needs-review',uncovered:original,
      candidate_imed:candidate?.imed.data.id||null,
      reason,proposed_sale_count:sourceSales.length});
  }
  const nodes=[...fullGraph.elements.filter(e=>e.group==='nodes'&&keepNodes.has(e.data.id)),...statusNodes];
  const edges=[...allEdges.filter(e=>keepEdges.has(e.data.id)).map(e=>reviewEdgeClasses.has(e.data.id)?{...e,classes:reviewEdgeClasses.get(e.data.id)}:e),...statusEdges];
  const stockCount=nodes.filter(e=>e.data.kind==='stock').length;
  const sumSales=nodes.filter(e=>e.data.kind==='sale').reduce(
    (n,e)=>n+Number(e.data.consumedQty||0),0);
  return {nodes,edges,stockCount,solvedStocks:solvedStocks.size,
    stockWithoutPath:stockCount-solvedStocks.size,saleCount:validSales.size,reviewSaleCount:reviewSales.size,receiverIssueCount:nodes.filter(e=>e.data.kind==='sale'&&e.data.receiverState!=='verified').length,
    proposedReduction:sumSales,hiddenNodes:Math.max(0,fullGraph.uniqueNodes-
      (nodes.length-statusNodes.length)),
    outcomeCount:outcomes.length,outcomes,
    reviewedStocks:outcomes.filter(x=>x.state==='needs-review').length};
}
// Build independent horizontal components so shared documents keep one node
// and connections do not zigzag across unrelated stocks. Four fixed RTL
// columns: stock -> IMED -> Sepidar original receipt -> actual sales.
function layoutSolvedHorizontalDAG(nodes,edges,requestedColumns=2){
  const byId=new Map(nodes.map(e=>[e.data.id,e])),leader=new Map(nodes.map(e=>[e.data.id,e.data.id]));
  const find=id=>{let p=leader.get(id);if(!p)return id;
    while(p!==leader.get(p))p=leader.get(p);
    let n=id;while(n!==p){const next=leader.get(n);leader.set(n,p);n=next;}return p;};
  const join=(a,b)=>{const x=find(a),y=find(b);if(x!==y)leader.set(y,x);};
  for(const e of edges)if(byId.has(e.data.source)&&byId.has(e.data.target))
    join(e.data.source,e.data.target);
  const components=new Map();
  for(const e of nodes){const key=find(e.data.id);if(!components.has(key))components.set(key,[]);components.get(key).push(e);}
  const parents=new Map(nodes.map(e=>[e.data.id,[]]));
  for(const e of edges)parents.get(e.data.target)?.push(e.data.source);
  const sorted=[...components.values()].sort((a,b)=>{
    const stock=arr=>arr.filter(e=>e.data.kind==='stock')
      .map(e=>String(e.data.label||e.data.id)).sort((x,y)=>x.localeCompare(y,'fa',{numeric:true}))[0]||'';
    return stock(a).localeCompare(stock(b),'fa',{numeric:true});
  });
  // A connected component is the smallest safe tile: shared document nodes
  // and all their edges stay together, without duplicating any sales.
  const positions=new Map(),tileByNode=new Map(),tiles=[],spacing=118,rowGap=44;
  const columns=Math.max(1,Math.min(4,Math.trunc(Number(requestedColumns)||2),sorted.length||1));
  const axis=columns===1?[1580,1190,800,410]:[1180,880,580,280],tileWidth=columns===1?1860:1440;
  const groups=sorted.map((component,index)=>{
    const layers=[[],[],[],[]],rank=new Map();
    for(const e of component)layers[Math.max(0,Math.min(3,Number(e.data.level)||0))].push(e);
    for(let depth=0;depth<4;depth++){
      const layer=layers[depth];
      layer.sort((a,b)=>{
        if(depth===0)return a.data.id.localeCompare(b.data.id,'fa',{numeric:true});
        const average=id=>{const upstream=(parents.get(id)||[]).filter(p=>rank.has(p));return upstream.length?upstream.reduce((v,p)=>v+rank.get(p),0)/upstream.length:Number.POSITIVE_INFINITY;};
        return average(a.data.id)-average(b.data.id)||a.data.id.localeCompare(b.data.id,'fa',{numeric:true});
      });
      layer.forEach((e,i)=>rank.set(e.data.id,i));
    }
    const largest=Math.max(1,...layers.map(layer=>layer.length));
    return {layers,index,height:Math.max(156,largest*spacing+40)};
  });
  // Group trees of similar height into the same row to reduce empty space.
  // Ties retain the original inventory ordering.
  if(columns>1)groups.sort((a,b)=>b.height-a.height||a.index-b.index);
  let y=24;
  for(let i=0;i<groups.length;i+=columns){
    const row=groups.slice(i,i+columns),rowHeight=Math.max(...row.map(g=>g.height));
    for(let col=0;col<row.length;col++){
      const g=row[col],x=(columns-1-col)*tileWidth;
      const tile={x:x+12,y,width:tileWidth-24,height:g.height,row:Math.floor(i/columns),column:col,axis:axis.map(v=>v+x)};
      tiles.push(tile);
      for(let depth=0;depth<4;depth++){
        const layer=g.layers[depth],center=y+g.height/2;
        layer.forEach((e,k)=>{positions.set(e.data.id,{x:tile.axis[depth],y:center+(k-(layer.length-1)/2)*spacing});tileByNode.set(e.data.id,tile);});
      }
    }
    y+=rowHeight+(columns===1?100:rowGap);
  }
  return {positions,tiles,tileByNode,columns,graphWidth:columns*tileWidth,graphHeight:Math.max(550,y),componentCount:sorted.length};
}
let overviewTileColumns=2;


function graphInvoiceIdentity(fields){const get=k=>fields?.find(x=>x[0]===k)?.[1];return fiscalInvoice(get('شماره فاکتور'),get('تاریخ فروش')).id||null;}
// Display projection ONLY: source nodes, allocation, exportClaims and XML stay unchanged.
function graphCompactInvoices(nodes,edges,details){
 const groups=new Map(),alias=new Map(),displayDetails={...details},projected=[];
 const field=(d,k)=>d?.fields?.find(x=>x[0]===k)?.[1];
 for(const n of nodes){
  if(n.data.kind!=='sale'){projected.push(n);continue;}
  const key=graphInvoiceIdentity(details[n.data.id]?.fields);
  if(!key){projected.push(n);continue;}
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(n);
 }
 let merged=0;
 for(const [key,items] of groups){
  if(items.length===1){projected.push(items[0]);continue;}
  merged+=items.length-1;
  const id='invoice-display:'+key,rows=new Map(),dates=new Set(),customers=new Set(),stocks=new Set(),codes=new Set();
  let bad=false,pending=false,allGood=true,issueCount=0,conflict=false;
  for(const n of items){
   const d=details[n.data.id],row=String(field(d,'ردیف سپیدار')??d?.source_id??n.data.id),date=graphNorm(field(d,'تاریخ فروش')),customer=graphNorm(field(d,'خریدار')??field(d,'نام خریدار')),code=graphNorm(field(d,'کد گیرنده'));
   if(date)dates.add(date);if(customer)customers.add(customer);if(code)codes.add(code);
   if(date&&date.slice(0,4)!==key.slice(0,4))conflict=true;
   for(const s of d?.stock_ids||[])stocks.add(s);
   const item={qty:n.data.originalQty??field(d,'تعداد تخصیص'),used:n.data.consumedQty??null,price:field(d,'فی ریالی'),date,customer,code};
   if(!rows.has(row))rows.set(row,{...item,sourceNodes:[n.data.id]});else{const old=rows.get(row);old.sourceNodes.push(n.data.id);if(String(old.qty)!==String(item.qty)||String(old.used)!==String(item.used)||String(old.price)!==String(item.price))conflict=true;}
   alias.set(n.data.id,id);issueCount+=Number(n.data.issueCount)||0;
   bad ||= n.classes==='receiver-invalid'||n.data.receiverState==='missing'||n.data.receiverState==='invalid';
   pending ||= n.classes==='receiver-review'||n.classes==='needs-review'||n.data.receiverState==='unverified'||n.data.receiverState==='unknown';
   allGood &&= ['perfect','best','equal-parent'].includes(n.classes);
  }
  conflict ||= dates.size!==1||customers.size>1||codes.size>1;
  const finite=x=>x!==null&&x!==undefined&&x!==''&&Number.isFinite(Number(x));
  const values=[...rows.values()],known=!conflict&&values.every(x=>finite(x.qty)),usedKnown=!conflict&&values.every(x=>finite(x.used));
  const qty=known?values.reduce((n,r)=>n+Number(r.qty),0):null,used=usedKnown?values.reduce((n,r)=>n+Number(r.used),0):null;
  const status=bad?'مشکل کد گیرنده':conflict?'مغایرت مشخصات فاکتور':pending||!allGood?'نیازمند بررسی':'مسیر منتخب پیشنهادی';
  const date=dates.size===1?[...dates][0]:dates.size?'چند تاریخ؛ بررسی شود':'نامشخص';
  const label='فاکتور '+key+'\n'+invoiceDateLabel(date)+'\n'+fa(rows.size)+' ردیف واقعی'+(qty===null?'':' | تعداد '+fa(qty))+'\n'+(used===null?'':('تخصیص '+fa(used)+' | '))+status;
  const fields=[['شماره فاکتور',key],['تاریخ فروش',date],['خریدار',[...customers].join('، ')||'نامشخص'],['کد گیرنده',[...codes].join('، ')||'نامشخص'],['تعداد ردیف‌های یکتا',rows.size],['تعداد ردیف‌های نمایش‌داده‌شده',qty??'نامشخص'],['جمع تخصیص پیشنهادی',used??'نامشخص'],['وضعیت',status],['توجه','این کارت فقط نمای تجمیعی ردیف‌های موجود در گراف است؛ تعداد کل سند یا ثبت آیمد نیست']];
  for(const [row,v] of rows){fields.push(['ردیف سپیدار '+row,'تعداد '+fa(v.qty)+' | فی ریالی '+fa(v.price)+' | تاریخ '+(v.date||'نامشخص')+' | کد گیرنده '+(v.code||'نامشخص')]);for(const source of v.sourceNodes){const original=details[source];for(const [k,val] of original?.fields||[]){if(/^علت |^وضعیت|^کنترل |^اختلاف تاریخ/.test(k))fields.push(['ردیف '+row+' ـ '+k,val]);}}}
  displayDetails[id]={kind:'sale',label,fields,stock_ids:[...stocks],source_id:key};
  projected.push({group:'nodes',data:{...items[0].data,id,kind:'sale',label,issueCount:issueCount+(conflict?1:0),invoiceRows:rows.size,originalQty:qty,consumedQty:used},classes:bad?'receiver-invalid':conflict||pending||!allGood?'receiver-review':'best'});
 }
 // All distinct receipt connections remain; multiple source lines on the same
 // connection share an arrow, with count retained on the edge.
 const resultEdges=[],seen=new Map();
 for(const e of edges){const source=alias.get(e.data.source)||e.data.source,target=alias.get(e.data.target)||e.data.target;if(source===target)continue;
  if(source===e.data.source&&target===e.data.target){resultEdges.push(e);continue;}
  const key=JSON.stringify([source,target,e.classes||'']);const prev=seen.get(key);
  if(prev){prev.data.sourceLines++;continue;}
  const copy={...e,data:{...e.data,id:'invoice-arrow:'+resultEdges.length,source,target,sourceLines:1}};seen.set(key,copy);resultEdges.push(copy);
 }
 return {nodes:projected,edges:resultEdges,details:displayDetails,merged,invoiceCards:projected.filter(n=>n.data.kind==='sale').length};
}

function renderOverview(){
  // Global graph is independent of page-level filters. Only its explicit
  // inventory search may narrow the overview; default includes every stock.
  const search=(E('graphInventorySearch')?.value||'').trim().toLowerCase();
  const positive=allRoots.filter(x=>Number(x.remaining)>0&&(!search||
    [x.inventory_code,x.item_name,x.irc,x.issuer].join(' ').toLowerCase().includes(search)));
  if(!positive.length){E('graphStatus').textContent='کد انبار با مانده مثبت و این جستجو یافت نشد.';return}
  if(E('graphGlobalSelectedOnly'))E('graphGlobalSelectedOnly').hidden=true;
  const controls=E('graphFit')?.parentElement;
  if(controls&&!E('graphInventorySearch')){
    const inventorySearch=el('input');
    inventorySearch.id='graphInventorySearch';inventorySearch.type='search';
    inventorySearch.placeholder='جستجوی کد یا کالای انبار';
    inventorySearch.setAttribute('aria-label','جستجوی درخت افقی انبار');
    inventorySearch.style.cssText='min-width:190px;flex:1;max-width:380px';
    inventorySearch.onchange=()=>renderOverview();
    const reset=el('button','همه انبارها');reset.id='graphInventoryReset';
    reset.type='button';reset.onclick=()=>{inventorySearch.value='';renderOverview()};
    controls.append(inventorySearch,reset);
  }
  if(controls&&!E('graphTileColumns')){
    const select=el('select');select.id='graphTileColumns';select.setAttribute('aria-label','تعداد درخت در هر ردیف');select.title='تعداد درخت در هر ردیف';
    for(const n of [1,2,3,4]){const opt=el('option',n+' درخت در ردیف');opt.value=String(n);select.append(opt);}
    select.value=String(overviewTileColumns);select.onchange=()=>{overviewTileColumns=Number(select.value);renderOverview();};controls.append(select);
  }
  if(E('graphTileColumns'))E('graphTileColumns').hidden=false;
  if(E('graphInventorySearch'))E('graphInventorySearch').hidden=false;
  if(E('graphInventoryReset'))E('graphInventoryReset').hidden=false;
  if(E('graphFit'))E('graphFit').textContent='شروع نمای افقی';
  if(cy){cy.destroy();cy=null}
  const host=E('graphCanvas');if(!host)return;
  host.replaceChildren();
  host.style.cssText='height:82vh;min-height:500px;direction:rtl;touch-action:none;overflow:hidden;position:relative;background:#f7faff';
  graphData=buildAllStockGraph(report,positive);
  const solved=solvedHorizontalSubgraph(graphData);
  const heading=el('div');
  heading.style.cssText='height:42px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));align-items:center;text-align:center;direction:rtl;background:#eaf1fa;border-bottom:1px solid #cbd9e5;font:600 12px Tahoma,Arial,sans-serif;color:#21476b';
  // Four explicit horizontal column controls work on phones as well as
  // desktops. Each control pans horizontally to its source layer.
  ['انبار 🔵','سند آیمد','رسید سپیدار','فروش / نتیجه'].forEach((name,depth)=>{
    const cell=el('button',name);
    cell.type='button';
    cell.setAttribute('aria-label','نمایش ستون '+name);
    cell.style.cssText='height:38px;padding:4px;border:0;border-left:1px solid #cbd9e5;background:transparent;color:#17436d;font:600 12px Tahoma,Arial,sans-serif;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
    cell.onclick=()=>cy?.focusColumn?.(depth);
    heading.append(cell);
  });
  host.append(heading);
  const viewport=el('div');
  viewport.style.cssText='height:calc(100% - 42px);direction:ltr;position:relative;overflow:hidden;touch-action:none';
  host.append(viewport);
  const canvas=el('canvas');
  canvas.style.cssText='display:block;width:100%;height:100%;touch-action:none;cursor:grab';
  canvas.setAttribute('aria-label','گراف تمام انبارهای مجازی با مانده مثبت؛ حرکت برای جابه‌جایی و بزرگ‌نمایی برای دیدن شاخه‌ها');
  viewport.append(canvas);
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx){E('graphStatus').textContent='نمایش گراف روی این دستگاه در دسترس نیست.';return}
  const compact=graphCompactInvoices(solved.nodes,solved.edges,graphData.details);graphData={...graphData,details:compact.details};
  const nodes=compact.nodes,edges=compact.edges;
  const {positions,tiles,tileByNode,columns,graphWidth,graphHeight,componentCount}=
    layoutSolvedHorizontalDAG(nodes,edges,overviewTileColumns);
  let activeTile=tiles[0]||null;
  const view={scale:1,x:0,y:0},ptrs=new Map();
  let w=1,h=1,dpr=1,frame=0,disposed=false,moved=false;
  const colors={stock:'#bfdbfe',stockzero:'#bfdbfe',inbound:'#d7f3ee',receipt:'#fff0c9',sale:'#ece5ff',review:'#ffe7d1',issue:'#b91c1c'};
  const borders={stock:'#2563eb',stockzero:'#2563eb',inbound:'#0f766e',receipt:'#c88a1b',sale:'#7661bd',review:'#cc8527',issue:'#7f1d1d'};
  const redraw=()=>{if(disposed||frame)return;frame=requestAnimationFrame(()=>{frame=0;paint()})};
  // Width-first fit, not full-height fit. 297 rows must NOT be shrunk to
  // a microscopic vertical overview. Pan/scroll vertically instead.
  const fitReadable=()=>{
    view.scale=Math.max(.19,Math.min(.86,(w-24)/graphWidth));
    view.x=graphWidth*view.scale<=w?(w-graphWidth*view.scale)/2:w-graphWidth*view.scale-12;
    view.y=20;activeTile=tiles[0]||null;
    redraw();
  };
  const fit=()=>fitReadable();
  const resize=()=>{
    if(disposed)return;
    const rect=viewport.getBoundingClientRect();
    const prevW=w,prevH=h;
    w=Math.max(1,Math.round(rect.width));h=Math.max(1,Math.round(rect.height));
    dpr=Math.max(1,Math.min(2,window.devicePixelRatio||1));
    canvas.width=Math.max(1,Math.round(w*dpr));
    canvas.height=Math.max(1,Math.round(h*dpr));
    if(prevW===1||prevH===1)fitReadable();
    else {view.x+=(w-prevW)/2;view.y+=(h-prevH)/2;redraw();}
  };
  const zoomAt=(scale,x,y)=>{
    const next=Math.max(.00015,Math.min(5,scale));
    const worldX=(x-view.x)/view.scale,worldY=(y-view.y)/view.scale;
    view.scale=next;view.x=x-worldX*next;view.y=y-worldY*next;redraw();
  };
  const pos=id=>positions.get(id);
  const visible=(p,worldLeft,worldTop,worldRight,worldBottom)=>
    p&&p.x+200>=worldLeft&&p.x-200<=worldRight&&p.y+100>=worldTop&&p.y-100<=worldBottom;
  function paint(){
    if(disposed)return;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.fillStyle='#f7faff';ctx.fillRect(0,0,w,h);
    const sc=view.scale,left=-view.x/sc-250,top=-view.y/sc-160,right=(w-view.x)/sc+250,bottom=(h-view.y)/sc+160;
    ctx.save();
    ctx.setTransform(dpr*sc,0,0,dpr*sc,dpr*view.x,dpr*view.y);
    const showEdges=sc>.012,showLabels=sc>.18,showBorders=sc>.05;
    if(columns>1)for(const t of tiles){if(t.x+t.width<left||t.x>right||t.y+t.height<top||t.y>bottom)continue;ctx.fillStyle='#ffffff';ctx.fillRect(t.x,t.y,t.width,t.height);ctx.strokeStyle=t===activeTile?'#a2b9d1':'#dce5ef';ctx.lineWidth=Math.max(1.2,1/sc);ctx.strokeRect(t.x,t.y,t.width,t.height);}
    if(showEdges){
      ctx.lineWidth=Math.max(1.1,1/sc);
      for(const e of edges){
        const p=pos(e.data.source),q=pos(e.data.target);
        if(!p||!q)continue;
        if(Math.max(p.x,q.x)<left||Math.min(p.x,q.x)>right||Math.max(p.y,q.y)<top||Math.min(p.y,q.y)>bottom)continue;
        const warn=e.classes==='problem'||e.classes==='receiver-invalid',
          pending=e.classes==='receiver-review'||e.classes==='needs-review',
          best=e.classes==='best'||e.classes==='equal-parent',
          alternate=e.classes==='alternative'||e.classes==='alternative-link';
        ctx.strokeStyle=warn?'#ce2929':pending?'#d97706':e.classes==='perfect'?'#066e37':best?'#16803e':alternate?'#aeb6c3':'#a5b6c8';
        ctx.lineWidth=e.classes==='perfect'?Math.max(4,2.8/sc):best?Math.max(2.5,1.9/sc):Math.max(1.1,1/sc);
        ctx.setLineDash(warn?[9,7]:pending?[5,5]:alternate?[7,7]:e.classes==='candidate'?[5,6]:[]);
        ctx.beginPath();ctx.moveTo(p.x-90,p.y);const mid=(p.x+q.x)/2;
        ctx.lineTo(mid,p.y);ctx.lineTo(mid,q.y);ctx.lineTo(q.x+90,q.y);ctx.stroke();
        if(sc>.09){ctx.fillStyle=ctx.strokeStyle;ctx.beginPath();ctx.moveTo(q.x+90,q.y);ctx.lineTo(q.x+100,q.y-5);ctx.lineTo(q.x+100,q.y+5);ctx.closePath();ctx.fill();}
      }
    }
    ctx.setLineDash([]);
    for(const e of nodes){
      const d=e.data,p=pos(d.id);
      if(!visible(p,left,top,right,bottom))continue;
      const issue=d.kind==='issue',
        warn=issue||Number(d.issueCount||0)>0||e.classes==='receiver-invalid',
        pending=e.classes==='receiver-review'||e.classes==='needs-review',
        best=e.classes==='best'||e.classes==='perfect'||e.classes==='equal-parent',
        perfect=e.classes==='perfect',alternate=e.classes==='alternative';
      const rootStock=d.kind==='stock'||d.kind==='stockzero';
      const width=issue?155:d.kind==='receipt'?200:185,height=issue?54:(d.kind==='receipt'||d.kind==='sale')?94:74;
      // A virtual inventory node is ALWAYS the blue starting point.
      // Its selected green route remains green; stock issues keep red outlines.
      ctx.fillStyle=rootStock?'#bfdbfe':issue?'#b91c1c':warn?'#fee2e2':pending?'#fef3c7':perfect?'#bbf7d0':best?'#dcfce7':alternate?'#f0f2f6':(colors[d.kind]||'#e1edff');
      ctx.fillRect(p.x-width/2,p.y-height/2,width,height);
      if(showBorders){
        ctx.lineWidth=Math.max(1.6,1.3/sc);
        ctx.strokeStyle=rootStock?(warn?'#b91c1c':'#2563eb'):warn?'#b91c1c':pending?'#d97706':perfect?'#066e37':best?'#16803e':alternate?'#9da8b7':(borders[d.kind]||'#7791ac');
        ctx.strokeRect(p.x-width/2,p.y-height/2,width,height);
      }
      if(showLabels){
        const rows=String(d.label||'').split('\n').slice(0,(d.kind==='sale'||d.kind==='receipt')?5:4);
        ctx.fillStyle=issue?'white':warn&&!best?'#7f1d1d':'#18344e';
        ctx.font='13px Tahoma,Arial,sans-serif';
        ctx.textAlign='center';ctx.textBaseline='middle';
        const start=p.y-(rows.length-1)*14/2;
        for(let i=0;i<rows.length;i++)ctx.fillText(rows[i],p.x,start+i*14,width-12);
      }
    }
    ctx.restore();
  }
  const hit=(x,y)=>{
    const wx=(x-view.x)/view.scale,wy=(y-view.y)/view.scale;
    for(let i=nodes.length-1;i>=0;i--){
      const d=nodes[i].data,p=pos(d.id);
      if(p&&Math.abs(wx-p.x)<=(d.kind==='receipt'?102:94)&&Math.abs(wy-p.y)<=((d.kind==='receipt'||d.kind==='sale')?48:39))return d.id;
    }
    return null;
  };
  const local=e=>{const r=canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}};
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    if(e.ctrlKey||e.metaKey){
      const p=local(e);zoomAt(view.scale*(e.deltaY<0?1.22:.82),p.x,p.y);
    }else{
      view.y-=e.deltaY;view.x-=e.deltaX;redraw();
    }
  },{passive:false});
  canvas.addEventListener('pointerdown',e=>{
    const p=local(e);ptrs.set(e.pointerId,p);moved=false;
    try{canvas.setPointerCapture(e.pointerId)}catch{}
    canvas.style.cursor='grabbing';
  });
  canvas.addEventListener('pointermove',e=>{
    if(!ptrs.has(e.pointerId))return;
    const previous=ptrs.get(e.pointerId),current=local(e);ptrs.set(e.pointerId,current);
    if(ptrs.size===2){
      const before=[...ptrs.entries()].map(([k,v])=>k===e.pointerId?previous:v);
      const after=[...ptrs.values()];
      const distance=arr=>Math.hypot(arr[0].x-arr[1].x,arr[0].y-arr[1].y);
      const midpoint=arr=>({x:(arr[0].x+arr[1].x)/2,y:(arr[0].y+arr[1].y)/2});
      const pre=midpoint(before),post=midpoint(after),factor=distance(after)/Math.max(1,distance(before));
      view.x+=post.x-pre.x;view.y+=post.y-pre.y;
      zoomAt(view.scale*factor,post.x,post.y);
    } else {view.x+=current.x-previous.x;view.y+=current.y-previous.y;redraw()}
    moved=true;
  });
  canvas.addEventListener('pointerup',e=>{
    const p=local(e),id=!moved&&ptrs.size===1?hit(p.x,p.y):null;
    ptrs.delete(e.pointerId);canvas.style.cursor='grab';
    if(id){
      // Clicking an inventory root stays in the global horizontal view.
      if(id.startsWith('stock:')){
        selected=id.slice('stock:'.length);
        if(E('graphStock'))E('graphStock').value=selected;
      }
      activeTile=tileByNode.get(id)||activeTile;
      showDetails(id);
      // Clicking a shared IMED/receipt/sale node focuses its exact unique
      // position; all links remain visible at the same stable coordinates.
      const point=pos(id);
      if(point){
        const zoom=Math.max(view.scale,Math.min(1,(w-25)/1250));
        view.scale=zoom;
        view.x=w*.55-point.x*zoom;
        view.y=h*.43-point.y*zoom;
        redraw();
      }
    }
  });
  canvas.addEventListener('pointercancel',e=>{ptrs.delete(e.pointerId);canvas.style.cursor='grab'});
  cy={
    destroy(){disposed=true;if(frame)cancelAnimationFrame(frame);ptrs.clear();canvas.remove()},
    resize,
    fit,
    zoom(arg){if(arg===undefined)return view.scale;if(typeof arg==='number'){zoomAt(arg,w/2,h/2);return}if(arg?.level)zoomAt(arg.level,arg.renderedPosition?.x??w/2,arg.renderedPosition?.y??h/2);return view.scale},
    minZoom(){return .00015},
    maxZoom(){return 5},
    width(){return w},
    height(){return h},
    focusColumn(depth){
      const wx=(w/2-view.x)/view.scale,wy=(h/2-view.y)/view.scale;
      const tile=tiles.find(t=>wx>=t.x&&wx<=t.x+t.width&&wy>=t.y&&wy<=t.y+t.height)||activeTile||tiles[0];if(!tile)return false;
      activeTile=tile;const x=tile.axis[Math.max(0,Math.min(3,Number(depth)||0))];
      view.scale=Math.max(.4,Math.min(.86,view.scale));
      view.x=w*.50-x*view.scale;
      // Preserve current vertical position when navigating horizontally.
      redraw();return true;
    },
    focusNode(id){
      const p=pos(id);if(!p)return false;
      view.scale=Math.max(.4,Math.min(.86,view.scale));
      activeTile=tileByNode.get(id)||activeTile;
      view.x=w*.55-p.x*view.scale;
      view.y=h*.25-p.y*view.scale;
      redraw();return true;
    }
  };
  resize();
  E('graphStatus').textContent='درخت ردیفی میهن · '+fa(columns)+' گروه در هر ردیف · '+fa(solved.stockCount)+' انبار با مانده مثبت (همه آبی) · '+fa(solved.solvedStocks)+' انبار دارای مسیر فروش · '+fa(solved.reviewedStocks)+' انبار دارای نتیجه بررسی و کسری · '+fa(solved.saleCount)+' فاکتور فروش منتخب · '+fa(solved.reviewSaleCount)+' فروش نامزد بدون تخصیص · '+fa(solved.receiverIssueCount)+' دارای مشکل یا ابهام کد گیرنده · '+fa(nodes.length)+ ' نود یکتا · '+fa(compact.invoiceCards)+' کارت فاکتور (حذف '+fa(compact.merged)+' گره تکراری نمایشی) · کاهش پیشنهادی '+fa(solved.proposedReduction)+' عدد. مسیر بررسی زرد است، نه تأیید نهایی آیمد.';
  const categories=Object.entries(graphData.categories).sort((a,b)=>b[1]-a[1]);
  E('graphDetails').replaceChildren(el('h4','همه انبارها، هر انبار یک نتیجه'),el('p','نمای افقی از راست به چپ: انبار مجازی آبی ← سند واقعی آیمد ← رسید با مقدار اصلی ← فروش منتخب. همه فروش‌های واقعی پیدا‌شده، حتی فروش‌های دارای مشکل کد گیرنده، نمایش داده می‌شوند. مسیر قرمز یا زرد صرفاً نامزد بررسی است و از موجودی کسر نمی‌شود. آن گره فاکتور فروش نیست. درخت‌های مستقل کنار هم در ردیف‌ها هستند. درخت‌های دارای سند مشترک یک گروه هستند؛ با انتخاب تعداد درخت در ردیف، کشیدن و بزرگ‌نمایی جزئیات را ببینید.'));
  if(categories.length)E('graphDetails').append(el('p','دلایل هشدار: '+categories.slice(0,10).map(([key,n])=>key+' '+fa(n)).join('، ')));
  E('graphBranch').disabled=true;
}

function matchWordSimilarity(a,b){
  const normalize=x=>String(x||'').toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const left=normalize(a),right=normalize(b);
  if(!left||!right)return null;
  if(left===right)return 1;
  if(left.length>=6&&right.includes(left)||right.length>=6&&left.includes(right))return .9;
  const A=new Set(left.split(' ').filter(x=>x.length>1)),B=new Set(right.split(' ').filter(x=>x.length>1));
  return [...A].filter(x=>B.has(x)).length/Math.max(1,new Set([...A,...B]).size);
}
function auditStockGraph(data,stock,graph){
  const stockId=String(stock._id),allocations=getSalesIndex(data).byStock.get(stockId)||[];
  const inbounds=selectInboundByStock(data).chosen.get(stockId)||[];
  const counts={},byNode=new Map(),rootProblems=[];
  const note=(id,category,reason)=>{
    if(!reason||!graph.details[id])return;
    const list=byNode.get(id)||[];
    if(list.some(e=>e.category===category&&e.reason===reason))return;
    list.push({category,reason});byNode.set(id,list);
    counts[category]=(counts[category]||0)+1;
  };
  const noteRoot=(category,reason)=>{rootProblems.push({category,reason});note('stock',category,reason)};
  const remaining=Number(stock.remaining),selectedTotal=inbounds.reduce((n,d)=>n+Number(d.qty||0),0);
  const allocationTotal=allocations.reduce((n,d)=>n+Number(d.qty||0),0);
  if(!(remaining>0))noteRoot('موجودی','فقط کدهای با مانده مثبت باید نمایش داده شوند.');
  if(!inbounds.length)noteRoot('سند آیمد','سند توزیع با تعداد مثبت و برابر یا کمتر از مانده پیدا نشده است.');
  if(inbounds.some(x=>Number(x.qty)>remaining))noteRoot('سند آیمد','تعداد سند توزیع از مانده انبار بیشتر است.');
  if(allocationTotal>remaining)noteRoot('سقف موجودی','جمع تخصیص فروش از مانده انبار بیشتر است.');
  // An IMED distribution smaller than remaining stock is valid; source quantity is never inflated.
  for(let i=0;i<inbounds.length;i++){
    const link=inbounds[i],id='inbound:'+i,doc=data.inbound_documents?.find(x=>String(x._id)===String(link.inbound_line_id))||{};
    const quantity=Number(link.qty??doc.qty),details=graph.details[id]?.fields||[];
    const mismatch=details.find(x=>x[0]==='اختلاف تعداد سند توزیع با فروش');
    if(!(quantity>0&&quantity<=remaining))note(id,'تعداد سند آیمد','تعداد سند آیمد باید مثبت و برابر یا کمتر از مانده باشد.');
    if(mismatch&&Number(mismatch[1])<0)
      note(id,'سقف سند آیمد','تعداد فروش از تعداد سند توزیع بیشتر است.');
    if(doc.approved===false)note(id,'وضعیت سند','سند آیمد به عنوان تأییدشده در داده‌ها ثبت نشده است.');
  }
  if(!allocations.length)noteRoot('فروش سپیدار','ردیف فروش قابل اتصال به این کد انبار یافت نشده است.');
  const remainingAfter=graph.details.stock?.fields.find(x=>x[0]==='مانده بعد از جمع فاکتورهای منتخب')?.[1];
  if(Number.isFinite(Number(remainingAfter))&&Number(remainingAfter)>0)
    noteRoot('فروش ناکافی','جمع فاکتورهای انتخاب‌شده هنوز '+fa(remainingAfter)+' عدد از مانده انبار را پوشش نمی‌دهد. فاکتورهای بیشتر باید جستجو شوند.');
  for(const [id,detail] of Object.entries(graph.details)){
    if(id.startsWith('inbound:unmatched:'))note(id,'اتصال اسناد','رسید سپیدار به هیچ سند آیمد واجد ظرفیت وصل نشد.');
    if(id.startsWith('receipt:missing:'))note(id,'رسید سپیدار','رسید واقعی مرتبط با این سند پیدا نشد.');
    if(id.startsWith('sale:missing:')||id.startsWith('sale:empty:'))
      note(id,'فروش سپیدار','ردیف فروش قابل تخصیص برای این شاخه پیدا نشد.');
    if(id.startsWith('receipt:')&&!id.startsWith('receipt:missing:')){
      const fields=Object.fromEntries(detail.fields);
      const receipt=Number(fields['تعداد رسید']),sold=Number(fields['جمع فروش‌های متصل']);
      if(!Number.isFinite(receipt)||receipt<=0)
        note(id,'تعداد رسید','تعداد واقعی رسید سپیدار نامشخص است.');
      else if(receipt>remaining)
        note(id,'تعداد رسید','تعداد رسید سپیدار از مانده انبار بیشتر است.');
      if(Number.isFinite(receipt)&&receipt>0&&sold>receipt)
        note(id,'سقف رسید','جمع فروش بیشتر از تعداد واقعی رسید سپیدار است.');
    }
    if(id.startsWith('sale:')&&!id.startsWith('sale:missing:')&&!id.startsWith('sale:empty:')){
      const fields=Object.fromEntries(detail.fields);
      const receiver=ReceiverReferenceSpecification.evaluate(data,fields['کد گیرنده']);
      if(receiver.state!=='verified'){note(id,'کد گیرنده',receiver.label);const e=graph.elements.find(x=>x.group==='nodes'&&x.data.id===id);if(e){e.data.label+='\\nکد گیرنده مشکل دارد';detail.label=e.data.label;}}
      if(!(Number(fields['تعداد تخصیص'])>0))note(id,'تعداد فروش','تعداد فاکتور فروش مثبت نیست.');
      if(!(Number(fields['فی ریالی'])>0))note(id,'فی ریالی','فی ریالی فاکتور مثبت یا معلوم نیست.');
      if(!String(fields['شماره فاکتور']||'').trim()||!String(fields['تاریخ فروش']||'').trim())
        note(id,'اطلاعات فاکتور','شماره یا تاریخ فروش ناقص است.');
      if(!String(fields['کد گیرنده']||'').trim())
        note(id,'کد گیرنده','کد دریافت‌کننده موجود نیست؛ برای XML بدون ریسک مناسب نیست.');
    }
  }
  for(const [id,list] of byNode){
    const detail=graph.details[id];
    detail.fields.push(['تعداد موارد نیازمند بررسی',list.length]);
    for(let i=0;i<list.length;i++)detail.fields.push(['علت '+(i+1)+' ـ '+list[i].category,list[i].reason]);
    const e=graph.elements.find(x=>x.group==='nodes'&&x.data.id===id);
    if(e){e.data.issueCount=list.length;e.data.label+='\\n⚠ '+fa(list.length)+' مورد';}
  }
  return {count:[...byNode.values()].reduce((n,x)=>n+x.length,0),categories:counts,rootProblems};
}
function quickAuditStock(data,stock){
  const sid=String(stock._id),alloc=getSalesIndex(data).byStock.get(sid)||[];
  const docs=selectInboundByStock(data).chosen.get(sid)||[];
  const receipts=new Set([...(stock.candidate_receipt_ids||[]).map(String),...alloc.map(x=>String(x.receipt_id||'')).filter(Boolean)]);
  const missingReceiver=alloc.filter(x=>!String(x.receiver_code||'').trim()).length;
  const missing=[!docs.length?'سند آیمد':null,!receipts.size?'رسید سپیدار':null,!alloc.length?'فاکتور فروش':null,
    missingReceiver?'کد گیرنده '+fa(missingReceiver)+' فروش':null].filter(Boolean);
  return missing;
}

function showDetails(id){const d=graphData?.details[id];selectedNode=id||'';const p=E('graphDetails');p.replaceChildren();if(!d){p.append(el('p','برای مشاهده جزئیات روی یک گره بزنید.'));return}p.append(el('h4',sepidarPublicText(d.label.replaceAll('\n',' · '))));const dl=el('dl');for(const [k,v] of d.fields){dl.append(el('dt',k),el('dd',sepidarPublicText(fa(v))))}p.append(dl);graphDateEditor(p,d);const hasChild=id==='stock'||id.startsWith('inbound:')||id.startsWith('receipt:')||id.startsWith('overview:supplier:')||id==='overview:root';E('graphBranch').disabled=!hasChild;E('graphBranch').textContent=closed.has(id)?'باز کردن شاخه':'بستن شاخه'}
let stockCardPage=1,stockCardQuery='',stockCardFilter='all';
function stockCardSummary(data,stock,rows){
 const distinct=(values)=>new Set(values.filter(Boolean));
 const invoices=new Set(),receipts=new Set(),missing=new Set();let unknown=0;
 for(const r of rows){
  const inv=graphInvoiceIdentity([['شماره فاکتور',r.invoice_no],['تاریخ فروش',r.invoice_date]]);
  if(inv)invoices.add(inv);else unknown++;
  if(r.receipt_id)receipts.add(String(r.receipt_id));
  if(!r.receiver_code)missing.add(String(r.sale_line_id||r._id||unknown));
 }
 const docs=distinct((data.inbound_by_stock?.[String(stock._id)]||[]).map(r=>String(r.inbound_line_id||'')));
 return {stock,docs:docs.size,receipts:receipts.size,invoices:invoices.size,unknown,missing:missing.size,rows:rows.length};
}
function installStockCardsStyle(){
 if(E('mihanStockCardsCss'))return;
 const style=el('style');style.id='mihanStockCardsCss';
 style.textContent=".msc-host{display:block!important;position:relative!important;height:auto!important;min-height:320px!important;max-height:none!important;overflow:visible!important;direction:rtl!important;touch-action:auto!important;background:#f4f7fb!important;padding:14px!important;box-sizing:border-box;container-type:inline-size;color:#20364b;font:13px Tahoma,Arial,sans-serif}.msc-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:14px}.msc-top h3{margin:0 0 6px;font-size:19px;color:#163958}.msc-top p,.msc-stats{margin:0 0 10px;line-height:1.9;color:#52677d}.msc-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.msc-controls input,.msc-controls select,.msc-button{min-height:36px;border:1px solid #c8d6e5;border-radius:8px;background:white;color:#20364b;padding:7px 10px;font:inherit}.msc-controls input{width:min(300px,100%)}.msc-button{cursor:pointer}.msc-button:disabled{opacity:.45;cursor:default}.msc-button:focus-visible,.msc-card:focus-visible{outline:2px solid #2563eb;outline-offset:2px}.msc-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;align-items:stretch}.msc-card{display:flex;flex-direction:column;gap:7px;text-align:right;align-items:stretch;min-width:0;min-height:185px;border:1px solid #d5e0ec;border-top:4px solid #2563eb;border-radius:12px;padding:12px;background:white;color:#20364b;font:inherit;cursor:pointer;box-shadow:0 2px 6px #1639580d;white-space:normal;overflow-wrap:anywhere}.msc-card:hover{border-color:#2563eb;background:#f8fbff}.msc-id{font-size:14px;color:#174e91}.msc-name{line-height:1.7;min-height:40px}.msc-code{direction:ltr;text-align:right;font-size:10px;color:#52677d}.msc-balance{display:flex;align-items:baseline;justify-content:space-between;gap:5px;border-radius:8px;background:#eaf2ff;padding:8px}.msc-balance strong{font-size:17px;color:#164785}.msc-counts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;text-align:center}.msc-counts div{display:flex;flex-direction:column;gap:3px;border-radius:6px;background:#f2f5f8;padding:5px 2px}.msc-counts small{font-size:10px}.msc-counts b{font-size:15px}.msc-state{border-radius:6px;padding:5px;font-size:11px;font-weight:bold}.msc-warn{background:#fff0d6;color:#80520c}.msc-info{background:#e8f2ff;color:#174e91}.msc-card>span:last-child{margin-top:auto;color:#174e91;font-weight:bold}.msc-pagination{display:flex;gap:10px;align-items:center;justify-content:center;margin-top:12px}.msc-tree{display:flex;flex-direction:column;gap:10px}.msc-node{border:1px solid #d6e1ed;border-right:4px solid #d97706;border-radius:10px;background:white;min-width:0;overflow-wrap:anywhere}.msc-root{border-right-color:#2563eb}.msc-good{border-right-color:#15803d}.msc-bad{border-right-color:#dc2626}.msc-node summary{cursor:pointer;padding:12px;line-height:1.7;background:#f8fafc}.msc-root>summary{background:#eaf2ff}.msc-good>summary{background:#ecfdf3}.msc-bad>summary{background:#fff1f1}.msc-node-title{display:inline-flex;vertical-align:middle;flex-wrap:wrap;align-items:center;gap:8px}.msc-node-title strong{color:#284b71}.msc-node-title small{color:#52677d}.msc-node-body{padding:10px}.msc-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr));gap:6px;margin:10px 0}.msc-fields>div{background:#f4f7fa;padding:7px;border-radius:6px;min-width:0}.msc-fields dt{font-size:11px;color:#53697c}.msc-fields dd{margin:3px 0 0;white-space:normal;color:#20364b}.msc-branch{display:flex;flex-direction:column;gap:10px;border-right:2px solid #b9c9dc;padding-right:12px;margin:12px 4px 0 0}.msc-links{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0}.msc-node[open]>summary{border-bottom:1px solid #dce5ef}@container(max-width:1100px){.msc-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}@container(max-width:850px){.msc-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}@container(max-width:620px){.msc-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.msc-host{padding:8px!important}.msc-branch{padding-right:7px;margin-right:0}}@container(max-width:350px){.msc-grid{grid-template-columns:1fr}}";
 document.head.append(style);
}
function stockViewButton(label,action){
 const b=el('button',label);b.type='button';b.className='msc-button';b.onclick=action;return b;
}
function openStockCard(id){
 selected=String(id);if(E('graphStock'))E('graphStock').value=selected;overview=false;closed.clear();selectedNode='stock';
 if(E('graphOverview'))E('graphOverview').textContent='نمای کلی همه انبارها';
 render();E('graphCanvas')?.scrollIntoView?.({block:'start',behavior:'auto'});
}
function renderStockCards(){
 const host=E('graphCanvas');if(!host||!report)return;
 if(cy){cy.destroy();cy=null;}installStockCardsStyle();
 host.className=host.className.replace(/\bmsc-host\b/g,'').trim()+' msc-host';host.style.cssText='';host.replaceChildren();
 for(const id of ['graphInventorySearch','graphInventoryReset','graphTileColumns','graphGlobalSelectedOnly','graphFit','graphZoomIn','graphZoomOut','graphBranch','graphExpand'])if(E(id))E(id).hidden=true;
 const top=el('div');top.className='msc-top';
 const heading=el('div');heading.append(el('h3','انبارهای مجازی'),el('p','هر کارت یک انبار مستقل است؛ برای مشاهده زنجیره کامل اسناد، کارت را باز کنید.'));
 const search=el('input');search.type='search';search.placeholder='کد انبار، IRC، کالا، تأمین‌کننده یا فاکتور';search.setAttribute('aria-label','جستجوی انبارها');search.value=stockCardQuery;
 const filter=el('select');filter.setAttribute('aria-label','فیلتر وضعیت انبار');for(const [v,t] of [['all','همه انبارها'],['sales','دارای ردیف فروش'],['none','بدون ردیف فروش'],['missing','کد گیرنده ناقص']]){const opt=el('option',t);opt.value=v;filter.append(opt);}filter.value=stockCardFilter;
 const controls=el('div');controls.className='msc-controls';controls.append(search,filter,stockViewButton('پاک کردن فیلتر',()=>{search.value='';filter.value='all';stockCardQuery='';stockCardFilter='all';stockCardPage=1;draw();}));top.append(heading,controls);host.append(top);
 const stats=el('p');stats.className='msc-stats';stats.setAttribute('role','status');
 const grid=el('div');grid.className='msc-grid';const pages=el('div');pages.className='msc-pagination';host.append(stats,grid,pages);
 const index=getSalesIndex(report).byStock;
 const summaries=allRoots.filter(s=>Number(s.remaining)>0).map(s=>stockCardSummary(report,s,index.get(String(s._id))||[]));
 function draw(){
  const q=graphNorm(stockCardQuery).toLowerCase();
  const matches=summaries.filter(x=>{
   if(stockCardFilter==='sales'&&!x.rows||stockCardFilter==='none'&&x.rows||stockCardFilter==='missing'&&!x.missing)return false;
   const s=x.stock,base=[s.inventory_code,s.irc,s.item_name,s.issuer].map(graphNorm).join(' ').toLowerCase();
   return !q||base.includes(q)||(index.get(String(s._id))||[]).some(a=>[a.invoice_no,a.purchase_no,a.customer].map(graphNorm).join(' ').toLowerCase().includes(q));
  });
  const pageSize=50,total=Math.max(1,Math.ceil(matches.length/pageSize));stockCardPage=Math.min(total,Math.max(1,stockCardPage));grid.replaceChildren();pages.replaceChildren();
  stats.textContent=fa(matches.length)+' انبار از '+fa(summaries.length)+' انبار دارای مانده مثبت | صفحه '+fa(stockCardPage)+' از '+fa(total);
  for(const x of matches.slice((stockCardPage-1)*pageSize,stockCardPage*pageSize)){
   const s=x.stock,card=el('button');card.type='button';card.className='msc-card';card.onclick=()=>openStockCard(s._id);
   const id=el('strong','انبار '+fa(s.inventory_code));id.className='msc-id';
   const name=el('span',s.item_name||'نام کالا نامشخص');name.className='msc-name';
   const irc=el('small','IRC: '+fa(s.irc));irc.className='msc-code';
   const balance=el('div');balance.className='msc-balance';balance.append(el('small','مانده مجازی'),el('strong',fa(Number(s.remaining))));
   const counts=el('div');counts.className='msc-counts';
   for(const [v,t] of [[x.docs,'سند آیمد'],[x.receipts,'رسید سپیدار'],[x.invoices,'فاکتور']]){const m=el('div');m.append(el('b',fa(v)),el('small',t));counts.append(m);}
   const status=el('span',x.missing?'کد گیرنده ناقص':x.rows?'مسیر فروش نامزد':'فروش مرتبط یافت نشد');status.className='msc-state '+(x.missing||!x.rows?'msc-warn':'msc-info');
   card.append(id,name,irc,balance,counts,status);
   if(x.unknown)card.append(el('small',fa(x.unknown)+' ردیف با شماره فاکتور نامشخص'));
   card.append(el('span','مشاهده درخت کامل ←'));grid.append(card);
  }
  if(!matches.length)grid.append(el('p','انباری با این فیلتر یافت نشد.'));
  const prev=stockViewButton('قبلی',()=>{stockCardPage--;draw();host.scrollIntoView({block:'start'});});prev.disabled=stockCardPage<=1;
  const next=stockViewButton('بعدی',()=>{stockCardPage++;draw();host.scrollIntoView({block:'start'});});next.disabled=stockCardPage>=total;
  pages.append(prev,el('span',fa(stockCardPage)+' / '+fa(total)),next);
 }
 search.oninput=()=>{stockCardQuery=search.value;stockCardPage=1;draw();};filter.onchange=()=>{stockCardFilter=filter.value;stockCardPage=1;draw();};draw();
 E('graphStatus').textContent='نمای مستقل انبارها؛ تعداد اسناد و فروش‌ها صرفاً نامزد تطبیق است، نه ثبت یا کسر قطعی.';
 E('graphDetails').replaceChildren(el('h4','راهنمای نمایش'),el('p','هر انبار جداست. کارت‌ها از داده موجود ساخته می‌شوند؛ با باز کردن هر انبار، تاریخ‌ها، تعدادها، ارتباط‌ها و هشدارهای همان انبار را ببینید.'));
}
function stockTreeStructure(elements){
 const nodes=elements.filter(e=>e.group==='nodes'&&e.data.kind!=='issue'),byId=new Map(nodes.map(n=>[n.data.id,n])),incoming=new Map(),children=new Map();
 const priority=e=>({perfect:5,best:4,'equal-parent':3,candidate:2,alternative:1,'alternative-link':0}[e.classes]??0);
 for(const e of elements){if(e.group!=='edges'||!byId.has(e.data.source)||!byId.has(e.data.target)||e.data.source===e.data.target)continue;if(!incoming.has(e.data.target))incoming.set(e.data.target,[]);incoming.get(e.data.target).push(e);}
 const primary=new Map();for(const n of nodes){const es=incoming.get(n.data.id)||[];es.sort((a,b)=>priority(b)-priority(a));if(es.length){primary.set(n.data.id,es[0]);const from=es[0].data.source;if(!children.has(from))children.set(from,[]);children.get(from).push(n.data.id);}}
 const cross=new Map();for(const es of incoming.values())for(const e of es){if(primary.get(e.data.target)===e)continue;if(!cross.has(e.data.source))cross.set(e.data.source,[]);cross.get(e.data.source).push(e);}return {nodes,byId,incoming,children,primary,cross};
}
function renderReadableStock(){
 const s=allRoots.find(r=>String(r._id)===selected),host=E('graphCanvas');if(!host)return;if(!s){overview=true;renderStockCards();return;}
 if(cy){cy.destroy();cy=null;}installStockCardsStyle();host.className=host.className.replace(/\bmsc-host\b/g,'').trim()+' msc-host';host.style.cssText='';host.replaceChildren();
 for(const id of ['graphInventorySearch','graphInventoryReset','graphTileColumns','graphGlobalSelectedOnly','graphFit','graphZoomIn','graphZoomOut','graphBranch','graphExpand'])if(E(id))E(id).hidden=true;
 const part=buildMihanGraph(report,s,new Set()),audited=auditStockGraph(report,s,part);graphData=part;
 const tree=stockTreeStructure(part.elements),rendered=new Set(),views=new Map(),actions=[];
 const top=el('div');top.className='msc-top';
 const title=el('div');title.append(el('h3','انبار '+fa(s.inventory_code)+' — '+(s.item_name||'نامشخص')),el('p','مانده فعلی: '+fa(Number(s.remaining))+' | تاریخ ورود: '+fa(s.entry_date)+' | IRC: '+fa(s.irc)));
 const buttons=el('div');buttons.className='msc-controls';buttons.append(stockViewButton('بازگشت به همه انبارها',()=>{overview=true;selectedNode='overview:root';if(E('graphOverview'))E('graphOverview').textContent='نمای تک‌کد انبار';render();}),stockViewButton('باز کردن همه شاخه‌ها',()=>{actions.forEach(d=>d.open=true);}),stockViewButton('جمع کردن شاخه‌ها',()=>{actions.forEach(d=>d.open=false);}));top.append(title,buttons);host.append(top);
 const legend=el('p','سبز: تطبیق محلی پیشنهادی | زرد: نیازمند بررسی | قرمز: مغایرت | هیچ رنگی به معنی تأیید آیمد نیست.');legend.className='msc-stats';host.append(legend);
 const content=el('div');content.className='msc-tree';host.append(content);
 function focus(id){const node=views.get(id);if(node){for(let p=node.parentElement;p&&p!==host;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;node.open=true;node.scrollIntoView({block:'nearest'});}showDetails(id);}
 const caption=id=>{const d=part.details[id],n=tree.byId.get(id);return (d?.label||n?.data.label||id).split('\n').slice(0,2).join(' · ');};
 const val=(d,key)=>d?.fields?.find(x=>x[0]===key)?.[1];
 function renderNode(id,parent){
  if(rendered.has(id)||!tree.byId.has(id))return;rendered.add(id);
  const n=tree.byId.get(id),d=part.details[id]||{fields:[]},edge=tree.primary.get(id),kind=n.data.kind;
  const good=['perfect','best','equal-parent'].includes(edge?.classes||n.classes),bad=Number(n.data.issueCount)>0||n.classes==='receiver-invalid';
  const node=el('details');node.className='msc-node '+(kind==='stock'?'msc-root':bad?'msc-bad':good?'msc-good':'msc-pending');node.open=kind==='stock'||id.startsWith('inbound:')||id.startsWith('receipt:');views.set(id,node);actions.push(node);
  const summary=el('summary');const header=el('div');header.className='msc-node-title';
  const tag=kind==='stock'?'انبار مجازی':id.startsWith('inbound:')?'سند آیمد':id.startsWith('receipt:')?'رسید سپیدار':kind==='sale'?'فاکتور فروش':'نیازمند بررسی';
  header.append(el('strong',tag),el('span',kind==='stock'?fa(s.inventory_code):fa(val(d,'شماره فاکتور')??val(d,'شماره رسید')??val(d,'شماره سند')??d.label?.split('\n')[0])));
  const line=el('small');const date=val(d,'تاریخ فروش')??val(d,'تاریخ رسید سپیدار')??val(d,'تاریخ توزیع')??val(d,'تاریخ صدور')??val(d,'تاریخ ورود');
  const qty=val(d,'تعداد تخصیص')??val(d,'تعداد رسید')??val(d,'تعداد توزیع')??val(d,'مانده فعلی');
  line.textContent='تاریخ: '+fa(date)+' | تعداد: '+fa(qty)+(bad?' | '+fa(Number(n.data.issueCount)||1)+' هشدار':'');header.append(line);summary.append(header);node.append(summary);
  const body=el('div');body.className='msc-node-body';summary.addEventListener('click',()=>showDetails(id));
  const metadata=el('details');metadata.className='msc-meta';metadata.append(el('summary','مشخصات کامل سند'));
  const fields=el('dl');fields.className='msc-fields';for(const [k,v] of d.fields||[]){const pair=el('div');pair.append(el('dt',k),el('dd',fa(v)));fields.append(pair);}metadata.append(fields);body.append(metadata);
  const other=(tree.incoming.get(id)||[]).filter(e=>e!==edge);
  if(other.length){const links=el('div');links.className='msc-links';links.append(el('strong','ارتباط‌های دیگر همین سند (بدون تکرار گره)'));for(const e of other)links.append(stockViewButton('← '+caption(e.data.source),()=>focus(e.data.source)));body.append(links);}
  const extra=tree.cross.get(id)||[];if(extra.length){const links=el('div');links.className='msc-links';links.append(el('strong','سندهای مشترک این مسیر'));for(const e of extra)links.append(stockViewButton('← '+caption(e.data.target),()=>focus(e.data.target)));body.append(links);}
  const kids=tree.children.get(id)||[];if(kids.length){const branch=el('div');branch.className='msc-branch';for(const child of kids)renderNode(child,branch);body.append(branch);}
  node.append(body);parent.append(node);
 }
 renderNode('stock',content);for(const n of tree.nodes)if(!rendered.has(n.data.id))renderNode(n.data.id,content);
 E('graphStatus').textContent='درخت مستقل انبار '+fa(s.inventory_code)+' | '+fa(tree.nodes.length)+' گره | '+fa(audited.count)+' هشدار | مسیرها صرفاً پیشنهادی هستند.';
 showDetails('stock');
}
let stockDiagramPage=1,stockDiagramSearch='',stockDiagramZoom=1;
function stockDiagramLevel(n){const id=n.data.id;if(id==='stock')return 0;if(id.startsWith('inbound:'))return 1;if(id.startsWith('receipt:'))return 2;return 3;}
function stockDiagramLayout(nodes,edges){
 const byId=new Map(nodes.map(n=>[n.data.id,n])),parents=new Map(),owned=new Map(),positions=new Map();
 const score=e=>({perfect:5,best:4,'equal-parent':3,candidate:2,alternative:1,'alternative-link':0}[e.classes]??0);
 for(const e of edges){const a=byId.get(e.data.source),b=byId.get(e.data.target);if(!a||!b||stockDiagramLevel(a)>=stockDiagramLevel(b))continue;const prior=parents.get(b.data.id);if(!prior||score(e)>score(prior))parents.set(b.data.id,e);}
 for(const [id,e] of parents){const p=e.data.source;if(!owned.has(p))owned.set(p,[]);owned.get(p).push(id);}
 let cursor=0;function place(id){if(positions.has(id))return positions.get(id).x;const n=byId.get(id),kids=owned.get(id)||[];let x;if(kids.length){const xs=kids.map(place);x=(Math.min(...xs)+Math.max(...xs))/2;}else x=134+cursor++*242;positions.set(id,{x,y:22+stockDiagramLevel(n)*166,w:216,h:112});return x;}
 for(const n of nodes)if(!parents.has(n.data.id))place(n.data.id);for(const n of nodes)place(n.data.id);
 return {positions,width:Math.max(268,cursor*242+26),height:Math.max(156,...[...positions.values()].map(p=>p.y+p.h+22))};
}
function stockDiagramNodeText(n,d,s){
 const v=k=>d?.fields?.find(x=>x[0]===k)?.[1],level=stockDiagramLevel(n);
 if(level===0)return {tag:'انبار مجازی',name:s.item_name||'نام کالا نامشخص',date:null,qty:s.remaining,sub:'مانده'};
 const name=level===1?v('شماره سند'):level===2?sepidarPublicNumber(v('شماره رسید')):n.data.kind==='sale'?fiscalInvoiceDisplay(v('شماره فاکتور'),v('تاریخ فروش')):v('شماره فاکتور');
 const date=level===1?(v('تاریخ توزیع')||v('تاریخ صدور')):level===2?v('تاریخ رسید سپیدار'):v('تاریخ فروش');
 const qty=level===1?v('تعداد توزیع'):level===2?(v('تعداد رسید')??v('مقدار اصلی (دریافتی سپیدار)')):(v('تعداد تخصیص')??v('تعداد ردیف‌های نمایش‌داده‌شده'));
 return {tag:level===1?'سند آیمد':level===2?'رسید سپیدار':n.data.kind==='sale'?'فاکتور فروش':'نیازمند بررسی',name:name||'نامشخص',date,qty,sub:'تعداد'};
}
let diagramSeq=0;
function stockDiagramSvg(part,s,preview=false,onNode){
 const nodes=part.elements.filter(e=>e.group==='nodes'&&e.data.kind!=='issue'),ids=new Set(nodes.map(n=>n.data.id)),edges=part.elements.filter(e=>e.group==='edges'&&ids.has(e.data.source)&&ids.has(e.data.target));
 const {positions,width,height}=stockDiagramLayout(nodes,edges);
 const ns='http://www.w3.org/2000/svg',make=(tag,attrs={},text)=>{const a=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))a.setAttribute(k,String(v));if(text!==undefined)a.textContent=text;return a;};
 const svg=make('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-label':'درخت '+(s.item_name||'کالا'),class:'msd-svg'});svg.dataset.width=width;svg.dataset.height=height;
 const defs=make('defs');svg.append(defs);const uid='msd-arr-'+(++diagramSeq);
 for(const [key,color] of [['normal','#718299'],['good','#15803d'],['bad','#b91c1c']]){const marker=make('marker',{id:uid+key,viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:6,markerHeight:6,orient:'auto-start-reverse'});marker.append(make('path',{d:'M0 0 L10 5 L0 10 Z',fill:color}));defs.append(marker);}
 for(const e of edges){const a=positions.get(e.data.source),b=positions.get(e.data.target);if(!a||!b)continue;const good=['perfect','best','equal-parent'].includes(e.classes),bad=['problem','receiver-invalid'].includes(e.classes),key=bad?'bad':good?'good':'normal';const y=a.y+a.h,mid=y+(b.y-y)/2;svg.append(make('path',{d:'M'+a.x+' '+y+' V'+mid+' H'+b.x+' V'+b.y,fill:'none',stroke:bad?'#b91c1c':good?'#15803d':'#718299','stroke-width':good?2.5:1.6,'stroke-dasharray':good?'none':'5 3','marker-end':'url(#'+uid+key+')'}));}
 for(const n of nodes){const p=positions.get(n.data.id),d=part.details[n.data.id],t=stockDiagramNodeText(n,d,s),level=stockDiagramLevel(n),bad=Number(n.data.issueCount)>0||n.classes==='receiver-invalid',good=['perfect','best','equal-parent'].includes(n.classes);const colors=[['#dbeafe','#2563eb'],['#ffedd5','#c2410c'],['#fef3c7','#a16207'],['#dcfce7','#15803d']][level];const g=make('g',{'data-node':n.data.id});g.append(make('title',{},[t.tag,t.name,t.date,t.sub+' '+fa(t.qty)].filter(Boolean).join(' | ')));g.append(make('rect',{x:p.x-p.w/2,y:p.y,width:p.w,height:p.h,rx:9,fill:colors[0],stroke:bad?'#b91c1c':colors[1],'stroke-width':bad?3:good?2:1.5}));
 const line=(y,text,size,weight)=>g.append(make('text',{x:p.x,y:p.y+y,'text-anchor':'middle','font-family':'Tahoma,Arial,sans-serif','font-size':size,'font-weight':weight,fill:'#20364b',direction:'rtl'},text));
 line(21,t.tag,12,700);const str=String(t.name);if(str.length>25){let at=str.lastIndexOf(' ',25);if(at<8)at=25;line(43,str.slice(0,at),13,700);line(61,str.slice(at).trim().slice(0,31)+(str.slice(at).trim().length>31?'…':''),12,700);}else line(49,str,14,700);
 if(level===0)line(90,t.sub+': '+fa(t.qty),16,700);else{line(80,'تاریخ: '+fa(t.date),12,400);line(100,t.sub+': '+fa(t.qty),13,700);}
 if(bad)g.append(make('circle',{cx:p.x+p.w/2-9,cy:p.y+9,r:5,fill:'#b91c1c'}));
 if(!preview&&onNode){g.setAttribute('tabindex','0');g.setAttribute('role','button');g.style.cursor='pointer';g.addEventListener('click',()=>onNode(n.data.id));g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onNode(n.data.id);}});}
 svg.append(g);}
 return svg;
}
function stockDiagramPart(s){const part=buildMihanGraph(report,s,new Set());const audit=auditStockGraph(report,s,part);const full=matchingGraphFor(report);applyMatchingPlanToStock(part,s,full);return {part,audit};}
function stockDiagramShell(){const host=E('graphCanvas');if(!host||!report)return null;if(cy){cy.destroy();cy=null;}installStockCardsStyle();if(!E('msd-css')){const st=el('style');st.id='msd-css';st.textContent='.msd-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}.msd-card{min-width:0;background:#fff;border:1px solid #d5e0ec;border-radius:10px;padding:8px;display:flex;flex-direction:column;gap:6px;cursor:pointer;color:#20364b;font:inherit;text-align:right}.msd-card strong{line-height:1.7;overflow-wrap:anywhere}.msd-preview{height:180px;display:flex;align-items:flex-start;justify-content:center;overflow:hidden;background:#f8fafc;border-radius:6px}.msd-preview svg{width:100%;height:100%}.msd-viewport{overflow:auto;direction:ltr;max-height:76vh;min-height:320px;background:white;border:1px solid #dbe3eb;border-radius:10px;padding:10px}.msd-viewport svg{display:block;max-width:none;margin:auto}.msd-card:hover{border-color:#2563eb}.msd-card:focus-visible,.msd-svg g:focus-visible{outline:2px solid #2563eb}@container(max-width:1100px){.msd-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}@container(max-width:620px){.msd-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}';document.head.append(st);}
 host.className=host.className.replace(/\bmsc-host\b/g,'').trim()+' msc-host';host.style.cssText='';host.replaceChildren();
 for(const id of ['graphInventorySearch','graphInventoryReset','graphTileColumns','graphGlobalSelectedOnly','graphFit','graphZoomIn','graphZoomOut','graphBranch','graphExpand'])if(E(id))E(id).hidden=true;return host;}
function renderStockDiagrams(){
 const host=stockDiagramShell();if(!host)return;const top=el('div');top.className='msc-top';const h=el('div');h.append(el('h3','درخت‌های مستقل انبار مجازی'),el('p','نام کالا و مانده واقعی در رأس هر درخت؛ برای بزرگ‌نمایی درخت را انتخاب کنید.'));
 const search=el('input');search.type='search';search.placeholder='جستجوی نام کالا، کد انبار، IRC یا فاکتور';search.value=stockDiagramSearch;search.setAttribute('aria-label','جستجوی کالا');const controls=el('div');controls.className='msc-controls';controls.append(search);top.append(h,controls);host.append(top);
 const stats=el('p');stats.className='msc-stats';const grid=el('div');grid.className='msd-grid';const pages=el('div');pages.className='msc-pagination';host.append(stats,grid,pages);
 const index=getSalesIndex(report).byStock;
 let observer=null;
 function draw(){observer?.disconnect();const q=graphNorm(stockDiagramSearch).toLowerCase();const found=allRoots.filter(s=>Number(s.remaining)>0&&(!q||[s.item_name,s.inventory_code,s.irc,s.issuer].map(graphNorm).join(' ').toLowerCase().includes(q)||(index.get(String(s._id))||[]).some(a=>[a.invoice_no,a.purchase_no,a.customer].map(graphNorm).join(' ').toLowerCase().includes(q))));
 const size=20,total=Math.max(1,Math.ceil(found.length/size));stockDiagramPage=Math.max(1,Math.min(total,stockDiagramPage));grid.replaceChildren();pages.replaceChildren();stats.textContent=fa(found.length)+' انبار با مانده مثبت | صفحه '+fa(stockDiagramPage)+' از '+fa(total);
 if(typeof IntersectionObserver!=='undefined')observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);entry.target._drawDiagram?.();}},{rootMargin:'150px'});
 for(const s of found.slice((stockDiagramPage-1)*size,stockDiagramPage*size)){const card=el('button');card.type='button';card.className='msd-card';card.append(el('strong',s.item_name||'نام کالا نامشخص'),el('span','مانده: '+fa(Number(s.remaining))+' عدد'));const preview=el('div');preview.className='msd-preview';preview.textContent='نمای درخت';card.append(preview,el('small','مشاهده درخت کامل'));card.onclick=()=>openStockCard(s._id);grid.append(card);preview._drawDiagram=()=>{if(!preview.isConnected)return;try{preview.replaceChildren(stockDiagramSvg(stockDiagramPart(s).part,s,true));}catch(e){preview.textContent='برای مشاهده درخت باز کنید';}};if(observer)observer.observe(preview);else preview._drawDiagram();}
 if(!found.length)grid.append(el('p','کالای دارای مانده مثبت یافت نشد.'));
 const prev=stockViewButton('قبلی',()=>{stockDiagramPage--;draw();}),next=stockViewButton('بعدی',()=>{stockDiagramPage++;draw();});prev.disabled=stockDiagramPage===1;next.disabled=stockDiagramPage===total;pages.append(prev,el('span',fa(stockDiagramPage)+' / '+fa(total)),next);}
 search.oninput=()=>{stockDiagramSearch=search.value;stockDiagramPage=1;draw();};draw();E('graphStatus').textContent='درخت مستقل هر انبار؛ فقط مانده‌های مثبت.';E('graphDetails').replaceChildren(el('p','برای مشاهده اطلاعات سند روی درخت و سپس روی گره مورد نظر بزنید.'));
}
function installStockDiagramGestures(viewport,svg,setZoom,getZoom){
 viewport.style.touchAction='none';viewport.style.overscrollBehavior='contain';viewport.style.cursor='grab';viewport.style.userSelect='none';
 const points=new Map();let start=null,pinch=null,dragged=false,blockClickUntil=0;
 const xy=e=>({x:e.clientX,y:e.clientY});
 const mid=()=>{const [a,b]=[...points.values()];return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)};};
 const anchor=(x,y)=>{const rect=svg.getBoundingClientRect(),z=getZoom();return {x:(x-rect.left)/z,y:(y-rect.top)/z};};
 const zoomAt=(zoom,at,x,y)=>{setZoom(Math.max(.05,Math.min(2.5,zoom)));const rect=svg.getBoundingClientRect(),z=getZoom();viewport.scrollLeft+=rect.left+at.x*z-x;viewport.scrollTop+=rect.top+at.y*z-y;};
 const capture=id=>{try{viewport.setPointerCapture(id)}catch{}};
 viewport.addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse'&&e.button!==0)return;
  if(points.size>=2)return;points.set(e.pointerId,xy(e));
  if(points.size===1){dragged=false;start={...xy(e),left:viewport.scrollLeft,top:viewport.scrollTop};pinch=null;}
  else{const m=mid();pinch={d:Math.max(1,m.d),zoom:getZoom(),at:anchor(m.x,m.y)};dragged=true;for(const id of points.keys())capture(id);viewport.style.cursor='grabbing';}
 });
 viewport.addEventListener('pointermove',e=>{
  if(!points.has(e.pointerId))return;points.set(e.pointerId,xy(e));
  if(points.size===2&&pinch){const m=mid();zoomAt(pinch.zoom*m.d/pinch.d,pinch.at,m.x,m.y);if(e.cancelable)e.preventDefault();return;}
  if(!start)return;const dx=e.clientX-start.x,dy=e.clientY-start.y;
  if(!dragged&&Math.hypot(dx,dy)<6)return;
  if(!dragged){dragged=true;capture(e.pointerId);}viewport.style.cursor='grabbing';viewport.scrollLeft=start.left-dx;viewport.scrollTop=start.top-dy;if(e.cancelable)e.preventDefault();
 });
 const end=e=>{if(!points.has(e.pointerId))return;points.delete(e.pointerId);if(dragged)blockClickUntil=Date.now()+350;pinch=null;if(points.size===1){const p=[...points.values()][0];start={...p,left:viewport.scrollLeft,top:viewport.scrollTop};}else{start=null;viewport.style.cursor='grab';}};
 for(const type of ['pointerup','pointercancel','lostpointercapture'])viewport.addEventListener(type,end);
 viewport.addEventListener('pointerleave',e=>{if(!dragged&&points.size===1)end(e);});
 viewport.addEventListener('click',e=>{if(Date.now()<blockClickUntil){e.preventDefault();e.stopImmediatePropagation();}},true);
 viewport.addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();zoomAt(getZoom()*Math.exp(-e.deltaY*.002),anchor(e.clientX,e.clientY),e.clientX,e.clientY);},{passive:false});
}
function renderSingleStockDiagram(){
 const s=allRoots.find(r=>String(r._id)===selected&&Number(r.remaining)>0);if(!s){overview=true;renderStockDiagrams();return;}const host=stockDiagramShell();if(!host)return;
 const {part,audit}=stockDiagramPart(s);graphData=part;
 const top=el('div');top.className='msc-top';const title=el('div');title.append(el('h3',s.item_name||'نام کالا نامشخص'),el('p','مانده انبار مجازی: '+fa(Number(s.remaining))+' عدد'));
 const controls=el('div');controls.className='msc-controls';const viewport=el('div');viewport.className='msd-viewport';const svg=stockDiagramSvg(part,s,false,id=>showDetails(id));
 const w=Number(svg.dataset.width),height=Number(svg.dataset.height);const scale=()=>{svg.style.width=Math.round(w*stockDiagramZoom)+'px';svg.style.height=Math.round(height*stockDiagramZoom)+'px';};
 stockDiagramZoom=1;controls.append(stockViewButton('همه انبارها',()=>{overview=true;selectedNode='overview:root';if(E('graphOverview'))E('graphOverview').textContent='نمای تک‌کد انبار';render();}),stockViewButton('بزرگ +',()=>{stockDiagramZoom=Math.min(2.5,stockDiagramZoom*1.25);scale();}),stockViewButton('کوچک −',()=>{stockDiagramZoom=Math.max(.15,stockDiagramZoom/1.25);scale();}),stockViewButton('نمای کامل',()=>{stockDiagramZoom=Math.min(1,Math.max(.05,(viewport.clientWidth-24)/w));scale();}));
 top.append(title,controls);host.append(top,el('p','با کشیدن نمودار جابه‌جا شوید و با دو انگشت بزرگ‌نمایی کنید. فلش سبز: تطبیق پیشنهادی | خط‌چین: مسیر جایگزین | حاشیه قرمز: هشدار؛ نه تأیید آیمد.'),viewport);viewport.append(svg);scale();installStockDiagramGestures(viewport,svg,z=>{stockDiagramZoom=z;scale();},()=>stockDiagramZoom);E('graphStatus').textContent=fa(audit.count)+' هشدار در این انبار؛ مسیرها پیشنهادی‌اند.';showDetails('stock');
}
function render(){if(overview)renderStockDiagrams();else renderSingleStockDiagram();}
function renderLegacy(){if(overview){renderOverview();return;}
if(E('graphTileColumns'))E('graphTileColumns').hidden=true;
if(E('graphInventorySearch'))E('graphInventorySearch').hidden=true;
if(E('graphInventoryReset'))E('graphInventoryReset').hidden=true;
if(E('graphFit'))E('graphFit').textContent='نمای کامل';
const s=allRoots.find(x=>String(x._id)===selected);if(!s){if(cy){cy.destroy();cy=null}E('graphStatus').textContent='کد انباری با این فیلتر پیدا نشد.';E('graphDetails').replaceChildren();E('graphBranch').disabled=true;return}
if(E('graphGlobalSelectedOnly'))E('graphGlobalSelectedOnly').hidden=true;
if(typeof window.cytoscape!=='function'){E('graphStatus').textContent='نمای گرافیکی در دسترس نیست. از نمای فهرستی استفاده کنید.';E('graphList').checked=true;E('roots').hidden=false;return}
if(cy){cy.destroy();cy=null}
const canvas=E('graphCanvas');canvas.style.cssText='';canvas.replaceChildren();graphData=buildMihanGraph(report,s,closed);const audited=auditStockGraph(report,s,graphData);addProblemChildren(graphData);const compact=graphCompactInvoices(graphData.elements.filter(e=>e.group==='nodes'),graphData.elements.filter(e=>e.group==='edges'),graphData.details);graphData={...graphData,elements:[...compact.nodes,...compact.edges],details:compact.details};
cy=window.cytoscape({container:E('graphCanvas'),elements:graphData.elements,layout:{name:'preset'},minZoom:0.08,maxZoom:3.5,boxSelectionEnabled:false,style:[
{selector:'node',style:{'label':'data(label)','background-color':'#f1f5f9','border-width':2,'border-color':'#94a3b8','shape':'round-rectangle','width':190,'height':82,'text-wrap':'wrap','text-max-width':184,'font-family':'Tahoma, Arial, sans-serif','font-size':13,'text-valign':'center','text-halign':'center','color':'#172c42','padding':7}},
{selector:'node[kind = "stock"]',style:{'background-color':'#dbeafe','border-color':'#2563eb','width':188,'height':78}},
{selector:'node[kind = "stockzero"]',style:{'background-color':'#bfdbfe','border-color':'#2563eb','width':188,'height':78}},
{selector:'node[kind = "review"]',style:{'background-color':'#fef3c7','border-color':'#b45309','width':188,'height':78}},
{selector:'node[kind = "inbound"]',style:{'background-color':'#ccfbf1','border-color':'#0f766e'}},
{selector:'node[kind = "receipt"]',style:{'background-color':'#fef3c7','border-color':'#d97706','height':112,'width':196,'text-max-width':188}},
{selector:'node[kind = "sale"]',style:{'background-color':'#e0f2fe','border-color':'#0284c7','height':100}},
{selector:'node.equal-parent',style:{'background-color':'#dcfce7','border-color':'#16a34a','border-width':3,'color':'#14532d'}},
{selector:'edge.equal-parent',style:{'line-style':'solid','line-color':'#16a34a','target-arrow-color':'#16a34a','width':3}},
{selector:'node:selected',style:{'border-width':4,'border-color':'#0f172a'}},
{selector:'node[issueCount > 0]',style:{'background-color':'#ffe0e0','border-color':'#c62828','border-width':3,'color':'#8b1d1d'}},
{selector:'node[kind = "issue"]',style:{'background-color':'#c62828','border-color':'#8e1818','color':'#fff','width':155,'height':55,'font-size':11}},
{selector:'.problem',style:{'line-color':'#d32f2f','target-arrow-color':'#d32f2f','line-style':'dashed','width':2.4}},
{selector:'edge',style:{'width':1.6,'curve-style':'taxi','taxi-direction':'horizontal','taxi-turn':45,'line-color':'#8ca7c3','target-arrow-color':'#38689e','target-arrow-shape':'triangle','arrow-scale':1.45}},
{selector:'.candidate',style:{'line-style':'dashed'}},
{selector:'.proposed',style:{'line-color':'#3882ab','target-arrow-color':'#3882ab'}},
{selector:'node.alternative',style:{'background-color':'#edf0f4','border-color':'#9aa8b8','color':'#66788b'}},
{selector:'edge.alternative, edge.alternative-link',style:{'line-style':'dashed','line-color':'#a6b2bf','target-arrow-color':'#a6b2bf','width':1.3}},
{selector:'node.receiver-review',style:{'background-color':'#fef3c7','border-color':'#d97706','border-width':3}},
{selector:'edge.receiver-review',style:{'line-style':'dashed','line-color':'#d97706','target-arrow-color':'#d97706','width':2}},
{selector:'node.receiver-invalid',style:{'background-color':'#fee2e2','border-color':'#b91c1c','border-width':3}},
{selector:'edge.receiver-invalid',style:{'line-style':'dashed','line-color':'#b91c1c','target-arrow-color':'#b91c1c','width':2.5}},
{selector:'node.best',style:{'background-color':'#dcfce7','border-color':'#15803d','border-width':3,'color':'#14532d'}},
{selector:'edge.best',style:{'line-style':'solid','line-color':'#15803d','target-arrow-color':'#15803d','width':3.2}},
{selector:'node.perfect',style:{'background-color':'#bbf7d0','border-color':'#065f46','border-width':4,'color':'#064e3b'}},
{selector:'edge.perfect',style:{'line-style':'solid','line-color':'#065f46','target-arrow-color':'#065f46','width':4.5}},
// Last rules intentionally override .best/.perfect and other status colors
// for VIRTUAL STOCK ROOTS ONLY; green paths and lower-level nodes unchanged.
{selector:'node[kind = "stock"],node[kind = "stockzero"]',style:{
 'background-color':'#bfdbfe','border-color':'#2563eb','border-width':3,'color':'#1e3a8a'}},
{selector:'node[kind = "stock"][issueCount > 0],node[kind = "stockzero"][issueCount > 0]',style:{
 'background-color':'#bfdbfe','border-color':'#b91c1c','border-width':4}}
]});
cy.on('tap','node',evt=>{const id=evt.target.id();if(overview&&id.startsWith('overview:stock:')){const target=id.slice('overview:stock:'.length);if(roots.some(x=>String(x._id)===target)){selected=target;const chooser=E('graphStock');if(chooser)chooser.value=selected;overview=false;closed.clear();selectedNode='stock';const button=E('graphOverview');if(button)button.textContent='نمای کلی همه انبارها';render();}return;}showDetails(id)});
layout();E('graphStatus').textContent='انبار ← سند آیمد ← رسید سپیدار ← فروش | '+fa(graphData.summary?.perfectRoutes||0)+' ردیف فروش با برابری هر چهار مقدار (سبز پررنگ) · '+fa(graphData.summary?.bestRoutes||0)+' فروش منتخب · '+fa(graphData.summary?.alternatives||0)+' مسیر جایگزین · '+fa(audited.count)+' هشدار. رنگ به معنی تأیید رسمی آیمد نیست.';
if(!graphData.details[selectedNode])selectedNode=overview?'overview:root':'stock';showDetails(selectedNode);
const item=cy.getElementById(selectedNode);if(item.length)item.select();
}
function refresh(data,filtered){storedReport=data;storedRoots=filtered||[];report=graphWorkingReport(liveReport||data);const search=(E('search')?.value||'').trim().toLowerCase(),mode=E('filter')?.value||'all';const {byStock,quantityByStock:use}=getSalesIndex(report);const eligible=(Array.isArray(report.stock)?report.stock:storedRoots).map(r=>({...r,allocated:use.get(String(r._id))||0,projected_remaining:Number(r.remaining)-(use.get(String(r._id))||0)}));allRoots=eligible.filter(r=>Number(r.remaining)>0);roots=allRoots.filter(r=>(mode==='all'||(mode==='allocated'?r.allocated>0:!r.allocated))&&(!search||[r.inventory_code,r.irc,r.item_name,r.issuer].join(' ').toLowerCase().includes(search)||(byStock.get(String(r._id))||[]).some(a=>[a.invoice_no,a.purchase_no,a.customer,a.receipt_id].join(' ').toLowerCase().includes(search))||((report.inbound_by_stock||{})[r._id]||[]).some(a=>String(a.document_no||'').toLowerCase().includes(search))));const sel=E('graphStock');if(!sel)return;const previous=selected;sel.replaceChildren();for(const r of allRoots){const opt=el('option',String(r.item_name||'نام کالا نامشخص')+' | مانده '+fa(r.remaining)+' | انبار '+fa(r.inventory_code));opt.value=String(r._id);sel.append(opt)}selected=allRoots.some(x=>String(x._id)===previous)?previous:String(allRoots[0]?._id||'');if(previous!==selected){closed.clear();selectedNode='stock'}sel.value=selected;render();scheduleGraphStockTotals(liveReport||storedReport);E('graphSource').textContent=liveReport?'گزارش فعال ثبت‌شده · تاریخ داده '+(liveReport.summary?.snapshot||''):'گزارش ذخیره‌شده · تاریخ داده '+(data.summary?.snapshot||'');if(!liveAttempted)liveAttempted=true}
// Read the latest active report only when its tab is visible; no automatic
// changes to sources, registration, XML or official allocation.
function visibleReadLoop(read,enabled,interval){
 let timer=null,failed=0,last=-Infinity,running=false,stopped=false;
 const visible=()=>document.visibilityState!=='hidden'&&navigator.onLine!==false;
 function clear(){if(timer!==null){clearTimeout(timer);timer=null;}}
 function schedule(){clear();if(!stopped&&visible())timer=setTimeout(run,Math.min(900000,interval*2**Math.min(2,failed)));}
 async function run(){if(stopped||running||!visible())return;clear();if(!enabled()||Date.now()-last<60000){schedule();return;}running=true;last=Date.now();try{failed=await read()===false?failed+1:0;}catch{failed++;}finally{running=false;schedule();}}
 function wake(e){if(!visible()){clear();return;}if(e?.type==='online'&&!running)last=-Infinity;void run();}
 document.addEventListener('visibilitychange',wake);window.addEventListener('focus',wake);window.addEventListener('online',wake);window.addEventListener('offline',wake);
 window.addEventListener('pageshow',wake);window.addEventListener('pagehide',event=>{clear();if(event.persisted)return;stopped=true;document.removeEventListener('visibilitychange',wake);window.removeEventListener('focus',wake);window.removeEventListener('online',wake);window.removeEventListener('offline',wake);window.removeEventListener('pageshow',wake);});
 return wake;
}
function graphVisible(){const panel=E('graphPanel'),list=E('roots');return !!((panel?.getClientRects().length||list?.getClientRects().length)&&!E('graphDetails')?.querySelector('form')&&!document.activeElement?.matches('input,textarea,select'));}
let liveSignature='';
function liveReportText(payload,improved){
 const source=E('graphSource');if(!source)return;
 const run=String(payload.run_id||payload.summary?.run_id||'گزارش فعال'),snapshot=String(payload.summary?.snapshot||'تاریخ نامشخص');
 source.textContent='گزارش فعال '+run+' · تاریخ داده '+snapshot+' · آخرین دریافت '+new Date().toLocaleString('fa-IR')+' · بدون ورود خودکار فایل جدید';
 const result=improved?.matchingSearch;if(result){const previous=result.baseline;source.textContent+=' | تلاش تطبیق '+fa(matchingAttempt)+' | '+fa(result.trials)+' روش بررسی شد | فاکتورهای منتخب '+fa(result.score.invoices)+' | کاهش '+fa(result.score.qty)+' عدد | بهبود این تلاش: '+fa(result.score.invoices-previous.invoices)+' فاکتور و '+fa(result.score.qty-previous.qty)+' عدد.';}
}
async function loadLive(){
 if(livePending||!graphVisible())return true;
 const button=E('graphLiveRefresh'),source=E('graphSource');livePending=true;if(button)button.disabled=true;
 try{
  const response=await fetch('/api/mihan-graph?ts='+Date.now(),{credentials:'same-origin',cache:'no-store',headers:{accept:'application/json'}});
  const payload=await response.json().catch(()=>({}));if(!response.ok)throw Error(payload.error||'دسترسی به گزارش فعال ممکن نیست');
  if(payload.source!=='database'||!Array.isArray(payload.stock)||!Array.isArray(payload.allocation))throw Error('گزارش دریافت‌شده کامل نیست');
  if(!graphVisible())return true;
  // Same active payload must not rerun expensive matching or redraw the current view.
  const signature=JSON.stringify(payload);
  if(signature!==liveSignature){matchingAttempt++;const improved=matchingGraphFor(payload);liveReport=payload;liveSignature=signature;if(storedReport)refresh(storedReport,storedRoots);graphStockSummaryRender(payload,improved);liveReportText(payload,improved);}
  else liveReportText(liveReport,matchingGraphFor(liveReport));
  return true;
 }catch(error){if(source)source.textContent='دریافت گزارش ناموفق: '+(error.message||'خطا')+'؛ داده‌های قبلی حذف نشدند.';return false;}
 finally{livePending=false;if(button)button.disabled=false;}
}
function searchMoreMatching(){
 if(livePending)return;const base=liveReport||storedReport;if(!base)return;
 matchingAttempt++;matchingGraphCache.delete(base);const improved=matchingGraphFor(base);if(storedReport)refresh(storedReport,storedRoots);graphStockSummaryRender(base,improved);liveReportText(base,improved);
}
function init(){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',graphDailyUploadControls,{once:true});else graphDailyUploadControls();if(!E('graphCanvas'))return;graphXmlFooter();
  const style=el('style');style.textContent="\n  .mihan-overview-bar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:16px}\n  .mihan-overview-title{display:flex;flex-direction:column;gap:2px;color:#17436d}\n  .mihan-overview-title strong{font-size:16px}\n  .mihan-overview-title span,.mihan-overview-count{font-size:12px;color:#4b647b}\n  .mihan-overview-tree{max-height:none;direction:rtl}\n  .mihan-overview-supplier{background:#fff;border:1px solid #d7e1eb;border-right:4px solid #17639b;margin:11px 0;border-radius:9px;padding:6px 10px}\n  .mihan-overview-supplier>summary{cursor:pointer;display:flex;justify-content:space-between;gap:10px;align-items:center;padding:10px 6px;flex-wrap:wrap;color:#1c405d;list-style:disclosure-closed}\n  .mihan-overview-supplier>summary span{font-size:12px;color:#55768d}\n  .mihan-overview-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(205px,1fr));gap:9px;padding:8px 2px 13px}\n  .mihan-overview-item{display:flex;flex-direction:column;gap:4px;min-height:106px;direction:rtl;text-align:right;color:#233850;white-space:normal;background:#f7fbff;border:1px solid #bfcee0;border-right:4px solid #2975b2;border-radius:8px;padding:9px;cursor:pointer}\n  .mihan-overview-item:hover,.mihan-overview-item:focus-visible{outline:2px solid #1d659b;background:#e8f3ff}\n  .mihan-overview-item strong{font-size:13px}\n  .mihan-overview-item span{font-size:12px;overflow-wrap:anywhere}\n  .mihan-overview-item small{font-size:11px;color:#4b667a}\n  ";document.head.append(style);const overviewButton=el('button','نمای تک‌کد انبار');overviewButton.id='graphOverview';overviewButton.type='button';const fit=E('graphFit');fit?.parentNode?.insertBefore(overviewButton,fit);overviewButton.onclick=()=>{overview=!overview;closed.clear();selectedNode=overview?'overview:root':'stock';overviewButton.textContent=overview?'نمای تک‌کد انبار':'نمای کلی همه انبارها';render();};E('graphLiveRefresh').onclick=searchMoreMatching;const wakeGraph=visibleReadLoop(loadLive,graphVisible,300000);setTimeout(wakeGraph,0);document.querySelector('[data-tab="tree"]')?.addEventListener('click',()=>setTimeout(wakeGraph,0));E('graphStock').onchange=()=>{
  selected=E('graphStock').value;
  if(overview){openStockCard(selected);return;}
  closed.clear();selectedNode='stock';render();
};E('graphFit').onclick=()=>{if(cy){cy.resize();cy.fit(undefined,32)}};for(const [id,factor] of [['graphZoomIn',1.3],['graphZoomOut',1/1.3]])E(id).onclick=()=>{if(cy)cy.zoom({level:Math.max(cy.minZoom(),Math.min(cy.maxZoom(),cy.zoom()*factor)),renderedPosition:{x:cy.width()/2,y:cy.height()/2}})};
E('graphBranch').onclick=()=>{if(!selectedNode)return;if(closed.has(selectedNode))closed.delete(selectedNode);else closed.add(selectedNode);render()};
E('graphExpand').onclick=()=>{closed.clear();if(overview){cy?.fit(undefined,36);return;}render()};
E('graphList').onchange=()=>{E('roots').hidden=!E('graphList').checked;E('graphPanel').hidden=E('graphList').checked;if(!E('graphList').checked)requestAnimationFrame(()=>{if(cy){cy.resize();if(!overview)cy.fit(undefined,32)}else render()})};
E('roots').hidden=true;
document.querySelector('[data-tab="tree"]')?.addEventListener('click',()=>requestAnimationFrame(()=>{if(cy&&!E('graphPanel').hidden){cy.resize();if(!overview)cy.fit(undefined,32)}}));
if(typeof ResizeObserver!=='undefined'){resizeObserver=new ResizeObserver(()=>{if(cy&&E('graphCanvas').offsetWidth)cy.resize()});resizeObserver.observe(E('graphCanvas'));}
}

function graphDailyUploadControls(){
 const panel=E('workspacePanel');if(!panel||E('dailyUploadPanel'))return;
 const box=el('section');box.id='dailyUploadPanel';box.style.cssText='padding:14px;border:1px solid #dce5ef;border-radius:12px;background:white;margin:12px 0';
 const title=el('h3','به‌روزرسانی روزانه فایل‌ها'),notice=el('p','سه گزارش انبار را همزمان انتخاب کنید. اگر سپیدار یا اسناد دریافتی تغییری نکرده‌اند نیازی به بارگذاری دوباره نیست. نتیجه بررسی XMLهای قبلی را نیز بارگذاری کنید. ذخیره فایل به معنی بازسازی گزارش فعال نیست.');
 const status=el('p','در حال بررسی فایل‌های ذخیره‌شده…');status.setAttribute('role','status');
 const info=el('div'),form=el('div');form.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:10px';
 const inputs={};
 for(const [key,label,multi] of [['sales','فروش و رسیدهای انبار سپیدار',false],['stock','سه گزارش انبار مجازی آیمد',true],['inbound','اسناد توزیعی دریافتی (در صورت تغییر)',false],['results','گزارش تجمیعی نتایج XML قبلی',false]]){
  const cell=el('label',label),input=el('input');input.type='file';input.accept='.xlsx,.xls,.xlsm,.csv';input.multiple=multi;input.style.cssText='display:block;width:100%;margin:6px 0';inputs[key]=input;cell.append(input);form.append(cell);
 }
 const save=el('button','ذخیره فایل‌های جدید برای تطبیق');save.type='button';
 const actions=el('div');actions.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin:12px 0';actions.append(save);
 box.append(title,notice,form,actions,status,info);panel.prepend(box);
 const labels={daily_sepidar:'فاکتورها و رسیدهای سپیدار',daily_stock_1:'انبار ۱',daily_stock_2:'انبار ۲',daily_stock_3:'انبار ۳',daily_inbound:'اسناد دریافتی',daily_xml_results:'نتایج XML'};
 async function call(body){const res=await fetch('/api/mihan-daily-files',{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});const j=await res.json();if(!res.ok)throw Error(j.error||'ارتباط ناموفق');return j;}
 let showingFiles=false;
 async function show(){if(showingFiles)return true;showingFiles=true;try{const data=await call();info.replaceChildren();const list=new Map((data.files||[]).map(f=>[f.kind,f]));for(const [kind,label] of Object.entries(labels)){const f=list.get(kind);info.append(el('p',label+' — '+(f?f.filename+' | '+new Date(f.updated_at).toLocaleString('fa-IR'):'هنوز فایل جدید ذخیره نشده')));}status.textContent='تاریخ مبنای گزارش: '+(data.snapshot||'نامشخص')+' | امروز: '+(data.today||'نامشخص')+' | '+data.message;return true;}catch(e){status.textContent=e.message;return false;}finally{showingFiles=false;}}
 const wakeFiles=visibleReadLoop(show,()=>!!panel.getClientRects().length&&!save.disabled&&!Object.values(inputs).some(i=>i.files.length),180000);document.querySelector('[data-tab="workspace"]')?.addEventListener('click',()=>setTimeout(wakeFiles,0));
 save.onclick=async()=>{
  const stock=[...inputs.stock.files];
  if(stock.length&&stock.length!==3){status.textContent='هر سه گزارش انبار مجازی را همزمان انتخاب کنید.';return;}
  if(new Set(stock.map(f=>f.name)).size!==stock.length){status.textContent='سه فایل انبار باید نام متفاوت داشته باشند.';return;}
  const files=[['daily_sepidar',inputs.sales.files[0]],...stock.map((f,i)=>['daily_stock_'+(i+1),f]),['daily_inbound',inputs.inbound.files[0]],['daily_xml_results',inputs.results.files[0]]].filter(x=>x[1]);
  if(!files.length){status.textContent='حداقل یک فایل جدید انتخاب کنید.';return;}
  if(files.some(([,f])=>!f.size||f.size>8*1024*1024||!/\.(xlsx|xls|xlsm|csv)$/i.test(f.name))){status.textContent='فقط گزارش Excel یا CSV تا ۸ مگابایت برای هر فایل پذیرفته می‌شود.';return;}
  save.disabled=true;
  try{
   const meta=[];
   for(const [kind,f] of files){
    status.textContent='در حال دریافت '+f.name+'…';
    const bytes=new Uint8Array(await f.arrayBuffer()),version=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join(''),size=bytes.length,chunkSize=262144,chunks=Math.ceil(size/chunkSize);
    for(let i=0;i<chunks;i++){const part=bytes.subarray(i*chunkSize,Math.min(size,(i+1)*chunkSize));let s='';for(let j=0;j<part.length;j+=8192)s+=String.fromCharCode(...part.subarray(j,j+8192));await call({op:'chunk',kind,version,index:i,filename:f.name,data:btoa(s)});status.textContent='دریافت '+f.name+' — '+(i+1)+' از '+chunks;}
    meta.push({kind,version,filename:f.name,size,chunks});
   }
   const result=await call({op:'commit',files:meta});if(!result.ok)throw Error('ذخیره کامل انجام نشد');
   Object.values(inputs).forEach(i=>i.value='');await show();
  }catch(e){status.textContent='به‌روزرسانی انجام نشد: '+e.message+'؛ گزارش فعال تغییر نکرد.';}finally{save.disabled=false;}
 };
 wakeFiles();
}

init();window.MihanGraph={refresh};
})();