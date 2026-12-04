# IMED Manager — Static frontend

این پوشه نسخه HTML/CSS/JavaScript استخراج‌شده از رابط Worker است.

- `index.html`: ساختار HTML
- `css/style.css`: استایل و واکنش‌گرایی
- `js/app.js`: منوها، فرم‌ها و درخواست‌های API

برای GitHub Pages: Settings → Pages → Deploy from a branch → `feature/imed-manager-v2-auth` → `/docs`.

**محدودیت:** این نسخه همان رابط اصلی را حفظ می‌کند اما `js/app.js` برای ورود و داده‌ها به مسیرهای `/api/*` نیاز دارد. GitHub Pages بک‌اند اجرا نمی‌کند؛ بنابراین تا اتصال API مناسب، ورود و داده‌های زنده در GitHub Pages کار نمی‌کنند. فایل اصلی `v3/worker.js` بدون تغییر باقی مانده است.
