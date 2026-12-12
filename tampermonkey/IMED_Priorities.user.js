// ==UserScript==
// @name         IMED Priorities — ثبت خودکار بر اساس اولویت‌ها
// @namespace    https://github.com/mahdi2028git/imed-manager
// @version      3.1.29
// @updateURL    https://raw.githubusercontent.com/mahdi2028git/imed-manager/main/tampermonkey/IMED_Priorities.user.js
// @downloadURL  https://raw.githubusercontent.com/mahdi2028git/imed-manager/main/tampermonkey/IMED_Priorities.user.js
// @match        https://register.imed.ir/SaleDistribution/Dist/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==
(() => {
  'use strict';
  if (window !== window.top) return;
  const base = '/SaleDistribution/Dist/';
  const form = base + 'Dist_QuotaDistribution.aspx';
  const isList = () => Boolean(el('GV_IRC') && (el('BtnExcel') || el('txtTrackID')));
  // Keep the persisted storage key stable so earlier queues and receipts remain available.
  const key = 'imed.priorities.v3.1.17';
  const el = name => document.getElementById('ctl00_MainContent_' + name);
  const text = value => String(value ?? '').normalize('NFKC').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\s+/g,' ').trim();
  const digits = value => text(value).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632));
  const dateOf = value => digits(value).split('/').map(x=>x.padStart(2,'0')).join('/');
  const log = (...args) => console.info('[IMED Priorities]', ...args);
  const requireThat = (ok, msg) => { if (!ok) throw Error(msg); };
  const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
  const session = () => JSON.parse(sessionStorage.getItem(key) || 'null');
  const save = s => sessionStorage.setItem(key,JSON.stringify(s));
  const receipts = () => JSON.parse(localStorage.getItem(key+'.receipts') || '{}');
  const stats = s => ({processed:s?.cursor||0,issued:Object.keys(receipts()).length,skipped:s?.skipped?.length||0,phase:s?.phase||'idle'});
  const db = new Promise((resolve,reject)=>{
    const req=indexedDB.open(key,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('inputs');
    req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
  });
  async function input(name, value) {
    const database=await db;
    return new Promise((resolve,reject)=>{
      const tx=database.transaction('inputs',value===undefined?'readonly':'readwrite');
      const store=tx.objectStore('inputs');
      const req=value===undefined?store.get(name):store.put(value,name);
      tx.oncomplete=()=>resolve(req.result); tx.onerror=()=>reject(tx.error); tx.onabort=()=>reject(tx.error);
    });
  }
  function validate(q,files) {
    requireThat(Array.isArray(q)&&q.length,'صف ثبت خالی است');
    const keys=new Set();
    for(const g of q){
      requireThat(/^\d+$/.test(g.no)&&/^\d{4}\/\d{2}\/\d{2}$/.test(g.date)&&
        true,'شماره یا تاریخ خارج از صف');
      const id=g.date+'|'+g.no;
      requireThat(!keys.has(id)&&g.receiver&&g.university,'فاکتور تکراری یا گیرنده ناقص'); keys.add(id);
      // Attachment naming is optional: fiscal-year_invoice, e.g. 97_414.pdf.
      requireThat(g.lines?.length&&new Set(g.lines.map(x=>x.irc)).size===g.lines.length,'ردیف تکراری');
      for(const x of g.lines) { requireThat(/^\d{16}$/.test(x.irc)&&[x.qty,x.price].every(n=>Number.isSafeInteger(n)&&n>0),'ردیف نامعتبر'); requireThat([1,2,3,4,5].includes(Number(x.provider_id)),'نوع تأمین‌کننده برای IRC مشخص نیست یا چندگزینه‌ای است: '+x.irc); }
    }
    for (const g of q) {
      if (!g.date.startsWith('1405/')) continue;
      requireThat(g.match_status === 'confirmed','تطبیق قطعی ۱۴۰۵ لازم است: '+g.no);
      for (const x of g.lines) {
        requireThat(Array.isArray(x.inventory_ids) && x.inventory_ids.length &&
          x.inventory_ids.every(id=>typeof id==='string' && /^\d+$/.test(id)) &&
          new Set(x.inventory_ids).size===x.inventory_ids.length,'کد انبار معتبر لازم است: '+g.no);
        requireThat(!x.distribution_date || /^\d{4}\/\d{2}\/\d{2}$/.test(x.distribution_date),'تاریخ توزیع نامعتبر');
      }
    }
    requireThat(q.every(g=>Number.isInteger(g.priority_rank)&&g.priority_rank>=1),'رتبه اولویت PDF برای تمام فاکتورها لازم است'); return q.sort((a,b)=>a.priority_rank-b.priority_rank||a.date.localeCompare(b.date)||Number(a.no)-Number(b.no));
  }
  // Public manifest supplies ordering only; full invoice/receiver data must remain local.
  // Invoice dataset is bundled in this repository, separate from the priority manifest.
  // Read-only until receiver, live inventory and duplicate-registration checks pass.
  const top10Invoices=new Set(['1228','1280','1257','1426','1279','1300','1236','1281','1229','1472']);
  const embeddedQueueURL='https://raw.githubusercontent.com/mahdi2028git/imed-manager/main/tampermonkey/IMED_453_embedded_queue.json';
  async function loadEmbeddedInvoices(){
    const response=await fetch(embeddedQueueURL,{cache:'no-store'});
    requireThat(response.ok,'دریافت اطلاعات فاکتورها ناموفق بود');
    const data=await response.json();
    requireThat(data.registrationEnabled===false && data.invoices?.length===453,'داده فاکتورها معتبر نیست');
    return data;
  }
  async function previewPriorityQueue() {
    const data=await loadEmbeddedInvoices();
    const preview=data.invoices.map((invoice,index)=>({
      priority:index+1,
      invoice:invoice.invoiceNumber,
      date:invoice.date,
      items:invoice.items?.length||0,
      requiresReview:!!invoice.requiresReview
    }));
    requireThat(preview[0]?.invoice==='1228','اولویت اول با فایل مرجع تطابق ندارد');
    console.table(preview);
    log('۴۵۳ فاکتور در دسترس هستند؛ این دستور فقط پیش‌نمایش است و هیچ سندی ارسال نمی‌کند.');
    return preview;
  }
  // The PDF-derived 453 invoices are automatically loaded in their original order.
  // Missing recipient or ambiguous provider information is never fabricated.
  async function prepareEmbeddedQueue() {
    const data=await loadEmbeddedInvoices();
    requireThat(data.invoices[0]?.invoiceNumber==='1228','اولویت اول PDF باید ۱۲۲۸ باشد');
    const sepRows=await (async()=>{const response=await fetch('https://raw.githubusercontent.com/mahdi2028git/imed-manager/main/tampermonkey/imed_rows_565.json',{cache:'no-store'});requireThat(response.ok,'فایل مشتریان سپیدار دریافت نشد');return response.json();})();
    requireThat(Array.isArray(sepRows),'ساختار فایل سپیدار معتبر نیست: آرایه فاکتورها دریافت نشد');
    const customers=new Map();
    for(const r of sepRows){const k=dateOf(r.InvoiceDate)+'|'+digits(r.InvoiceNo);if(!customers.has(k))customers.set(k,new Set());if(text(r.Customer))customers.get(k).add(text(r.Customer));}
    const q=data.invoices.map((g,i)=>{
      const lines=(g.items||[]).map(x=>({
        irc:String(x.irc||''),qty:x.quantity,price:x.unitPriceRial,
        provider_id:x.providerIds?.length===1?Number(x.providerIds[0]):null,
        inventory_ids:(x.inventoryIds||[]).map(String)
      }));
      const reasons=[];
      if(!g.invoiceNumber||!/^\d{4}\/\d{2}\/\d{2}$/.test(g.date||''))reasons.push('شماره یا تاریخ نامشخص');
      if(g.requiresReview||!lines.length)reasons.push('نیازمند بررسی PDF');
      if(lines.some(x=>!/^\d{16}$/.test(x.irc)||!Number.isSafeInteger(x.qty)||x.qty<=0||!Number.isSafeInteger(x.price)||x.price<=0))reasons.push('ردیف نامعتبر');
      if(lines.some(x=>![1,2,3,4,5].includes(x.provider_id)))reasons.push('نوع تأمین‌کننده مبهم');
      const verifiedReceivers=JSON.parse(localStorage.getItem(key+'.verifiedReceivers')||'{}');
      const receiver=verifiedReceivers[String(g.date||'')+'|'+String(g.invoiceNumber||'')];
      const sepNames=[...(customers.get(dateOf(g.date)+'|'+digits(g.invoiceNumber))||[])];
      const pdfReceiver=text(g.receiverName||g.customerName||g.receiver||'');
      const sepReceiver=sepNames.length===1?sepNames[0]:'';
      if(sepNames.length>1&&!receiver?.confirmed)reasons.push('چند نام مشتری متفاوت برای همین شماره و تاریخ سپیدار');
      const pdfUniversity=text(g.universityName||g.university||'');
      const receiverName=receiver?.confirmed?receiver.receiver:(pdfReceiver||sepReceiver);
      const universityName=receiver?.confirmed?receiver.university:pdfUniversity;
      // Sepidar customer names are resolved by exact invoice number and date; hospital is searched on IMED after IRC.
      // Missing names must still block header/final issue, never the IRC lookup.
      return {priority_rank:i+1,no:String(g.invoiceNumber||''),date:g.date||'',lines,
        receiver:receiverName||null,university:universityName||null,requiresReview:reasons.length>0,reasons};
    });
    requireThat(q.length===453,'تعداد فاکتورها با PDF تطبیق ندارد');
    const selected=q.filter(g=>top10Invoices.has(String(g.no)));
    requireThat(selected.length===10 && new Set(selected.map(g=>g.no)).size===10,'هر ۱۰ فاکتور در داده مرجع پیدا نشد');
    selected.forEach((g,i)=>g.priority_rank=i+1);
    // Preflight the complete ten-invoice batch before any portal mutation.
    // A partial or ambiguous batch must not be issued automatically.
    const invalid=selected.filter(g=>g.requiresReview||!g.receiver||!g.university);
    for(const g of invalid){g.requiresReview=true;if(!g.receiver||!g.university)g.reasons.push('گیرنده یا دانشگاه نامشخص');}
    for(const g of selected.filter(g=>!g.requiresReview)){try{validate([g],{});}catch(e){g.requiresReview=true;g.reasons.push(e.message);}}
    await input('queue',selected);
    console.table(selected.map(x=>({priority:x.priority_rank,invoice:x.no,date:x.date,
      lines:x.lines.length,status:x.reasons.join('؛ ')})));
    log('۱۰ فاکتور منتخب بارگذاری شدند؛ موارد تأییدنشده ثبت نمی‌شوند.');
    return selected;
  }
  const priorityManifestURL='https://raw.githubusercontent.com/mahdi2028git/imed-manager/main/tampermonkey/IMED_453_priority_manifest.json';
  async function mergePriorityManifest(q) {
    const response=await fetch(priorityManifestURL,{cache:'no-store'});
    requireThat(response.ok,'دریافت فهرست اولویت ۴۵۳ فاکتور ناموفق بود');
    const manifest=await response.json();
    requireThat(manifest.invoices?.length===453,'فهرست اولویت کامل نیست');
    const invoiceMap=new Map(manifest.invoices.filter(x=>x.invoice_no&&x.invoice_date).map(x=>[x.invoice_date+'|'+x.invoice_no,x]));
    const providerMap=new Map();
    for(const invoice of manifest.invoices)for(const line of invoice.lines||[]){
      if(line.provider_ids?.length===1){
        const key=line.irc;
        const old=providerMap.get(key)||new Set();
        old.add(line.provider_ids[0]);providerMap.set(key,old);
      }
    }
    for(const g of q){
      const found=invoiceMap.get(g.date+'|'+g.no);
      requireThat(found,'فاکتور در PDF اولویت‌بندی پیدا نشد: '+g.no);
      requireThat(!found.requires_review,'اطلاعات PDF این فاکتور نیازمند بررسی است: '+g.no);
      g.priority_rank=found.priority_rank;
      for(const line of g.lines){
        const matching=(found.lines||[]).find(x=>x.irc===line.irc);
        const options=matching?.provider_ids||[];
        requireThat(options.length===1,'نوع تأمین‌کننده این ردیف چندگزینه‌ای/نامشخص است: '+line.irc);
        const provider=options[0];
        requireThat(line.provider_id==null||Number(line.provider_id)===provider,'نوع تأمین‌کننده با PDF مغایرت دارد: '+line.irc);
        line.provider_id=provider;
      }
    }
    return q;
  }
  async function configure(files) {
    const map=new Map(Array.from(files,f=>[f.name,f]));
    const json=map.get('queue.json'); requireThat(json,'پوشه حاوی queue.json را انتخاب کن');
    const q=validate(await mergePriorityManifest(JSON.parse(await json.text())),map);
    for(const g of q) {
      const prefix=g.date.slice(2,4)+'_'+g.no; const file=map.get(g.file)||Array.from(map.values()).find(f=>new RegExp('^'+prefix+'(?:[._-]|$)','i').test(f.name) && /\.(pdf|png|jpe?g)$/i.test(f.name));
      if (!file) { log('پیوست برای این فاکتور موجود نیست؛ ادامه بدون پیوست',g.no); continue; }
      const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
      const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
      if(g.sha256 && hash!==g.sha256){log('پیوست اختیاری با هش مورد انتظار تطبیق ندارد',g.no);continue;}
      await input(g.file||prefix,file);
    }
    await input('queue',q); return q;
  }
  const rows = table => Array.from(table?.rows||[]);
  const cells = row => Array.from(row.cells,c=>digits(c.innerText));
  const quantity = s => Number(digits(s).replace(/[,٬]/g,''));
  function draft(){
    return rows(el('GV_transfer')).flatMap(row=>{
      const qty=row.querySelector('input[id$="_txt_comment"]'), price=row.querySelector('input[id$="_txt_Rials"]');
      if(!qty||!price)return [];
      const c=cells(row);return [{id:c[1],irc:c[2],qty,price}];
    });
  }
  function allocation(table,line,strict=false) {
    if(strict) requireThat(Array.isArray(line.inventory_ids)&&line.inventory_ids.length,'کد انبار تأییدشده موجود نیست');
    const candidates=rows(table).flatMap(row=>{
      const box=row.querySelector('input[id$="_CHBox"]'), c=cells(row);
      if(!box||box.disabled||c[6]!==line.irc||!/^[0-9]+$/.test(c[2]))return [];
      if(strict&&!line.inventory_ids.includes(c[2]))return [];
      const remaining=quantity(c.at(-1));
      if(!Number.isSafeInteger(remaining)||remaining<=0)return [];
      return [{id:c[2],remaining,box}];
    });
    const seen=new Set();
    const options=candidates.filter(x=>{if(seen.has(x.id))return false;seen.add(x.id);return true;})
      .sort((a,b)=>b.remaining-a.remaining||a.id.localeCompare(b.id,'en',{numeric:true}));
    let left=line.qty;const out=[];
    for(const r of options){
      if(left<=0)break;
      const qty=Math.min(left,r.remaining);
      if(qty>0){out.push({id:r.id,qty,price:line.price,irc:line.irc});left-=qty;}
    }
    requireThat(left===0,'موجودی کافی نیست: '+line.irc);
    return out;
  }
  const set = (field,value) => {requireThat(field&&!field.disabled,'فیلد در دسترس نیست');field.value=String(value);field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));};
  async function combo(name,wanted){
    const id='ctl00_MainContent_'+name;
    const c=window.ASPx?.GetControlCollection?.().GetByName(id)||window[id];
    const normalize=s=>text(s).replace(/[\u200c\u200f\u200e]/g,'').replace(/[()（）]/g,' ').replace(/^(بیمارستان|دانشگاه علوم پزشکی و خدمات بهداشتی درمانی|دانشگاه علوم پزشکی)\s*/,'').replace(/\s+/g,'');
    const hospitalQuery=normalize(wanted).replace(/^(?:صبا\s*داروی\s*میلاد|داروخانه)\s*/,'').replace(/^بیمارستان\s*/,'').trim();
    const target=name==='drp_Hospitals1'&&hospitalQuery?hospitalQuery:normalize(wanted);
    const same=a=>{
      const candidate=normalize(a);
      if(candidate===target)return true;
      if(name!=='drp_Hospitals1'||target.length<4)return false;
      const escaped=target.replace(/[.*+?^\$\{\}()|[\]\\]/g,'\\$&');
      return new RegExp('(?:^|\\s)'+escaped+'(?:$|\\s)').test(candidate);
    };
    requireThat(c||el(name),'فهرست در دسترس نیست: '+name);
    if(c?.GetSelectedItem&&same(c.GetSelectedItem()?.text)&&c.GetValue())return true;
    if(typeof c?.GetItemCount==='function'){
      const hits=[];
      for(let i=0;i<c.GetItemCount();i++){const o=c.GetItem(i);if(o&&same(o.text)&&o.value&&String(o.value)!=='-1')hits.push(i);}
      if(hits.length===1){
        c.SetSelectedIndex(hits[0]);
        c.RaiseSelectedIndexChanged?.();
        await delay(700);
        return false;
      }
    }
    const native=el(name);
    if(native?.tagName==='SELECT'){
      const hits=Array.from(native.options).filter(o=>same(o.text)&&o.value&&o.value!=='-1');
      if(hits.length===1){set(native,hits[0].value);await delay(700);return false;}
    }
    c?.SetText?.(target);c?.ShowDropDown?.();
    await delay(1200);
    const hits=[];
    if(typeof c?.GetItemCount==='function')for(let i=0;i<c.GetItemCount();i++){const o=c.GetItem(i);if(o&&same(o.text)&&o.value&&String(o.value)!=='-1')hits.push(i);}
    requireThat(hits.length===1,'گزینه یکتا پیدا نشد: '+wanted);
    c?.SetSelectedIndex(hits[0]);c?.RaiseSelectedIndexChanged?.();return false;
  }
  const detailValue=(doc,label)=>{
    const node=Array.from(doc.querySelectorAll('td,span,label')).find(e=>text(e.textContent).replace(/[ :]/g,'')===label);
    const cell=node?.closest('td');
    return digits(cell?.nextElementSibling?.textContent||node?.nextElementSibling?.textContent);
  };
  async function scan(s) {
    const table=el('GV_IRC');requireThat(table,'فهرست توزیع در دسترس نیست');
    const links=Array.from(table.querySelectorAll('a[id$="_HyperLink1"]'));
    requireThat(links.length,'لینک جزئیات پیدا نشد');
    for(const a of links){
      if(!session()?.on)return;
      const u=new URL(a.href);requireThat(u.origin===location.origin&&u.pathname.endsWith('Dist_AllQuotaDistributionList_Details.aspx'),'نشانی جزئیات نامعتبر');
      const response=await fetch(u,{credentials:'same-origin'});requireThat(response.ok,'خطای دریافت سابقه');
      const doc=new DOMParser().parseFromString(await response.text(),'text/html');
      const no=detailValue(doc,'شمارهفاکتور'), dt=detailValue(doc,'تاریخفاکتور');
      requireThat(no&&/^\d{4}\//.test(dt),'شماره یا تاریخ حواله خوانده نشد');
      requireThat(session()?.on,'اجرا متوقف شده');
      s.history[dateOf(dt).slice(0,4)+'|'+no.replace(/[^0-9]/g,'')]=true;
    }
    const page=Number(s.page||1);
    const next=Array.from(table.querySelectorAll('a')).find(a=>digits(a.textContent)===String(page+1));
    if(next){s.page=page+1;save(s);next.click();return;}
    requireThat(!Array.from(table.querySelectorAll('a')).some(a=>/\.\.\.|…/.test(a.textContent)),'صفحه‌بندی بیشتر نیاز به بررسی دارد');
    s.historyScanComplete=true;s.phase='next';save(s);location.assign(form);
  }
  function action(s,phase,button){
    requireThat(button&&!button.disabled,'دکمه سامانه در دسترس نیست');
    requireThat(session()?.on,'اجرا متوقف شده');
    s.phase=phase;save(s);button.click();
  }
  // Recover from the portal's duplicate virtual-inventory row error without
  // leaving the entire queue locked. Never delete rows for an unrelated error.
  const duplicateRowError = () => /حداقل یکی از آیتم.{0,80}تکراری|کد انبار مجازی.{0,60}تکراری|آیتم.{0,50}تکراری است/.test(text(document.body.innerText));
  const deleteAllRowsButton = () => Array.from(document.querySelectorAll('input[type="submit"],input[type="button"],button,a'))
    .find(b => /حذف تمام ردیف.{0,30}(موجود در این سند)?/.test(text(b.value || b.innerText || b.textContent)));
  async function recoverDuplicate(s,g) {
    if (!['added','allocate','search'].includes(s.phase) || !duplicateRowError()) return false;
    s.recoveryCount ||= 0;
    if (s.recoveryCount >= 1) {
      s.skipped ||= [];
      s.skipped.push({invoice:g.no,date:g.date,reason:'خطای تکرار انبار مجازی پس از بازیابی'});
      s.on=false;s.phase='needs_form_cleanup';
      s.error='بازیابی ناموفق؛ سند را دستی بررسی کن: '+g.no;
      save(s);return true;
    }
    const btn=deleteAllRowsButton();
    requireThat(btn && !btn.disabled,'دکمه حذف تمام ردیف‌ها پیدا نشد؛ حذف خودکار انجام نشد');
    s.recoveryCount++;
    s.phase='cleanup_pending';save(s);
    btn.click();return true;
  }
  async function work(s) {
    if(s.phase==='scan')return scan(s);
    requireThat(Array.isArray(s.alloc)||!['allocate','added','fill','header','attached'].includes(s.phase),'وضعیت تخصیص انبار خراب است؛ ثبت متوقف شد');
    if(s.phase==='issued'&&!document.body.innerText.includes('با موفقیت صادر گردید'))throw Error('صدور باید در فهرست توزیع بررسی شود؛ ارسال دوباره متوقف است');
    const q=await input('queue');
    requireThat(Array.isArray(q),'صف فاکتورها بارگذاری نشده؛ ابتدا «شروع خودکار» را دوباره اجرا کن');
    if (s.phase==='skip_cleanup_pending') {
      if(draft().length){
        const cleanup=deleteAllRowsButton();
        requireThat(cleanup&&!cleanup.disabled,'پاک‌سازی فاکتور ردشده تأیید نشد');
        return;
      }
      s.phase='next';save(s);location.assign(form);return;
    }
    if(s.phase==='next'){
      while(s.cursor<q.length){
        const candidate=q[s.cursor];
        if(candidate.requiresReview){
          s.skipped ||= [];s.skipped.push({invoice:candidate.no,date:candidate.date,reason:candidate.reasons.join('؛ ')});s.cursor++;save(s);continue;
        }
        const duplicate=s.history[candidate.date.slice(0,4)+'|'+candidate.no]||receipts()[candidate.date+'|'+candidate.no];
        if(!duplicate)break;
        s.skipped ||= [];
        s.skipped.push({invoice:candidate.no,date:candidate.date,reason:duplicate?'قبلاً ثبت شده یا در سوابق دیده شد':candidate.reasons.join('؛ ')});
        s.cursor++;
      }
      if(s.cursor>=q.length){s.on=false;s.phase='review_complete';save(s);localStorage.removeItem(key+'.owner');log('بررسی صف پایان یافت؛ تعداد ثبت تأییدشده:',Object.keys(receipts()).length,'ردشده:',s.skipped?.length||0);return;}
      requireThat(!draft().length&&!text(el('txt_InvoiceNo')?.value),'فرم قبلی هنوز ردیف دارد');
      Object.assign(s,{phase:'search',line:0,alloc:[],last:0,recoveryCount:0,attachmentAttempted:false,attachment:null});save(s);
    }
    const g=q[s.cursor];requireThat(g,'فاکتور جاری پیدا نشد');
    if(g.date.startsWith('1405/')) requireThat(g.match_status==='confirmed'&&g.lines.every(x=>Array.isArray(x.inventory_ids)&&x.inventory_ids.length),'صف قدیمی ۱۴۰۵ معتبر نیست؛ داده جدید لازم است');
    if(s.phase==='issued'){
      const m=digits(document.body.innerText).match(/با کد رهگیری\s+(\d+)\s+با موفقیت صادر گردید/);
      requireThat(m,'نتیجه صدور روشن نیست؛ لیست توزیع را کنترل کن');
      const ledger=receipts();ledger[g.date+'|'+g.no]={invoice:g.no,date:g.date,receiver:g.receiver,tracking:m[1],attachment:s.attachment};
      localStorage.setItem(key+'.receipts',JSON.stringify(ledger));log('صادر شد',ledger[g.date+'|'+g.no]);
      s.cursor++;s.phase='next';save(s);location.assign(form);return;
    }
    requireThat(location.pathname.toLowerCase()===form.toLowerCase(),'صفحه ثبت توزیع باز نیست');
    if (s.phase==='cleanup_pending') {
      if (draft().length) {
        requireThat(deleteAllRowsButton(),'حذف ردیف‌ها تأیید نشد؛ بررسی دستی لازم است');
        return;
      }
      s.line=0;s.alloc=[];s.phase='search';save(s);
    }
    if(await recoverDuplicate(s,g))return;
    const line=g.lines[s.line];
    if(s.phase==='search'){
      if(line){
        // Provider ID is a per-line search dimension, distinct from receiver TypeID.
        // IMED sometimes renders drp_Manu as a text input/ASPx combo, not a native SELECT.
        // Never iterate .options unless the element is actually a SELECT.
        const nativeProvider=[el('drp_Manu'), ...document.querySelectorAll('select')].find(e =>
          e?.tagName==='SELECT' && /(?:provider|supplier|manu|تامین|تأمین)/i.test(
            [e.id,e.name,e.getAttribute('aria-label'),e.closest('td')?.previousElementSibling?.textContent].join(' ')));
        const providerId=String(line.provider_id??'');
        requireThat(/^[1-5]$/.test(providerId),'نوع تأمین‌کننده برای IRC مشخص نیست: '+line.irc);
        if(nativeProvider){
          const choice=Array.from(nativeProvider.options||[]).find(o=>String(o.value)===providerId);
          requireThat(choice,'نوع تأمین‌کننده '+providerId+' در فهرست HTML موجود نیست');
          if(nativeProvider.value!==choice.value){set(nativeProvider,choice.value);return;}
        }else{
          const id='ctl00_MainContent_drp_Manu';
          const control=window.ASPx?.GetControlCollection?.()?.GetByName?.(id)||window[id];
          requireThat(control&&typeof control.GetItemCount==='function'&&typeof control.SetSelectedIndex==='function',
            'فیلد نوع تأمین‌کننده یک SELECT نیست و کنترل قابل انتخاب شناسایی نشد: '+(el('drp_Manu')?.tagName||'missing'));
          const hits=[];
          for(let i=0;i<control.GetItemCount();i++){
            const item=control.GetItem(i);
            if(String(item?.value)===providerId)hits.push(i);
          }
          requireThat(hits.length===1,'نوع تأمین‌کننده '+providerId+' در کنترل آیمد یکتا نیست');
          if(String(control.GetValue?.())!==providerId){
            control.SetSelectedIndex(hits[0]);
            control.RaiseSelectedIndexChanged?.();
            return;
          }
        }
        set(el('txt_IRC'),line.irc);return action(s,'allocate',el('btn_search'));
      }
      s.phase='fill';save(s);
    }
    if(s.phase==='allocate'){
      requireThat(digits(el('txt_IRC')?.value)===line.irc,'پاسخ جستجو تغییر کرده');
      let items;
      try { items=allocation(el('GV_IRC'),line,g.date.startsWith('1405/')); }
      catch(e) {
        if (!/موجودی کافی نیست:|کد انبار تأییدشده موجود نیست/.test(e.message)) throw e;
        s.skipped ||= [];
        s.skipped.push({invoice:g.no,date:g.date,irc:line.irc,reason:e.message});
        // Mark the whole invoice as reviewed: never revisit its IRCs in this run.
        s.history[g.date.slice(0,4)+'|'+g.no]=true;
        log('رد شدن فاکتور به علت موجودی ناکافی',g.no,line.irc);
        if (s.alloc.length || draft().length) {
          // Never carry partially allocated stock into the next invoice.
          const cleanup=deleteAllRowsButton();
          if(cleanup&&!cleanup.disabled){
            s.cursor++;s.line=0;s.alloc=[];s.phase='skip_cleanup_pending';save(s);
            cleanup.click();return;
          }
          s.on=false;s.phase='needs_form_cleanup';
          s.error='فاکتور ناقص است و دکمه پاک‌سازی در دسترس نیست: '+g.no;
          save(s);return;
        }
        s.cursor++;s.phase='next';s.line=0;s.alloc=[];save(s);
        location.assign(form);return;
      }
      requireThat(Array.isArray(items),'نتیجه تخصیص IRC نامعتبر است؛ عملیات متوقف شد (مرحله allocate)');
      const grid=el('GV_IRC');requireThat(grid,'جدول موجودی IRC هنوز بارگذاری نشده');
      const boxes=Array.from(grid.querySelectorAll('input[id$="_CHBox"]'));
      requireThat(!boxes.some(x=>x.checked),'ردیف دیگری از قبل انتخاب شده');
      requireThat(Array.isArray(items),'خطای تخصیص موجودی: لیست ردیف‌ها آرایه نیست');
      for(const x of items){
        const b=boxes.find(v=>cells(v.closest('tr'))[2]===x.id);
        requireThat(b,'ردیف انبار مجازی '+x.id+' پیدا نشد');
        b.click();requireThat(b.checked,'انتخاب انبار تأیید نشد');
      }
      s.alloc.push(...items);return action(s,'added',el('Btn_Add'));
    }
    const current=draft();
    requireThat(current.length===s.alloc.length&&s.alloc.every(x=>current.some(r=>x.id===r.id&&x.irc===r.irc)),'ردیف‌های فرم با تخصیص تطبیق ندارد');
    if(s.phase==='added'){s.line++;s.phase='search';save(s);return work(s);}
    if(s.phase==='fill'){
      for(const r of current){const x=s.alloc.find(x=>x.id===r.id);set(r.qty,x.qty);set(r.price,x.price);}
      return action(s,'header',el('btn_Temp'));
    }
    requireThat(current.every(r=>{const x=s.alloc.find(a=>a.id===r.id);return quantity(r.qty.value)===x.qty&&quantity(r.price.value)===x.price;}),'مقادیر ذخیره موقت تغییر کرده');
    const radio=el('rbtnCenterTypeLevel1_1');
    if(!radio?.checked){requireThat(radio,'نوع توزیع پیدا نشد');radio.click();return;}
    requireThat(g.receiver&&g.university,'IRC بررسی شد؛ برای تکمیل سند باید نام گیرنده و دانشگاه معتبر مشخص شود');
    if(!await combo('drp1_Unies',g.university))return;
    const kind=el('drpHospitalType'), hospital=Array.from(kind?.options||[]).find(o=>text(o.text)==='بیمارستان');
    requireThat(hospital,'نوع بیمارستان پیدا نشد');
    if(kind.value!==hospital.value){set(kind,hospital.value);return;}
    if(!await combo('drp_Hospitals1',g.receiver))return;
    set(el('txt_InvoiceNo'),g.no);set(el('Date_InvoiceDate'),g.date);
    requireThat(dateOf(el('Date_InvoiceDate').value)===g.date&&el('txt_InvoiceNo').value===g.no,'شماره یا تاریخ تغییر کرده');
    // Attachments are optional. Missing files or unavailable upload controls never block the invoice.
    const file=await input(g.file||g.date.slice(2,4)+'_'+g.no);
    if(file instanceof File && s.phase!=='attached' && !s.attachment && !s.attachmentAttempted){
      try {
        const docType=el('drp_Doc');
        const opt=Array.from(docType?.options||[]).find(o=>text(o.text)==='فاکتور فروش');
        const upload=document.querySelector('input[type=file][id*="Quota_Uploader"],input[type=file][id*="Qouta_Uploader"]');
        const btn=el('BtnAttach3');
        if(opt&&upload&&btn){
          if(docType.value!==opt.value){set(docType,opt.value);return;}
          const dt=new DataTransfer();dt.items.add(file);upload.files=dt.files;
          upload.dispatchEvent(new Event('change',{bubbles:true}));
          await delay(1200);
          if(!session()?.on)return;
          s.attachmentAttempted=true;save(s);return action(s,'attached',btn);
        }
      }catch(e){s.attachmentAttempted=true;save(s);log('پیوست اختیاری انجام نشد',g.no);}
    }
    const attachments=rows(el('Dist_FileManagerControl_Qouta_GV_Files')).filter(r=>r.querySelector('a'));
    const attached=attachments.find(r=>cells(r).includes(g.file));
    s.attachment=attached?cells(attached)[1]:null;
    if(!session()?.on)return;
    // Fail closed: authorization must be attached to this exact invoice in the input manifest.
    // An unapproved invoice may be drafted but must never be issued automatically.
    const queue=await input('queue');
    requireThat(s.historyScanComplete===true,'ثبت نهایی ممنوع: سوابق توزیع از فهرست بررسی نشده است');
    requireThat(Array.isArray(queue)&&queue.length===10&&queue.every(x=>top10Invoices.has(String(x.no))),
      'ثبت نهایی فقط برای ده فاکتور منتخب مجاز است');
    requireThat(!g.requiresReview&&g.receiver&&g.university&&g.lines.every(x=>/^[1-5]$/.test(String(x.provider_id))),
      'اطلاعات فاکتور برای صدور نهایی تأیید نشده است');
    requireThat(!receipts()[g.date+'|'+g.no]&&!s.history[g.date.slice(0,4)+'|'+g.no],
      'فاکتور قبلاً ثبت شده یا در سوابق وجود دارد؛ صدور مجدد ممنوع است');
    requireThat(current.length>0&&current.every(r=>{const x=s.alloc.find(a=>a.id===r.id);return x&&quantity(r.qty.value)===x.qty&&quantity(r.price.value)===x.price;}),
      'تعداد یا قیمت پیش از ثبت نهایی تطابق ندارد');
    // A prepared form needs explicit approval for this exact date, invoice and allocation.
    const approvalKey=issueApprovalKey(g,s);
    if(s.issueApproval!==approvalKey){
      s.on=false;s.phase='awaiting_issue_authorization';delete s.issueApproval;save(s);
      log('پیش‌نویس آماده است؛ برای صدور همین فاکتور، دکمه تأیید صدور را بزنید.');
      return;
    }
    delete s.issueApproval;save(s);
    const btn=el('Btn_Final');
    // Limit the automatic response to the site's synchronous final-issue confirmation.
    const original=window.confirm;
    window.confirm=msg=>/ایا از این کار اطمینان دارید|آیا از این کار اطمینان دارید/.test(text(msg));
    try{action(s,'issued',btn);}finally{window.confirm=original;}
  }
  function issueApprovalKey(g,s){return JSON.stringify([s.owner,g.date,String(g.no),g.receiver,g.university,(s.alloc||[]).map(x=>[x.id,x.irc,x.qty,x.price])]);}
  async function approveCurrentIssue(){
    const s=session();requireThat(s?.phase==='awaiting_issue_authorization'&&!s.on,'پیش‌نویس منتظر تأیید وجود ندارد');
    requireThat(location.pathname.toLowerCase()===form.toLowerCase(),'فرم ثبت باز نیست');
    requireThat(localStorage.getItem(key+'.owner')===s.owner,'اجرا در تب دیگری است');
    const q=await input('queue'),g=q?.[s.cursor];requireThat(g&&!g.requiresReview,'فاکتور معتبر پیدا نشد');
    const approval=issueApprovalKey(g,s);
    if(!window.confirm('صدور نهایی فاکتور '+g.no+' مورخ '+g.date+' برای '+g.receiver+' را تأیید می‌کنید؟'))return;
    const latest=session();requireThat(latest?.phase==='awaiting_issue_authorization'&&issueApprovalKey(g,latest)===approval,'پیش‌نویس تغییر کرده است');
    latest.issueApproval=approval;latest.phase='header';latest.on=true;delete latest.error;save(latest);return tick();
  }
  let busy=false;
  async function tick(){
    const s=session();if(!s?.on||busy)return;busy=true;
    try{
      await navigator.locks.request(key,{ifAvailable:true},async lock=>{
        requireThat(lock,'اجرای دیگری در حال انجام است');
        requireThat(localStorage.getItem(key+'.owner')===s.owner,'اجرا در تب دیگری است');
        await work(s);
      });
    }catch(e){const latest=session();if(latest){latest.on=false;latest.error='مرحله '+latest.phase+': '+e.message;latest.errorStack=String(e.stack||'').slice(0,900);save(latest);}console.error('[IMED Priorities] tick',e);const panel=document.getElementById('imed-priorities-status');if(panel)panel.textContent='خطا: '+(latest?.error||e.message)+' | '+String(e.stack||'').split('\n').slice(0,2).join(' ');}
    finally{busy=false;}
  }
  async function start(){
    if(session()?.on)return;
    const old=session();
    if(old?.phase==='review_complete') {
      log('صف بررسی شده، نه ثبت شده. فاکتورهای تأییدنشده نیازمند اطلاعات معتبر هستند.');
      return stats(old);
    }
    if(old?.phase==='needs_invoice_review') {
      const q=await prepareEmbeddedQueue();
      const current=q[old.cursor];
      if(current?.requiresReview){old.error='فاکتور '+(current.no||'#'+current.priority_rank)+' نیازمند بررسی: '+current.reasons.join('؛ ');save(old);return stats(old);}
      old.phase='next';old.on=true;delete old.error;save(old);return tick();
    }
    if(old?.phase==='awaiting_issue_authorization') {
      log('پیش‌نویس این فاکتور نیازمند بررسی است؛ برای جلوگیری از پاک‌شدن فرم، ادامه خودکار متوقف است.');
      return;
    }
    if(old?.phase==='issued') {
      log('نتیجه صدور قبلی باید از آیمد بررسی شود؛ ارسال مجدد ممنوع است.');
      return;
    }
    if(old?.phase==='scan'||old?.phase==='next'||old?.phase==='search'||old?.phase==='allocate'||old?.phase==='added'||old?.phase==='fill'||old?.phase==='header'){
      old.on=true;delete old.error;delete old.errorStack;save(old);return tick();
    }
    const onForm=location.pathname.toLowerCase()===form.toLowerCase();
    requireThat(isList()||onForm,'صفحه فعلی فرم ثبت یا فهرست توزیع نیست. آدرس فعلی: '+location.pathname+' | فرم مورد انتظار: '+form);
    const q=await prepareEmbeddedQueue();
    const owner=crypto.randomUUID();
    localStorage.setItem(key+'.owner',owner);
    requireThat(isList(),'برای ثبت خودکار امن، ابتدا فهرست توزیع را باز کن تا سوابق ثبت بررسی شوند');
    save({owner,on:true,phase:'scan',cursor:0,page:1,history:{},skipped:[],historyScanComplete:false});
    log('صف',q.length,'فاکتور؛ '+(isList()?'جست‌وجوی سوابق شروع شد.':'فرم ثبت شناسایی شد؛ بررسی سوابق فهرست انجام نشده و صدور نهایی ممنوع است.'));
    return tick();
  }
  function stop(){const s=session();if(s){s.on=false;save(s);}log('متوقف شد');}
  window.IMEDPriorities={start,stop,status:session,receipts,stats:()=>stats(session()),loadEmbeddedInvoices,previewPriorityQueue,prepareEmbeddedQueue,
    setVerifiedReceiver(invoiceDate,invoiceNo,receiver,university){
      requireThat(/^\d{4}\/\d{2}\/\d{2}$/.test(invoiceDate)&&/^\d+$/.test(String(invoiceNo)),'شماره یا تاریخ نامعتبر');
      requireThat(receiver&&university,'نام گیرنده و دانشگاه ضروری است');
      const map=JSON.parse(localStorage.getItem(key+'.verifiedReceivers')||'{}');
      map[invoiceDate+'|'+invoiceNo]={receiver,university,confirmed:true};
      localStorage.setItem(key+'.verifiedReceivers',JSON.stringify(map));
    }
  };
  // Legacy alias retained for older browser-console commands.
  window.IMED158=window.IMEDPriorities;
  window.addEventListener('error',event=>{const message=event.error?.stack||event.message||'خطای نامشخص';console.error('[IMED Priorities] uncaught:',message);const panel=document.getElementById('imed-priorities-status');if(panel)panel.textContent='خطای اجرا: '+String(message).slice(0,450);});
  window.addEventListener('unhandledrejection',event=>{const message=event.reason?.stack||event.reason?.message||String(event.reason);console.error('[IMED Priorities] rejection:',message);const panel=document.getElementById('imed-priorities-status');if(panel)panel.textContent='خطای Promise: '+String(message).slice(0,450);});
  const controls=document.createElement('div');controls.dir='rtl';
  const status=document.createElement('div');status.id='imed-priorities-status';status.style.cssText='background:#fff;color:#222;padding:8px;border:1px solid #888;max-width:420px;white-space:normal;font:13px sans-serif';status.textContent='IMED Priorities 3.1.29 آماده است';
  controls.style.cssText='position:fixed;bottom:8px;left:8px;z-index:99999;display:flex;flex-direction:column;gap:5px;background:#fff;padding:6px;border:1px solid #777';
  controls.append(status);
  for(const [label,fn] of [['▶ شروع خودکار',start],['▤ نمایش ۴۵۳ فاکتور',previewPriorityQueue],['✓ تأیید صدور همین فاکتور',approveCurrentIssue],['■ توقف',stop]]){
    const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=async()=>{status.textContent='در حال اجرا: '+label;try{await fn();const state=session();status.textContent=state?.error?('خطا: '+state.error+' | '+String(state.errorStack||'').split('\n').slice(0,2).join(' ')):('مرحله: '+(state?.phase||'آماده')+' | بررسی‌شده: '+(state?.cursor||0)+'/10 | ردشده: '+(state?.skipped?.length||0)+' | رسید ثبت تأییدشده: '+Object.keys(receipts()).length);}catch(e){status.textContent='خطا: '+e.message+' | '+(e.stack||'').split('\n').slice(0,2).join(' ');console.error('[IMED Priorities]',e);}};controls.append(b);
  }
  document.body.append(controls);
  status.textContent='IMED Priorities v3.1.29 | '+(isList()?'فهرست توزیع':location.pathname.toLowerCase()===form.toLowerCase()?'فرم ثبت توزیع':'صفحه دیگر: '+location.pathname);
  setTimeout(tick,700);
  window.Sys?.WebForms?.PageRequestManager?.getInstance()?.add_endRequest(()=>setTimeout(tick,500));
  setInterval(()=>{const s=session();if(s?.phase==='done'&&localStorage.getItem(key+'.owner')===s.owner)localStorage.removeItem(key+'.owner');if(s?.on&&['search','header','attached','cleanup_pending','skip_cleanup_pending'].includes(s.phase)&&!window.Sys?.WebForms?.PageRequestManager?.getInstance()?.get_isInAsyncPostBack?.())tick();},4000);

  // Manual PDF queue tools consolidated from IMED_PDF_Priorities.user.js.
  // Separate storage preserves existing manual progress and does not alter IRC/provider matching.
  function openManualPDFQueue() {
    const old=document.getElementById('imed-pdf-priorities');
    if(old){old.remove();return;}
    const manualKey='imed-pdf-priorities-v2';
    const empty=()=>({invoices:[],index:0,done:{},skipped:{}});
    const read=()=>{try{return {...empty(),...JSON.parse(localStorage.getItem(manualKey)||'null')}}catch{return empty()}};
    let state=read();
    const persist=()=>localStorage.setItem(manualKey,JSON.stringify(state));
    const panel=document.createElement('aside');
    panel.id='imed-pdf-priorities';
    panel.style.cssText='position:fixed;z-index:2147483647;top:12px;right:12px;width:345px;max-height:85vh;overflow:auto;background:white;color:#123;padding:14px;border:2px solid #246;border-radius:9px;font:13px Tahoma;direction:rtl;box-shadow:0 4px 16px #555';
    panel.innerHTML='<strong>صف دستی PDF — IMED Priorities</strong><p id="ip-status"></p><p id="ip-item"></p><div id="ip-actions"></div><textarea id="ip-import" rows="3" style="width:98%" placeholder="JSON فاکتورها را اینجا وارد کنید"></textarea><button id="ip-load">بارگذاری JSON</button><button id="ip-close">بستن</button><p style="font-size:11px">جستجوی IRC دستی است؛ نوع تأمین‌کننده در فرآیند اصلی مستقل کنترل می‌شود. این پنل ثبت نهایی نمی‌کند.</p>';
    document.body.appendChild(panel);
    const $=id=>panel.querySelector('#'+id);
    const advance=()=>{state.index++;persist();render()};
    function render(){
      const inv=state.invoices[state.index];
      $('ip-status').textContent='فاکتور '+(state.index+1)+' از '+state.invoices.length+' | رد شده: '+Object.keys(state.skipped).length+' | بررسی‌شده: '+Object.keys(state.done).length;
      $('ip-item').textContent=inv?('شماره '+inv.number+' | '+(inv.date||'تاریخ نامشخص')+' | '+inv.items.length+' قلم'):'صف خالی یا تمام شده';
      const actions=$('ip-actions');actions.replaceChildren();if(!inv)return;
      const make=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.style.margin='3px';b.onclick=fn;actions.append(b)};
      make('جستجوی IRC اول',()=>{
        const item=inv.items.find(x=>/^\d{16}$/.test(String(x.irc||'')));
        if(!item)return alert('IRC معتبر نیست');
        const field=el('txt_IRC');if(!field)return alert('فیلد IRC پیدا نشد');
        field.value=item.irc;field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));
        alert('IRC وارد شد؛ نوع تأمین‌کننده و موجودی را در سامانه بررسی کنید');
      });
      make('رد فاکتور و بعدی',()=>{state.skipped[inv.id||state.index]='manual skip';advance()});
      make('علامت بررسی‌شده و بعدی',()=>{state.done[inv.id||state.index]=new Date().toISOString();advance()});
      make('قبلی',()=>{state.index=Math.max(0,state.index-1);persist();render()});
    }
    $('ip-load').onclick=()=>{
      try{
        const data=JSON.parse($('ip-import').value),arr=Array.isArray(data)?data:data.invoices;
        requireThat(Array.isArray(arr)&&arr.every(x=>x&&x.number&&Array.isArray(x.items)),'ساختار JSON باید invoices شامل number و items باشد');
        state={invoices:arr,index:0,done:{},skipped:{}};persist();render();
      }catch(e){alert('JSON نامعتبر: '+e.message)}
    };
    $('ip-close').onclick=()=>panel.remove();
    render();
  }
  window.IMEDPriorities.openManualPDFQueue=openManualPDFQueue;
  if(location.pathname.toLowerCase()===form.toLowerCase()){
    const b=document.createElement('button');b.type='button';b.textContent='▤ صف دستی PDF';b.onclick=openManualPDFQueue;controls.append(b);
  }
})();