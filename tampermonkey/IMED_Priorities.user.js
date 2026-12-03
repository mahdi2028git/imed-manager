// ==UserScript==
// @name         IMED Priorities - PDF 453
// @namespace    https://github.com/mahdi2028git/imed-manager
// @version      0.1.0
// @description  Priority queue for IMED invoice review; safe manual confirmation.
// @match        https://register.imed.ir/SaleDistribution/Dist/Dist_QuotaDistribution.aspx*
// @grant        none
// ==/UserScript==
(function () {
  'use strict';
  const KEY = 'imed-priorities-453-v1';
  // Verified first three invoice positions from the supplied 453-invoice PDF.
  // Remaining PDF entries must be imported before full-batch use.
  const initial = [
    {position:1, invoice:'1228', year:'1403', date:'1403/09/29'},
    {position:2, invoice:'1280', year:'1403', date:'1403/10/08'},
    {position:3, invoice:'1257', year:'1403', date:'1403/10/03'}
  ];
  const read = () => { try { const v=JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : initial; } catch { return initial; } };
  let queue = read();
  let index = 0;
  const panel = document.createElement('div');
  panel.style.cssText='position:fixed;bottom:12px;left:12px;z-index:2147483647;background:#10263b;color:white;padding:14px;border-radius:10px;font:14px sans-serif;max-width:320px;box-shadow:0 4px 16px #0007;direction:rtl';
  panel.innerHTML='<strong>IMED Priorities</strong><p id="imed-priority-status"></p><button id="imed-priority-next">بعدی</button> <button id="imed-priority-skip">رد کردن</button> <button id="imed-priority-import">ورود صف JSON</button><p style="font-size:11px">بدون ثبت خودکار یا ارسال نهایی؛ موجودی زنده و ثبت قبلی باید بررسی شوند.</p>';
  document.body.appendChild(panel);
  const status=panel.querySelector('#imed-priority-status');
  const render=()=>{const item=queue[index];status.textContent=item ? 'موقعیت '+(index+1)+' از '+queue.length+' | فاکتور '+item.invoice+' | '+(item.date||'تاریخ نامشخص') : 'صف تمام شد';};
  panel.querySelector('#imed-priority-next').onclick=()=>{index=Math.min(index+1,queue.length);render();};
  panel.querySelector('#imed-priority-skip').onclick=()=>{index=Math.min(index+1,queue.length);render();};
  panel.querySelector('#imed-priority-import').onclick=()=>{
    const raw=prompt('آرایه JSON با فیلد invoice و در صورت امکان date/year را وارد کنید');
    if(raw===null)return;
    try {const parsed=JSON.parse(raw);if(!Array.isArray(parsed)||!parsed.length||!parsed.every(x=>x&&String(x.invoice||'').trim()))throw Error('invalid');queue=parsed;index=0;localStorage.setItem(KEY,JSON.stringify(queue));render();}catch{alert('ساختار JSON معتبر نیست');}
  };
  window.IMEDPriorities={getQueue:()=>queue.slice(),current:()=>queue[index]||null,next:()=>{index++;render();}};
  render();
})();