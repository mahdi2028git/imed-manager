import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../cloudflare/mihan-graph.js',import.meta.url),'utf8');
const core=source.slice(0,source.indexOf('const E=id=>'))+
 "const fa=v=>v===null||v===undefined?'نامشخص':String(v);\n"+
 source.slice(source.indexOf('function addProblemChildren('),source.indexOf('function layoutAllStocks('))+
 source.slice(source.indexOf('function auditStockGraph('),source.indexOf('function quickAuditStock('));
const {buildAllStockGraph,ReceiverReferenceSpecification,saleDistributionLag,jalaliDayNumber}=
  new Function('return '+core+'\nreturn {buildAllStockGraph,ReceiverReferenceSpecification,saleDistributionLag,jalaliDayNumber};})();')();

function fixture({qty=100,invoiceDate='1403/09/20',distributionDate='1403/09/20',
  receiverCode='99065020',reference=true,duplicateStock=false,secondSale=false,
  receiptQty=100}={}){
 const stocks=[{_id:'s1',remaining:qty,inventory_code:'1407439',irc:'IRC',item_name:'گان',issuer:'آزمایش'}];
 const imed=[{_id:'imed1',document_no:'52109243',qty:qty,approved:true,
   irc:'IRC',product_name:'گان',distribution_date:distributionDate}];
 const allocations=[{stock_id:'s1',receipt_id:'receipt1',purchase_no:'1354',
   purchase_date:'1403/09/20',receipt_qty:receiptQty,qty:secondSale?qty/2:qty,
   sale_line_id:'sale1',invoice_no:'1403_1257',invoice_date:invoiceDate,
   receiver_code:receiverCode,unit_price_rial:1500}];
 if(secondSale)allocations.push({...allocations[0],sale_line_id:'sale2',invoice_no:'1403_1258'});
 if(duplicateStock){
  stocks.push({...stocks[0],_id:'s2',inventory_code:'1407438'});
  allocations.push({...allocations[0],stock_id:'s2'});
 }
 return {
  stock:stocks,inbound_documents:imed,
  inbound_by_stock:{s1:[{inbound_line_id:'imed1',document_no:'52109243',qty}],
    s2:[{inbound_line_id:'imed1',document_no:'52109243',qty}]},
  receipt_original_qty:{receipt1:{source:'STORE',original_qty:receiptQty,document_no:'1354'}},
  allocation:allocations,
  receiver_reference:reference&&receiverCode?{[receiverCode]:{
    name:'عرفان',status:'فعال',eligible_reference:1}}:{},
 };
}
const run=x=>buildAllStockGraph(x,x.stock);
const node=(g,id)=>g.elements.find(x=>x.group==='nodes'&&x.data.id===id);
const edge=(g,from,to)=>g.elements.find(x=>x.group==='edges'&&
  x.data.source===from&&x.data.target===to);

