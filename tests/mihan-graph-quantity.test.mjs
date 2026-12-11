import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../cloudflare/mihan-graph.js',import.meta.url),'utf8');
const start=source.indexOf('const inboundPlanCache='),stop=source.indexOf('function buildOverviewGraph(',start);
assert.ok(start>=0&&stop>start,'matching engine exists');
const {selectInboundByStock,buildMihanGraph}=new Function(source.slice(start,stop)+
'\nreturn {selectInboundByStock,buildMihanGraph};')();
function fixture(remaining,distributed,receiptQty,sold){
 const stock={_id:'stock1',inventory_code:'123456',remaining,item_name:'کالای آزمایشی',
  irc:'1234567890123456',issuer:'تأمین کننده'};
 const doc={_id:'doc1',document_no:'56565656',qty:distributed,
  irc:stock.irc,approved:true,product_name:stock.item_name};
 return {stock:[stock],inbound_documents:[doc],
  inbound_by_stock:{stock1:[{inbound_line_id:'doc1',qty:distributed,document_no:doc.document_no}]},
  allocation:[{stock_id:'stock1',receipt_id:'rec1',purchase_no:'100',
    receipt_qty:receiptQty,qty:sold,invoice_no:'1405_500',invoice_date:'1405/09/20',
    receiver_code:'1234',unit_price_rial:1500,sale_line_id:'sales_1'}]};
}
const graph=r=>buildMihanGraph(r,r.stock[0],new Set());
const selected=r=>selectInboundByStock(r).chosen.get('stock1');
test('all equal quantities have highest priority and a green four-level path',()=>{
 const r=fixture(100,100,100,100),g=graph(r);
 assert.equal(selected(r).length,1);
 assert.equal(g.summary.bestRoutes,1);
 assert.equal(g.summary.perfectRoutes,1);
 assert.deepEqual(g.elements.filter(x=>x.group==='nodes'&&(x.classes==='best'||x.classes==='perfect')).map(x=>x.data.id),
  ['stock','inbound:0','receipt:rec1','sale:rec1:0']);
});
test('a smaller IMED distribution with an equally sized receipt and sales is valid',()=>{
 const r=fixture(100,60,60,60);
 assert.equal(selected(r).length,1);
 assert.equal(graph(r).summary.bestRoutes,1);
 assert.equal(graph(r).summary.perfectRoutes,0);
});
test('distribution above the remaining stock is excluded, but remains a grey candidate',()=>{
 const r=fixture(100,150,150,100),g=graph(r);
 assert.equal(selected(r).length,0);
 assert.equal(g.summary.bestRoutes,0);
 assert.ok(g.elements.some(x=>x.group==='nodes'&&x.data.kind==='review'));
});
test('receipt unequal to IMED distribution cannot be a green best match',()=>{
 assert.equal(graph(fixture(100,60,80,60)).summary.bestRoutes,0);
});
test('not fully reconciled sales count is shown but not marked green',()=>{
 assert.equal(graph(fixture(100,60,60,40)).summary.bestRoutes,0);
});
test('sale quantity greater than remaining is never marked green',()=>{
 assert.equal(graph(fixture(100,60,60,110)).summary.bestRoutes,0);
});
test('missing receipt quantity is not silently considered a match',()=>{
 assert.equal(graph(fixture(100,60,null,60)).summary.bestRoutes,0);
});
test('direct equal-stock quantity wins over a smaller quantity for the same stock',()=>{
 const r=fixture(100,60,60,60);
 r.inbound_documents.push({_id:'doc2',qty:100,document_no:'777777',approved:true,
  irc:r.stock[0].irc,product_name:r.stock[0].item_name});
 r.inbound_by_stock.stock1.push({inbound_line_id:'doc2',qty:100,document_no:'777777'});
 r.allocation[0].receipt_qty=100;r.allocation[0].qty=100;
 assert.deepEqual(selected(r).map(x=>x.inbound_line_id),['doc2']);
 assert.equal(graph(r).summary.bestRoutes,1);
});
test('multiple smaller distributions can cover the remaining without exceeding it',()=>{
 const r=fixture(100,60,60,60);
 r.inbound_documents.push({_id:'doc2',qty:40,document_no:'777777',approved:true,
   irc:r.stock[0].irc,product_name:r.stock[0].item_name});
 r.inbound_by_stock.stock1.push({inbound_line_id:'doc2',qty:40,document_no:'777777'});
 r.allocation.push({...r.allocation[0],receipt_id:'rec2',qty:40,receipt_qty:40,
  invoice_no:'1405_501',sale_line_id:'sales_2'});
 assert.equal(selected(r).reduce((a,x)=>a+x.qty,0),100);
 assert.equal(graph(r).summary.bestRoutes,2);
});
test('a shared IMED document line is never double assigned to separate stock roots',()=>{
 const r=fixture(100,60,60,60);
 r.stock.push({...r.stock[0],_id:'stock2',inventory_code:'999999'});
 r.inbound_by_stock.stock2=[{inbound_line_id:'doc1',qty:60,document_no:'56565656'}];
 const plan=selectInboundByStock(r);
 assert.equal([...plan.chosen.values()].flat().length,1);
 assert.equal(plan.reserved.get('doc1'),60);
});
