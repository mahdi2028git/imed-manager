// IMED Manager Cloudflare Worker API (JavaScript, D1)
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const cookie=(request,name)=>request.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
async function actor(request,env){
 const sid=cookie(request,'imed_session');
 if(!sid||!/^[-_a-zA-Z0-9]{20,256}$/.test(sid))return null;
 return env.DB.prepare("SELECT u.id,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=? AND s.expires_at>?").bind(await sha256(sid),Date.now()).first();
}
const str=x=>String(x??'').trim();
const hex=a=>Array.from(a,x=>x.toString(16).padStart(2,'0')).join('');
async function sha256(v){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))))}
async function pbkdf(password,salt){const enc=new TextEncoder();const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);return hex(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:310000,hash:'SHA-256'},key,256)))}
const num=x=>{const raw=String(x??'').trim().replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[,،\s]/g,'');if(!raw)return null;const n=Number(raw);return Number.isFinite(n)?n:null};
export async function api(request,env){
 const u=new URL(request.url);
 if(!u.pathname.startsWith('/api/'))return null;
 if(!env.DB)return json({error:'D1 binding unavailable'},503);
 // Invitation registration: only an authenticated administrator can issue an invite.
 if(u.pathname==='/api/admin/users'&&request.method==='GET'){
  const admin=await actor(request,env);
  if(!admin||admin.role!=='admin')return json({error:'دسترسی مدیر لازم است'},403);
  const rows=await env.DB.prepare('SELECT id,email,role,created_at FROM users ORDER BY id').all();
  return json({ok:true,users:rows.results});
 }
 if(u.pathname==='/api/admin/invitations'&&request.method==='POST'){
  const admin=await actor(request,env);
  if(!admin||admin.role!=='admin')return json({error:'دسترسی مدیر لازم است'},403);
  let p;try{p=await request.json()}catch{return json({error:'درخواست نامعتبر'},400)}
  const email=str(p.email).toLowerCase(),role=p.role==='admin'?'admin':'viewer';
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return json({error:'ایمیل نامعتبر'},400);
  const exists=await env.DB.prepare('SELECT id FROM users WHERE lower(email)=?').bind(email).first();
  if(exists)return json({error:'این کاربر قبلاً ثبت شده است'},409);
  const token=hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS user_invitations(token_hash TEXT PRIMARY KEY,email TEXT NOT NULL,role TEXT NOT NULL,expires_at INTEGER NOT NULL,created_by INTEGER NOT NULL)").run();
  await env.DB.prepare('INSERT INTO user_invitations(token_hash,email,role,expires_at,created_by) VALUES(?,?,?,?,?)').bind(await sha256(token),email,role,Date.now()+900000,admin.id).run();
  const url=new URL('/users.html',u.origin);url.searchParams.set('invite',token);
  return json({ok:true,url:url.toString(),expires_in_seconds:900});
 }
 if(u.pathname==='/api/invitations/verify'&&request.method==='POST'){
  let p;try{p=await request.json()}catch{return json({error:'درخواست نامعتبر'},400)}
  if(!/^[a-f0-9]{64}$/.test(str(p.token)))return json({error:'لینک نامعتبر'},400);
  const row=await env.DB.prepare('SELECT email,role FROM user_invitations WHERE token_hash=? AND expires_at>?').bind(await sha256(p.token),Date.now()).first().catch(()=>null);
  return row?json({ok:true,email:row.email,role:row.role}):json({error:'لینک منقضی یا استفاده شده است'},404);
 }
 if(u.pathname==='/api/invitations/accept'&&request.method==='POST'){
  let p;try{p=await request.json()}catch{return json({error:'درخواست نامعتبر'},400)}
  const token=str(p.token),hash=str(p.password_hash).toLowerCase(),salt=str(p.password_salt);
  if(!/^[a-f0-9]{64}$/.test(token)||!/^[a-f0-9]{64}$/.test(hash)||!/^[a-f0-9]{32,128}$/.test(salt))return json({error:'داده نامعتبر'},400);
  const key=await sha256(token);
  const now=Date.now();
  // D1 batch is atomic: do not consume the invitation if account creation fails.
  let results;try{results=await env.DB.batch([
   env.DB.prepare('INSERT INTO users(email,password_hash,password_salt,role) SELECT email,?,?,role FROM user_invitations WHERE token_hash=? AND expires_at>?').bind(hash,salt,key,now),
   env.DB.prepare('DELETE FROM user_invitations WHERE token_hash=? AND expires_at>?').bind(key,now)
  ]);}catch(e){return json({error:'ثبت حساب انجام نشد؛ ممکن است ایمیل قبلاً ثبت شده باشد. لینک در صورت اعتبار همچنان قابل استفاده است.'},409);}
  if(Number(results[0]?.meta?.changes)!==1)return json({error:'لینک منقضی یا استفاده شده است'},404);
  return json({ok:true});
 }
 if(u.pathname==='/api/password-reset/request'&&request.method==='POST'){
  let p;try{p=await request.json()}catch{return json({error:'درخواست نامعتبر'},400)}
  const email=str(p.email).toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return json({error:'ایمیل نامعتبر'},400);
  if(!env.RESET_EMAIL_API_KEY||!env.RESET_EMAIL_FROM)return json({error:'ارسال ایمیل بازیابی هنوز روی سرور پیکربندی نشده است.',code:'RESET_EMAIL_NOT_CONFIGURED'},503);
  const account=await env.DB.prepare('SELECT id FROM users WHERE lower(email)=?').bind(email).first();
  if(account){
   const token=hex(crypto.getRandomValues(new Uint8Array(32)));
   const key='reset_'+await sha256(token);
   await env.DB.prepare("DELETE FROM sessions WHERE user_id=? AND id LIKE 'reset_%'").bind(account.id).run();
   await env.DB.prepare('INSERT INTO sessions(id,user_id,expires_at) VALUES(?,?,?)').bind(key,account.id,Date.now()+900000).run();
   const link=new URL('/',u.origin);link.searchParams.set('reset',token);
   const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{'Authorization':'Bearer '+env.RESET_EMAIL_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.RESET_EMAIL_FROM,to:[email],subject:'بازیابی رمز IMED Manager',text:'برای تنظیم رمز جدید، این لینک را طی ۱۵ دقیقه باز کنید:\\n'+link.toString()})});
   if(!response.ok){console.error('RESET_MAIL_SEND_FAILED',response.status);await env.DB.prepare('DELETE FROM sessions WHERE id=?').bind(key).run();return json({error:'ارسال ایمیل بازیابی با مشکل مواجه شد'},503)}
  }
  return json({ok:true,message:'اگر این ایمیل حساب داشته باشد، لینک بازیابی ارسال می‌شود.'});
 }
 if(u.pathname==='/api/password-reset/verify'&&request.method==='POST'){
  let p;try{p=await request.json()}catch{return json({error:'درخواست نامعتبر'},400)}
  const token=str(p.token);
  if(!/^[a-f0-9]{64}$/.test(token))return json({error:'لینک بازیابی نامعتبر است'},400);
  const row=await env.DB.prepare('SELECT u.password_salt FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=? AND s.expires_at>?').bind('reset_'+await sha256(token),Date.now()).first();
  if(!row)return json({error:'لینک بازیابی منقضی یا استفاده شده است'},400);
  return json({ok:true,salt:row.password_salt,iterations:310000});
 }
 if(u.pathname==='/api/password-reset/confirm'&&request.method==='POST'){
  let p;try{p=await request.json()}catch{return json({error:'درخواست نامعتبر'},400)}
  const token=str(p.token),hash=str(p.password_hash).toLowerCase();
  if(!/^[a-f0-9]{64}$/.test(token)||!/^[a-f0-9]{64}$/.test(hash))return json({error:'درخواست نامعتبر'},400);
  const key='reset_'+await sha256(token);
  const row=await env.DB.prepare('DELETE FROM sessions WHERE id=? AND expires_at>? RETURNING user_id').bind(key,Date.now()).first();
  if(!row)return json({error:'لینک بازیابی منقضی یا استفاده شده است'},400);
  await env.DB.prepare('UPDATE users SET password_hash=? WHERE id=?').bind(hash,row.user_id).run();
  await env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(row.user_id).run();
  return json({ok:true,message:'رمز عبور تغییر کرد. اکنون وارد شوید.'});
 }
 if(u.pathname==='/api/login/challenge'&&request.method==='POST'){
  let p;try{p=await request.json()}catch{return json({error:'درخواست نامعتبر'},400)}
  const email=str(p.email).toLowerCase();
  if(!email||email.length>254)return json({error:'درخواست نامعتبر'},400);
  const account=await env.DB.prepare('SELECT id,password_salt FROM users WHERE lower(email)=?').bind(email).first();
  if(!account)return json({error:'نام کاربری یا رمز عبور نامعتبر'},401);
  const nonce=hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at<?').bind(Date.now()).run();
  await env.DB.prepare('INSERT INTO sessions(id,user_id,expires_at) VALUES(?,?,?)').bind('challenge_'+nonce,account.id,Date.now()+300000).run();
  return json({ok:true,salt:account.password_salt,nonce,iterations:310000});
 }
 if(u.pathname==='/api/login'&&request.method==='POST'){
  let p;try{p=await request.json()}catch{return json({error:'درخواست نامعتبر'},400)}
  const email=str(p.email).toLowerCase(),nonce=str(p.nonce),proof=str(p.proof).toLowerCase();
  if(!email||!/^([a-f0-9]{64})$/.test(nonce)||!/^([a-f0-9]{64})$/.test(proof))return json({error:'درخواست نامعتبر'},400);
  const account=await env.DB.prepare('SELECT id,password_hash,role FROM users WHERE lower(email)=?').bind(email).first();
  if(!account)return json({error:'نام کاربری یا رمز عبور نامعتبر'},401);
  const challenge=await env.DB.prepare('DELETE FROM sessions WHERE id=? AND user_id=? AND expires_at>? RETURNING id').bind('challenge_'+nonce,account.id,Date.now()).first();
  if(!challenge)return json({error:'درخواست ورود منقضی شده؛ دوباره تلاش کنید'},401);
  const key=await crypto.subtle.importKey('raw',Uint8Array.from(account.password_hash.match(/../g),h=>parseInt(h,16)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const expected=hex(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(nonce))));
  let diff=0;for(let i=0;i<64;i++)diff|=expected.charCodeAt(i)^proof.charCodeAt(i);
  if(diff)return json({error:'نام کاربری یا رمز عبور نامعتبر'},401);
  const sid=hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare('INSERT INTO sessions(id,user_id,expires_at) VALUES(?,?,?)').bind(await sha256(sid),account.id,Date.now()+28800000).run();
  const response=json({ok:true,role:account.role});
  response.headers.set('set-cookie','imed_session='+sid+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800');
  return response;
 }
 if(u.pathname==='/api/logout'&&request.method==='POST'){
  const sid=cookie(request,'imed_session');
  if(sid)await env.DB.prepare('DELETE FROM sessions WHERE id=?').bind(await sha256(sid)).run();
  const response=json({ok:true});response.headers.set('set-cookie','imed_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');return response;
 }
 const user=await actor(request,env);
 if(!user)return json({error:'برای ذخیره ابری ابتدا وارد حساب مدیریت شوید.'},401);
 if(u.pathname==='/api/session'&&request.method==='GET')return json({ok:true,role:user.role});
 if(u.pathname==='/api/stats'&&request.method==='GET'){
  const [stock,documents]=await Promise.all([env.DB.prepare('SELECT COUNT(*) n FROM imed_virtual_stock_rows').first(),env.DB.prepare('SELECT COUNT(*) n FROM sepidar_documents').first()]);
  return json({ok:true,stock:stock.n,documents:documents.n});
 }
 if(u.pathname==='/api/import'&&request.method==='POST'){
  if(user.role!=='admin')return json({error:'دسترسی نوشتن ندارید'},403);
  if(Number(request.headers.get('content-length')||0)>200000)return json({error:'بسته بیش از حد بزرگ است'},413);
  let p;try{p=await request.json()}catch{return json({error:'JSON نامعتبر'},400)}
  const kind=p.kind;
  if(!['virtual_stock','sepidar'].includes(kind)||!Array.isArray(p.rows)||p.rows.length>25||!p.rows.length||!/^([a-f0-9]{64})$/.test(p.hash||''))return json({error:'بسته نامعتبر'},400);
  const filename=str(p.filename).slice(0,200);
  const batchType=kind==='virtual_stock'?'virtual_stock':'sales';
  await env.DB.prepare("INSERT OR IGNORE INTO imed_import_batches(source_type,filename,content_hash,status) VALUES(?,?,?,'pending')").bind(batchType,filename,p.hash).run();
  const batch=await env.DB.prepare('SELECT id FROM imed_import_batches WHERE source_type=? AND content_hash=?').bind(batchType,p.hash).first();
  const statements=[];let invalid=0;
  for(const r of p.rows){
   const sourceRow=num(r.source_row);
   if(!Number.isInteger(sourceRow)||sourceRow<1){invalid++;continue}
   if(kind==='sepidar'){
    const qty=num(r.quantity);
    if(!str(r.document_type)||!str(r.document_no)||!str(r.item_name)||qty===null||qty<=0){invalid++;continue}
    statements.push(env.DB.prepare("INSERT OR IGNORE INTO sepidar_documents(import_batch_id,source_row,source_file,document_type,document_no,document_date,product_code,irc,item_name,quantity,customer_name,warehouse_name,unit_price,total_price,raw_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(batch.id,sourceRow,filename,str(r.document_type),str(r.document_no),str(r.document_date),str(r.product_code),str(r.irc),str(r.item_name),qty,str(r.customer_name),str(r.warehouse_name),num(r.unit_price),num(r.total_price),JSON.stringify(r)));
   }else{
    const remaining=num(r.remaining);
    if(!str(r.inventory_code)||remaining===null||remaining<0){invalid++;continue}
    statements.push(env.DB.prepare("INSERT INTO imed_virtual_stock_rows(source_row,irc,inventory_code,provider_type,product_name,virtual_stock_qty,raw_json,entry_date,main_group,sub_group,persian_distinction,legal_company,country_of_origin,primary_supplier,model,distributed_qty,initial_qty,distribution_issuer,batch_number) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM imed_virtual_stock_rows WHERE json_extract(raw_json,'$.import_batch_id')=? AND source_row=?)").bind(sourceRow,str(r.irc),str(r.inventory_code),str(r.provider_type),str(r.product_name),remaining,JSON.stringify({...r,import_batch_id:batch.id}),str(r.entry_date),str(r.main_group),str(r.sub_group),str(r.persian_distinction),str(r.legal_company),str(r.country_of_origin),str(r.primary_supplier),str(r.model),num(r.distributed_qty),num(r.initial_qty),str(r.distribution_issuer),str(r.batch_number),batch.id,sourceRow));
   }
  }
  if(statements.length)await env.DB.batch(statements);
  await env.DB.prepare("UPDATE imed_import_batches SET record_count=(SELECT COUNT(*) FROM "+(kind==='sepidar'?'sepidar_documents WHERE import_batch_id=?':"imed_virtual_stock_rows WHERE json_extract(raw_json,'$.import_batch_id')=?")+") WHERE id=?").bind(batch.id,batch.id).run();
  return json({ok:true,processed:statements.length,invalid,batch_id:batch.id});
 }
 return json({error:'Not found'},404);
}
