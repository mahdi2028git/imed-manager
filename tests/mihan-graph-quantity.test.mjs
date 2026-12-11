import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../cloudflare/mihan-graph.js',import.meta.url),'utf8');
const start=source.indexOf('const inboundPlanCache='),stop=source.indexOf('function buildOverviewGraph(',start);
assert.ok(start>=0&&stop>start,'matching engine exists');
const {selectInboundByStock,buildMihanGraph,getSalesIndex}=new Function(source.slice(start,stop)+
'\nreturn {selectInboundByStock,buildMihanGraph,getSalesIndex};')();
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

function multiReceiptFixture(stockQty,imedQty,groups) {
 const r=fixture(stockQty,imedQty,groups[0]?.[0]||0,groups[0]?.[1]?.[0]||0);
 r.allocation=groups.flatMap(([receiptQty,quantities],i)=>quantities.map((quantity,j)=>({
  ...r.allocation[0],receipt_id:'receipt_'+i,purchase_no:'purchase_'+i,
  receipt_qty:receiptQty,qty:quantity,sale_line_id:'real_sale_'+i+'_'+j,
  invoice_no:'1405_'+(100+i*10+j),invoice_date:'1405/09/'+String(i+1).padStart(2,'0')
 })));
 return r;
}
test('one IMED document maps to TWO Sepidar receipts and FOUR sale invoices',()=>{
 const r=multiReceiptFixture(100,100,[[60,[20,40]],[40,[15,25]]]);
 const g=graph(r);
 assert.equal(g.summary.perfectRoutes,4);
 assert.equal(g.summary.bestRoutes,4);
 assert.equal(Object.fromEntries(g.details['inbound:0'].fields)['تعداد رسیدهای سپیدار منتخب'],2);
 assert.equal(Object.fromEntries(g.details.stock.fields)['مانده بعد از جمع فاکتورهای منتخب'],0);
 assert.equal(g.elements.filter(e=>e.group==='nodes'&&e.data.kind==='sale'&&e.classes==='perfect').length,4);
 assert.ok(g.elements.find(e=>e.group==='nodes'&&e.data.id==='receipt:receipt_0').data.label.includes('مقدار اصلی (دریافتی): 60'));
 assert.ok(g.elements.find(e=>e.group==='nodes'&&e.data.id==='receipt:receipt_1').data.label.includes('مقدار اصلی (دریافتی): 40'));
});
test('two Sepidar receipts and four sales may reconcile below remaining stock',()=>{
 const r=multiReceiptFixture(100,60,[[35,[20,15]],[25,[10,15]]]);
 const g=graph(r);
 assert.equal(g.summary.bestRoutes,4);
 assert.equal(g.summary.perfectRoutes,0);
 assert.equal(Object.fromEntries(g.details.stock.fields)['مانده بعد از جمع فاکتورهای منتخب'],40);
});
test('uncovered sales in second receipt leave IMED path grey',()=>{
 const r=multiReceiptFixture(100,100,[[60,[20,40]],[40,[15,15]]]);
 const g=graph(r);
 assert.equal(g.summary.bestRoutes,0);
 assert.equal(Object.fromEntries(g.details.stock.fields)['مانده بعد از جمع فاکتورهای منتخب'],10);
 assert.ok(g.elements.filter(e=>e.group==='nodes'&&e.data.kind==='sale').every(e=>e.classes!=='best'&&e.classes!=='perfect'));
});
test('receipts totaling 120 cannot both be consumed by IMED document of 100',()=>{
 const r=multiReceiptFixture(100,100,[[80,[20,60]],[40,[20,20]]]);
 const g=graph(r);
 assert.equal(g.summary.bestRoutes,0);
 assert.equal(Object.fromEntries(g.details['inbound:0'].fields)['جمع تعداد رسیدهای سپیدار این سند'],80);
 assert.equal(Object.fromEntries(g.details.stock.fields)['مانده بعد از جمع فاکتورهای منتخب'],20);
});
test('same Sepidar sale source row across receipts cannot count twice',()=>{
 const r=multiReceiptFixture(100,100,[[60,[20,40]],[40,[15,25]]]);
 r.allocation[3].sale_line_id=r.allocation[0].sale_line_id;
 const g=graph(r);
 assert.equal(g.summary.perfectRoutes,0);
 assert.equal(Object.fromEntries(g.details.stock.fields)['مانده بعد از جمع فاکتورهای منتخب'],25);
});

test('one report indexes sales once and keeps source invoice order',()=>{
 const r=fixture(100,100,100,100)
 r.allocation.push({...r.allocation[0],sale_line_id:'other',invoice_no:'1405_501',qty:1})
 const a=getSalesIndex(r)
 assert.equal(a,getSalesIndex(r))
 assert.deepEqual(a.byStock.get('stock1').map(x=>x.invoice_no),['1405_500','1405_501'])
 assert.equal(a.quantityByStock.get('stock1'),101)
})
test('a new report has independent indexed allocations',()=>{
 const a=fixture(100,100,100,100),b=fixture(100,100,100,60)
 assert.equal(getSalesIndex(a).quantityByStock.get('stock1'),100)
 assert.equal(getSalesIndex(b).quantityByStock.get('stock1'),60)
 assert.notEqual(getSalesIndex(a),getSalesIndex(b))
})

