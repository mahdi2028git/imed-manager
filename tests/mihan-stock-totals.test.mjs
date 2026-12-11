import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../cloudflare/mihan-graph.js',import.meta.url),'utf8')
const end=/init\(\);window\.MihanGraph=\{refresh\};\s*\}\)\(\);\s*$/
const a=new Function('return '+source.replace(end,'return {graphStockTotals};})();'))()
test('stock footer counts distinct fiscal invoices and capacity-safe selected claims',()=>{
 const stock=[{_id:'a',remaining:100},{_id:'b',remaining:50},{_id:'c',remaining:0}]
 const details={s1:{fields:[['شماره فاکتور','1'],['تاریخ فروش','1405/01/01']]},s2:{fields:[['شماره فاکتور','1405_1'],['تاریخ فروش','1405/01/01']]},s3:{fields:[['شماره فاکتور','1'],['تاریخ فروش','1404/01/01']]}}
 const full={details,elements:['s1','s2','s3','unknown'].map(id=>({group:'nodes',data:{id,kind:'sale'}})),exportClaims:[{sale:'s1',stock_id:'a',qty:25},{sale:'s1',stock_id:'b',qty:25},{sale:'s2',stock_id:'a',qty:30},{sale:'s3',stock_id:'b',qty:60}]}
 const x=a.graphStockTotals({stock},full)
 assert.equal(x.balance,150);assert.equal(x.stockCount,2);assert.equal(x.invoices,2);assert.equal(x.unknown,1);assert.equal(x.reduction,55);assert.equal(x.remaining,95);assert.equal(x.selectedInvoices,1);assert.equal(x.invalidClaims,2)
 assert.ok(Math.abs(x.percent-36.6666667)<.00001)
 assert.equal(a.graphStockTotals({stock:[]},{elements:[],details:{},exportClaims:[]}).percent,0)
})
