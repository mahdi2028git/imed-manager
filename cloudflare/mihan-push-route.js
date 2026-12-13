// Device-specific Web Push for the incoming IMED review; no invoice data in push payloads.
const mihanPushSW="self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));\nself.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));\nself.addEventListener('push',e=>e.waitUntil(self.registration.showNotification('آیمد | هشدار سند دریافتی',{body:'سند مشابه قبلی شناسایی شده یا اعلان آزمایشی ارسال شده است. قبل از تأیید، اسناد دریافتی را بررسی کنید.',tag:'mihan-inbound-warning',renotify:true})));\nself.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{const url=new URL('../matching?tab=inboundTab',self.registration.scope).href;const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});const c=clients.find(x=>x.url===url);if(c)return c.focus();return self.clients.openWindow(url)})())});";
const mihan64=a=>btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const mihanRead64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
const mihanPushPublic=j=>mihan64(Uint8Array.from([4,...mihanRead64(j.x),...mihanRead64(j.y)]));
function mihanPushEndpoint(v){
 if(typeof v!=='string'||v.length>2048)return null;
 try{const u=new URL(v);if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||u.search)return null;
 const h=u.hostname;
 if(h==='fcm.googleapis.com'&&/^\/(fcm\/send|wp)\/[^/]+$/.test(u.pathname))return u;
 if(h==='updates.push.services.mozilla.com'&&/^\/wpush\/v[12]\/[^/]+$/.test(u.pathname))return u;
 if((h==='web.push.apple.com'||h.endsWith('.push.apple.com'))&&u.pathname.length>10)return u;
 return null}catch{return null}
}
async function mihanPushSend(env,endpoint){
 const u=mihanPushEndpoint(endpoint);if(!u)return 400;
 const jwk=JSON.parse(env.MIHAN_PUSH_JWK),key=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']),enc=new TextEncoder();
 const jwt=mihan64(enc.encode(JSON.stringify({typ:'JWT',alg:'ES256'})))+'.'+mihan64(enc.encode(JSON.stringify({aud:u.origin,exp:Math.floor(Date.now()/1000)+3600,sub:'mailto:support@notify.meditoos.ir'})));
 const sig=mihan64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,enc.encode(jwt)));
 let status=0;try{const r=await fetch(u.href,{method:'POST',redirect:'error',headers:{Authorization:'vapid t='+jwt+'.'+sig+', k='+mihanPushPublic(jwk),TTL:'3600',Urgency:'normal'},signal:AbortSignal.timeout(8000)});status=r.status;await r.body?.cancel()}catch{}
 if(status===404||status===410)await env.DB.batch([env.DB.prepare('DELETE FROM mihan_push_deliveries WHERE endpoint=?').bind(endpoint),env.DB.prepare('DELETE FROM mihan_push_devices WHERE endpoint=?').bind(endpoint)]);
 else await env.DB.prepare("UPDATE mihan_push_devices SET last_status=?,last_attempt=CURRENT_TIMESTAMP WHERE endpoint=?").bind(status,endpoint).run();
 return status;
}
async function mihanPushScan(env,send=mihanPushSend){
 if(!env.MIHAN_PUSH_JWK)return {devices:0,warnings:0,sent:0};
 const db=env.DB;
 const devices=(await db.prepare("SELECT d.endpoint FROM mihan_push_devices d JOIN users u ON u.id=d.user_id WHERE u.role='admin' LIMIT 20").all()).results;
 if(!devices.length)return {devices:0,warnings:0,sent:0};
 const docs=await simpleDocs(db),warnings=docs.filter(d=>d.status==='warning'&&!/^(?:تایید|تأیید|رد) سند توزیع توسط دریافت کننده$/.test(reviewNorm(d.official_status))).map(d=>d.document_no);
 if(!warnings.length)return {devices:devices.length,warnings:0,sent:0};
 const list=JSON.stringify(warnings);let sent=0;
 for(const {endpoint} of devices){
  const claim=crypto.randomUUID();
  await db.prepare("INSERT OR IGNORE INTO mihan_push_deliveries(endpoint,document_no) SELECT ?,value FROM json_each(?)").bind(endpoint,list).run();
  const claimed=await db.prepare("UPDATE mihan_push_deliveries SET state='sending',attempts=attempts+1,attempted_at=CURRENT_TIMESTAMP,claim=? WHERE endpoint=? AND document_no IN (SELECT value FROM json_each(?)) AND attempts<3 AND (state='pending' AND (attempted_at IS NULL OR attempted_at<datetime('now','-15 minutes')) OR state='sending' AND attempted_at<datetime('now','-30 minutes')) RETURNING document_no").bind(claim,endpoint,list).all();
  if(!claimed.results.length)continue;
  let status=0;try{status=await send(env,endpoint)}catch{}
  const ok=status>=200&&status<300;
  if(ok)sent++;
  await db.prepare("UPDATE mihan_push_deliveries SET state=?,claim=NULL WHERE endpoint=? AND claim=?").bind(ok?'sent':'pending',endpoint,claim).run();
 }
 return {devices:devices.length,warnings:warnings.length,sent};
}
async function mihanPushRoute(request,env){
 const u=new URL(request.url),user=await actor(request,env);
 if(!user||user.role!=='admin')return reviewJson({error:'ورود مدیر لازم است.'},403);
 if(u.pathname==='/api/mihan-push-sw'){
  if(request.method!=='GET')return new Response(null,{status:405});
  return new Response(mihanPushSW,{headers:{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
 }
 if(!env.MIHAN_PUSH_JWK)return reviewJson({error:'سرویس اعلان آماده نیست.'},503);
 if(request.method==='GET')return reviewJson({key:mihanPushPublic(JSON.parse(env.MIHAN_PUSH_JWK))});
 if(request.method!=='POST'||request.headers.get('origin')!==u.origin||!request.headers.get('content-type')?.startsWith('application/json'))return reviewJson({error:'درخواست نامعتبر.'},403);
 const raw=await request.text();if(raw.length>4096)return reviewJson({error:'حجم درخواست زیاد است.'},413);
 let b;try{b=JSON.parse(raw)}catch{return reviewJson({error:'درخواست نامعتبر.'},400)}
 const ep=mihanPushEndpoint(b.endpoint);if(!ep)return reviewJson({error:'اشتراک مرورگر معتبر نیست.'},400);
 const db=env.DB,endpoint=ep.href;
 if(b.action==='subscribe'){
  await db.prepare("INSERT OR IGNORE INTO mihan_push_devices(endpoint,user_id) SELECT ?,? WHERE (SELECT count(*) FROM mihan_push_devices)<20").bind(endpoint,user.id).run();
  const owner=await db.prepare("SELECT user_id FROM mihan_push_devices WHERE endpoint=?").bind(endpoint).first();
  if(!owner||Number(owner.user_id)!==Number(user.id))return reviewJson({error:'ثبت دستگاه ممکن نیست؛ سقف دستگاه‌ها یا مالکیت اشتراک را بررسی کنید.'},409);
  return reviewJson({ok:true});
 }
 const owner=await db.prepare("SELECT user_id FROM mihan_push_devices WHERE endpoint=?").bind(endpoint).first();
 if(!owner||Number(owner.user_id)!==Number(user.id))return reviewJson({error:'اشتراک متعلق به این حساب نیست یا ثبت نشده است.'},403);
 if(b.action==='unsubscribe'){
  await db.batch([db.prepare("DELETE FROM mihan_push_deliveries WHERE endpoint=?").bind(endpoint),db.prepare("DELETE FROM mihan_push_devices WHERE endpoint=? AND user_id=?").bind(endpoint,user.id)]);
  return reviewJson({ok:true});
 }
 if(b.action==='status')return reviewJson({ok:true});
 if(b.action==='test'){
  const r=await db.prepare("UPDATE mihan_push_devices SET last_attempt=CURRENT_TIMESTAMP WHERE endpoint=? AND user_id=? AND (last_attempt IS NULL OR last_attempt<datetime('now','-1 minute'))").bind(endpoint,user.id).run();
  if(!r.meta.changes)return reviewJson({error:'برای ارسال آزمایشی بعدی یک دقیقه فاصله لازم است.'},429);
  const status=await mihanPushSend(env,endpoint);return reviewJson({accepted:status>=200&&status<300,status});
 }
 return reviewJson({error:'عملیات نامعتبر.'},400);
}
