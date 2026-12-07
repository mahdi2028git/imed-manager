// IMED Manager: network-first, purge legacy offline caches
const VERSION='imed-manager-2026-12-07-two-inputs';
self.addEventListener('install',event=>{self.skipWaiting()});
self.addEventListener('activate',event=>{event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.map(key=>caches.delete(key)));await self.clients.claim()})())});
self.addEventListener('fetch',event=>{const req=event.request;if(req.method!=='GET'||new URL(req.url).origin!==self.location.origin)return;event.respondWith(fetch(new Request(req,{cache:'no-store'})).catch(()=>new Response('اتصال اینترنت را بررسی کنید و صفحه را دوباره بارگذاری کنید.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})))});
