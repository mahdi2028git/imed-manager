import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../cloudflare/mihan-graph.js',import.meta.url),'utf8')
const end=/init\(\);window\.MihanGraph=\{refresh\};\s*\}\)\(\);\s*$/
const a=new Function('return '+source.replace(end,'return {computeMatchCycle,graphXmlFileCheck};})();'))()
const row={sale_line_id:'s1',receipt_id:'r1',invoice_no:'158',invoice_date:'1397/04/09',irc:'1234567890123456',inventory_code:'123',unit_price_rial:100,qty:1,customer:'الف'}
const ref={types:[{type_id:'2'}],receivers:[{receiver_code:'99',name:'الف',status:'فعال',eligible_reference:1,type_id_candidate:'2'}]}
test('missing stock date blocks locally clean XML',()=>{
 const calc=entry_date=>a.computeMatchCycle({stock:[{inventory_code:'123',irc:row.irc,remaining:100,entry_date}],allocation:[row]},ref).invoices[0]
 assert.equal(calc('1397/04/08').ready,true)
 assert.equal(calc('').ready,false);assert.equal(calc('1397/13/01').ready,false)
 assert.equal(calc('1397/04/10').ready,false)
})
test('actual XML byte and row caps apply to all download modes',()=>{
 const inv={invoice:'1397_158',errors:[],rows:[{fields:{InvoiceNo:'1397_158',Count:1},errors:[]}]}
 const ok=a.graphXmlFileCheck([inv],true,1,10000)
 assert.equal(ok.rows,1);assert.equal(ok.bytes,new TextEncoder().encode(ok.xml).length)
 assert.throws(()=>a.graphXmlFileCheck([inv,inv],true,1,10000))
 assert.throws(()=>a.graphXmlFileCheck([inv],false,1,10))
})
