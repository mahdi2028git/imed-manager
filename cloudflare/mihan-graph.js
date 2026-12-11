(()=>{'use strict';
function receiverInfo(s) {
  const norm=v=>String(v??'').trim().replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const code=norm(s.receiver_code??s.ReceiverCode);
  const issue=[s.receiver_status,s.receiver_error,s.live_validation,s.error,s.validation_error,s.status].filter(Boolean).join(' ');
  const bad=/receiver[_ -]?(invalid|missing|unknown|error|unresolved)|invalid[_ -]?receiver|no[_ -]?receiver|گیرنده.{0,45}(نامعتبر|نامشخص|یافت نشد|مشکل|خطا|خارج از|عدم)|(?:نامعتبر|عدم اعتبار|خطای|مشکل).{0,25}گیرنده/i.test(issue);
  const valid=/^[0-9]+$/.test(code)&&/[1-9]/.test(code);
  const type=norm(s.type_id??s.TypeID);
  if(bad||!valid)return {kind:'saleReceiverIssue',note:'کد گیرنده مشکل دارد',reason:bad?issue:(!code?'کد گیرنده نامشخص است':'قالب کد گیرنده نامعتبر است'),code,type};
  return {kind:'sale',note:'کد گیرنده: '+code,reason:'کد موجود است؛ اعتبار زنده آیمد تأیید نشده',code,type};
}
function buildMihanGraph(report, stock, collapsed) {
  const els=[], details={}, ids=new Set(), close=collapsed||new Set();
  function add(id,label,kind,fields,parent,edgeClass='candidate'){
    if(ids.has(id))return id;
    ids.add(id); details[id]={label,kind,fields};
    els.push({group:'nodes',data:{id,label,kind}});
    if(parent)els.push({group:'edges',data:{id:'edge:'+id,source:parent,target:id},classes:edgeClass});
    return id;
  }
  const fmt=v=>v===undefined||v===null||v===''?'نامشخص':String(v);
  const root='stock', stockId=String(stock._id);
  const sales=(report.allocation||[]).filter(x=>String(x.stock_id)===stockId);
  const inbound=(report.inbound_by_stock||{})[stock._id]||[];
  const inboundFull=new Map((report.inbound_documents||[]).map(x=>[String(x._id),x]));
  const receipts=new Map();
  if(stock.receipt){const r=stock.receipt;receipts.set(String(r.receipt_id||r._id||r.purchase_no),r);}
  for(const r of stock.candidate_receipt_ids||[])if(!receipts.has(String(r)))receipts.set(String(r),{receipt_id:r});
  for(const s of sales){if(!s.receipt_id&&!s.purchase_no)continue;const id=String(s.receipt_id||[s.purchase_no,s.purchase_date].join('|'));receipts.set(id,{...receipts.get(id),receipt_id:s.receipt_id||id,purchase_no:s.purchase_no||receipts.get(id)?.purchase_no,purchase_date:s.purchase_date||receipts.get(id)?.purchase_date});}
  add(root,'انبار مجازی\n'+fmt(stock.inventory_code)+'\nمانده '+fmt(stock.remaining),Number(stock.allocated)>0?(Number(stock.projected_remaining)===0?'stockzero':'stock'):'review',[
    ['کد انبار مجازی',stock.inventory_code],['کالا',stock.item_name],['IRC',stock.irc],['صادرکننده',stock.issuer],['تاریخ ورود',stock.entry_date],['باقیمانده فعلی',stock.remaining],['تخصیص پیشنهادی',stock.allocated],['مانده پیشنهادی',stock.projected_remaining],['وضعیت','پیش‌بررسی؛ تأیید زنده انجام نشده']]);
  if(close.has(root))return {elements:els,details};
  const inboundGroup=add('group:inbound','اسناد دریافتی آیمد\n'+inbound.length+' ردیف','group',[['تعداد ردیف',inbound.length],['ارتباط','نامزد بررسی؛ پیوند قطعی با رسید سپیدار اثبات نشده']],root);
  if(!close.has(inboundGroup))inbound.forEach((x,i)=>{
    const f=inboundFull.get(String(x.inbound_line_id))||{};
    add('inbound:'+i,'سند دریافتی\n'+fmt(x.document_no||f.document_no)+'\nتعداد '+fmt(x.qty??f.qty),'inbound',[
      ['شماره سند',x.document_no||f.document_no],['کالا',f.product_name],['تاریخ توزیع',f.distribution_date],['تعداد',x.qty??f.qty],['فی ریالی',f.unit_price_rial],['صادرکننده',f.issuer],['وضعیت ارتباط','پیشنهادی؛ تأیید قطعی نشده']],inboundGroup);
  });
  const receiptGroup=add('group:receipts','رسیدهای سپیدار\n'+receipts.size+' رسید','group',[['تعداد',receipts.size],['ارتباط','رسیدهای نامزد و رسیدهای مسیر تخصیص پیشنهادی']],root);
  const grouped=new Map();const independent=[];
  for(const s of sales){const key=String(s.receipt_id||[s.purchase_no,s.purchase_date].join('|'));if(receipts.has(key)){if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(s);}else independent.push(s);}
  let saleIndex=0;
  const saleNode=(s,parent)=>{const r=receiverInfo(s);return add('sale:'+saleIndex++,'فروش '+fmt(s.invoice_no)+'\nتعداد '+fmt(s.qty)+'\n'+r.note,r.kind,[
    ['شماره فاکتور',s.invoice_no],['تاریخ',s.invoice_date],['خریدار',s.customer],['کد گیرنده',r.code],['نوع گیرنده (TypeID)',r.type||'بررسی نشده'],['وضعیت کد گیرنده',r.reason],['تعداد تخصیص پیشنهادی',s.qty],['فی ریالی',s.unit_price_rial],['شناسه ردیف فروش',s.sale_line_id],['وضعیت',s.live_validation||'تأیید زنده نشده']],parent,'proposed');};
  if(!close.has(receiptGroup)){let i=0;for(const [key,r] of receipts){const id='receipt:'+key, rows=grouped.get(key)||[];add(id,'رسید '+fmt(r.purchase_no||r.receipt_id||key)+'\n'+rows.length+' فروش','receipt',[
      ['شماره رسید / خرید',r.purchase_no],['تاریخ',r.purchase_date],['کد کالا',r.product_code],['شناسه رسید',r.receipt_id||r._id||key],['تعداد ردیف فروش پیشنهادی',rows.length]],receiptGroup,rows.length?'proposed':'candidate');
      if(!close.has(id))rows.forEach(s=>saleNode(s,id));i++;}}
  // The invoice/receipt association is only drawn for rows that provide it explicitly.
  const direct=add('group:sales','فروش بدون رسید مشخص\n'+independent.length+' ردیف','group',[['ردیف فروش بدون رسید مشخص',independent.length],['وضعیت','ارتباط قطعی با رسید مشخص نیست']],root);
  if(!close.has(direct))independent.forEach(s=>saleNode(s,direct));
  return {elements:els,details};
}

const E=id=>document.getElementById(id);
let cy=null,report=null,roots=[],selected='',closed=new Set(),selectedNode='',graphData=null,resizeObserver=null,liveReport=null,storedReport=null,storedRoots=[],liveAttempted=false,livePending=false;
const fa=v=>v===null||v===undefined||v===''?'نامشخص':typeof v==='number'?v.toLocaleString('fa-IR'):String(v);
const el=(tag,t)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;return e};
function horizontalPositions(elements){
  const children=new Map(),positions=Object.create(null);
  for(const e of elements)if(e.group==='edges'){const {source,target}=e.data;if(!children.has(source))children.set(source,[]);children.get(source).push(target);}
  let leaf=0;
  function place(id,depth){const kids=children.get(id)||[];const ys=kids.map(k=>place(k,depth+1));const y=ys.length?(ys[0]+ys[ys.length-1])/2:leaf++*116;positions[id]={x:-depth*265,y};return y;}
  place('stock',0);return positions;
}
function layout(){if(!cy)return;cy.resize();cy.layout({name:'preset',positions:horizontalPositions(graphData.elements),fit:true,padding:32,animate:false}).run();}
function showDetails(id){const d=graphData?.details[id];selectedNode=id||'';const p=E('graphDetails');p.replaceChildren();if(!d){p.append(el('p','برای مشاهده جزئیات روی یک گره بزنید.'));return}p.append(el('h4',d.label.replaceAll('\n',' · ')));const dl=el('dl');for(const [k,v] of d.fields){dl.append(el('dt',k),el('dd',fa(v)))}p.append(dl);const hasChild=id==='stock'||id.startsWith('group:')||id.startsWith('receipt:');E('graphBranch').disabled=!hasChild;E('graphBranch').textContent=closed.has(id)?'باز کردن شاخه':'بستن شاخه'}
function render(){const s=roots.find(x=>String(x._id)===selected);if(!s){if(cy){cy.destroy();cy=null}E('graphStatus').textContent='کد انباری با این فیلتر پیدا نشد.';E('graphDetails').replaceChildren();E('graphBranch').disabled=true;return}
if(typeof window.cytoscape!=='function'){E('graphStatus').textContent='نمای گرافیکی در دسترس نیست. از نمای فهرستی استفاده کنید.';E('graphList').checked=true;E('roots').hidden=false;return}
graphData=buildMihanGraph(report,s,closed);
if(cy)cy.destroy();
cy=window.cytoscape({container:E('graphCanvas'),elements:graphData.elements,layout:{name:'preset'},minZoom:0.08,maxZoom:3.5,boxSelectionEnabled:false,style:[
{selector:'node',style:{'label':'data(label)','background-color':'#e6edf5','border-width':2,'border-color':'#8ba1b8','shape':'round-rectangle','width':155,'height':60,'text-wrap':'wrap','text-max-width':145,'font-family':'Tahoma, Arial, sans-serif','font-size':13,'text-valign':'center','text-halign':'center','color':'#172c42','padding':5}},
{selector:'node[kind = "stock"]',style:{'background-color':'#dbeafe','border-color':'#2563eb','width':188,'height':78}},
{selector:'node[kind = "stockzero"]',style:{'background-color':'#dcfce7','border-color':'#16a34a','width':188,'height':78}},
{selector:'node[kind = "review"]',style:{'background-color':'#fef3c7','border-color':'#b45309','width':188,'height':78}},
{selector:'node[kind = "inbound"]',style:{'background-color':'#ccfbf1','border-color':'#0f766e'}},
{selector:'node[kind = "receipt"]',style:{'background-color':'#fef3c7','border-color':'#d97706'}},
{selector:'node[kind = "sale"]',style:{'background-color':'#e0f2fe','border-color':'#0284c7','width':205,'height':85,'text-max-width':195}},
{selector:'node[kind = "saleReceiverIssue"]',style:{'background-color':'#fff1e6','border-color':'#c2410c','width':205,'height':85,'text-max-width':195}},
{selector:'node:selected',style:{'border-width':4,'border-color':'#0f172a'}},
{selector:'edge',style:{'width':1.6,'curve-style':'bezier','line-color':'#9aacc0','target-arrow-color':'#9aacc0','target-arrow-shape':'triangle'}},
{selector:'.candidate',style:{'line-style':'dashed'}},
{selector:'.proposed',style:{'line-color':'#3882ab','target-arrow-color':'#3882ab'}}
]});
cy.on('tap','node',evt=>showDetails(evt.target.id()));
layout();const saleRows=(report.allocation||[]).filter(x=>String(x.stock_id)===String(s._id));const issueCount=saleRows.filter(x=>receiverInfo(x).kind==='saleReceiverIssue').length;E('graphStatus').textContent=fa(saleRows.length)+' ردیف فروش پیشنهادی · '+fa(issueCount)+' دارای مشکل کد گیرنده · همه فروش‌ها حفظ شده‌اند؛ ثبت قطعی نیست.';
if(!graphData.details[selectedNode])selectedNode='stock';showDetails(selectedNode);
const item=cy.getElementById(selectedNode);if(item.length)item.select();
}
function refresh(data,filtered){storedReport=data;storedRoots=filtered||[];report=liveReport||data;const search=(E('search')?.value||'').trim().toLowerCase(),mode=E('filter')?.value||'all';const use=new Map();for(const a of report.allocation||[]){const k=String(a.stock_id);use.set(k,(use.get(k)||0)+Number(a.qty||0))}const eligible=(liveReport?report.stock:storedRoots).map(r=>({...r,allocated:use.get(String(r._id))||0,projected_remaining:Number(r.remaining)-(use.get(String(r._id))||0)}));roots=eligible.filter(r=>Number(r.remaining)>0&&(mode==='all'||(mode==='allocated'?r.allocated>0:!r.allocated))&&(!search||[r.inventory_code,r.irc,r.item_name,r.issuer].join(' ').toLowerCase().includes(search)||(report.allocation||[]).some(a=>String(a.stock_id)===String(r._id)&&[a.invoice_no,a.purchase_no,a.customer,a.receipt_id].join(' ').toLowerCase().includes(search))||((report.inbound_by_stock||{})[r._id]||[]).some(a=>String(a.document_no||'').toLowerCase().includes(search))));const sel=E('graphStock');if(!sel)return;const previous=selected;sel.replaceChildren();for(const r of roots){const opt=el('option',String(r.inventory_code)+' | '+String(r.item_name||'')+' | مانده '+fa(r.remaining));opt.value=String(r._id);sel.append(opt)}selected=roots.some(x=>String(x._id)===previous)?previous:String(roots[0]?._id||'');if(previous!==selected){closed.clear();selectedNode='stock'}sel.value=selected;render();E('graphSource').textContent=liveReport?'اطلاعات زنده · تاریخ گزارش '+(liveReport.summary?.snapshot||''):'گزارش ذخیره‌شده · تاریخ گزارش '+(data.summary?.snapshot||'');if(!liveAttempted){liveAttempted=true;loadLive()}}
async function loadLive(){if(livePending)return;livePending=true;const b=E('graphLiveRefresh');b.disabled=true;try{const r=await fetch('/api/mihan-graph',{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error();const d=await r.json();if(d.source!=='live'||!Array.isArray(d.stock)||!Array.isArray(d.allocation))throw Error();liveReport=d;if(storedReport)refresh(storedReport,storedRoots)}catch{liveReport=null;if(storedReport)refresh(storedReport,storedRoots);E('graphSource').textContent='گزارش ذخیره‌شده · اتصال زنده در دسترس نیست'}finally{livePending=false;b.disabled=false}}
function init(){if(!E('graphCanvas'))return;const legend=document.querySelector('.graph-legend');if(legend){legend.append(el('span','نارنجی پررنگ: کد گیرنده مشکل دارد؛ فروش حذف نشده'));legend.append(el('span','مسیر افقی: از انبار در سمت راست به فروش در سمت چپ'));}E('graphLiveRefresh').onclick=loadLive;E('graphStock').onchange=()=>{selected=E('graphStock').value;closed.clear();selectedNode='stock';render()};E('graphFit').onclick=()=>{if(cy){cy.resize();cy.fit(undefined,32)}};for(const [id,factor] of [['graphZoomIn',1.3],['graphZoomOut',1/1.3]])E(id).onclick=()=>{if(cy)cy.zoom({level:Math.max(cy.minZoom(),Math.min(cy.maxZoom(),cy.zoom()*factor)),renderedPosition:{x:cy.width()/2,y:cy.height()/2}})};
E('graphBranch').onclick=()=>{if(!selectedNode)return;if(closed.has(selectedNode))closed.delete(selectedNode);else closed.add(selectedNode);render()};
E('graphExpand').onclick=()=>{closed.clear();render()};
E('graphList').onchange=()=>{E('roots').hidden=!E('graphList').checked;E('graphPanel').hidden=E('graphList').checked;if(!E('graphList').checked)requestAnimationFrame(()=>{if(cy){cy.resize();cy.fit(undefined,32)}else render()})};
E('roots').hidden=true;
document.querySelector('[data-tab="tree"]')?.addEventListener('click',()=>requestAnimationFrame(()=>{if(cy&&!E('graphPanel').hidden){cy.resize();cy.fit(undefined,32)}}));
if(typeof ResizeObserver!=='undefined'){resizeObserver=new ResizeObserver(()=>{if(cy&&E('graphCanvas').offsetWidth)cy.resize()});resizeObserver.observe(E('graphCanvas'));}
}
init();window.MihanGraph={refresh};
})();