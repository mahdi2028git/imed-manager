// Parse IMED HTML-in-XLS while preserving nested IRC/GTIN cells and every line.
function mihanInboundParse(bytes){
 const html=new TextDecoder(bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8').decode(bytes);
 const norm=v=>String(v??'').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&#(\d+);/g,(m,n)=>{const x=Number(n);return x>0&&x<=0x10ffff?String.fromCodePoint(x):m}).replace(/&#x([0-9a-f]+);/gi,(m,n)=>{const x=parseInt(n,16);return x>0&&x<=0x10ffff?String.fromCodePoint(x):m}).replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\u200c\u200e\u200f\s]+/g,' ').trim();
 const key=v=>norm(v).replace(/\s/g,'');
 const tables=[];let depth=0,rows=null,row=null,cell=null;
 for(const token of html.matchAll(/<!--[\s\S]*?-->|<\/?(?:table|tr|td|th)\b[^>]*>|<[^>]*>|[^<]+/gi)){
  const s=token[0],tag=s.match(/^<(\/?)(table|tr|td|th)\b/i);
  if(!tag){if(cell!==null&&!s.startsWith('<'))cell+=s;continue;}
  const close=!!tag[1],name=tag[2].toLowerCase();
  if(name==='table'){if(!close){if(depth===0){rows=[];row=null;cell=null;}depth++;}else if(depth>0){depth--;if(depth===0&&rows){tables.push(rows);rows=null;row=null;cell=null;}}continue;}
  if(depth!==1)continue;
  if(name==='tr'){if(!close){row=[];cell=null;}else if(row){rows.push(row);row=null;cell=null;}continue;}
  if(!close&&row)cell='';else if(close&&row&&cell!==null){row.push(norm(cell));cell=null;}
 }
 const headers=new Map(),lines=[];let found=false,detailMode=null;
 for(const matrix of tables){
  const at=matrix.findIndex(r=>r.map(key).includes('شمارهسند')&&r.map(key).includes('تاریخصدور')&&r.map(key).includes('صادرکنندهسند'));
  if(at<0)continue;found=true;const h=matrix[at].map(key),col=(...ks)=>h.findIndex(x=>ks.includes(x));
  const d=col('تاریخصدور'),n=col('شمارهسند'),i=col('صادرکنندهسند'),s=col('آخرینوضعیت','وضعیت','وضعیتسند'),p=col('نوعتامینکننده','نوعتأمینکننده');
  const irc=col('IRC'.toLowerCase(),'کدIRC'.toLowerCase());const ic=irc>=0?irc:h.findIndex(x=>x.toLowerCase()==='irc');
  const product=col('نامکالا','نامفارسی کالا'.replace(/ /g,'')),qty=col('تعدادتوزیع'),price=col('فیقیمتریالی','فیریالی','قیمتواحدریالی'),gtin=h.findIndex(x=>x.toLowerCase()==='gtin');
  const model=col('مدل'),company=col('کمپانیقانونی'),country=col('کشورسازندهاصلی'),dist=col('وجهافتراقفارسی'),reserve=col('ذخایراستراتژیک'),distribution=col('تاریختوزیع');
  if(s<0)throw Error('ستون آخرین وضعیت سند پیدا نشد.');
  const detail=ic>=0||product>=0||qty>=0||price>=0;
  if(detail&&[ic,product,qty,price].some(x=>x<0))throw Error('ستون‌های جزئیات کالا ناقص است.');
  if(detailMode!==null&&detailMode!==detail)throw Error('ساختار گزارش ترکیبی است.');detailMode=detail;
  const number=v=>{const x=norm(v).replace(/[,٬،\s]/g,'').replace(/٫/g,'.');if(!x||x==='-')return null;const a=Number(x);return Number.isFinite(a)&&a>=0?a:null;};
  const date=v=>norm(v).replace(/-/g,'/').replace(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/,(m,y,mo,da)=>y+'/'+mo.padStart(2,'0')+'/'+da.padStart(2,'0'));
  for(let j=at+1;j<matrix.length;j++){
   const r=matrix[j];if(!r.some(Boolean)||key(r[n])==='شمارهسند')continue;
   const no=norm(r[n]),issue_date=date(r[d]),issuer=norm(r[i]),status=norm(r[s]),provider_type=p<0?'':norm(r[p]);
   if(!/^\d{1,20}$/.test(no)||!/^1[34]\d{2}\/(?:0[1-9]|1[0-2])\/(?:0[1-9]|[12]\d|3[01])$/.test(issue_date)||!issuer||!status||issuer.length>300||status.length>200||provider_type.length>200)throw Error('ردیف '+(j+1)+' گزارش اسناد دریافتی نامعتبر است.');
   const x={document_no:no,issue_date,issuer,status,provider_type};const prev=headers.get(no);
   if(prev&&(prev.issue_date!==issue_date||prev.issuer!==issuer||prev.status!==status))throw Error('اطلاعات متعارض سند '+no);
   headers.set(no,x);
   if(detail){
    if(r.length!==h.length)throw Error('تعداد ستون‌های ردیف '+(j+1)+' با سربرگ برابر نیست.');
    const distribution_date=distribution<0?null:date(r[distribution])||null;
    lines.push({...x,source_row:j+1,document_id:'imed_'+no,approved:/^تایید سند توزیع توسط دریافت کننده$/.test(status),irc:norm(r[ic]),product_name:norm(r[product]),model:model<0?'':norm(r[model]),gtin:gtin<0?'':norm(r[gtin]),legal_company:company<0?'':norm(r[company]),country:country<0?'':norm(r[country]),distinction:dist<0?'':norm(r[dist]),qty:number(r[qty]),unit_price_rial:number(r[price]),strategic_reserve:reserve<0?'':norm(r[reserve]),distribution_date,distribution_date_source:distribution_date?'report':null,distribution_date_status:distribution_date?'provided':'not_provided'});
   }
  }
 }
 if(!found||!headers.size||lines.length>20000||headers.size>20000)throw Error('گزارش معتبر اسناد دریافتی پیدا نشد یا بیش از سقف است.');
 return {headers:[...headers.values()],lines,detail:!!detailMode};
}
function mihanInboundLineKey(r){const norm=v=>String(v??'').replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,' ').trim();return JSON.stringify([norm(r.document_no),norm(r.irc),r.qty==null?null:Number(r.qty),r.unit_price_rial==null?null:Number(r.unit_price_rial),norm(r.model)]);}
function mihanInboundPrepareLines(parsed,old,version,filename){
 const buckets=new Map();for(const r of old){const k=mihanInboundLineKey(r);if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(r);}
 return parsed.lines.map((r,i)=>{const prior=buckets.get(mihanInboundLineKey(r))?.shift();const id=prior?._id||('imed_'+version.slice(0,20)+'_'+(i+1));const preserved=prior?.distribution_date&&prior.distribution_date_status!=='issue_date_fallback_1405'&&!r.distribution_date?{distribution_date:prior.distribution_date,distribution_date_source:prior.distribution_date_source,distribution_date_status:prior.distribution_date_status}:{};return {...r,...preserved,_id:id,source_file:filename};});
}
async function mihanInboundDetailStatements(db,parsed,version,filename){
 if(!parsed.detail)return [];
 const prior=(await db.prepare("SELECT payload FROM mihan_inbound_lines WHERE json_extract(payload,'$.document_no') IN (SELECT value FROM json_each(?))").bind(JSON.stringify(parsed.headers.map(h=>h.document_no))).all()).results.map(x=>JSON.parse(x.payload));
 const lines=mihanInboundPrepareLines(parsed,prior,version,filename);
 const out=[db.prepare("DELETE FROM mihan_inbound_lines WHERE json_extract(payload,'$.document_no') IN (SELECT value FROM json_each(?))").bind(JSON.stringify(parsed.headers.map(h=>h.document_no)))];
 for(let i=0;i<lines.length;i+=75)out.push(db.prepare("INSERT INTO mihan_inbound_lines(line_id,distribution_date,distribution_qty,payload) SELECT json_extract(value,'$._id'),json_extract(value,'$.distribution_date'),json_extract(value,'$.qty'),value FROM json_each(?)").bind(JSON.stringify(lines.slice(i,i+75))));
 return out;
}
