// ==UserScript==
// @name IMED Priority One-Click Draft Queue
// @namespace https://github.com/mahdi2028git/imed-manager
// @version 0.2.1
// @description One-click prioritized invoice preparation with safe pause on server-save, duplicate, or ambiguous state; no final issuance
// @updateURL https://raw.githubusercontent.com/mahdi2028git/imed-manager/main/tampermonkey/IMED_Priority_Queue_Bridge.user.js
// @downloadURL https://raw.githubusercontent.com/mahdi2028git/imed-manager/main/tampermonkey/IMED_Priority_Queue_Bridge.user.js
// @match https://register.imed.ir/SaleDistribution/Dist/Dist_QuotaDistribution.aspx*
// @run-at document-idle
// @grant none
// ==/UserScript==
(() => {
  'use strict';
  if (window.__IMED_PRIORITY_BRIDGE_V2__) return;
  window.__IMED_PRIORITY_BRIDGE_V2__ = true;
  const KEY='IMED.priority.bridge.review.v2', RUN='IMED.priority.bridge.run.v2', MAX_WAIT=45000;
  const parse=raw=>{
    const a=JSON.parse(raw);
    if(!Array.isArray(a)||a.length>2000)throw Error('فایل JSON باید آرایه‌ای از حداکثر ۲۰۰۰ فاکتور باشد');
    const seen=new Set();
    return a.map((x,i)=>{
      const key=String(x.key||'').trim();
      if(!/^(97|98|99|400|401|402|403|403-1|403-2|404|405)_\d+$/.test(key)||seen.has(key))throw Error('کلید نامعتبر یا تکراری: '+i);
      seen.add(key);
      const q=Number(x.proposedQuantity);
      if(!Number.isSafeInteger(q)||q<=0)throw Error('مقدار پیشنهادی نامعتبر: '+key);
      if(!/^14\d\d\/\d\d\/\d\d$/.test(String(x.date||'')))throw Error('تاریخ نامعتبر: '+key);
      return {key,date:String(x.date),proposedQuantity:q,status:'REVIEW_ONLY'};
    }).sort((a,b)=>b.proposedQuantity-a.proposedQuantity||a.date.localeCompare(b.date)||a.key.localeCompare(b.key));
  };
  const read=()=>parse(localStorage.getItem(KEY)||'[]');
  const getRun=()=>{try{return JSON.parse(sessionStorage.getItem(RUN)||'null')}catch{return null}};
  const setRun=r=>sessionStorage.setItem(RUN,JSON.stringify(r));
  const importJson=raw=>{const a=parse(raw);localStorage.setItem(KEY,JSON.stringify(a));return {count:a.length,first:a[0]||null}};
  let tickTimer=null, watchdog=null, busy=false;
  const box=document.createElement('section');
  box.id='imed-priority-control';
  box.style.cssText='position:fixed;bottom:12px;left:12px;z-index:2147483640;background:#112a3a;color:white;padding:12px;border-radius:12px;box-shadow:0 6px 25px #0006;direction:rtl;font:13px Tahoma,Arial;max-width:330px;min-width:240px';
  const heading=document.createElement('div');heading.textContent='صف هوشمند آیمد | ذخیره موقت';heading.style.cssText='font-weight:bold;margin-bottom:8px';box.append(heading);
  const info=document.createElement('div');info.style.cssText='font-size:12px;margin:6px 0;white-space:pre-wrap';box.append(info);
  const status=document.createElement('div');status.style.cssText='font-size:11px;color:#c9e6ef;margin:7px 0';box.append(status);
  const controls=document.createElement('div');controls.style.cssText='display:flex;gap:6px;flex-wrap:wrap';box.append(controls);
  const btn=(name,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=name;b.style.cssText='background:#e2f4f3;color:#123;border:0;border-radius:6px;padding:8px;cursor:pointer';b.addEventListener('click',fn);controls.append(b);return b};
  const file=document.createElement('input');file.type='file';file.accept='.json,application/json';file.style.display='none';box.append(file);
  const log=(msg)=>{status.textContent=msg;console.info('[IMEDPriority]',msg)};
  const stop=(reason='متوقف شد')=>{clearTimeout(tickTimer);clearTimeout(watchdog);busy=false;const r=getRun()||{};setRun({...r,running:false,stage:reason});log(reason)};
  const preflight=()=>{
    if(location.hostname!=='register.imed.ir')throw Error('دامنه آیمد صحیح نیست');
    if(!window.IMED||typeof IMED.load!=='function'||typeof IMED.status!=='function')throw Error('اکستنشن اصلی IMED Type 2 فعال نیست');
    const a=read();if(!a.length)throw Error('ابتدا فایل JSON صف را انتخاب کنید');
    const st=IMED.status();
    if(st?.stage&&st.stage!=='not-started')throw Error('فرم/فاکتور قبلی فعال است؛ پاکسازی خودکار ممنوع');
    const draft=document.getElementById('ctl00_MainContent_GV_transfer');
    if(draft&&draft.querySelectorAll('input[type="checkbox"]').length)throw Error('ردیف پیش‌نویس موجود است؛ ابتدا وضعیت آن بررسی شود');
    const q=typeof IMED.unifiedQueue==='function'?IMED.unifiedQueue():[];
    const candidate=a[0],exact=q.find(x=>x.key===candidate.key&&x.date===candidate.date&&!x.registered&&!x.referenceOnly&&(Array.isArray(x.rows)?x.rows.length>0:Number(x.rows)>0));
    if(!exact)throw Error('اولین فاکتور در داده اصلی اکستنشن تطبیق دقیق و قابل اجرا ندارد: '+candidate.key);
    if(typeof IMED.saleDateReview==='function')console.info('Date review available');
    return {candidate,exact};
  };
  const step=()=>{
    if(busy)return;
    const run=getRun();if(!run?.running)return;
    busy=true;
    try{
      const st=IMED.status();
      if(st?.tempSave||String(st?.stage||'').includes('save'))return stop('ذخیره موقت درخواست شده؛ تا تأیید نتیجه سرور متوقف شد');
      const text=JSON.stringify(st);
      if(/error|duplicate|failed|blocked|نامعتبر|تکراری/i.test(text))return stop('خطا یا احتمال تکرار؛ بررسی لازم است');
      if(Date.now()-run.startedAt>MAX_WAIT)return stop('مهلت ۴۵ ثانیه‌ای گذشت؛ وضعیت نامشخص، ارسال مجدد ممنوع');
      const result=IMED.resume();
      log('در حال آماده‌سازی '+run.key+' | '+String(result).slice(0,100));
      tickTimer=setTimeout(step,1500);
    }catch(e){stop('توقف ایمن: '+e.message)}
    finally{busy=false}
  };
  const start=()=>{
    try{
      if(getRun()?.running)throw Error('صف در حال اجراست');
      const {candidate,exact}=preflight();
      const result=IMED.load(exact.key);
      if(result===null)throw Error('هیچ ردیف قابل تخصیص پیدا نشد');
      setRun({running:true,key:candidate.key,startedAt:Date.now(),stage:'preparing'});
      log('شروع '+candidate.key+'؛ فقط تا مرز ذخیره موقت');
      tickTimer=setTimeout(step,1300);
      watchdog=setTimeout(()=>{if(getRun()?.running)stop('Watchdog: توقف امن پس از ۴۵ ثانیه')},MAX_WAIT+500);
    }catch(e){stop('شروع انجام نشد: '+e.message)}
  };
  btn('بارگذاری صف',()=>file.click());
  btn('▶ شروع',start);
  btn('■ توقف',()=>stop('توقف دستی؛ وضعیت فرم حفظ شد'));
  file.addEventListener('change',async()=>{
    try{const f=file.files?.[0];if(!f)return;const x=importJson(await f.text());log(x.count+' فاکتور بارگذاری شد')}catch(e){log('خطای فایل: '+e.message)}finally{file.value='';render()}
  });
  const render=()=>{try{const a=read();info.textContent=a.length?'اولویت اول: '+a[0].key+' | '+a[0].date+' | '+a[0].proposedQuantity.toLocaleString('fa-IR')+' عدد':'ابتدا JSON صف را بارگذاری کنید'}catch(e){info.textContent=e.message}};
  window.IMEDPriority=Object.freeze({importJson,inspect:()=>read(),next:()=>read()[0]||null,start,stop,status:getRun});
  const mount=()=>{document.body.append(box);render();if(getRun()?.running)stop('بارگذاری مجدد صفحه؛ وضعیت قبلی نیازمند بررسی است')};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
