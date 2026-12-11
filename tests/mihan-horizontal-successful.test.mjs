import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../cloudflare/mihan-graph.js',import.meta.url),'utf8');
const common=source.slice(0,source.indexOf('const E=id=>'))+
  "const fa=v=>v===null||v===undefined?'نامشخص':String(v);\n"+
  source.slice(source.indexOf('function addProblemChildren('),source.indexOf('function layoutAllStocks('))+
  source.slice(source.indexOf('function solvedHorizontalSubgraph('),source.indexOf('function renderOverview('))+
  source.slice(source.indexOf('function auditStockGraph('),source.indexOf('function quickAuditStock('));
const {buildAllStockGraph,solvedHorizontalSubgraph,layoutSolvedHorizontalDAG}=
  new Function('return '+common+
    '\nreturn {buildAllStockGraph,solvedHorizontalSubgraph,layoutSolvedHorizontalDAG};})();')();

function fixture({receiverCode='99065020',known=true,quantity=100,
  saleDate='1403/09/20',withUnsolved=true,withShared=false}={}){
 const data={
  stock:[{_id:'s1',remaining:quantity,inventory_code:'1407439',
    irc:'IRC',item_name:'گان',issuer:'صبا'}],
  inbound_documents:[{_id:'d1',qty:quantity,approved:true,
    irc:'IRC',document_no:'52109243',distribution_date:'1403/09/20'}],
  inbound_by_stock:{s1:[{inbound_line_id:'d1',qty:quantity,document_no:'52109243'}]},
  receipt_original_qty:{r1:{source:'STORE',original_qty:quantity,document_no:'1354'}},
  allocation:[{stock_id:'s1',receipt_id:'r1',purchase_no:'1354',
    purchase_date:'1403/09/20',receipt_qty:quantity,qty:quantity,
    sale_line_id:'line1',invoice_no:'1403_1257',invoice_date:saleDate,
    receiver_code:receiverCode,unit_price_rial:1000}],
  receiver_reference:known&&receiverCode?{
   [receiverCode]:{name:'عرفان',status:'فعال',eligible_reference:1}}:{}
 };
 if(withUnsolved){
  data.stock.push({_id:'s-unmatched',remaining:40,inventory_code:'00000',irc:'IRC2',item_name:'بدون فروش'});
  data.inbound_documents.push({_id:'d-unmatched',qty:40,approved:true,irc:'IRC2',
    document_no:'not-sold',distribution_date:'1403/09/20'});
  data.inbound_by_stock['s-unmatched']=[{inbound_line_id:'d-unmatched',qty:40,document_no:'not-sold'}];
 }
 if(withShared){
  data.stock.push({...data.stock[0],_id:'s2',inventory_code:'1407438'});
  data.inbound_by_stock.s2=[{inbound_line_id:'d1',qty:quantity,document_no:'52109243'}];
  data.allocation.push({...data.allocation[0],stock_id:'s2'});
 }
 return data;
}
function renderData(args){
 const data=fixture(args),full=buildAllStockGraph(data,data.stock);
 const solved=solvedHorizontalSubgraph(full);
 const layout=layoutSolvedHorizontalDAG(solved.nodes,solved.edges);
 return {full,solved,layout};
}
const ids=g=>new Set(g.nodes.map(x=>x.data.id));

