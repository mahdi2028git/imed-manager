function patchWorker(w) {
 const one=(s,a,b)=>{if(s.split(a).length!==2)throw Error('anchor: '+a.slice(0,100));return s.replace(a,()=>b)};
 const embedded=(w,anchor,re,fn)=>{const a=w.indexOf(anchor),m=w.slice(a).match(re);if(a<0||!m)throw Error(anchor);const i=a+m.index+m[0].length-m[1].length;return w.slice(0,i)+JSON.stringify(fn(JSON.parse(m[1])))+w.slice(i+m[1].length)};
 const old="['daily_sepidar','daily_stock_1','daily_stock_2','daily_stock_3','daily_inbound','daily_xml_results']",next="['daily_sepidar_sales','daily_sepidar_receipts','daily_stock_1','daily_stock_2','daily_stock_3','daily_inbound']";
 if(w.split(old).length!==3)throw Error('daily kinds');w=w.replaceAll(old,next);
 w=embedded(w,'const MIHAN_GRAPH_CLIENT=',/^const MIHAN_GRAPH_CLIENT=("(?:[^"\\]|\\[\s\S])*")/,s=>{
 s=one(s,"سه گزارش انبار را همزمان انتخاب کنید. اگر سپیدار یا اسناد دریافتی تغییری نکرده‌اند نیازی به بارگذاری دوباره نیست. نتیجه بررسی XMLهای قبلی را نیز بارگذاری کنید. ذخیره فایل به معنی بازسازی گزارش فعال نیست.","فایل فروش و رسیدهای سپیدار جداگانه، سه گزارش انبار مجازی با هم، و یک گزارش اسناد دریافتی آیمد. فقط فایل‌های تغییرکرده را وارد کنید. ذخیره فایل به معنی بازسازی گزارش فعال نیست.");
 s=one(s,"[['sales','فروش و رسیدهای انبار سپیدار',false],['stock','سه گزارش انبار مجازی آیمد',true],['inbound','اسناد توزیعی دریافتی (در صورت تغییر)',false],['results','گزارش تجمیعی نتایج XML قبلی',false]]","[['sales','فاکتورهای فروش سپیدار',false],['receipts','رسیدهای انبار سپیدار',false],['stock1','گزارش انبار مجازی ۱',false],['stock2','گزارش انبار مجازی ۲',false],['stock3','گزارش انبار مجازی ۳',false],['inbound','اسناد توزیعی دریافتی آیمد',false]]");
 s=one(s,"const labels={daily_sepidar:'فاکتورها و رسیدهای سپیدار',daily_stock_1:'انبار ۱',daily_stock_2:'انبار ۲',daily_stock_3:'انبار ۳',daily_inbound:'اسناد دریافتی',daily_xml_results:'نتایج XML'};","const labels={daily_sepidar_sales:'فاکتورهای فروش سپیدار',daily_sepidar_receipts:'رسیدهای انبار سپیدار',daily_stock_1:'انبار ۱',daily_stock_2:'انبار ۲',daily_stock_3:'انبار ۳',daily_inbound:'اسناد دریافتی آیمد'};");
 s=one(s,"const stock=[...inputs.stock.files];","const stock=[inputs.stock1.files[0],inputs.stock2.files[0],inputs.stock3.files[0]].filter(Boolean);");
 return one(s,"const files=[['daily_sepidar',inputs.sales.files[0]],...stock.map((f,i)=>['daily_stock_'+(i+1),f]),['daily_inbound',inputs.inbound.files[0]],['daily_xml_results',inputs.results.files[0]]].filter(x=>x[1]);","const files=[['daily_sepidar_sales',inputs.sales.files[0]],['daily_sepidar_receipts',inputs.receipts.files[0]],...stock.map((f,i)=>['daily_stock_'+(i+1),f]),['daily_inbound',inputs.inbound.files[0]]].filter(x=>x[1]);");
 });
 w=embedded(w,'const PAGES=',/^const PAGES=\{"\/":("(?:[^"\\]|\\[\s\S])*")/,s=>{
 s=one(s,"const id=n?[period,n,date].join('|'):r.source+':'+r.row;","const id=n?JSON.stringify([period,n,date,r.get('customer'),r.cells[2]||'']):r.source+':'+r.row;");
 s=one(s,'<select id="salesSort"><option value="impact">اولویت کاهش تعدادی انبار</option><option value="dateDesc">تاریخ جدیدترین</option>','<select id="salesSort"><option value="dateDesc" selected>تاریخ جدیدترین</option><option value="impact">اولویت کاهش تعدادی انبار</option>');
 s=one(s,"sort==='dateAsc'?a.date.localeCompare(b.date):sort==='dateDesc'?b.date.localeCompare(a.date):","sort==='dateAsc'?a.date.localeCompare(b.date)||String(a.d?.no||a.html?.get('invoice')||'').localeCompare(String(b.d?.no||b.html?.get('invoice')||''),'en',{numeric:true}):sort==='dateDesc'?b.date.localeCompare(a.date)||String(b.d?.no||b.html?.get('invoice')||'').localeCompare(String(a.d?.no||a.html?.get('invoice')||''),'en',{numeric:true}):");
 return one(s,"const embedded=new URL(location.href).searchParams.get('embed')==='1'&&window.parent!==window;","const embedded=new URL(location.href).searchParams.get('embed')==='1'&&window.parent!==window;if(embedded){const panel=document.getElementById('tab-import');if(panel)panel.style.display='none';}");
 });
 w=embedded(w,'async function mihanV10Route',/new Response\(request\.method==='HEAD'\?null:("(?:[^"\\]|\\[\s\S])*")/,s=>{
 s=one(s,"data.invoice.sort((a,b)=>b.qty-a.qty);","data.invoice.sort((a,b)=>String(b.invoice_date||'').localeCompare(String(a.invoice_date||''))||String(b.invoice_no||'').localeCompare(String(a.invoice_no||''),'en',{numeric:true}));");
 s=one(s,"data.stock=data.stock.map(s=>({...s,allocated:used.get(String(s._id))||0,projected_remaining:Number(s.remaining)-(used.get(String(s._id))||0)}));","data.stock=data.stock.map(s=>({...s,allocated:used.get(String(s._id))||0,projected_remaining:Number(s.remaining)-(used.get(String(s._id))||0)})).sort((a,b)=>String(b.entry_date||'').localeCompare(String(a.entry_date||''))||String(b.receipt?.purchase_no||b.inventory_code||'').localeCompare(String(a.receipt?.purchase_no||a.inventory_code||''),'en',{numeric:true}));");
 s=one(s,"const labelKey=k=>String(k).replace(':','_');","const labelKey=k=>String(k).split(':').slice(0,2).join('_');");
 s=s.replaceAll("c.key.replace(':','_')","c.key.split(':').slice(0,2).join('_')");
 s=one(s,"['فاکتورها و رسیدهای سپیدار',['daily_sepidar']],['نتایج ثبت XML',['daily_xml_results']]","['فاکتورهای فروش سپیدار',['daily_sepidar_sales']],['رسیدهای انبار سپیدار',['daily_sepidar_receipts']]");
 s=one(s,'<button id="mihanPushTest" type="button" disabled>تست اعلان</button>','');
 s=one(s,",test=E('mihanPushTest')","");s=one(s,"test.disabled=!on;","");
 s=one(s,"اعلان فعال شد. برای اطمینان، تست اعلان را بزنید.","اعلان خودکار هشدار اسناد برای این دستگاه فعال شد.");
 const a=s.indexOf('test.onclick=async()=>'),b=s.indexOf('disable.onclick=',a);if(a<0||b<0)throw Error('test handler');return s.slice(0,a)+s.slice(b);
 });
 const a=w.lastIndexOf('// Private document reconciliation.');if(a<0)throw Error('review route');let t=w.slice(a);
 t=t.replaceAll('mihan_receipt_review_source','mihan_receipt_review_dated');
 const o=String.raw`/^\d{2,4}(?:_\d+)?:\d{1,20}$/`,n=String.raw`/^\d{2,4}(?:_\d+)?:\d{1,20}:\d{8}:[0-9A-F]{1,800}$/`;
 if(t.split(o).length!==3)throw Error('receipt validation');t=t.replaceAll(o,n);
 t=t.replaceAll("c.claim_key='inbound:receipt:'||r.receipt_key","(c.claim_key='inbound:receipt:'||r.receipt_key OR c.claim_key='inbound:receipt:'||r.legacy_receipt_key)");
 t=t.replaceAll('ORDER BY document_date DESC,r.receipt_key','ORDER BY min(r.document_date) DESC,CAST(min(r.document_no) AS INTEGER) DESC,r.receipt_key');
 t=t.replaceAll('ORDER BY document_date DESC LIMIT','ORDER BY min(r.document_date) DESC,CAST(min(r.document_no) AS INTEGER) DESC LIMIT');
 t=one(t,"previous:claimed.get(receiptClaim(key))||''","previous:claimed.get(receiptClaim(key))||claimed.get(receiptClaim(key.split(':').slice(0,2).join(':')))||''");
 t=one(t,'WHERE claim_key=?").bind(claim).first()','WHERE claim_key IN (?,?)").bind(claim,receiptClaim(b.receipt_key.split(\':\').slice(0,2).join(\':\'))).first()');
 t=one(t,"Number(b.exact_party)-Number(a.exact_party)||b.date.localeCompare(a.date));","Number(b.exact_party)-Number(a.exact_party)||b.date.localeCompare(a.date)||b.key.split(':')[1].localeCompare(a.key.split(':')[1],'en',{numeric:true}));");
 t=one(t,"WHERE c.claim_key IN (SELECT 'inbound:receipt:'||value FROM json_each(?))\").bind(ks)","WHERE c.claim_key IN (SELECT 'inbound:receipt:'||value FROM json_each(?)) OR c.claim_key IN (SELECT 'inbound:receipt:'||legacy_receipt_key FROM mihan_receipt_review_dated WHERE receipt_key IN (SELECT value FROM json_each(?)))\").bind(ks,ks)");
 t=t.replaceAll('OR r.receipt_key=? OR','OR r.legacy_receipt_key=? OR');
 t=t.replace('سند مشابه قبلی شناسایی شده یا اعلان آزمایشی ارسال شده است.','سند مشابه قبلی شناسایی شده است.');
 return w.slice(0,a)+t;
}