test('global DAG uses one source node per stock/IMED/receipt/sale',()=>{
 const g=run(fixture());
 assert.equal(g.graphType,'global-dag');
 assert.equal(g.levels,4);
 assert.equal(g.uniqueNodes,4);
 assert.equal(g.selectedSales,1);
 assert.equal(g.proposedReduction,100);
 assert.equal(node(g,'stock:s1').data.consumedQty,100);
 assert.equal(node(g,'stock:s1').data.residualQty,0);
 assert.equal(node(g,'imed:imed1').data.consumedQty,100);
 assert.equal(node(g,'receipt:receipt1').data.originalQty,100);
 assert.equal(node(g,'sale:sale1').classes,'perfect');
 assert.equal(edge(g,'receipt:receipt1','sale:sale1').classes,'perfect');
});
test('selected sale with verified eligible and active receiver becomes green',()=>{
 const g=run(fixture());
 assert.equal(g.receiverVerified,1);
 assert.equal(g.receiverMissing,0);
 assert.equal(node(g,'sale:sale1').classes,'perfect');
 const details=Object.fromEntries(g.details['sale:sale1'].fields);
 assert.match(details['کنترل کد گیرنده'],/فعال و واجد شرایط/);
 assert.equal(details['گیرنده مرجع'],'عرفان');
});
test('missing receiver cannot reserve shared capacity or become a green sale',()=>{
 const g=run(fixture({receiverCode:''}));
 assert.equal(g.receiverMissing,0);
 assert.equal(g.unverifiedCandidates>0,true);
 assert.equal(g.proposedReduction,0);
 assert.equal(g.selectedSales,0);
 assert.equal(node(g,'sale:sale1').classes,'alternative');
});
test('unverified receiver stays an alternative for review, not consumed',()=>{
 const g=run(fixture({receiverCode:'8888888',reference:false}));
 assert.equal(g.receiverUnverified,0);
 assert.equal(g.unverifiedCandidates>0,true);
 assert.equal(g.proposedReduction,0);
 assert.equal(node(g,'sale:sale1').classes,'alternative');
});
test('inactive receiver reference must not consume quantity or turn green',()=>{
 const r=fixture();
 r.receiver_reference['99065020'].status='غیرفعال';
 const g=run(r);
 assert.equal(g.proposedReduction,0);
 assert.equal(g.selectedSales,0);
 assert.equal(node(g,'sale:sale1').classes,'alternative');
});
test('unknown sale date cannot reserve quantity or be treated as green',()=>{
 const r=fixture({invoiceDate:null});
 const g=run(r);
 assert.equal(g.selectedSales,0);
 assert.equal(g.proposedReduction,0);
 assert.equal(node(g,'sale:sale1').classes,'alternative');
});
test('sale two days before IMED distribution is allowed and eligible for green',()=>{
 const g=run(fixture({invoiceDate:'1403/09/18'}));
 assert.equal(g.proposedReduction,100);
 assert.equal(node(g,'sale:sale1').classes,'perfect');
});
test('sale three days before IMED distribution is not selected',()=>{
 const g=run(fixture({invoiceDate:'1403/09/17'}));
 assert.equal(g.proposedReduction,0);
 assert.equal(g.selectedSales,0);
 assert.equal(node(g,'sale:sale1').classes,'alternative');
});
test('two invoices each 50 complete one receipt of 100 with no duplication',()=>{
 const g=run(fixture({secondSale:true}));
 assert.equal(g.selectedSales,2);
 assert.equal(g.proposedReduction,100);
 assert.equal(g.uniqueNodes,5);
 assert.equal(node(g,'sale:sale1').classes,'perfect');
 assert.equal(node(g,'sale:sale2').classes,'perfect');
});
test('shared source document, receipt, and sale are single nodes and never reused',()=>{
 const g=run(fixture({duplicateStock:true}));
 assert.equal(g.stockCount,2);
 assert.equal(g.selectedSales,1);
 assert.equal(g.proposedReduction,100);
 assert.equal(g.elements.filter(x=>x.group==='nodes'&&x.data.id==='imed:imed1').length,1);
 assert.equal(g.elements.filter(x=>x.group==='nodes'&&x.data.id==='receipt:receipt1').length,1);
 assert.equal(g.elements.filter(x=>x.group==='nodes'&&x.data.id==='sale:sale1').length,1);
 assert.equal(g.sharedNodes>=3,true);
 assert.equal(node(g,'receipt:receipt1').data.residualQty,0);
 assert.equal(node(g,'sale:sale1').data.consumedQty,100);
});
test('Jalali day tolerance crosses leap-year 1403/12/30',()=>{
 assert.equal(saleDistributionLag('1404/01/01','1403/12/30'),1);
 assert.equal(saleDistributionLag('1403/12/29','1404/01/01'),-2);
 assert.equal(saleDistributionLag('۱۴۰۳/۱۲/۳۰','۱۴۰۴/۰۱/۰۱'),-1);
 assert.equal(jalaliDayNumber('1404/12/30'),null);
});
test('no receiver reference may fake a verified status',()=>{
 const data=fixture({reference:false});
 assert.equal(ReceiverReferenceSpecification.evaluate(data,'99065020').state,'unverified');
});
