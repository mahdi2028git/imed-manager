import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../cloudflare/mihan-graph.js',import.meta.url),'utf8')
const end=/init\(\);window\.MihanGraph=\{refresh\};\s*\}\)\(\);\s*$/
function load(){assert.match(source,end);return new Function('return '+source.replace(end,'return {graphDateOverrides,graphSupplyLists,graphSupplyCheck,graphSupplyParse,graphWorkingReport,graphXmlSplit,graphXmlSerialize};})();'))()}
test('graph date override is an isolated working copy, and original date remains unchanged',()=>{
 const a=load(),data={inbound_documents:[{_id:'d',document_no:'doc',distribution_date:'1405/01/01'}]};
 a.graphDateOverrides.set('d',{date:'1405/01/02',original:'1405/01/01',document:'doc'});
 assert.equal(a.graphWorkingReport(data).inbound_documents[0].distribution_date,'1405/01/02');
 assert.equal(data.inbound_documents[0].distribution_date,'1405/01/01');
})
test('supply list checks actual IRC and receiver nature without fabricating permission',()=>{
 const a=load(),irc='1234567890123456',data={receiver_reference:{'1':{nature:'داروخانه'}}};
 a.graphSupplyLists.set('pharmacy',{ircs:a.graphSupplyParse('IRC,Name\n'+irc+',Test'),name:'test.csv'});
 assert.equal(a.graphSupplyCheck(data,{irc},'1').state,'listed');
 assert.equal(a.graphSupplyCheck(data,{irc:'1111111111111111'},'1').state,'not-listed');
 assert.equal(a.graphSupplyCheck(data,{irc},'2').state,'unknown');
})
test('two XML groups are invoice-disjoint and preserve fiscal invoice numbers',()=>{
 const a=load(),irc='1234567890123456';
 const row={sale_line_id:'s1',stock_id:'st1',receipt_id:'r1',invoice_no:'1398_1',invoice_date:'1398/01/01',irc,inventory_code:'123',unit_price_rial:100,qty:10,customer:'بیمارستان الف',receiver_code:'99'};
 const base={stock:[{inventory_code:'123',irc,remaining:100}],allocation:[row,{...row,sale_line_id:'s2',invoice_no:'1398_2',qty:2}]};
 const ref={types:[{type_id:'2'}],receivers:[{receiver_code:'99',name:row.customer,status:'فعال',eligible_reference:1,type_id_candidate:'2'}]};
 const graph={elements:['s1','s2'].map(x=>({group:'nodes',data:{kind:'sale',id:'sale:'+x}})),exportClaims:[{sale:'sale:s1',stock_id:'st1',receipt:'receipt:r1',qty:10}]};
 const inv=a.graphXmlSplit(base,graph,{overrides:[]},ref),good=inv.filter(x=>x.ready),bad=inv.filter(x=>!x.ready);
 assert.equal(good.length,1);assert.equal(bad.length,1);
 assert.match(a.graphXmlSerialize(good,false),/<InvoiceNo>1398_1<\/InvoiceNo>/);
 assert.match(a.graphXmlSerialize(bad,true),/فقط بررسی/);
 assert.doesNotMatch(a.graphXmlSerialize(good,false),/1398_2/);
})
test('XML export does not use temporary graph dates or uploaded supply lists',()=>{
 assert.match(source,/const base=liveReport\|\|storedReport/);
 assert.match(source,/graphSupplyLists\.clear\(\);try\{full=buildAllStockGraph/);
 assert.match(source,/finally\{for\(const \[k,v\] of savedLists\)graphSupplyLists\.set/);
})


test('eight-file planning preserves whole invoices and separates review risk',()=>{
 const a=new Function('return '+source.replace(end,'return {graphXmlBatchPlan};})();'))()
 const inv=Array.from({length:16},(_,i)=>({invoice:'1405_'+i,ready:i<6,errors:i<6?[]:['خطا'],rows:[{fields:{Count:1,InvoiceNo:'1405_'+i},errors:[]}]}))
 const b=a.graphXmlBatchPlan(inv)
 assert.equal(b.length,8);assert.equal(b.flatMap(x=>x.invoices).length,16)
 assert.equal(new Set(b.flatMap(x=>x.invoices.map(y=>y.invoice))).size,16)
 assert.ok(b.every(x=>x.invoices.every(y=>x.review===!y.ready)))
 assert.ok(b.findIndex(x=>x.review)>0)
 assert.throws(()=>a.graphXmlBatchPlan([...inv,inv[0]]))
 assert.throws(()=>a.graphXmlBatchPlan(inv,2,1))
 assert.equal(a.graphXmlBatchPlan([]).length,0)
})
