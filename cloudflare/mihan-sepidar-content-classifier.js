// Read the actual Sepidar document and operation columns, never the filename.
function mihanClassifySepidar(wb,XLSX){
 const norm=v=>String(v??'').normalize('NFKC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\u200c\u200e\u200f\u202a-\u202e\u0640\u064b-\u065f\s]+/g,'').trim().toLowerCase();
 const docHeaders=new Set(['سند','نوعسند','documenttype','doctype']);
 const opHeaders=new Set(['نوع','نوععملیات','عملیات','نوعتراکنش','operation','operationtype','transactiontype']);
 const sourceHeaders=new Set(['منبع','source']);
 const saleDocs=new Set(['فاکتور','فاکتورفروش','فاکتوربرگشتی','فاکتوربرگشتازفروش','برگشتازفروش','برگشتفروش']);
 const storeDocs=new Set(['رسید','رسیدانبار','خروج','خروجانبار','برگشتخروج','برگشتخروجانبار','برگشترسید','برگشترسیدانبار','حواله','حوالهانبار','برگشتحواله']);
 const saleOps=new Set(['فروش','برگشتازفروش','برگشتفروش']);
 const storeOps=new Set(['فروش','برگشتازفروش','برگشتفروش','خرید(داخلی)','خریدداخلی','خرید','خرید(خارجی)','خریدخارجی','ابتدای‌دوره'.replace(/\u200c/g,''),'ابتدایدوره','انتقالبینانبار','انتقالبینانبارها','سایر','مصرف','تولید','برگشتازخرید','برگشتخرید','اصلاح','انبارگردانی']);
 const roles=new Set();let count=0;const pairs=new Map();
 for(const name of wb.SheetNames){
  const matrix=XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,defval:'',raw:false});
  if(!matrix.some(r=>r.some(v=>norm(v))))continue;
  const header=matrix.slice(0,100).findIndex(r=>r.some(v=>docHeaders.has(norm(v)))&&r.some(v=>opHeaders.has(norm(v))));
  if(header<0){
   const h=(matrix.find(r=>r.some(v=>norm(v)))||[]).map(norm);
   if(h.includes('ستون')&&h.includes('معنی'))continue;
   throw Error('برگه «'+name+'»: ستون سند و نوع عملیات پیدا نشد.');
  }
  const head=matrix[header].map(norm),d=head.findIndex(v=>docHeaders.has(v)),o=head.findIndex(v=>opHeaders.has(v)),src=head.findIndex(v=>sourceHeaders.has(v));
  for(let i=header+1;i<matrix.length;i++){
   const row=matrix[i],doc=norm(row[d]),op=norm(row[o]);
   if(!row.some(v=>norm(v)))continue;
   if(docHeaders.has(doc)&&opHeaders.has(op))continue;
   if(!doc&&!op&&row.some(v=>/^(جمع|جمعکل|مجموع|مجموعکل)$/.test(norm(v))))continue;
   const role=saleDocs.has(doc)&&saleOps.has(op)?'sales':storeDocs.has(doc)&&storeOps.has(op)?'receipts':'';
   if(!role)throw Error('برگه «'+name+'» ردیف '+(i+1)+': ترکیب سند/نوع نامشخص است ('+String(row[d]||'خالی')+' / '+String(row[o]||'خالی')+').');
   const source=src<0?'':norm(row[src]);if(source&&((source==='sales'&&role!=='sales')||(source==='store'&&role!=='receipts')))throw Error('برگه «'+name+'» ردیف '+(i+1)+': منبع با سند و نوع سازگار نیست.');
   roles.add(role);count++;const pair=doc+' / '+op;pairs.set(pair,(pairs.get(pair)||0)+1);
  }
 }
 if(!count||roles.size!==1)throw Error(!count?'هیچ ردیف معتبر سپیدار پیدا نشد.':'فایل شامل هر دو گروه فروش و انبار است؛ دو گزارش جداگانه لازم است.');
 return {role:[...roles][0],count,pairs:[...pairs.entries()]};
}
