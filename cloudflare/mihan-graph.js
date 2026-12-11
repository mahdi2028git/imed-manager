(()=>{'use strict';
function buildMihanGraph(report, stock, collapsed) {
  // Four levels, no new tab: stock -> IMED inbound -> Sepidar receipt -> Sepidar sale.
  // Every inferred link remains a candidate; no IMED acceptance is asserted here.
  const els=[],details={},ids=new Set(),close=collapsed||new Set();
  const fmt=v=>v===undefined||v===null||v===''?'نامشخص':String(v);
  const val=v=>Number.isFinite(Number(v))?Number(v):null;
  const norm=v=>String(v??'').toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const sim=(a,b)=>{
    const x=norm(a),y=norm(b);if(!x||!y)return 0;if(x===y)return 1;
    if((x.length>3&&y.includes(x))||(y.length>3&&x.includes(y)))return .85;
    const X=new Set(x.split(' ').filter(z=>z.length>1)),Y=new Set(y.split(' ').filter(z=>z.length>1));
    return [...X].filter(z=>Y.has(z)).length/Math.max(1,new Set([...X,...Y]).size);
  };
  const dateIndex=s=>{
    const m=String(s||'').match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);if(!m)return null;
    const y=+m[1],mo=+m[2],d=+m[3];if(mo<1||mo>12||d<1||d>31)return null;
    const base=y-474,ey=474+((base%2820+2820)%2820);
    return d+(mo<=7?(mo-1)*31:(mo-1)*30+6)+Math.floor((ey*682-110)/2816)+(ey-1)*365+Math.floor(base/2820)*1029983;
  };
  function add(id,label,kind,fields,parent,edgeClass='candidate'){
    if(ids.has(id))return id;ids.add(id);details[id]={label,kind,fields};
    els.push({group:'nodes',data:{id,label,kind}});
    if(parent)els.push({group:'edges',data:{id:'edge:'+id,source:parent,target:id},classes:edgeClass});
    return id;
  }
  const sid=String(stock._id),alloc=(report.allocation||[]).filter(x=>String(x.stock_id)===sid);
  const inbound=(report.inbound_by_stock||{})[sid]||[];
  const inboundFull=new Map((report.inbound_documents||[]).map(x=>[String(x._id),x]));
  const selectedQty=alloc.reduce((s,a)=>s+(Number(a.qty)||0),0);
  const projected=Number(stock.remaining)-selectedQty;
  add('stock','انبار مجازی\n'+fmt(stock.inventory_code)+'\nمانده '+fmt(stock.remaining),
      selectedQty?(projected===0?'stockzero':'stock'):'review',
      [['کد انبار',stock.inventory_code],['IRC',stock.irc],['نام کالا',stock.item_name],
       ['تأمین‌کننده',stock.issuer],['تاریخ ورود',stock.entry_date],['مانده فعلی',stock.remaining],
       ['جمع فروش پیشنهادی',selectedQty],['مانده پیشنهادی',projected],
       ['وضعیت','بازبینی محلی؛ نه تأیید سامانه آیمد']]);
  if(close.has('stock'))return {elements:els,details};
  // Indexed receipts: identifiers are preserved, and the same sale cannot be shown under two receipts.
  const receipts=new Map(),saleByReceipt=new Map(),unlinkedSales=[];
  function addReceipt(key,r){if(!key)return;const prev=receipts.get(String(key))||{};
    receipts.set(String(key),{...prev,...r,receipt_id:String(key)});
  }
  if(stock.receipt){
    const r=stock.receipt,k=r.receipt_id||r.rid||r._id||r.purchase_no;
    if(k)addReceipt(k,{...r,purchase_no:r.purchase_no||r.doc?.[2],purchase_date:r.purchase_date||r.doc?.[1]});
  }
  for(const x of stock.candidate_receipt_ids||[])addReceipt(String(x),{});
  for(const a of alloc){
    const key=String(a.receipt_id||[a.purchase_no,a.purchase_date].filter(Boolean).join('|'));
    if(!key){unlinkedSales.push(a);continue;}
    addReceipt(key,{purchase_no:a.purchase_no,purchase_date:a.purchase_date,product_code:a.product_code,
      product_name:a.product_name,receipt_qty:a.receipt_qty});
    if(!saleByReceipt.has(key))saleByReceipt.set(key,[]);
    saleByReceipt.get(key).push(a);
  }
  // Each IMED inbound is a separate level-two node. No unrelated group node is inserted.
  const docs=inbound.length?inbound:[{inbound_line_id:'unresolved',document_no:'سند آیمد مرتبط مشخص نیست',status:'missing'}];
  const itemIds=[];
  for(let i=0;i<docs.length;i++){
    const x=docs[i],full=inboundFull.get(String(x.inbound_line_id))||{};
    const id='inbound:'+i,qty=x.qty??full.qty;
    itemIds.push(id);
    add(id,'سند آیمد\n'+fmt(x.document_no||full.document_no)+'\nتعداد '+fmt(qty),'inbound',
      [['شماره سند آیمد',x.document_no||full.document_no],['نام کالا',full.product_name],
       ['تاریخ توزیع',full.distribution_date||'نامشخص'],['تاریخ صدور',full.issue_date],
       ['تعداد توزیع',qty],['فی ریالی',full.unit_price_rial],['وضعیت سند',full.status||x.status],
       ['وضعیت ارتباط','نامزد؛ پیوند با رسید سپیدار قطعی نشده']], 'stock');
  }
  function rankReceipt(r,doc){
    const full=inboundFull.get(String(doc.inbound_line_id))||{};
    let score=0;const why=[];
    const quantity=val(doc.qty??full.qty),rq=val(r.receipt_qty??r.quantity??r.reserved_initial);
    if(quantity!==null&&rq!==null&&rq>0){const ratio=Math.min(quantity,rq)/Math.max(quantity,rq);
      score+=25*ratio;if(quantity===rq)why.push('تعداد برابر');}
    const text=sim(full.product_name||stock.item_name,r.product_name||r.item_name);
    score+=35*text;if(text>.65)why.push('نام نزدیک');
    const issuer=sim(full.issuer||stock.issuer,r.supplier||r.counterparty||r.doc?.[0]);
    score+=16*issuer;if(issuer>.7)why.push('تأمین‌کننده');
    const dt=dateIndex(full.distribution_date||full.issue_date),dr=dateIndex(r.purchase_date||r.date||r.doc?.[1]);
    if(dt!==null&&dr!==null){const diff=Math.abs(dt-dr);if(diff<=2){score+=diff===0?20:14;why.push('تاریخ ±۲ روز');}
      else if(diff<=7)score+=4;}
    return {score,why:why.join('، ')||'اولویت ترکیبی نام و تعداد و تاریخ'};
  }
  const usedReceiptIds=new Set();
  for(const [key,r] of receipts){
    let winner=0,best=-Infinity,reason='';
    for(let j=0;j<docs.length;j++){const rank=rankReceipt(r,docs[j]);
      if(rank.score>best){best=rank.score;winner=j;reason=rank.why;}}
    const parent=itemIds[winner]||'stock',id='receipt:'+key;
    usedReceiptIds.add(key);
    if(close.has(parent))continue;
    const rows=saleByReceipt.get(key)||[],sum=rows.reduce((a,s)=>a+(Number(s.qty)||0),0);
    const total=val(r.receipt_qty??r.quantity??r.reserved_initial);
    let balance=total===null?'نامشخص':total-sum;
    add(id,'رسید سپیدار\n'+fmt(r.purchase_no||r.doc?.[2]||key)+'\nفروش '+fmt(sum),'receipt',
      [['شماره رسید',r.purchase_no||r.doc?.[2]||key],['تاریخ ورود سپیدار',r.purchase_date||r.doc?.[1]],
       ['کد کالا',r.product_code],['شرح کالا',r.product_name||r.item_name],
       ['تعداد رسید',total],['جمع فروش تخصیص‌یافته',sum],['اختلاف تعداد',balance],
       ['تعداد ردیف فروش',rows.length],['دلیل پیشنهاد این سند آیمد',reason],
       ['وضعیت اتصال','نامزد پیشنهادی؛ باید با سند اصلی کنترل شود']],parent,'candidate');
    if(close.has(id))continue;
    if(!rows.length) {
      add('sale:empty:'+key,'فروش تخصیص‌یافته پیدا نشد','review',
        [['وضعیت','بدون تخصیص فروش؛ تعداد ساختگی افزوده نشده']],id);
    } else for(let j=0;j<rows.length;j++){
      const a=rows[j],saleId='sale:'+key+':'+j;
      add(saleId,'فاکتور فروش\n'+fmt(a.invoice_no)+'\nتعداد '+fmt(a.qty),'sale',
        [['شماره فاکتور',a.invoice_no],['تاریخ فروش',a.invoice_date],['خریدار',a.customer],
         ['کد گیرنده',a.receiver_code],['تعداد تخصیص پیشنهادی',a.qty],
         ['فی فروش ریالی',a.unit_price_rial],['شناسه ردیف فروش',a.sale_line_id],
         ['وضعیت','تخصیص پیشنهادی؛ پذیرش آیمد تأیید نشده']],id,'proposed');
    }
  }
  if(!receipts.size){
    const parent=itemIds[0]||'stock';
    if(!close.has(parent)){const id=add('receipt:missing','رسید سپیدار مشخص نیست','review',
      [['وضعیت','رسید قابل‌اتصال پیدا نشده؛ بدون سندسازی']],parent);
      add('sale:missing','فروش تخصیص‌یافته وجود ندارد','review',
        [['وضعیت','برای این ردیف انبار هنوز فروش تخصیص داده نشده']],id);}
  }
  if(unlinkedSales.length){
    const parent=itemIds[0]||'stock';
    if(!close.has(parent)){
      const id=add('receipt:unresolved','رسید مربوط به فروش مشخص نیست','review',
        [['تعداد ردیف فروش',unlinkedSales.length],['وضعیت','فروش بدون ارتباط رسید؛ پیشنهاد نیازمند بررسی']],parent);
      for(let j=0;j<unlinkedSales.length;j++){const a=unlinkedSales[j];
        add('sale:unresolved:'+j,'فاکتور '+fmt(a.invoice_no)+'\nتعداد '+fmt(a.qty),'sale',
          [['فاکتور',a.invoice_no],['تعداد',a.qty],['خریدار',a.customer],['کد گیرنده',a.receiver_code]],id);}
    }
  }
  return {elements:els,details};
}

function buildOverviewGraph(stocks) {
  const els=[], details={}, amount=stocks.reduce((n,s)=>n+Number(s.remaining||0),0);
  const total=stocks.length;
  const put=(id,label,kind,fields,parent)=>{
    details[id]={label,kind,fields};els.push({group:'nodes',data:{id,label,kind}});
    if(parent)els.push({group:'edges',data:{id:'edge:'+id,source:parent,target:id},classes:'candidate'});
  };
  put('overview:root','نمای کلی انبارهای مجازی\n'+total+' کد با مانده مثبت','group',
      [['تعداد کد انبار',total],['جمع باقیمانده',amount],['مبنای انتخاب','فقط باقیمانده بیشتر از صفر'],
       ['راهنما','روی هر کد انبار بزنید تا درخت چهارسطحی همان کد باز شود']]);
  const buckets=new Map();
  for(const stock of stocks){
    const supplier=String(stock.issuer||stock.supplier||'تأمین‌کننده نامشخص').trim();
    if(!buckets.has(supplier))buckets.set(supplier,[]);
    buckets.get(supplier).push(stock);
  }
  let g=0;
  for(const [supplier,children] of [...buckets].sort((a,b)=>a[0].localeCompare(b[0],'fa'))){
    const key='overview:supplier:'+(g++);
    const subtotal=children.reduce((n,s)=>n+Number(s.remaining||0),0);
    put(key,supplier+'\n'+children.length+' کد','group',
      [['تأمین‌کننده',supplier],['تعداد کدها',children.length],['جمع مانده',subtotal]],'overview:root');
    for(const s of children){
      const id='overview:stock:'+String(s._id);
      put(id,String(s.inventory_code)+'\n'+String(s.item_name||'')+'\nمانده '+Number(s.remaining||0),
        Number(s.allocated||0)>0?(Number(s.projected_remaining||0)===0?'stockzero':'stock'):'review',
        [['کد انبار مجازی',s.inventory_code],['نام کالا',s.item_name],['IRC',s.irc],
         ['تأمین‌کننده',supplier],['باقیمانده',s.remaining],['تخصیص پیشنهادی',s.allocated||0],
         ['راهنما','برای باز کردن چهار سطح این کد، روی گره کلیک کنید']],key);
    }
  }
  return {elements:els,details};
}

const E=id=>document.getElementById(id);
let cy=null,report=null,roots=[],allRoots=[],selected='',overview=false,closed=new Set(),selectedNode='',graphData=null,resizeObserver=null,liveReport=null,storedReport=null,storedRoots=[],liveAttempted=false,livePending=false;
const fa=v=>v===null||v===undefined||v===''?'نامشخص':typeof v==='number'?v.toLocaleString('fa-IR'):String(v);
const el=(tag,t)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;return e};
function layout(){
  if(!cy)return;
  cy.resize();
  const nodes=graphData.elements.filter(e=>e.group==='nodes');
  const children=new Map(nodes.map(n=>[n.data.id,[]])),positions=new Map();
  for(const edge of graphData.elements.filter(e=>e.group==='edges')){
    if(children.has(edge.data.source))children.get(edge.data.source).push(edge.data.target);
  }
  let leaf=0;
  function visit(id,depth){
    const kids=children.get(id)||[];
    const ys=kids.map(child=>visit(child,depth+1));
    const y=ys.length?(Math.min(...ys)+Math.max(...ys))/2:110+(leaf++)*120;
    // Root stays on the far right; every arrow travels right -> left toward its child.
    // Exactly four business levels: stock(0), IMED(1), receipt(2), sale(3).
    positions.set(id,{x:1100-300*Math.min(depth,3),y});
    return y;
  }
  visit('stock',0);
  cy.layout({name:'preset',fit:false,positions:n=>positions.get(n.id())||{x:1100,y:110},animate:false}).run();
  const count=nodes.length;
  if(count<=18)cy.fit(undefined,35);
  else {cy.zoom(.75);cy.center(cy.getElementById('stock'));}
}
function renderOverview(){
  if(cy){cy.destroy();cy=null}
  graphData=null;
  const canvas=E('graphCanvas');
  if(!canvas)return;
  canvas.replaceChildren();
  canvas.style.cssText='direction:rtl;touch-action:auto;overflow-y:auto;padding:14px;background:#f8fafc;';
  const bar=el('div');bar.className='mihan-overview-bar';
  const pos=allRoots.filter(x=>Number(x.remaining)>0);
  const total=pos.reduce((s,x)=>s+Number(x.remaining||0),0);
  const withSale=pos.filter(x=>Number(x.allocated||0)>0).length;
  const title=el('div');title.className='mihan-overview-title';title.append(
    el('strong','همه کدهای انبار مجازی با باقی‌مانده مثبت'),
    el('span',fa(pos.length)+' کد · جمع باقی‌مانده '+fa(total)+' عدد · '+fa(withSale)+' کد دارای فروش پیشنهادی')
  );bar.append(title);
  const search=el('input');search.type='search';search.id='mihanOverviewSearch';
  search.placeholder='جست‌وجوی کد انبار، کالا، IRC یا تأمین‌کننده';
  search.setAttribute('aria-label','جست‌وجوی همه کدهای انبار');
  search.style.cssText='width:100%;max-width:440px;min-width:170px;direction:rtl';
  bar.append(search);canvas.append(bar);
  const content=el('div');content.className='mihan-overview-tree';canvas.append(content);
  const openStock=x=>{
    selected=String(x._id);overview=false;
    const outerSearch=E('search'),filter=E('filter');
    if(outerSearch)outerSearch.value='';
    if(filter)filter.value='all';
    const btn=E('graphOverview');if(btn)btn.textContent='نمای کلی همه انبارها';
    closed.clear();selectedNode='stock';
    // Reset page filters so a selected item cannot disappear from the detail list.
    if(storedReport)refresh(storedReport,storedRoots);
    else {roots=allRoots;render();}
  };
  function draw(q=''){
    content.replaceChildren();
    const matches=pos.filter(x=>[x.inventory_code,x.item_name,x.irc,x.issuer].join(' ').toLowerCase().includes(q.toLowerCase().trim()));
    const counter=el('div',fa(matches.length)+' کد از '+fa(pos.length)+' کد با باقی‌مانده مثبت');
    counter.className='mihan-overview-count';content.append(counter);
    const grouped=new Map();
    for(const x of matches){const key=String(x.issuer||'تأمین‌کننده نامشخص');
      if(!grouped.has(key))grouped.set(key,[]);
      grouped.get(key).push(x);}
    for(const [supplier,items] of [...grouped].sort((a,b)=>a[0].localeCompare(b[0],'fa'))){
      const section=el('details');section.className='mihan-overview-supplier';
      // With an active search show all matching nodes; otherwise keep large trees folded.
      section.open=true; // Every qualifying stock code is visible in the scrollable overview; groups stay collapsible.
      const header=el('summary');header.append(el('strong',supplier));
      const amount=items.reduce((a,b)=>a+Number(b.remaining||0),0);
      header.append(el('span',fa(items.length)+' کد · باقی‌مانده '+fa(amount)));
      section.append(header);
      const grid=el('div');grid.className='mihan-overview-grid';
      items.sort((a,b)=>String(a.inventory_code||'').localeCompare(String(b.inventory_code||''),'fa',{numeric:true}));
      for(const x of items){
        const button=el('button');button.type='button';button.className='mihan-overview-item';
        button.append(el('strong','کد انبار '+String(x.inventory_code||'نامشخص')),
          el('span',String(x.item_name||'کالای بدون شرح')),
          el('small','باقی‌مانده: '+fa(x.remaining)+' عدد | فروش پیشنهادی: '+fa(x.allocated||0)+' عدد'));
        button.onclick=()=>openStock(x);grid.append(button);
      }
      section.append(grid);content.append(section);
    }
    if(!matches.length)content.append(el('p','هیچ کد انباری با این عبارت پیدا نشد.'));
  }
  search.oninput=()=>draw(search.value);
  draw();
  E('graphStatus').textContent='نمای کلی کامل '+fa(pos.length)+' کد با باقی‌مانده مثبت. فهرست را پایین ببرید یا جست‌وجو کنید؛ روی هر کد بزنید تا درخت چهارسطحی نمایش داده شود.';
  E('graphDetails').replaceChildren(el('p','نمای کلی مرتب است. روی هر کد انبار بزنید تا سند آیمد، رسید سپیدار و فاکتورهای فروش همان کد را ببینید.'));
  E('graphBranch').disabled=true;
}
function showDetails(id){const d=graphData?.details[id];selectedNode=id||'';const p=E('graphDetails');p.replaceChildren();if(!d){p.append(el('p','برای مشاهده جزئیات روی یک گره بزنید.'));return}p.append(el('h4',d.label.replaceAll('\n',' · ')));const dl=el('dl');for(const [k,v] of d.fields){dl.append(el('dt',k),el('dd',fa(v)))}p.append(dl);const hasChild=id==='stock'||id.startsWith('inbound:')||id.startsWith('receipt:')||id.startsWith('overview:supplier:')||id==='overview:root';E('graphBranch').disabled=!hasChild;E('graphBranch').textContent=closed.has(id)?'باز کردن شاخه':'بستن شاخه'}
function render(){if(overview){renderOverview();return;}const s=roots.find(x=>String(x._id)===selected);if(!s){if(cy){cy.destroy();cy=null}E('graphStatus').textContent='کد انباری با این فیلتر پیدا نشد.';E('graphDetails').replaceChildren();E('graphBranch').disabled=true;return}
if(typeof window.cytoscape!=='function'){E('graphStatus').textContent='نمای گرافیکی در دسترس نیست. از نمای فهرستی استفاده کنید.';E('graphList').checked=true;E('roots').hidden=false;return}
if(cy){cy.destroy();cy=null}
const canvas=E('graphCanvas');canvas.style.cssText='';canvas.replaceChildren();graphData=buildMihanGraph(report,s,closed);
cy=window.cytoscape({container:E('graphCanvas'),elements:graphData.elements,layout:{name:'preset'},minZoom:0.08,maxZoom:3.5,boxSelectionEnabled:false,style:[
{selector:'node',style:{'label':'data(label)','background-color':'#f1f5f9','border-width':2,'border-color':'#94a3b8','shape':'round-rectangle','width':190,'height':82,'text-wrap':'wrap','text-max-width':184,'font-family':'Tahoma, Arial, sans-serif','font-size':13,'text-valign':'center','text-halign':'center','color':'#172c42','padding':7}},
{selector:'node[kind = "stock"]',style:{'background-color':'#dbeafe','border-color':'#2563eb','width':188,'height':78}},
{selector:'node[kind = "stockzero"]',style:{'background-color':'#dcfce7','border-color':'#16a34a','width':188,'height':78}},
{selector:'node[kind = "review"]',style:{'background-color':'#fef3c7','border-color':'#b45309','width':188,'height':78}},
{selector:'node[kind = "inbound"]',style:{'background-color':'#ccfbf1','border-color':'#0f766e'}},
{selector:'node[kind = "receipt"]',style:{'background-color':'#fef3c7','border-color':'#d97706'}},
{selector:'node[kind = "sale"]',style:{'background-color':'#e0f2fe','border-color':'#0284c7'}},
{selector:'node:selected',style:{'border-width':4,'border-color':'#0f172a'}},
{selector:'edge',style:{'width':1.6,'curve-style':'taxi','taxi-direction':'horizontal','taxi-turn':45,'line-color':'#8ca7c3','target-arrow-color':'#38689e','target-arrow-shape':'triangle','arrow-scale':1.45}},
{selector:'.candidate',style:{'line-style':'dashed'}},
{selector:'.proposed',style:{'line-color':'#3882ab','target-arrow-color':'#3882ab'}}
]});
cy.on('tap','node',evt=>{const id=evt.target.id();if(overview&&id.startsWith('overview:stock:')){const target=id.slice('overview:stock:'.length);if(roots.some(x=>String(x._id)===target)){selected=target;const chooser=E('graphStock');if(chooser)chooser.value=selected;overview=false;closed.clear();selectedNode='stock';const button=E('graphOverview');if(button)button.textContent='نمای کلی همه انبارها';render();}return;}showDetails(id)});
layout();E('graphStatus').textContent='مسیر از راست به چپ: انبار مجازی ← سند آیمد ← رسید ورود سپیدار ← فاکتور فروش | '+fa(graphData.elements.filter(x=>x.group==='nodes').length)+' گره؛ خط‌چین = ارتباط پیشنهادی و تأییدنشده.';
if(!graphData.details[selectedNode])selectedNode=overview?'overview:root':'stock';showDetails(selectedNode);
const item=cy.getElementById(selectedNode);if(item.length)item.select();
}
function refresh(data,filtered){storedReport=data;storedRoots=filtered||[];report=liveReport||data;const search=(E('search')?.value||'').trim().toLowerCase(),mode=E('filter')?.value||'all';const use=new Map();for(const a of report.allocation||[]){const k=String(a.stock_id);use.set(k,(use.get(k)||0)+Number(a.qty||0))}const eligible=(Array.isArray(report.stock)?report.stock:storedRoots).map(r=>({...r,allocated:use.get(String(r._id))||0,projected_remaining:Number(r.remaining)-(use.get(String(r._id))||0)}));allRoots=eligible.filter(r=>Number(r.remaining)>0);roots=allRoots.filter(r=>(mode==='all'||(mode==='allocated'?r.allocated>0:!r.allocated))&&(!search||[r.inventory_code,r.irc,r.item_name,r.issuer].join(' ').toLowerCase().includes(search)||(report.allocation||[]).some(a=>String(a.stock_id)===String(r._id)&&[a.invoice_no,a.purchase_no,a.customer,a.receipt_id].join(' ').toLowerCase().includes(search))||((report.inbound_by_stock||{})[r._id]||[]).some(a=>String(a.document_no||'').toLowerCase().includes(search))));const sel=E('graphStock');if(!sel)return;const previous=selected;sel.replaceChildren();for(const r of roots){const opt=el('option',String(r.inventory_code)+' | '+String(r.item_name||'')+' | مانده '+fa(r.remaining));opt.value=String(r._id);sel.append(opt)}selected=roots.some(x=>String(x._id)===previous)?previous:String(roots[0]?._id||'');if(previous!==selected){closed.clear();selectedNode='stock'}sel.value=selected;render();E('graphSource').textContent=liveReport?'اطلاعات زنده · تاریخ گزارش '+(liveReport.summary?.snapshot||''):'گزارش ذخیره‌شده · تاریخ گزارش '+(data.summary?.snapshot||'');if(!liveAttempted){liveAttempted=true;loadLive()}}
async function loadLive(){if(livePending)return;livePending=true;const b=E('graphLiveRefresh');b.disabled=true;try{const r=await fetch('/api/mihan-graph',{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error();const d=await r.json();if(d.source!=='live'||!Array.isArray(d.stock)||!Array.isArray(d.allocation))throw Error();liveReport=d;if(storedReport)refresh(storedReport,storedRoots)}catch{liveReport=null;if(storedReport)refresh(storedReport,storedRoots);E('graphSource').textContent='گزارش ذخیره‌شده · اتصال زنده در دسترس نیست'}finally{livePending=false;b.disabled=false}}
function init(){if(!E('graphCanvas'))return;
  const style=el('style');style.textContent="\n  .mihan-overview-bar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:16px}\n  .mihan-overview-title{display:flex;flex-direction:column;gap:2px;color:#17436d}\n  .mihan-overview-title strong{font-size:16px}\n  .mihan-overview-title span,.mihan-overview-count{font-size:12px;color:#4b647b}\n  .mihan-overview-tree{max-height:none;direction:rtl}\n  .mihan-overview-supplier{background:#fff;border:1px solid #d7e1eb;border-right:4px solid #17639b;margin:11px 0;border-radius:9px;padding:6px 10px}\n  .mihan-overview-supplier>summary{cursor:pointer;display:flex;justify-content:space-between;gap:10px;align-items:center;padding:10px 6px;flex-wrap:wrap;color:#1c405d;list-style:disclosure-closed}\n  .mihan-overview-supplier>summary span{font-size:12px;color:#55768d}\n  .mihan-overview-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(205px,1fr));gap:9px;padding:8px 2px 13px}\n  .mihan-overview-item{display:flex;flex-direction:column;gap:4px;min-height:106px;direction:rtl;text-align:right;color:#233850;white-space:normal;background:#f7fbff;border:1px solid #bfcee0;border-right:4px solid #2975b2;border-radius:8px;padding:9px;cursor:pointer}\n  .mihan-overview-item:hover,.mihan-overview-item:focus-visible{outline:2px solid #1d659b;background:#e8f3ff}\n  .mihan-overview-item strong{font-size:13px}\n  .mihan-overview-item span{font-size:12px;overflow-wrap:anywhere}\n  .mihan-overview-item small{font-size:11px;color:#4b667a}\n  ";document.head.append(style);const overviewButton=el('button','نمای کلی همه انبارها');overviewButton.id='graphOverview';overviewButton.type='button';const fit=E('graphFit');fit?.parentNode?.insertBefore(overviewButton,fit);overviewButton.onclick=()=>{overview=!overview;closed.clear();selectedNode=overview?'overview:root':'stock';overviewButton.textContent=overview?'نمای تک‌کد انبار':'نمای کلی همه انبارها';render();};E('graphLiveRefresh').onclick=loadLive;E('graphStock').onchange=()=>{selected=E('graphStock').value;overview=false;const b=E('graphOverview');if(b)b.textContent='نمای کلی همه انبارها';closed.clear();selectedNode='stock';render()};E('graphFit').onclick=()=>{if(overview){E('graphCanvas').scrollTo({top:0,behavior:'smooth'});return;}if(cy){cy.resize();cy.fit(undefined,32)}};for(const [id,factor] of [['graphZoomIn',1.3],['graphZoomOut',1/1.3]])E(id).onclick=()=>{if(cy)cy.zoom({level:Math.max(cy.minZoom(),Math.min(cy.maxZoom(),cy.zoom()*factor)),renderedPosition:{x:cy.width()/2,y:cy.height()/2}})};
E('graphBranch').onclick=()=>{if(!selectedNode)return;if(closed.has(selectedNode))closed.delete(selectedNode);else closed.add(selectedNode);render()};
E('graphExpand').onclick=()=>{closed.clear();if(overview){E('graphCanvas').querySelectorAll('.mihan-overview-supplier').forEach(x=>x.open=true);return;}render()};
E('graphList').onchange=()=>{E('roots').hidden=!E('graphList').checked;E('graphPanel').hidden=E('graphList').checked;if(!E('graphList').checked)requestAnimationFrame(()=>{if(cy){cy.resize();cy.fit(undefined,32)}else render()})};
E('roots').hidden=true;
document.querySelector('[data-tab="tree"]')?.addEventListener('click',()=>requestAnimationFrame(()=>{if(cy&&!E('graphPanel').hidden){cy.resize();cy.fit(undefined,32)}}));
if(typeof ResizeObserver!=='undefined'){resizeObserver=new ResizeObserver(()=>{if(cy&&E('graphCanvas').offsetWidth)cy.resize()});resizeObserver.observe(E('graphCanvas'));}
}
init();window.MihanGraph={refresh};
})();