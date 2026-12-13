function patchContent(s,classifier){
 const one=(a,b)=>{if(s.split(a).length!==2)throw Error('Missing anchor '+a.slice(0,100));s=s.replace(a,()=>b)};
 const a=s.indexOf(" const roles=el('div');roles.hidden=true;form.append(roles);");
 const b=s.indexOf(" const save=el('button','ذخیره فایل‌های جدید برای تطبیق')",a);
 if(a<0||b<=a)throw Error('Old role selection missing');
 const replacement=String.raw` const recognition=el('p','نوع فایل سپیدار از ستون‌های سند و نوع تشخیص داده می‌شود.');recognition.setAttribute('role','status');form.append(recognition);
 let xlsxLoading=null;
 async function getSepidarXLSX(){
  if(window.XLSX?.read)return window.XLSX;
  if(!xlsxLoading)xlsxLoading=new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
   let timer=setTimeout(()=>{script.remove();reject(Error('امکان خواندن اکسل فراهم نشد؛ اتصال اینترنت را بررسی کنید.'));},15000);
   script.onload=()=>{clearTimeout(timer);window.XLSX?.read?resolve(window.XLSX):reject(Error('خواندن اکسل ممکن نیست.'))};
   script.onerror=()=>{clearTimeout(timer);script.remove();reject(Error('امکان بارگیری خواننده اکسل وجود ندارد.'))};
   document.head.append(script);
  }).catch(e=>{xlsxLoading=null;throw e;});
  return xlsxLoading;
 }
 inputs.sepidar.onchange=()=>{recognition.textContent=inputs.sepidar.files.length===2?'دو فایل انتخاب شد؛ هنگام ذخیره، نوع هر فایل از ستون‌های سند و نوع بررسی می‌شود.':'دو فایل سپیدار را هم‌زمان انتخاب کنید.';};
`;
 s=s.slice(0,a)+replacement+s.slice(b);
 one("if(sep.length&&(!['0','1'].includes(roleSelect.value)||sep[0].name===sep[1].name)){status.textContent='دو فایل متفاوت سپیدار و فایل فروش را مشخص کنید.';return;}","");
 one("const files=[['daily_sepidar_sales',sep[Number(roleSelect.value)]],['daily_sepidar_receipts',sep[1-Number(roleSelect.value)]],...stock.map((f,i)=>['daily_stock_'+(i+1),f]),['daily_inbound',inputs.inbound.files[0]]].filter(x=>x[1]);","const files=[...stock.map((f,i)=>['daily_stock_'+(i+1),f]),['daily_inbound',inputs.inbound.files[0]]].filter(x=>x[1]);");
 one("if(!files.length){status.textContent='حداقل یک فایل جدید انتخاب کنید.';return;}","if(!files.length&&!sep.length){status.textContent='حداقل یک گروه فایل جدید انتخاب کنید.';return;}");
 one("if(files.some(([,f])=>!f.size||f.size>8*1024*1024||!/", "if([...files.map(([,f])=>f),...sep].some(f=>!f.size||f.size>8*1024*1024||!/");
 one("save.disabled=reload.disabled=true;\n  try{\n   const meta=[];",String.raw`save.disabled=reload.disabled=true;Object.values(inputs).forEach(i=>i.disabled=true);
  try{
   if(sep.length){
    status.textContent='در حال خواندن ستون سند و نوع در هر دو فایل سپیدار…';
    const parser=await getSepidarXLSX();
    const results=[];
    for(const f of sep){
     try{const wb=parser.read(await f.arrayBuffer(),{type:'array',raw:false});results.push({file:f,...mihanClassifySepidar(wb,parser)});}
     catch(e){throw Error(f.name+' — '+e.message);}
    }
    const sales=results.find(r=>r.role==='sales'),receipts=results.find(r=>r.role==='receipts');
    if(!sales||!receipts)throw Error('یکی از دو فایل باید فاکتور فروش و دیگری سند انبار باشد.');
    recognition.textContent='فروش: '+sales.file.name+' ('+sales.count.toLocaleString('fa-IR')+' ردیف) | انبار: '+receipts.file.name+' ('+receipts.count.toLocaleString('fa-IR')+' ردیف)';
    files.unshift(['daily_sepidar_sales',sales.file],['daily_sepidar_receipts',receipts.file]);
   }
   const meta=[];`);
 one("Object.values(inputs).forEach(i=>i.value='');roles.hidden=true;roleSelect.replaceChildren();await show();","Object.values(inputs).forEach(i=>i.value='');await show();");
 one("finally{save.disabled=reload.disabled=false;}","finally{save.disabled=reload.disabled=false;Object.values(inputs).forEach(i=>i.disabled=false);}");
 one("function graphDailyUploadControls(){",classifier+"\nfunction graphDailyUploadControls(){");
 return s;
}
