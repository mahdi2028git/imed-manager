import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../cloudflare/mihan-graph.js',import.meta.url),'utf8')
const end=/init\(\);window\.MihanGraph=\{refresh\};\s*\}\)\(\);\s*$/
const load=()=>new Function('return '+source.replace(end,'return {stockCardSummary,stockTreeStructure};})();'))()
test('stock cards count documents and distinct invoice numbers per stock',()=>{
 const a=load(),stock={_id:'a',remaining:100},rows=[{invoice_no:'1405_1',invoice_date:'1405/01/01',receipt_id:'r1',sale_line_id:'s1'},{invoice_no:'1405_1',invoice_date:'1405/01/01',receipt_id:'r2',sale_line_id:'s2',receiver_code:'99'},{invoice_no:'1404_1',invoice_date:'1404/01/01',receipt_id:'r2',sale_line_id:'s3',receiver_code:'99'}]
 const v=a.stockCardSummary({inbound_by_stock:{a:[{inbound_line_id:'d'},{inbound_line_id:'d'}]}},stock,rows)
 assert.equal(v.invoices,2);assert.equal(v.receipts,2);assert.equal(v.docs,1);assert.equal(v.missing,1)
})
test('tree keeps shared links while displaying each local node once',()=>{
 const a=load(),n=id=>({group:'nodes',data:{id,kind:'sale'}}),e=(s,t,classes)=>({group:'edges',data:{source:s,target:t},classes})
 const v=a.stockTreeStructure([n('r1'),n('r2'),n('s'),e('r1','s','best'),e('r2','s','alternative')])
 assert.equal(v.nodes.length,3);assert.equal(v.primary.get('s').data.source,'r1');assert.equal(v.cross.get('r2')[0].data.target,'s')
})
test('default uses independent graphical trees, not the heavyweight canvas',()=>{
 assert.match(source,/function render\(\)\{if\(overview\)renderStockDiagrams\(\);else renderSingleStockDiagram\(\);\}/)
 assert.match(source,/repeat\(5,minmax\(0,1fr\)\)/)
 assert.match(source,/const size=20/)
 assert.match(source,/const full=buildAllStockGraph\(base,/)
})

test('diagram root uses real item name and positive inventory balance',()=>{
 const a=new Function('return '+source.replace(end,'return {stockDiagramLayout,stockDiagramNodeText};})();'))()
 const s={item_name:'کالای الف',inventory_code:'1000',remaining:123},n={data:{id:'stock',kind:'stock'}};
 const root=a.stockDiagramNodeText(n,{},s);
 assert.equal(root.name,s.item_name);assert.equal(root.qty,123);
 const nodes=[n,{data:{id:'inbound:0'}},{data:{id:'receipt:0'}},{data:{id:'sale:0'}}],edges=nodes.slice(1).map((x,i)=>({data:{source:nodes[i].data.id,target:x.data.id},classes:'best'}))
 const p=a.stockDiagramLayout(nodes,edges);assert.equal(p.positions.size,4)
 assert.equal(p.positions.get('stock').y<p.positions.get('sale:0').y,true)
 assert.match(source,/Number\(s.remaining\)>0/)
})
