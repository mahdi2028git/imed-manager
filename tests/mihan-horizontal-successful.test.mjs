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

test('only source-backed 4-level successful path remains visible',()=>{
 const {full,solved,layout}=renderData({});
 assert.ok(full.uniqueNodes>solved.nodes.length,'incomplete branch must disappear');
 assert.equal(solved.stockCount,1);
 assert.equal(solved.saleCount,1);
 assert.equal(solved.nodes.length,4);
 assert.equal(solved.edges.length,3);
 assert.equal(solved.proposedReduction,100);
 assert.deepEqual([...ids(solved)].sort(),['imed:d1','receipt:r1','sale:line1','stock:s1']);
 assert.ok(!ids(solved).has('stock:s-unmatched'));
 assert.equal(layout.componentCount,1);
});
test('all four columns follow RTL horizontal progression',()=>{
 const {solved,layout}=renderData({});
 const x=id=>layout.positions.get(id).x;
 assert.ok(x('stock:s1')>x('imed:d1'));
 assert.ok(x('imed:d1')>x('receipt:r1'));
 assert.ok(x('receipt:r1')>x('sale:line1'));
 assert.equal(new Set(solved.nodes.map(n=>layout.positions.get(n.data.id).x)).size,4);
});
test('receiver missing -> no successful sales or orphaned stock/IMED nodes',()=>{
 const {solved}=renderData({receiverCode:''});
 assert.equal(solved.saleCount,0);
 assert.equal(solved.nodes.length,0);
 assert.equal(solved.edges.length,0);
 assert.equal(solved.stockCount,0);
});
test('unknown receiver reference -> hide provisional sale',()=>{
 const {solved}=renderData({receiverCode:'00000000',known:false});
 assert.equal(solved.saleCount,0);
 assert.equal(solved.nodes.length,0);
});
test('sale earlier than distribution by three days -> no successful path',()=>{
 const {solved}=renderData({saleDate:'1403/09/17'});
 assert.equal(solved.saleCount,0);
 assert.equal(solved.nodes.length,0);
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
 assert.equal([...solved.nodes].filter(n=>n.data.kind==='inbound').length,1);
 assert.equal(new Set(solved.nodes.map(x=>x.data.id)).size,solved.nodes.length);
 assert.ok([...layout.positions.values()].every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));
});
test('all visible edges have unique real nodes and exactly four business levels',()=>{
 const {solved,layout}=renderData({});
 const nodeIds=ids(solved);
 for(const edge of solved.edges){
  assert.ok(nodeIds.has(edge.data.source));
  assert.ok(nodeIds.has(edge.data.target));
  assert.ok(['best','perfect','equal-parent'].includes(edge.classes));
 }
 assert.equal(layout.positions.size,nodeIds.size);
});
