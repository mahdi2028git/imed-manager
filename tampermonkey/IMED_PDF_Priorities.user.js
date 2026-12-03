// ==UserScript==
// @name         IMED PDF Priorities
// @namespace    https://github.com/mahdi2028git/imed-manager
// @version      0.1.0
// @description  IMED invoice priority assistant; read-only test mode
// @match        https://register.imed.ir/SaleDistribution/Dist/Dist_QuotaDistribution.aspx*
// @grant        none
// ==/UserScript==
(function () {
  'use strict';
  if (document.getElementById('imed-pdf-priorities')) return;
  const panel = document.createElement('aside');
  panel.id = 'imed-pdf-priorities';
  panel.style.cssText = 'position:fixed;z-index:2147483647;top:15px;right:15px;background:#fff;color:#123;padding:14px;border:2px solid #246;border-radius:10px;max-width:330px;font:14px Tahoma;direction:rtl;box-shadow:0 3px 14px #777';
  const title = document.createElement('strong');
  title.textContent = 'IMED PDF Priorities — نسخه آزمایشی';
  const message = document.createElement('p');
  message.textContent = 'این نسخه فقط پنل تست است. داده‌های ۴۵۳ فاکتور هنوز داخل اسکریپت قرار نگرفته‌اند؛ جستجو، ذخیره موقت و ثبت نهایی غیرفعال‌اند.';
  const close = document.createElement('button');
  close.textContent = 'بستن';
  close.addEventListener('click', () => panel.remove());
  panel.append(title, message, close);
  document.body.appendChild(panel);
})();