test('successful path and one documented review result per unsolved stock',()=>{
 const {solved,layout}=renderData({});
 assert.equal(solved.stockCount,2);
 assert.equal(solved.solvedStocks,1);
 assert.equal(solved.reviewedStocks,1);
 assert.equal(solved.outcomeCount,2);
 assert.equal(solved.saleCount,1);
 assert.equal(solved.proposedReduction,100);
 assert.ok(ids(solved).has('stock:s-unmatched'));
 assert.ok(ids(solved).has('review:s-unmatched:outcome'));
 assert.ok(ids(solved).has('imed:d-unmatched'));
 assert.equal(solved.nodes.filter(n=>n.data.kind==='sale').length,1);
 assert.equal(layout.componentCount,2);
});
test('all four columns follow RTL horizontal progression',()=>{
 const {solved,layout}=renderData({});
 const x=id=>layout.positions.get(id).x;
 assert.ok(x('stock:s1')>x('imed:d1'));
 assert.ok(x('imed:d1')>x('receipt:r1'));
 assert.ok(x('receipt:r1')>x('sale:line1'));
 assert.equal(new Set(solved.nodes.map(n=>layout.positions.get(n.data.id).x)).size,4);
});
test('receiver missing -> retain blue inventory and one yellow review outcome',()=>{
 const {solved}=renderData({receiverCode:''});
 assert.equal(solved.saleCount,0);
 assert.equal(solved.stockCount,2);
 assert.equal(solved.reviewedStocks,2);
 assert.equal(solved.nodes.filter(n=>n.data.kind==='stock').length,2);
 assert.equal(solved.nodes.filter(n=>n.classes==='needs-review').length,2);
 assert.equal(solved.nodes.filter(n=>n.data.kind==='sale').length,0);
});
test('unknown receiver reference -> unsolved sales remain hidden, reason visible',()=>{
 const {solved}=renderData({receiverCode:'00000000',known:false});
 assert.equal(solved.saleCount,0);
 assert.equal(solved.stockCount,2);
 assert.equal(solved.reviewedStocks,2);
 assert.ok(solved.outcomes.every(x=>x.state==='needs-review'));
});
test('sale earlier than distribution by three days -> review, not green',()=>{
 const {solved}=renderData({saleDate:'1403/09/17'});
 assert.equal(solved.saleCount,0);
 assert.equal(solved.reviewedStocks,2);
 assert.ok(solved.nodes.every(n=>n.data.kind!=='sale'));
});
test('sale exactly two days earlier remains a success',()=>{
 const {solved}=renderData({saleDate:'1403/09/18'});
 assert.equal(solved.saleCount,1);
 assert.equal(solved.proposedReduction,100);
});
test('shared IMED, receipt and sale reference are not duplicated in horizontal view',()=>{
 const {full,solved,layout}=renderData({withShared:true});
 assert.equal(solved.saleCount,1);
 assert.equal(solved.proposedReduction,100);
 assert.equal([...solved.nodes].filter(n=>n.data.kind==='sale').length,1);
 assert.equal([...solved.nodes].filter(n=>n.data.kind==='receipt').length,1);
 assert.equal([...solved.nodes].filter(n=>n.data.id==='imed:d1').length,1);
 // The separate unsolved stock may have a DIFFERENT legitimate IMED
 // candidate. Its review link is amber, and shared d1 remains unique.
 assert.ok(solved.edges.some(e=>e.data.source==='stock:s2'&&
   e.data.target==='imed:d1'&&e.classes==='needs-review'));
 assert.equal(new Set(solved.nodes.map(x=>x.data.id)).size,solved.nodes.length);
 assert.ok([...layout.positions.values()].every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));
});
test('all displayed edges have valid unique sources; review links are not green',()=>{
 const {solved,layout}=renderData({});
 const nodeIds=ids(solved);
 for(const edge of solved.edges){
  assert.ok(nodeIds.has(edge.data.source));
  assert.ok(nodeIds.has(edge.data.target));
  assert.ok(['best','perfect','equal-parent','alternative','needs-review'].includes(edge.classes));
  if(edge.data.target.includes(':outcome'))
    assert.equal(edge.classes,'needs-review');
 }
 assert.equal(layout.positions.size,nodeIds.size);
});

test('all 297 positive inventory roots retain a distinct non-fictional answer',()=>{
 const stocks=Array.from({length:297},(_,i)=>({
   _id:'no-sale-'+i,inventory_code:String(100000+i),remaining:100,
   irc:'IRC-'+i,item_name:'کالای '+i,issuer:'میهن'}));
 const report={stock:stocks,inbound_documents:[],allocation:[],
   inbound_by_stock:{},receiver_reference:{},receipt_original_qty:{}};
 const full=buildAllStockGraph(report,stocks);
 const solved=solvedHorizontalSubgraph(full);
 assert.equal(solved.stockCount,297);
 assert.equal(solved.reviewedStocks,297);
 assert.equal(solved.outcomeCount,297);
 assert.equal(solved.saleCount,0);
 assert.equal(solved.proposedReduction,0);
 assert.equal(new Set(solved.nodes.map(n=>n.data.id)).size,solved.nodes.length);
 for(const stock of stocks){
   const id='stock:'+stock._id;
   const reviews=solved.outcomes.filter(x=>x.stock_id===id);
   assert.equal(reviews.length,1);
   assert.equal(reviews[0].state,'needs-review');
   assert.ok(solved.edges.some(x=>x.data.source===id));
 }
});
test('review candidates use original IMED source identity, not a fictional invoice',()=>{
 const {solved}=renderData({receiverCode:''});
 const candidate=solved.outcomes.find(x=>x.stock_id==='stock:s1');
 assert.equal(candidate.candidate_imed,'imed:d1');
 assert.ok(solved.edges.some(e=>e.data.source==='imed:d1'&&
   e.data.target==='review:s1:outcome'&&e.classes==='needs-review'));
 assert.ok(solved.nodes.every(n=>n.data.kind!=='sale'));
});

test('mobile horizontal viewport never auto-fits all 297 stock rows',()=>{
 assert.ok(source.includes('const fitReadable=()=>'));
 assert.ok(source.includes("view.scale=Math.max(.40,Math.min(.86,(w-24)/graphWidth))"));
 assert.ok(source.includes("if(!overview)cy.fit(undefined,32)"));
 assert.ok(source.includes('function layoutSolvedHorizontalDAG('));
 assert.ok(source.includes("direction:rtl"));
});

test('mobile horizontal column buttons pan instead of switching to vertical tree',()=>{
 assert.ok(source.includes("['انبار 🔵','سند آیمد','رسید سپیدار','فروش / نتیجه']"));
 assert.ok(source.includes('cell.onclick=()=>cy?.focusColumn?.(depth)'));
 assert.ok(source.includes('focusColumn(depth){'));
 assert.ok(source.includes('view.x=w*.50-x*view.scale'));
 assert.ok(source.includes('clicking an inventory root stays in the global horizontal view')||
   source.includes('Clicking an inventory root stays in the global horizontal view'));
});
