import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const code=readFileSync(new URL('../cloudflare/mihan-graph.js',import.meta.url),'utf8');
const begin=code.indexOf('const inboundPlanCache='),end=code.indexOf('\nfunction buildOverviewGraph(',begin);
assert.ok(begin>=0&&end>begin,'graph domain functions must remain available');
const {selectInboundByStock,buildMihanGraph}=new Function(code.slice(begin,end)+
 '\nreturn {selectInboundByStock,buildMihanGraph};')();

function fixture(remaining,distributed,receiptQty,sold) {
  const inventory={_id:'stock1',inventory_code:'123456',item_name:'کالای آزمایشی',
    irc:'1234567890123456',issuer:'تأمین‌کننده',remaining};
  const document={_id:'document1',document_no:'12345678',qty:distributed,
    product_name:'کالای آزمایشی',irc:inventory.irc,approved:true};
  return {stock:[inventory],inbound_documents:[document],
    inbound_by_stock:{stock1:[{inbound_line_id:document._id,document_no:document.document_no,qty:distributed}]},
    allocation:[{stock_id:'stock1',receipt_id:'receipt1',receipt_qty:receiptQty,
      purchase_no:'456',purchase_date:'1405/09/10',qty:sold,invoice_no:'1405_111',
      invoice_date:'1405/09/11',unit_price_rial:12345,receiver_code:'12345678'}]};
}
const selected=report=>selectInboundByStock(report).chosen.get('stock1');
const graph=report=>buildMihanGraph(report,report.stock[0],new Set());
const green=report=>graph(report).elements.filter(x=>x.group==='nodes'&&x.classes==='best')
  .map(x=>x.data.id);

test('remaining <= original IMED distribution and original Sepidar receipt is valid',()=>{
 const report=fixture(100,150,150,60);
 assert.equal(selected(report).length,1);
 assert.equal(graph(report).summary.bestRoutes,1);
 assert.deepEqual(green(report),['stock','inbound:0','receipt:receipt1','sale:receipt1:0']);
});
test('matching IMED document with quantity equal to remaining is also valid',()=>{
 const report=fixture(100,100,100,40);
 assert.equal(graph(report).summary.bestRoutes,1);
});
test('reject IMED distribution below remaining, retain alternative node',()=>{
 const report=fixture(100,90,150,60);
 assert.equal(selected(report).length,0);
 assert.equal(graph(report).summary.bestRoutes,0);
 assert.ok(graph(report).elements.some(x=>x.data?.kind==='review'));
});
test('Sepidar inbound receipt below remaining cannot be green',()=>{
 assert.equal(graph(fixture(100,150,80,60)).summary.bestRoutes,0);
});
test('sales exceeding the remaining stock cannot be green',()=>{
 assert.equal(graph(fixture(100,150,150,110)).summary.bestRoutes,0);
});
test('unknown original Sepidar receipt quantity is not treated as zero or approved',()=>{
 assert.equal(graph(fixture(100,150,null,60)).summary.bestRoutes,0);
});
test('a shared IMED source document cannot be allocated beyond its source quantity',()=>{
 const r=fixture(100,150,150,60);
 r.stock.push({...r.stock[0],_id:'stock2',inventory_code:'999999'});
 r.inbound_by_stock.stock2=[{inbound_line_id:'document1',document_no:'12345678',qty:150}];
 const plan=selectInboundByStock(r);
 assert.equal([...plan.chosen.values()].flat().length,1);
 assert.equal(plan.reserved.get('document1'),100);
 r.inbound_documents[0].qty=250;
 const r2={...r,inbound_by_stock:{
   stock1:[{inbound_line_id:'document1',qty:250}],
   stock2:[{inbound_line_id:'document1',qty:250}]
 }};
 const p2=selectInboundByStock(r2);
 assert.equal([...p2.chosen.values()].flat().length,2);
 assert.equal(p2.reserved.get('document1'),200);
});
