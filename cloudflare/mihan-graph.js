(()=>{'use strict';

// Allocate IMED distribution documents across ALL positive stock codes, not just
// the currently viewed one. One IMED source line cannot be reused in two roots.
const inboundPlanCache=new WeakMap();
function selectInboundByStock(report){
  if(inboundPlanCache.has(report))return inboundPlanCache.get(report);
  const source=new Map((report.inbound_documents||[]).map(x=>[String(x._id),x]));
  const links=report.inbound_by_stock||{};
  const all=(report.stock||[]).filter(x=>Number(x.remaining)>0);
  const available=s=>{const unique=new Map();
    for(const link of links[String(s._id)]||[]){
      const id=String(link.inbound_line_id||''),d=source.get(id)||{};
      const qty=Number(link.qty??d.qty);
      if(!id||!Number.isFinite(qty)||qty<=0||qty>Number(s.remaining)||d.approved===false)continue;
      const score=(link.model_match===true?20:0)+(link.supplier_match===true?12:0)+
       (String(s.irc||'')===String(d.irc||link.irc||'')?25:0)+(d.approved===true?10:0);
      if(!unique.has(id)||score>unique.get(id).score)unique.set(id,{...link,inbound_line_id:id,qty,score});
    }return [...unique.values()];
  };
  const roots=all.map(s=>({s,links:available(s)}));
  roots.sort((a,b)=>Number(b.links.some(x=>x.qty===Number(b.s.remaining)))-
       Number(a.links.some(x=>x.qty===Number(a.s.remaining)))||
       a.links.length-b.links.length||Number(a.s.remaining)-Number(b.s.remaining));
  const taken=new Set(),chosen=new Map();
  for(const {s,links} of roots){
    const max=Number(s.remaining),free=links.filter(x=>!taken.has(x.inbound_line_id));
    const exact=free.filter(x=>x.qty===max).sort((a,b)=>b.score-a.score)[0];
    let picks=exact?[exact]:[];
    if(!exact){
      // Bounded subset search. Prefer the greatest covered quantity <= remaining.
      const opts=free.sort((a,b)=>b.score-a.score||b.qty-a.qty).slice(0,70);
      let states=[{sum:0,points:0,ids:[]}];
      for(const c of opts){
        const m=new Map();
        for(const old of states){
          for(const current of [old,...(old.sum+c.qty<=max?[{sum:old.sum+c.qty,points:old.points+c.score,ids:[...old.ids,c.inbound_line_id]}]:[])]){
            const k=String(current.sum);
            if(!m.has(k)||current.points>m.get(k).points)m.set(k,current);
          }
        }
        states=[...m.values()].sort((a,b)=>b.sum-a.sum||b.points-a.points).slice(0,256);
      }
      const chosenIds=new Set(states[0]?.ids||[]);
      picks=free.filter(x=>chosenIds.has(x.inbound_line_id));
    }
    for(const p of picks)taken.add(p.inbound_line_id);
    chosen.set(String(s._id),picks);
  }
  const result={chosen,source};inboundPlanCache.set(report,result);return result;
}
function buildMihanGraph(report, stock, collapsed) {
  // Four levels, no new tab: stock -> IMED inbound -> Sepidar receipt -> Sepidar sale.
  // Every inferred link remains a candidate; no IMED acceptance is asserted here.
  const els=[],details={},ids=new Set(),close=collapsed||new Set();
  const fmt=v=>v===undefined||v===null||v===''?'نامشخص':String(v);
  const val=v=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))?Number(v):null;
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
  const planning=selectInboundByStock(report);
  const inbound=planning.chosen.get(sid)||[];
  const inboundFull=planning.source;
  const inboundCandidateCount=((report.inbound_by_stock||{})[sid]||[]).length;
  const selectedQty=alloc.reduce((s,a)=>s+(Number(a.qty)||0),0);
  const projected=Number(stock.remaining)-selectedQty;
  add('stock','انبار مجازی\n'+fmt(stock.inventory_code)+'\nمانده '+fmt(stock.remaining),
      selectedQty?(projected===0?'stockzero':'stock'):'review',
      [['کد انبار',stock.inventory_code],['IRC',stock.irc],['نام کالا',stock.item_name],
       ['تأمین‌کننده',stock.issuer],['تاریخ ورود',stock.entry_date],['مانده فعلی',stock.remaining],
       ['جمع فروش پیشنهادی',selectedQty],['مانده پیشنهادی',projected],
       ['اسناد آیمد انتخاب‌شده',inbound.length],['تعداد سندهای آیمد بررسی‌شده',inboundCandidateCount],
       ['جمع تعداد توزیع آیمد',inbound.reduce((n,x)=>n+Number(x.qty||0),0)],
       ['معیار انتخاب','سند هم‌تعداد در اولویت؛ سپس چند سند کوچک‌تر با مجموع تا سقف مانده'],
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
  const docs=inbound.length?inbound:[{inbound_line_id:'unresolved',document_no:'سند آیمد مجاز یافت نشد',status:'missing'}];
  const itemIds=[];
  for(let i=0;i<docs.length;i++){
    const x=docs[i],full=inboundFull.get(String(x.inbound_line_id))||{};
    const id='inbound:'+i,qty=x.qty??full.qty;
    itemIds.push(id);
    add(id,'سند آیمد\n'+fmt(x.document_no||full.document_no)+'\nتعداد '+fmt(qty),x.inbound_line_id==='unresolved'?'review':'inbound',
      [['شماره سند آیمد',x.document_no||full.document_no],['نام کالا',full.product_name],
       ['تاریخ توزیع',full.distribution_date||'نامشخص'],['تاریخ صدور',full.issue_date],
       ['تعداد توزیع',qty],['فی ریالی',full.unit_price_rial],['وضعیت سند',full.status||x.status],
       ['مقایسه با مانده انبار',Number(qty)>0&&Number(qty)<=Number(stock.remaining)?'در سقف مانده':'نامعتبر یا نامشخص'],
       ['وضعیت ارتباط','نامزد؛ پیوند با رسید سپیدار قطعی نشده']], 'stock');
  }
  function rankReceipt(r,doc){
    const full=inboundFull.get(String(doc.inbound_line_id))||{};
    let score=0;const why=[];
    const quantity=val(doc.qty??full.qty),rq=val(r.receipt_qty??r.quantity??r.reserved_initial);
    const sameQty=quantity!==null&&rq!==null&&quantity>0&&rq>0&&quantity===rq;
    if(quantity!==null&&rq!==null&&quantity>0&&rq>0){const ratio=Math.min(quantity,rq)/Math.max(quantity,rq);
      score+=25*ratio;if(sameQty)why.push('تعداد دقیقاً برابر');}
    const text=sim(full.product_name||stock.item_name,r.product_name||r.item_name);
    score+=35*text;if(text>.65)why.push('نام نزدیک');
    const issuer=sim(full.issuer||stock.issuer,r.supplier||r.counterparty||r.doc?.[0]);
    score+=16*issuer;if(issuer>.7)why.push('تأمین‌کننده');
    const dt=dateIndex(full.distribution_date||full.issue_date),dr=dateIndex(r.purchase_date||r.date||r.doc?.[1]);
    if(dt!==null&&dr!==null){const diff=Math.abs(dt-dr);if(diff<=2){score+=diff===0?20:14;why.push('تاریخ ±۲ روز');}
      else if(diff<=7)score+=4;}
    return {score,sameQty,why:why.join('، ')||'اولویت ترکیبی نام و تعداد و تاریخ'};
  }

  const fulfilled=new Map();
  for(const [key,r] of receipts){
    const rows=saleByReceipt.get(key)||[],sold=rows.reduce((n,x)=>n+(Number(x.qty)||0),0);
    const receiptQty=val(r.receipt_qty??r.quantity??r.reserved_initial);
    // Use actual receipt quantity where present; sales are an independent check.
    const demand=sold>0?sold:receiptQty;
    let winner=-1,best=-Infinity,matchedExact=false,reason='';
    for(let a=0;a<docs.length;a++){
      const quantity=val(docs[a].qty??inboundFull.get(String(docs[a].inbound_line_id))?.qty);
      const left=quantity===null?null:quantity-(fulfilled.get(a)||0);
      if(demand===null||demand<=0||left===null||demand>left)continue;
      const rank=rankReceipt(r,docs[a]),exact=demand===left;
      if((exact&&!matchedExact)||(exact===matchedExact&&rank.score>best)){
        winner=a;best=rank.score;reason=rank.why;matchedExact=exact;
      }
    }
    let parent=winner<0?'inbound:unmatched:'+key:itemIds[winner];
    if(winner>=0)fulfilled.set(winner,(fulfilled.get(winner)||0)+demand);
    else add(parent,'سند آیمد قابل تخصیص پیدا نشد','review',
      [['جمع فروش رسید',sold],['تعداد رسید سپیدار',receiptQty],
       ['وضعیت','به هیچ سند آیمد واجد ظرفیت متصل نشد؛ ارتباط قطعی محسوب نمی‌شود']], 'stock');
    if(close.has(parent))continue;
    const id='receipt:'+key;
    add(id,'رسید سپیدار\n'+fmt(r.purchase_no||r.doc?.[2]||key)+'\nفروش '+fmt(sold),'receipt',
      [['شماره رسید',r.purchase_no||r.doc?.[2]||key],['تاریخ ورود',r.purchase_date||r.doc?.[1]],
       ['کد کالا',r.product_code],['شرح کالا',r.product_name||r.item_name],
       ['تعداد واقعی رسید',receiptQty],['جمع فاکتورهای فروش',sold],
       ['اختلاف تعداد رسید و فروش',receiptQty===null?'نامشخص':receiptQty-sold],
       ['دلیل انتخاب سند آیمد',reason],
       ['وضعیت',winner<0?'بدون سند آیمد قابل اتصال':'تطبیق تعدادمحور پیشنهادی؛ پذیرش آیمد تأیید نشده']],parent);
    if(close.has(id))continue;
    if(!rows.length)add('sale:empty:'+key,'فاکتور فروش پیدا نشد','review',
      [['وضعیت','ردیف فروش واقعی پیدا نشده؛ تعداد ساختگی وارد نشده']],id);
    else rows.forEach((a,n)=>add('sale:'+key+':'+n,
      'فاکتور فروش\n'+fmt(a.invoice_no)+'\nتعداد '+fmt(a.qty),'sale',
      [['شماره فاکتور',a.invoice_no],['تاریخ فروش',a.invoice_date],['خریدار',a.customer],
       ['کد گیرنده',a.receiver_code],['تعداد تخصیص',a.qty],
       ['فی ریالی',a.unit_price_rial],['ردیف سپیدار',a.sale_line_id]],id,'proposed'));
  }
  for(let a=0;a<docs.length;a++){
    const number=val(docs[a].qty??inboundFull.get(String(docs[a].inbound_line_id))?.qty);
    const used=fulfilled.get(a)||0,node='inbound:'+a;
    if(number===null)continue;
    const delta=number-used;
    details[node]?.fields.push(['مجموع فروش فرزندان',used],['اختلاف توزیع و فروش',delta],
      ['نتیجه برابری',delta===0?'برابر؛ بررسی اسناد لازم است':'تعداد فروش با سند آیمد برابر نیست']);
    const target=els.find(e=>e.group==='nodes'&&e.data.id===node);
    if(target)target.data.label+='\nفروش '+used+(delta===0?' ✓':' | اختلاف '+delta);
  }
  for(let a=0;a<docs.length;a++){
    if((fulfilled.get(a)||0)>0||close.has(itemIds[a]))continue;
    const id=add('receipt:missing:'+a,'رسید سپیدار مرتبط پیدا نشد','review',
      [['وضعیت','تعداد فروش فرزندان این سند برابر با توزیع نیست']],itemIds[a]);
    add('sale:missing:'+a,'فاکتور فروش مرتبط پیدا نشد','review',
      [['وضعیت','فروش واقعی مرتبط یافت نشده']],id);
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

// Document and recipient evidence are loaded from the authenticated report.
// No private invoices or customer names are embedded in the client script.
const E=id=>document.getElementById(id);
let cy=null,report=null,roots=[],allRoots=[],selected='',overview=true,closed=new Set(),selectedNode='',graphData=null,resizeObserver=null,liveReport=null,storedReport=null,storedRoots=[],liveAttempted=false,livePending=false;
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
function addProblemChildren(part){
  const nodes=part.elements.filter(e=>e.group==='nodes');
  for(const node of nodes){
    if(!(node.data.issueCount>0))continue;
    const parent=node.data.id,detail=part.details[parent],groups=new Map();
    if(!detail)continue;
    for(const [field,reason] of detail.fields){
      const m=String(field).match(/^علت\s+\d+\s+ـ\s+(.+)$/);
      if(!m)continue;
      if(!groups.has(m[1]))groups.set(m[1],[]);
      groups.get(m[1]).push(String(reason||'نیازمند بررسی'));
    }
    let index=0;
    for(const [category,reasons] of groups){
      const child='issue:'+parent+':'+index++;
      part.elements.push({group:'nodes',data:{id:child,kind:'issue',issueCount:reasons.length,label:'⚠ '+category}});
      part.elements.push({group:'edges',data:{id:'edge:'+child,source:parent,target:child},classes:'problem'});
      part.details[child]={label:'⚠ '+category,kind:'issue',fields:[['نوع مشکل',category],...reasons.map((r,i)=>['علت '+(i+1),r])]};
    }
  }
}
function buildAllStockGraph(data,stocks){
  const out={elements:[],details:{},roots:[],stockCount:0,problems:0,categories:{},saleNodes:0};
  const sorted=stocks.filter(x=>Number(x.remaining)>0).slice().sort((a,b)=>String(a.inventory_code||'').localeCompare(String(b.inventory_code||''),'fa',{numeric:true}));
  for(const stock of sorted){
    const part=buildMihanGraph(data,stock,new Set()),audit=auditStockGraph(data,stock,part);
    addProblemChildren(part);
    const prefix='all:'+String(stock._id)+':';
    out.roots.push(prefix+'stock');
    for(const old of part.elements){
      const e={...old,data:{...old.data}};
      e.data.id=prefix+e.data.id;
      if(e.group==='edges'){e.data.source=prefix+e.data.source;e.data.target=prefix+e.data.target}
      else if(e.data.kind==='sale')out.saleNodes++;
      out.elements.push(e);
    }
    for(const [id,detail] of Object.entries(part.details))out.details[prefix+id]=detail;
    out.stockCount++;
    out.problems+=audit.count;
    for(const [key,n] of Object.entries(audit.categories))out.categories[key]=(out.categories[key]||0)+n;
  }
  return out;
}
function layoutAllStocks(){
  if(!cy||!graphData?.roots?.length)return;
  const children=new Map(),kinds=new Map(),positions=new Map();
  for(const e of graphData.elements)if(e.group==='nodes'){children.set(e.data.id,[]);kinds.set(e.data.id,e.data.kind)}
  for(const e of graphData.elements)if(e.group==='edges')children.get(e.data.source)?.push(e.data.target);
  const x={stock:1360,stockzero:1360,review:1360,inbound:1030,receipt:700,sale:370};
  let leaves=0;
  function place(id,parentX=1360){
    const ys=(children.get(id)||[]).map(child=>place(child,x[kinds.get(id)]??parentX));
    const y=ys.length?(ys[0]+ys[ys.length-1])/2:105+(leaves++)*108;
    const kind=kinds.get(id),nx=kind==='issue'?parentX-150:(x[kind]??1360);
    positions.set(id,{x:nx,y});return y;
  }
  for(const root of graphData.roots){place(root);leaves+=1}
  cy.layout({name:'preset',animate:false,fit:false,positions:node=>positions.get(node.id())||{x:1360,y:100}}).run();
  cy.fit(undefined,36);
}
function renderOverview(){
  const positive=allRoots.filter(x=>Number(x.remaining)>0);
  if(!positive.length){E('graphStatus').textContent='هیچ کد انبار با باقی‌مانده مثبت یافت نشد.';return}
  if(cy){cy.destroy();cy=null}
  const host=E('graphCanvas');if(!host)return;
  host.replaceChildren();
  host.style.cssText='height:78vh;min-height:460px;direction:ltr;touch-action:none;overflow:hidden;position:relative;background:#f7faff';
  graphData=buildAllStockGraph(report,positive);
  const canvas=el('canvas');
  canvas.style.cssText='display:block;width:100%;height:100%;touch-action:none;cursor:grab';
  canvas.setAttribute('aria-label','گراف تمام انبارهای مجازی با مانده مثبت؛ حرکت برای جابه‌جایی و بزرگ‌نمایی برای دیدن شاخه‌ها');
  host.append(canvas);
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx){E('graphStatus').textContent='نمایش گراف روی این دستگاه در دسترس نیست.';return}
  const nodes=graphData.elements.filter(e=>e.group==='nodes');
  const edges=graphData.elements.filter(e=>e.group==='edges');
  const index=new Map(nodes.map(e=>[e.data.id,e.data]));
  const childMap=new Map(nodes.map(e=>[e.data.id,[]]));
  for(const e of edges)childMap.get(e.data.source)?.push(e.data.target);
  const countCache=new Map();
  const countLeaves=id=>{
    if(countCache.has(id))return countCache.get(id);
    const children=childMap.get(id)||[];
    const count=children.length?children.reduce((n,k)=>n+countLeaves(k),0):1;
    countCache.set(id,count);return count;
  };
  const columns=16,laneWidth=1660,leafHeight=88,betweenTrees=175;
  const heights=Array(columns).fill(90),positions=new Map();
  // Balance each self-contained four-level tree across a wide overview map.
  // No tree is hidden: every stock, IMED candidate, receipt, sale and warning is laid out.
  const ranked=graphData.roots.map(id=>({id,leaves:countLeaves(id)})).sort((a,b)=>b.leaves-a.leaves);
  for(const {id,leaves} of ranked){
    const col=heights.indexOf(Math.min(...heights)),top=heights[col];
    let leaf=0;
    function place(n,depth,parentX){
      const children=childMap.get(n)||[];
      const ys=children.map(k=>place(k,depth+1,0));
      const y=ys.length?(ys[0]+ys[ys.length-1])/2:top+45+(leaf++)*leafHeight;
      const x=col*laneWidth+1430-290*Math.min(depth,5);
      positions.set(n,{x,y});return y;
    }
    place(id,0,0);
    heights[col]+=Math.max(leafHeight,leaves*leafHeight)+betweenTrees;
  }
  const graphWidth=columns*laneWidth,graphHeight=Math.max(...heights);
  const view={scale:1,x:0,y:0},ptrs=new Map();
  let w=1,h=1,dpr=1,frame=0,disposed=false,moved=false;
  const colors={stock:'#dbeafe',stockzero:'#dbeafe',inbound:'#d7f3ee',receipt:'#fff0c9',sale:'#ece5ff',review:'#ffe7d1',issue:'#b91c1c'};
  const borders={stock:'#2563eb',stockzero:'#2563eb',inbound:'#0f766e',receipt:'#c88a1b',sale:'#7661bd',review:'#cc8527',issue:'#7f1d1d'};
  const redraw=()=>{if(disposed||frame)return;frame=requestAnimationFrame(()=>{frame=0;paint()})};
  const fit=()=>{
    view.scale=Math.max(.00015,Math.min(4,(w-34)/graphWidth,(h-34)/graphHeight));
    view.x=(w-graphWidth*view.scale)/2;
    view.y=(h-graphHeight*view.scale)/2;
    redraw();
  };
  const resize=()=>{
    if(disposed)return;
    const rect=host.getBoundingClientRect();
    const prevW=w,prevH=h;
    w=Math.max(1,Math.round(rect.width));h=Math.max(1,Math.round(rect.height));
    dpr=Math.max(1,Math.min(2,window.devicePixelRatio||1));
    canvas.width=Math.max(1,Math.round(w*dpr));
    canvas.height=Math.max(1,Math.round(h*dpr));
    if(prevW===1||prevH===1)fit();
    else {view.x+=(w-prevW)/2;view.y+=(h-prevH)/2;redraw();}
  };
  const zoomAt=(scale,x,y)=>{
    const next=Math.max(.00015,Math.min(5,scale));
    const worldX=(x-view.x)/view.scale,worldY=(y-view.y)/view.scale;
    view.scale=next;view.x=x-worldX*next;view.y=y-worldY*next;redraw();
  };
  const pos=id=>positions.get(id);
  const visible=(p,worldLeft,worldTop,worldRight,worldBottom)=>
    p&&p.x+200>=worldLeft&&p.x-200<=worldRight&&p.y+100>=worldTop&&p.y-100<=worldBottom;
  function paint(){
    if(disposed)return;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.fillStyle='#f7faff';ctx.fillRect(0,0,w,h);
    const sc=view.scale,left=-view.x/sc-250,top=-view.y/sc-160,right=(w-view.x)/sc+250,bottom=(h-view.y)/sc+160;
    ctx.save();
    ctx.setTransform(dpr*sc,0,0,dpr*sc,dpr*view.x,dpr*view.y);
    const showEdges=sc>.012,showLabels=sc>.18,showBorders=sc>.05;
    if(showEdges){
      ctx.lineWidth=Math.max(1.1,1/sc);
      for(const e of edges){
        const p=pos(e.data.source),q=pos(e.data.target);
        if(!p||!q)continue;
        if(Math.max(p.x,q.x)<left||Math.min(p.x,q.x)>right||Math.max(p.y,q.y)<top||Math.min(p.y,q.y)>bottom)continue;
        const warn=e.classes==='problem';
        ctx.strokeStyle=warn?'#ce2929':e.classes==='proposed'?'#8070bd':'#a5b6c8';
        ctx.setLineDash(warn?[9,7]:e.classes==='candidate'?[5,6]:[]);
        ctx.beginPath();ctx.moveTo(p.x-90,p.y);const mid=(p.x+q.x)/2;
        ctx.lineTo(mid,p.y);ctx.lineTo(mid,q.y);ctx.lineTo(q.x+90,q.y);ctx.stroke();
        if(sc>.09){ctx.fillStyle=ctx.strokeStyle;ctx.beginPath();ctx.moveTo(q.x+90,q.y);ctx.lineTo(q.x+100,q.y-5);ctx.lineTo(q.x+100,q.y+5);ctx.closePath();ctx.fill();}
      }
    }
    ctx.setLineDash([]);
    for(const e of nodes){
      const d=e.data,p=pos(d.id);
      if(!visible(p,left,top,right,bottom))continue;
      const issue=d.kind==='issue',warn=issue||Number(d.issueCount||0)>0;
      const width=issue?155:185,height=issue?54:74;
      ctx.fillStyle=warn?(issue?'#b91c1c':'#fee2e2'):(colors[d.kind]||'#e1edff');
      ctx.fillRect(p.x-width/2,p.y-height/2,width,height);
      if(showBorders){
        ctx.lineWidth=Math.max(1.6,1.3/sc);
        ctx.strokeStyle=warn?'#b91c1c':(borders[d.kind]||'#7791ac');
        ctx.strokeRect(p.x-width/2,p.y-height/2,width,height);
      }
      if(showLabels){
        const rows=String(d.label||'').split('\n').slice(0,4);
        ctx.fillStyle=issue?'white':warn?'#7f1d1d':'#18344e';
        ctx.font='13px Tahoma,Arial,sans-serif';
        ctx.textAlign='center';ctx.textBaseline='middle';
        const start=p.y-(rows.length-1)*14/2;
        for(let i=0;i<rows.length;i++)ctx.fillText(rows[i],p.x,start+i*14,width-12);
      }
    }
    ctx.restore();
  }
  const hit=(x,y)=>{
    const wx=(x-view.x)/view.scale,wy=(y-view.y)/view.scale;
    for(let i=nodes.length-1;i>=0;i--){
      const d=nodes[i].data,p=pos(d.id);
      if(p&&Math.abs(wx-p.x)<=94&&Math.abs(wy-p.y)<=39)return d.id;
    }
    return null;
  };
  const local=e=>{const r=canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}};
  canvas.addEventListener('wheel',e=>{e.preventDefault();const p=local(e);zoomAt(view.scale*(e.deltaY<0?1.22:.82),p.x,p.y)},{passive:false});
  canvas.addEventListener('pointerdown',e=>{
    const p=local(e);ptrs.set(e.pointerId,p);moved=false;
    try{canvas.setPointerCapture(e.pointerId)}catch{}
    canvas.style.cursor='grabbing';
  });
  canvas.addEventListener('pointermove',e=>{
    if(!ptrs.has(e.pointerId))return;
    const previous=ptrs.get(e.pointerId),current=local(e);ptrs.set(e.pointerId,current);
    if(ptrs.size===2){
      const before=[...ptrs.entries()].map(([k,v])=>k===e.pointerId?previous:v);
      const after=[...ptrs.values()];
      const distance=arr=>Math.hypot(arr[0].x-arr[1].x,arr[0].y-arr[1].y);
      const midpoint=arr=>({x:(arr[0].x+arr[1].x)/2,y:(arr[0].y+arr[1].y)/2});
      const pre=midpoint(before),post=midpoint(after),factor=distance(after)/Math.max(1,distance(before));
      view.x+=post.x-pre.x;view.y+=post.y-pre.y;
      zoomAt(view.scale*factor,post.x,post.y);
    } else {view.x+=current.x-previous.x;view.y+=current.y-previous.y;redraw()}
    moved=true;
  });
  canvas.addEventListener('pointerup',e=>{
    const p=local(e),id=!moved&&ptrs.size===1?hit(p.x,p.y):null;
    ptrs.delete(e.pointerId);canvas.style.cursor='grab';
    if(id)showDetails(id);
  });
  canvas.addEventListener('pointercancel',e=>{ptrs.delete(e.pointerId);canvas.style.cursor='grab'});
  cy={
    destroy(){disposed=true;if(frame)cancelAnimationFrame(frame);ptrs.clear();canvas.remove()},
    resize,
    fit,
    zoom(arg){if(arg===undefined)return view.scale;if(typeof arg==='number'){zoomAt(arg,w/2,h/2);return}if(arg?.level)zoomAt(arg.level,arg.renderedPosition?.x??w/2,arg.renderedPosition?.y??h/2);return view.scale},
    minZoom(){return .00015},
    maxZoom(){return 5},
    width(){return w},
    height(){return h}
  };
  resize();
  E('graphStatus').textContent='نمای کلی گرافی: '+fa(graphData.stockCount)+' کد با باقی‌مانده مثبت، '+fa(graphData.saleNodes)+' ردیف فروش، '+fa(graphData.problems)+' هشدار. قرمز = مشکل یا ارتباط نامطمئن. با دو انگشت یا چرخ ماوس بزرگ‌نمایی و جابه‌جا کنید.';
  const categories=Object.entries(graphData.categories).sort((a,b)=>b[1]-a[1]);
  E('graphDetails').replaceChildren(el('h4','راهنمای گراف'),el('p','انبار مجازی (آبی) ← سند آیمد (سبزآبی) ← رسید سپیدار (زرد) ← فروش (بنفش). گره‌های مشکل‌دار و فرزندان هشدار قرمز هستند.'));
  if(categories.length)E('graphDetails').append(el('p','دلایل هشدار: '+categories.slice(0,10).map(([key,n])=>key+' '+fa(n)).join('، ')));
  E('graphBranch').disabled=true;
}

function matchWordSimilarity(a,b){
  const normalize=x=>String(x||'').toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const left=normalize(a),right=normalize(b);
  if(!left||!right)return null;
  if(left===right)return 1;
  if(left.length>=6&&right.includes(left)||right.length>=6&&left.includes(right))return .9;
  const A=new Set(left.split(' ').filter(x=>x.length>1)),B=new Set(right.split(' ').filter(x=>x.length>1));
  return [...A].filter(x=>B.has(x)).length/Math.max(1,new Set([...A,...B]).size);
}
function auditStockGraph(data,stock,graph){
  const stockId=String(stock._id),allocations=(data.allocation||[]).filter(x=>String(x.stock_id)===stockId);
  const inbounds=selectInboundByStock(data).chosen.get(stockId)||[];
  const counts={},byNode=new Map(),rootProblems=[];
  const note=(id,category,reason)=>{
    if(!reason||!graph.details[id])return;
    const list=byNode.get(id)||[];
    if(list.some(e=>e.category===category&&e.reason===reason))return;
    list.push({category,reason});byNode.set(id,list);
    counts[category]=(counts[category]||0)+1;
  };
  const noteRoot=(category,reason)=>{rootProblems.push({category,reason});note('stock',category,reason)};
  const remaining=Number(stock.remaining),selectedTotal=inbounds.reduce((n,d)=>n+Number(d.qty||0),0);
  const allocationTotal=allocations.reduce((n,d)=>n+Number(d.qty||0),0);
  if(!(remaining>0))noteRoot('موجودی','فقط کدهای با مانده مثبت باید نمایش داده شوند.');
  if(!inbounds.length)noteRoot('سند آیمد','سند توزیع واجد شرایط تعداد برابر یا کمتر از مانده پیدا نشده است.');
  if(selectedTotal>remaining)noteRoot('سقف موجودی','جمع اسناد آیمد منتخب از مانده انبار بیشتر است.');
  if(allocationTotal>remaining)noteRoot('سقف موجودی','جمع تخصیص فروش از مانده انبار بیشتر است.');
  if(selectedTotal<remaining&&selectedTotal>0)
    noteRoot('مانده تخصیص‌نیافته','مانده بدون سند توزیع: '+fa(remaining-selectedTotal)+' عدد؛ این الزاماً خطای آیمد نیست.');
  for(let i=0;i<inbounds.length;i++){
    const link=inbounds[i],id='inbound:'+i,doc=data.inbound_documents?.find(x=>String(x._id)===String(link.inbound_line_id))||{};
    const quantity=Number(link.qty??doc.qty),details=graph.details[id]?.fields||[];
    const mismatch=details.find(x=>x[0]==='اختلاف توزیع و فروش');
    if(!(quantity>0)||quantity>remaining)note(id,'تعداد سند آیمد','تعداد این سند در محدوده مانده مثبت کد انبار نیست.');
    if(mismatch&&Number(mismatch[1])!==0)
      note(id,'تعداد فروش','جمع فروش فرزندان این سند با تعداد توزیع برابر نیست: اختلاف '+fa(mismatch[1])+' عدد.');
    if(doc.approved===false)note(id,'وضعیت سند','سند آیمد به عنوان تأییدشده در داده‌ها ثبت نشده است.');
  }
  if(!allocations.length)noteRoot('فروش سپیدار','ردیف فروش قابل اتصال به این کد انبار یافت نشده است.');
  for(const [id,detail] of Object.entries(graph.details)){
    if(id.startsWith('inbound:unmatched:'))note(id,'اتصال اسناد','رسید سپیدار به هیچ سند آیمد واجد ظرفیت وصل نشد.');
    if(id.startsWith('receipt:missing:'))note(id,'رسید سپیدار','رسید واقعی مرتبط با این سند پیدا نشد.');
    if(id.startsWith('sale:missing:')||id.startsWith('sale:empty:'))
      note(id,'فروش سپیدار','ردیف فروش قابل تخصیص برای این شاخه پیدا نشد.');
    if(id.startsWith('receipt:')&&!id.startsWith('receipt:missing:')){
      const fields=Object.fromEntries(detail.fields);
      const receipt=Number(fields['تعداد واقعی رسید']),sold=Number(fields['جمع فاکتورهای فروش']);
      if(Number.isFinite(receipt)&&receipt>0&&sold>receipt)
        note(id,'سقف رسید','جمع فروش بیشتر از تعداد واقعی رسید سپیدار است.');
    }
    if(id.startsWith('sale:')&&!id.startsWith('sale:missing:')&&!id.startsWith('sale:empty:')){
      const fields=Object.fromEntries(detail.fields);
      if(!(Number(fields['تعداد تخصیص'])>0))note(id,'تعداد فروش','تعداد فاکتور فروش مثبت نیست.');
      if(!(Number(fields['فی ریالی'])>0))note(id,'فی ریالی','فی ریالی فاکتور مثبت یا معلوم نیست.');
      if(!String(fields['شماره فاکتور']||'').trim()||!String(fields['تاریخ فروش']||'').trim())
        note(id,'اطلاعات فاکتور','شماره یا تاریخ فروش ناقص است.');
      if(!String(fields['کد گیرنده']||'').trim())
        note(id,'کد گیرنده','کد دریافت‌کننده موجود نیست؛ برای XML بدون ریسک مناسب نیست.');
    }
  }
  for(const [id,list] of byNode){
    const detail=graph.details[id];
    detail.fields.push(['تعداد موارد نیازمند بررسی',list.length]);
    for(let i=0;i<list.length;i++)detail.fields.push(['علت '+(i+1)+' ـ '+list[i].category,list[i].reason]);
    const e=graph.elements.find(x=>x.group==='nodes'&&x.data.id===id);
    if(e){e.data.issueCount=list.length;e.data.label+='\\n⚠ '+fa(list.length)+' مورد';}
  }
  return {count:[...byNode.values()].reduce((n,x)=>n+x.length,0),categories:counts,rootProblems};
}
function quickAuditStock(data,stock){
  const sid=String(stock._id),alloc=(data.allocation||[]).filter(x=>String(x.stock_id)===sid);
  const docs=selectInboundByStock(data).chosen.get(sid)||[];
  const receipts=new Set([...(stock.candidate_receipt_ids||[]).map(String),...alloc.map(x=>String(x.receipt_id||'')).filter(Boolean)]);
  const missingReceiver=alloc.filter(x=>!String(x.receiver_code||'').trim()).length;
  const missing=[!docs.length?'سند آیمد':null,!receipts.size?'رسید سپیدار':null,!alloc.length?'فاکتور فروش':null,
    missingReceiver?'کد گیرنده '+fa(missingReceiver)+' فروش':null].filter(Boolean);
  return missing;
}

function showDetails(id){const d=graphData?.details[id];selectedNode=id||'';const p=E('graphDetails');p.replaceChildren();if(!d){p.append(el('p','برای مشاهده جزئیات روی یک گره بزنید.'));return}p.append(el('h4',d.label.replaceAll('\n',' · ')));const dl=el('dl');for(const [k,v] of d.fields){dl.append(el('dt',k),el('dd',fa(v)))}p.append(dl);const hasChild=id==='stock'||id.startsWith('inbound:')||id.startsWith('receipt:')||id.startsWith('overview:supplier:')||id==='overview:root';E('graphBranch').disabled=!hasChild;E('graphBranch').textContent=closed.has(id)?'باز کردن شاخه':'بستن شاخه'}
function render(){if(overview){renderOverview();return;}const s=roots.find(x=>String(x._id)===selected);if(!s){if(cy){cy.destroy();cy=null}E('graphStatus').textContent='کد انباری با این فیلتر پیدا نشد.';E('graphDetails').replaceChildren();E('graphBranch').disabled=true;return}
if(typeof window.cytoscape!=='function'){E('graphStatus').textContent='نمای گرافیکی در دسترس نیست. از نمای فهرستی استفاده کنید.';E('graphList').checked=true;E('roots').hidden=false;return}
if(cy){cy.destroy();cy=null}
const canvas=E('graphCanvas');canvas.style.cssText='';canvas.replaceChildren();graphData=buildMihanGraph(report,s,closed);const audited=auditStockGraph(report,s,graphData);addProblemChildren(graphData);
cy=window.cytoscape({container:E('graphCanvas'),elements:graphData.elements,layout:{name:'preset'},minZoom:0.08,maxZoom:3.5,boxSelectionEnabled:false,style:[
{selector:'node',style:{'label':'data(label)','background-color':'#f1f5f9','border-width':2,'border-color':'#94a3b8','shape':'round-rectangle','width':190,'height':82,'text-wrap':'wrap','text-max-width':184,'font-family':'Tahoma, Arial, sans-serif','font-size':13,'text-valign':'center','text-halign':'center','color':'#172c42','padding':7}},
{selector:'node[kind = "stock"]',style:{'background-color':'#dbeafe','border-color':'#2563eb','width':188,'height':78}},
{selector:'node[kind = "stockzero"]',style:{'background-color':'#dcfce7','border-color':'#16a34a','width':188,'height':78}},
{selector:'node[kind = "review"]',style:{'background-color':'#fef3c7','border-color':'#b45309','width':188,'height':78}},
{selector:'node[kind = "inbound"]',style:{'background-color':'#ccfbf1','border-color':'#0f766e'}},
{selector:'node[kind = "receipt"]',style:{'background-color':'#fef3c7','border-color':'#d97706'}},
{selector:'node[kind = "sale"]',style:{'background-color':'#e0f2fe','border-color':'#0284c7'}},
{selector:'node:selected',style:{'border-width':4,'border-color':'#0f172a'}},
{selector:'node[issueCount > 0]',style:{'background-color':'#ffe0e0','border-color':'#c62828','border-width':3,'color':'#8b1d1d'}},
{selector:'node[kind = "issue"]',style:{'background-color':'#c62828','border-color':'#8e1818','color':'#fff','width':155,'height':55,'font-size':11}},
{selector:'.problem',style:{'line-color':'#d32f2f','target-arrow-color':'#d32f2f','line-style':'dashed','width':2.4}},
{selector:'edge',style:{'width':1.6,'curve-style':'taxi','taxi-direction':'horizontal','taxi-turn':45,'line-color':'#8ca7c3','target-arrow-color':'#38689e','target-arrow-shape':'triangle','arrow-scale':1.45}},
{selector:'.candidate',style:{'line-style':'dashed'}},
{selector:'.proposed',style:{'line-color':'#3882ab','target-arrow-color':'#3882ab'}}
]});
cy.on('tap','node',evt=>{const id=evt.target.id();if(overview&&id.startsWith('overview:stock:')){const target=id.slice('overview:stock:'.length);if(roots.some(x=>String(x._id)===target)){selected=target;const chooser=E('graphStock');if(chooser)chooser.value=selected;overview=false;closed.clear();selectedNode='stock';const button=E('graphOverview');if(button)button.textContent='نمای کلی همه انبارها';render();}return;}showDetails(id)});
layout();E('graphStatus').textContent='از راست به چپ: انبار مجازی ← سند آیمد ← رسید سپیدار ← فاکتور فروش | '+fa(graphData.elements.filter(x=>x.group==='nodes').length)+' گره · '+fa(audited.count)+' مورد نیازمند بررسی؛ روی هر گره هشدار بزنید تا علت را ببینید.';
if(!graphData.details[selectedNode])selectedNode=overview?'overview:root':'stock';showDetails(selectedNode);
const item=cy.getElementById(selectedNode);if(item.length)item.select();
}
function refresh(data,filtered){storedReport=data;storedRoots=filtered||[];report=liveReport||data;const search=(E('search')?.value||'').trim().toLowerCase(),mode=E('filter')?.value||'all';const use=new Map();for(const a of report.allocation||[]){const k=String(a.stock_id);use.set(k,(use.get(k)||0)+Number(a.qty||0))}const eligible=(Array.isArray(report.stock)?report.stock:storedRoots).map(r=>({...r,allocated:use.get(String(r._id))||0,projected_remaining:Number(r.remaining)-(use.get(String(r._id))||0)}));allRoots=eligible.filter(r=>Number(r.remaining)>0);roots=allRoots.filter(r=>(mode==='all'||(mode==='allocated'?r.allocated>0:!r.allocated))&&(!search||[r.inventory_code,r.irc,r.item_name,r.issuer].join(' ').toLowerCase().includes(search)||(report.allocation||[]).some(a=>String(a.stock_id)===String(r._id)&&[a.invoice_no,a.purchase_no,a.customer,a.receipt_id].join(' ').toLowerCase().includes(search))||((report.inbound_by_stock||{})[r._id]||[]).some(a=>String(a.document_no||'').toLowerCase().includes(search))));const sel=E('graphStock');if(!sel)return;const previous=selected;sel.replaceChildren();for(const r of roots){const opt=el('option',String(r.inventory_code)+' | '+String(r.item_name||'')+' | مانده '+fa(r.remaining));opt.value=String(r._id);sel.append(opt)}selected=roots.some(x=>String(x._id)===previous)?previous:String(roots[0]?._id||'');if(previous!==selected){closed.clear();selectedNode='stock'}sel.value=selected;render();E('graphSource').textContent=liveReport?'گزارش فعال ثبت‌شده · تاریخ داده '+(liveReport.summary?.snapshot||''):'گزارش ذخیره‌شده · تاریخ داده '+(data.summary?.snapshot||'');if(!liveAttempted)liveAttempted=true}
async function loadLive(){
  if(livePending)return;
  const b=E('graphLiveRefresh'),source=E('graphSource');
  livePending=true;
  b.disabled=true;
  const previous=b.textContent;
  b.textContent='در حال دریافت تازه‌ترین گزارش…';
  source.textContent='در حال خواندن آخرین گزارش فعال انبار و فروش از سامانه…';
  try {
    const response=await fetch('/api/mihan-graph?ts='+Date.now(),{
      credentials:'same-origin',cache:'no-store',headers:{accept:'application/json'}
    });
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(payload.error||'دسترسی به گزارش به‌روزرسانی ممکن نیست');
    if(payload.source!=='database'||!Array.isArray(payload.stock)||!Array.isArray(payload.allocation))
      throw Error('گزارش دریافت‌شده کامل نیست');
    liveReport=payload;
    if(storedReport)refresh(storedReport,storedRoots);
    const run=String(payload.run_id||payload.summary?.run_id||'گزارش فعال');
    const snapshot=String(payload.summary?.snapshot||'تاریخ نامشخص');
    const now=new Date().toLocaleString('fa-IR');
    source.textContent='گزارش فعال '+run+' · تاریخ داده '+snapshot+' · آخرین دریافت '+now+' · بدون ورود خودکار فایل جدید';
    E('graphStatus').textContent+=' · اطلاعات نمودار از آخرین گزارش ذخیره‌شده دوباره خوانده شد.';
  }catch(error){
    source.textContent='دریافت گزارش ناموفق: '+(error.message||'خطا')+'؛ داده‌های قبلی حذف نشدند.';
  }finally{
    livePending=false;b.disabled=false;b.textContent=previous;
  }
}
function init(){if(!E('graphCanvas'))return;
  const style=el('style');style.textContent="\n  .mihan-overview-bar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:16px}\n  .mihan-overview-title{display:flex;flex-direction:column;gap:2px;color:#17436d}\n  .mihan-overview-title strong{font-size:16px}\n  .mihan-overview-title span,.mihan-overview-count{font-size:12px;color:#4b647b}\n  .mihan-overview-tree{max-height:none;direction:rtl}\n  .mihan-overview-supplier{background:#fff;border:1px solid #d7e1eb;border-right:4px solid #17639b;margin:11px 0;border-radius:9px;padding:6px 10px}\n  .mihan-overview-supplier>summary{cursor:pointer;display:flex;justify-content:space-between;gap:10px;align-items:center;padding:10px 6px;flex-wrap:wrap;color:#1c405d;list-style:disclosure-closed}\n  .mihan-overview-supplier>summary span{font-size:12px;color:#55768d}\n  .mihan-overview-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(205px,1fr));gap:9px;padding:8px 2px 13px}\n  .mihan-overview-item{display:flex;flex-direction:column;gap:4px;min-height:106px;direction:rtl;text-align:right;color:#233850;white-space:normal;background:#f7fbff;border:1px solid #bfcee0;border-right:4px solid #2975b2;border-radius:8px;padding:9px;cursor:pointer}\n  .mihan-overview-item:hover,.mihan-overview-item:focus-visible{outline:2px solid #1d659b;background:#e8f3ff}\n  .mihan-overview-item strong{font-size:13px}\n  .mihan-overview-item span{font-size:12px;overflow-wrap:anywhere}\n  .mihan-overview-item small{font-size:11px;color:#4b667a}\n  ";document.head.append(style);const overviewButton=el('button','نمای تک‌کد انبار');overviewButton.id='graphOverview';overviewButton.type='button';const fit=E('graphFit');fit?.parentNode?.insertBefore(overviewButton,fit);overviewButton.onclick=()=>{overview=!overview;closed.clear();selectedNode=overview?'overview:root':'stock';overviewButton.textContent=overview?'نمای تک‌کد انبار':'نمای کلی همه انبارها';render();};E('graphLiveRefresh').onclick=loadLive;E('graphStock').onchange=()=>{selected=E('graphStock').value;overview=false;const b=E('graphOverview');if(b)b.textContent='نمای کلی همه انبارها';closed.clear();selectedNode='stock';render()};E('graphFit').onclick=()=>{if(cy){cy.resize();cy.fit(undefined,32)}};for(const [id,factor] of [['graphZoomIn',1.3],['graphZoomOut',1/1.3]])E(id).onclick=()=>{if(cy)cy.zoom({level:Math.max(cy.minZoom(),Math.min(cy.maxZoom(),cy.zoom()*factor)),renderedPosition:{x:cy.width()/2,y:cy.height()/2}})};
E('graphBranch').onclick=()=>{if(!selectedNode)return;if(closed.has(selectedNode))closed.delete(selectedNode);else closed.add(selectedNode);render()};
E('graphExpand').onclick=()=>{closed.clear();if(overview){cy?.fit(undefined,36);return;}render()};
E('graphList').onchange=()=>{E('roots').hidden=!E('graphList').checked;E('graphPanel').hidden=E('graphList').checked;if(!E('graphList').checked)requestAnimationFrame(()=>{if(cy){cy.resize();cy.fit(undefined,32)}else render()})};
E('roots').hidden=true;
document.querySelector('[data-tab="tree"]')?.addEventListener('click',()=>requestAnimationFrame(()=>{if(cy&&!E('graphPanel').hidden){cy.resize();cy.fit(undefined,32)}}));
if(typeof ResizeObserver!=='undefined'){resizeObserver=new ResizeObserver(()=>{if(cy&&E('graphCanvas').offsetWidth)cy.resize()});resizeObserver.observe(E('graphCanvas'));}
}
init();window.MihanGraph={refresh};
})();