test('source original receipt quantity overrides stale historic receipt quantity',()=>{
 const r=fixture(100,100,20,100);
 r.receipt_original_qty={rec1:{original_qty:100,source:'STORE',document_no:'100',source_file:'404_STORE.xls'}};
 const g=graph(r);
 assert.equal(g.summary.perfectRoutes,1);
 assert.ok(g.elements.find(e=>e.data?.id==='receipt:rec1').data.label.includes('مقدار اصلی (دریافتی): 100'));
 assert.equal(Object.fromEntries(g.details['receipt:rec1'].fields)['منبع مقدار اصلی'],'سپیدار · مقدار اصلی');
});
test('one IMED distribution can be filled by two original Sepidar received quantities',()=>{
 const r=multiReceiptFixture(100,100,[[60,[20,40]],[40,[15,25]]]);
 r.allocation=r.allocation.map(x=>({...x,receipt_qty:null}));
 r.receipt_original_qty={receipt_0:{source:'STORE',original_qty:60},receipt_1:{source:'STORE',original_qty:40}};
 const g=graph(r);
 assert.equal(g.summary.perfectRoutes,4);
 assert.equal(Object.fromEntries(g.details['inbound:0'].fields)['جمع تعداد رسیدهای سپیدار این سند'],100);
});
test('missing quantity never becomes a false complete green route',()=>{
 const r=fixture(100,100,null,100),g=graph(r);
 assert.equal(g.summary.perfectRoutes,0);
 assert.ok(g.elements.find(e=>e.data?.id==='receipt:rec1').data.label.includes('مقدار اصلی (دریافتی): نامشخص'));
});

test('IMED child exactly equal to remaining stock is green even before whole path is complete',()=>{
 const r=fixture(100,100,100,60),g=graph(r);
 assert.equal(g.summary.perfectRoutes,0);
 assert.equal(g.elements.find(e=>e.data?.id==='inbound:0').classes,'equal-parent');
 assert.equal(g.elements.find(e=>e.data?.id==='edge:inbound:0').classes,'equal-parent');
 assert.equal(g.elements.find(e=>e.data?.id==='receipt:rec1').classes,'equal-parent');
 assert.equal(g.elements.find(e=>e.data?.id==='sale:rec1:0').classes,'alternative');
});
test('only the sale matching its actual Sepidar parent receipt is green',()=>{
 const r=fixture(100,100,80,80),g=graph(r);
 assert.equal(g.summary.perfectRoutes,0);
 assert.equal(g.elements.find(e=>e.data?.id==='inbound:0').classes,'equal-parent');
 assert.equal(g.elements.find(e=>e.data?.id==='receipt:rec1').classes,'alternative');
 assert.equal(g.elements.find(e=>e.data?.id==='sale:rec1:0').classes,'equal-parent');
 assert.equal(g.elements.find(e=>e.data?.id==='edge:sale:rec1:0').classes,'equal-parent');
});
test('one invoice smaller than its receipt is not locally green',()=>{
 const r=fixture(100,60,60,40),g=graph(r);
 assert.equal(g.summary.bestRoutes,0);
 assert.equal(g.elements.find(e=>e.data?.id==='inbound:0').classes,'alternative');
 assert.equal(g.elements.find(e=>e.data?.id==='receipt:rec1').classes,'equal-parent');
 assert.equal(g.elements.find(e=>e.data?.id==='sale:rec1:0').classes,'alternative');
});
test('matching quantities on unselected alternative IMED document do not create a green approval',()=>{
 const r=fixture(100,100,100,100);
 r.inbound_documents.push({_id:'doc2',qty:100,document_no:'ALT100',approved:false,
  irc:r.stock[0].irc,product_name:r.stock[0].item_name});
 r.inbound_by_stock.stock1.push({inbound_line_id:'doc2',qty:100,document_no:'ALT100'});
 const g=graph(r);
 const alt=g.elements.find(e=>e.group==='nodes'&&e.data.kind==='review'&&e.data.label.includes('ALT100'));
 assert.ok(alt);
 assert.equal(alt.classes,'alternative');
});

test('virtual inventory root always uses the blue Cytoscape style, after all green states',()=>{
 const strong=source.indexOf("{selector:'node.perfect'");
 const blue=source.lastIndexOf("{selector:'node[kind = \"stock\"],node[kind = \"stockzero\"]'");
 assert.ok(strong>0&&blue>strong,'blue root style must override green status');
 assert.ok(source.slice(blue,blue+220).includes("'background-color':'#bfdbfe'"));
 assert.ok(source.slice(blue,blue+220).includes("'border-color':'#2563eb'"));
});
test('canvas renders even completed green stock roots blue, while leaving edges green',()=>{
 assert.ok(source.includes("const rootStock=d.kind==='stock'||d.kind==='stockzero'"));
 assert.ok(source.includes("ctx.fillStyle=rootStock?'#bfdbfe'"));
 assert.ok(source.includes("ctx.strokeStyle=rootStock?(warn?'#b91c1c':'#2563eb')"));
 assert.ok(source.includes("e.classes==='perfect'?'#066e37'"),'matched edges stay dark green');
});
test('inventory with an issue remains blue with a red warning border',()=>{
 assert.ok(source.includes("node[kind = \"stock\"][issueCount > 0],node[kind = \"stockzero\"][issueCount > 0]"));
 assert.ok(source.includes("'background-color':'#bfdbfe','border-color':'#b91c1c'"));
});
