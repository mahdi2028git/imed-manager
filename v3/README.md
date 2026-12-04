# IMED Manager v3 — داشبورد جدید

## نسخه Cloudflare
- Worker: `imed-manager-v3`
- URL: https://imed-manager-v3.mahdigithub28.workers.dev
- D1: `imed-manager-v3-db` (مستقل از دیتابیس قدیمی)
- سورس **منتشرشده**: `v3/worker.js`؛ فایل‌های `src/` نمونه اولیه Vue هستند و در استقرار فعلی استفاده نمی‌شوند.
- برنچ تست: `feature/imed-manager-v2-auth`، بدون Merge به main.

## ماژول‌های موجود
ورود مدیر، داشبورد آماری، نمایش و جست‌وجوی فاکتورها، انبار مجازی، ردیف‌های تطبیق، گیرندگان، وضعیت ثبت/XML، گزارش عملیات، تنظیمات و خروجی CSV فاکتورها. تمامی APIهای داده فقط با نشست معتبر مدیر پاسخ می‌دهند.

## محدودیت‌های مهم
- هنوز حساب مدیر ساخته نشده؛ **رمز پیش‌فرض وجود ندارد** و ثبت‌نام عمومی بسته است.
- هنوز اطلاعات واقعی به دیتابیس جدید منتقل نشده‌اند؛ جداول خالی‌اند.
- واردکردن Excel/CSV، ویرایش، همگام‌سازی IMED، تولید عملیاتی XML، ثبت نهایی، آپلود پیوست و سیستم لاگ واقعی هنوز پیاده‌سازی نشده‌اند.
- برای Production: ساخت امن مدیر، محدودیت تلاش ورود، تست امنیتی و عملیاتی، پشتیبان‌گیری، CSRF برای عملیات نوشتنی و تست end-to-end لازم است.
- دیتابیس قدیمی حفظ شده؛ Pages و Worker قدیمی Cloudflare حذف شده‌اند.
- اکستنشن قدیمی و داده‌های سپیدار دست‌نخورده‌اند.

## استقرار
Cloudflare Worker با سورس `v3/worker.js` و D1 binding با نام `DB`. تنظیمات `v3/wrangler.jsonc` با Worker و شناسه D1 واقعی یکسان شده است. در Cloudflare Workers Builds، ریپازیتوری `mahdi2028git/imed-manager`، برنچ `feature/imed-manager-v2-auth` و Root directory برابر `v3` را انتخاب کنید؛ Build command را `npm run check` و Deploy command را `npm run deploy` بگذارید. نصب وابستگی‌ها با `npm install` انجام می‌شود. در صورت استفاده از GitHub Actions باید `CLOUDFLARE_API_TOKEN` و `CLOUDFLARE_ACCOUNT_ID` به صورت Secrets تنظیم شوند؛ هیچ توکنی در مخزن قرار ندهید. **اتصال خودکار GitHub به Cloudflare هنوز فعال نشده و باید از طریق Workers Builds تکمیل شود.** GitHub Pages را برای این پروژه فعال نکنید.
