// ==UserScript==
// @name         IMED PDF Priorities
// @namespace    https://github.com/mahdi2028git/imed-manager
// @version      0.2.0
// @description  Invoice queue, IRC search, skip and resume; no automatic issuance
// @match        https://register.imed.ir/SaleDistribution/Dist/Dist_QuotaDistribution.aspx*
// @grant        none
// ==/UserScript==
(() => {
'use strict';
if (document.getElementById('imed-pdf-priorities')) return;
const KEY='imed-pdf-priorities-v2';
const read=()=>{try{return JSON.parse(localStorage.getItem(KEY))||{invoices:[],index:0,done:{},skipped:{}}}catch{return {invoices:[],index:0,done:{},skipped:{}}}};
let state=read();const save=()=>localStorage.setItem(KEY,JSON.stringify(state));
const panel=document.createElement('aside');panel.id='imed-pdf-priorities';
panel.style.cssText='position:fixed;z-index:2147483647;top:12px;right:12px;width:345px;max-height:85vh;overflow:auto;background:white;color:#123;padding:14px;border:2px solid #246;border-radius:9px;font:13px Tahoma;direction:rtl;box-shadow:0 4px 16px #555';
panel.innerHTML='<strong>IMED PDF Priorities v0.2</strong><p id="ip-status"></p><p id="ip-item"></p><div id="ip-actions"></div><textarea id="ip-import" rows="3" style="width:98%" placeholder="JSON فاکتورها را اینجا وارد کنید"></textarea><button id="ip-load">بارگذاری JSON</button><button id="ip-close">بستن</button><p style="font-size:11px">ثبت نهایی خودکار نیست. موجودی و کد انبار باید در سامانه تأیید شوند.</p>';
document.body.appendChild(panel);
const $=id=>panel.querySelector('#'+id);
const current=()=>state.invoices[state.index];
function advance(){state.index++;save();render()}
function render(){
const inv=current();$('ip-status').textContent='فاکتور '+(state.index+1)+' از '+state.invoices.length+' | رد شده: '+Object.keys(state.skipped).length+' | انجام‌شده: '+Object.keys(state.done).length;
$('ip-item').textContent=inv?('شماره '+inv.number+' | '+(inv.date||'تاریخ نامشخص')+' | '+(inv.items||[]).length+' قلم'):'صف خالی یا تمام شده';
const a=$('ip-actions');a.replaceChildren();if(!inv)return;
const make=(name,fn)=>{const b=document.createElement('button');b.textContent=name;b.style.margin='3px';b.onclick=fn;a.append(b)};
make('جستجوی IRC اول',()=>{const item=(inv.items||[]).find(x=>/^\d{16}$/.test(String(x.irc||'')));if(!item)return alert('IRC معتبر نیست');const field=document.querySelector('#ctl00_MainContent_txt_IRC');if(!field)return alert('فیلد IRC پیدا نشد');field.value=item.irc;field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));alert('IRC وارد شد؛ جستجو و موجودی را در صفحه بررسی کنید')});
make('رد فاکتور و بعدی',()=>{state.skipped[inv.id||state.index]='manual skip';advance()});
make('علامت بررسی‌شده و بعدی',()=>{state.done[inv.id||state.index]=new Date().toISOString();advance()});
make('قبلی',()=>{state.index=Math.max(0,state.index-1);save();render()});
}
$('ip-load').onclick=()=>{try{const data=JSON.parse($('ip-import').value);const arr=Array.isArray(data)?data:data.invoices;if(!Array.isArray(arr)||!arr.every(x=>x&&x.number&&Array.isArray(x.items)))throw Error('ساختار JSON باید invoices شامل number و items باشد');state={invoices:arr,index:0,done:{},skipped:{}};save();render()}catch(e){alert('JSON نامعتبر: '+e.message)}};
$('ip-close').onclick=()=>panel.remove();
render();
})();