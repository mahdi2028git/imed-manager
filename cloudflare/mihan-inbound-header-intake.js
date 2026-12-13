// IMED exports the document list as a UTF-16 HTML table with an .xls extension.
function mihanInboundHeaderRows(bytes){
 const text=new TextDecoder(bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8').decode(bytes);
 const norm=v=>String(v??'').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&#(\d+);/g,(m,n)=>{const x=Number(n);return x>0&&x<=0x10ffff?String.fromCodePoint(x):m}).replace(/&#x([0-9a-f]+);/gi,(m,n)=>{const x=parseInt(n,16);return x>0&&x<=0x10ffff?String.fromCodePoint(x):m}).replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\u200c\u200e\u200f\s]+/g,' ').trim();
 const key=v=>norm(v).replace(/\s/g,'');
 const tables=[...text.matchAll(/<table\b[^>]*>[\s\S]*?<\/table\s*>/gi)];
 if(!tables.length)throw Error('فایل اسناد دریافتی باید گزارش فهرست اسناد آیمد (خروجی xls سامانه) باشد.');
 let found=false;const result=new Map();
 for(const table of tables){
  const matrix=[...table[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)].map(r=>[...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]\s*>/gi)].map(c=>norm(c[1].replace(/<[^>]*>/g,' '))));
  const header=matrix.findIndex(r=>r.map(key).includes('شمارهسند')&&r.map(key).includes('تاریخصدور')&&r.map(key).includes('صادرکنندهسند'));
  if(header<0)continue;found=true;const h=matrix[header].map(key),col=k=>h.indexOf(k),d=col('تاریخصدور'),n=col('شمارهسند'),i=col('صادرکنندهسند'),s=h.findIndex(x=>['آخرینوضعیت','وضعیت','وضعیتسند'].includes(x)),p=col('نوعتامینکننده')>=0?col('نوعتامینکننده'):col('نوعتأمینکننده');
  if(s<0)throw Error('ستون آخرین وضعیت سند پیدا نشد.');
  for(let j=header+1;j<matrix.length;j++){
   const r=matrix[j];if(!r.some(Boolean)||key(r[n])==='شمارهسند')continue;
   const no=norm(r[n]),date=norm(r[d]).replace(/-/g,'/').replace(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/,(m,y,mo,da)=>y+'/'+mo.padStart(2,'0')+'/'+da.padStart(2,'0')),issuer=norm(r[i]),status=norm(r[s]),provider_type=p<0?'':norm(r[p]);
   if(!/^\d{1,20}$/.test(no)||!/^1[34]\d{2}\/(?:0[1-9]|1[0-2])\/(?:0[1-9]|[12]\d|3[01])$/.test(date)||!issuer||!status||issuer.length>300||status.length>200||provider_type.length>200)throw Error('ردیف '+(j+1)+' گزارش اسناد دریافتی ناقص یا نامعتبر است.');
   const x={document_no:no,issue_date:date,issuer,status,provider_type};const prior=result.get(no);if(prior&&JSON.stringify(prior)!==JSON.stringify(x))throw Error('اطلاعات متعارض برای سند '+no);result.set(no,x);
  }
 }
 if(!found||!result.size)throw Error('هیچ سند معتبری در فهرست دریافتی پیدا نشد.');
 if(result.size>20000)throw Error('گزارش بیش از سقف ۲۰ هزار سند است.');
 return [...result.values()];
}
function mihanInboundHeaderStatements(db,rows,version){
 const out=[];for(let i=0;i<rows.length;i+=100){
 out.push(db.prepare("INSERT INTO mihan_inbound_headers(document_no,issue_date,issuer,status,provider_type,source_version) SELECT json_extract(value,'$.document_no'),json_extract(value,'$.issue_date'),json_extract(value,'$.issuer'),json_extract(value,'$.status'),json_extract(value,'$.provider_type'),? FROM json_each(?) WHERE 1 ON CONFLICT(document_no) DO UPDATE SET issue_date=excluded.issue_date,issuer=excluded.issuer,status=excluded.status,provider_type=excluded.provider_type,source_version=excluded.source_version,updated_at=CURRENT_TIMESTAMP").bind(version,JSON.stringify(rows.slice(i,i+100))));
 }return out;
}
