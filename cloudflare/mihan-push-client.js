(()=>{'use strict';
const E=id=>document.getElementById(id),status=t=>E('mihanPushStatus').textContent=t,enable=E('mihanPushEnable'),test=E('mihanPushTest'),disable=E('mihanPushDisable');
if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){status('اعلان در این مرورگر پشتیبانی نمی‌شود. هشدار قرمز سایت فعال است.');return}
const swUrl='/api/mihan-push-sw',apiUrl='/api/mihan-push';let reg;
const call=async (action,endpoint)=>{const r=await fetch(apiUrl,{credentials:'same-origin',cache:'no-store',...(action?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,endpoint})}:{})});const j=await r.json();if(!r.ok)throw Error(j.error||'ارتباط ناموفق');return j};
async function registration(){
 if(!reg)reg=await navigator.serviceWorker.register(swUrl);
 if(reg.active)return reg;
 const worker=reg.installing||reg.waiting;
 if(!worker)throw Error('فعال‌سازی مرورگر کامل نشد.');
 await new Promise((resolve,reject)=>{const done=()=>{if(worker.state==='activated'){worker.removeEventListener('statechange',done);resolve()}else if(worker.state==='redundant'){worker.removeEventListener('statechange',done);reject(Error('فعال‌سازی مرورگر ناموفق بود.'))}};worker.addEventListener('statechange',done);done();});
 return reg;
}
function buttons(on){enable.disabled=on;test.disabled=!on;disable.disabled=!on}
async function refresh(){try{const existing=await navigator.serviceWorker.getRegistration(new URL(swUrl,location.href).href);if(existing){reg=existing;const sub=await reg.pushManager.getSubscription();if(sub){try{await call('status',sub.endpoint);buttons(true);status('اعلان آیمد برای این دستگاه فعال است.');return}catch{}}}buttons(false);status('اعلان هنوز فعال نیست؛ یک‌بار مجوز بدهید.')}catch(e){buttons(false);status(e.message)}}
enable.onclick=async()=>{enable.disabled=true;try{if(await Notification.requestPermission()!=='granted')throw Error('اجازه اعلان در مرورگر داده نشد.');const {key}=await call();const r=await registration();let sub=await r.pushManager.getSubscription();if(!sub){const bytes=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(key.length/4)*4,'=')),x=>x.charCodeAt(0));sub=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});}await call('subscribe',sub.endpoint);buttons(true);status('اعلان فعال شد. برای اطمینان، تست اعلان را بزنید.')}catch(e){buttons(false);status('فعال نشد: '+e.message)}};
test.onclick=async()=>{test.disabled=true;try{const sub=await reg.pushManager.getSubscription();if(!sub)throw Error('اشتراک یافت نشد.');const j=await call('test',sub.endpoint);status(j.accepted?'سرویس مرورگر اعلان را پذیرفت؛ نمایش آن روی گوشی را بررسی کنید.':'ارسال آزمایشی ناموفق بود. کد '+j.status)}catch(e){status(e.message)}finally{test.disabled=false}};
disable.onclick=async()=>{disable.disabled=true;try{const sub=await reg.pushManager.getSubscription();if(sub){await call('unsubscribe',sub.endpoint);await sub.unsubscribe()}buttons(false);status('اعلان این دستگاه خاموش شد.')}catch(e){status(e.message);disable.disabled=false}};
refresh();
})();