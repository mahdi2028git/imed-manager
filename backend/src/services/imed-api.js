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
  const invitation=await env.DB.prepare('DELETE FROM user_invitations WHERE token_hash=? AND expires_at>? RETURNING email,role').bind(key,Date.now()).first().catch(()=>null);
  if(!invitation)return json({error:'لینک منقضی یا استفاده شده است'},404);
  await env.DB.prepare('INSERT INTO users(email,password_hash,password_salt,role) VALUES(?,?,?,?)').bind(invitation.email,hash,salt,invitation.role).run();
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

 // Append IMED inbound distribution documents; duplicate *document numbers* are skipped
 // as a group, while multiple product lines within one NEW document are preserved.
 if(u.pathname==='/api/imed-inbound'&&(request.method==='GET'||request.method==='POST')){
  if(user.role!=='admin')return json({error:'دسترسی مدیر لازم است'},403);
  const tables=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('mihan_inbound_lines','mihan_inbound_default_20261210')").all();
  const has=new Set(tables.results.map(x=>x.name));
  const inboundTable=has.has('mihan_inbound_lines')?'mihan_inbound_lines':has.has('mihan_inbound_default_20261210')?'mihan_inbound_default_20261210':null;
  if(!inboundTable)return json({error:'جدول اسناد دریافتی در این پایگاه موجود نیست؛ واردسازی متوقف شد'},503);
  if(request.method==='GET'){
   const rows=await env.DB.prepare("SELECT json_extract(payload,'$.document_no') AS document_no,COUNT(*) AS lines FROM "+inboundTable+" WHERE json_valid(payload)=1 AND json_extract(payload,'$.document_no') IS NOT NULL GROUP BY document_no ORDER BY document_no").all();
   return json({ok:true,documents:rows.results.map(x=>({document_no:x.document_no,lines:x.lines}))});
  }
  if(Number(request.headers.get('content-length')||0)>300000)return json({error:'حجم درخواست بیش از حد مجاز است'},413);
  let p;try{p=await request.json()}catch{return json({error:'ساختار JSON نادرست است'},400)}
  if(!Array.isArray(p.rows)||!p.rows.length||p.rows.length>100||!str(p.filename)||str(p.filename).length>200)
   return json({error:'۱ تا ۱۰۰ ردیف معتبر در هر بخش فایل لازم است'},400);
  const normDocument=x=>str(x).replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[\\s,،]/g,'');
  const groups=new Map(),errors=[];
  for(let i=0;i<p.rows.length;i++){
   const row=p.rows[i]||{},number=normDocument(row.document_no),qty=num(row.qty),price=num(row.unit_price_rial);
   if(!/^\\d{4,20}$/.test(number)||qty===null||qty<=0||!Number.isFinite(qty)||price!==null&&price<0){
    errors.push({row:i+1,reason:'شماره سند یا تعداد/فی نامعتبر'});continue;
   }
   if(!groups.has(number))groups.set(number,[]);
   groups.get(number).push({...row,document_no:number,qty,unit_price_rial:price,source_file:str(p.filename).slice(0,200)});
  }
  // Never partially import a document when a row within that document is invalid.
  if(errors.length)return json({error:'بعضی ردیف‌ها نامعتبرند؛ هیچ سندی ذخیره نشد',errors},422);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS mihan_inbound_document_registry(document_no TEXT PRIMARY KEY,import_hash TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  let importedDocuments=0,importedLines=0;const duplicates=[];
  for(const [documentNo,rows] of groups){
   const hash=await sha256(JSON.stringify({documentNo,rows:rows.map(r=>({
     document_no:r.document_no,irc:r.irc||'',qty:r.qty,model:r.model||'',product_name:r.product_name||'',unit_price_rial:r.unit_price_rial,issue_date:r.issue_date||'',distribution_date:r.distribution_date||''
   }))}));
   const prefix='imed_upload_'+hash.slice(0,24)+'_';
   const claim=env.DB.prepare("INSERT OR IGNORE INTO mihan_inbound_document_registry(document_no,import_hash) SELECT ?,? WHERE NOT EXISTS (SELECT 1 FROM "+inboundTable+" WHERE json_valid(payload)=1 AND json_extract(payload,'$.document_no')=? LIMIT 1)").bind(documentNo,hash,documentNo);
   const actions=[claim];
   for(let i=0;i<rows.length;i++){
    const r=rows[i];const lineId=prefix+i;
    const validApproval=r.approved===true||r.approved===false?r.approved:null;
    const payload={_id:lineId,document_id:'imed_'+documentNo,
      source_row:num(r.source_row)||i+1,document_no:documentNo,issue_date:str(r.issue_date),
      distribution_date:str(r.distribution_date)||null,distribution_date_source:'uploaded document',
      distribution_date_status:str(r.distribution_date)?'provided':'not_provided',
      status:str(r.status),approved:validApproval,issuer:str(r.issuer),irc:str(r.irc),product_name:str(r.product_name),
      model:str(r.model),gtin:str(r.gtin),legal_company:str(r.legal_company),
      country:str(r.country),distinction:str(r.distinction),qty:r.qty,unit_price_rial:r.unit_price_rial,
      provider_type:str(r.provider_type),source_file:str(p.filename)};
    // The claim hash prevents concurrent/changed uploads from changing or duplicating a document.
    actions.push(env.DB.prepare("INSERT OR IGNORE INTO "+inboundTable+"(line_id,distribution_date,distribution_qty,payload) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM mihan_inbound_document_registry WHERE document_no=? AND import_hash=?)")
      .bind(lineId,str(r.distribution_date)||null,r.qty,JSON.stringify(payload),documentNo,hash));
   }
   await env.DB.batch(actions);
   const got=await env.DB.prepare("SELECT COUNT(*) n FROM "+inboundTable+" WHERE line_id>=? AND line_id<?").bind(prefix,prefix+'~').first();
   if(got?.n===rows.length){importedDocuments++;importedLines+=rows.length;}
   else duplicates.push({document_no:documentNo,lines:rows.length});
  }
  return json({ok:true,imported_documents:importedDocuments,imported_lines:importedLines,duplicate_documents:duplicates,
    note:'اسناد سپیدار و مانده رسمی انبار تغییر نکردند. تطبیق درخت باید جداگانه بازسازی شود.'});
 }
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
