import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const p=JSON.parse(readFileSync(new URL('../cloudflare/mihan-ambiguity-patch.json',import.meta.url),'utf8'))
const group=new Function(p.helper+'\nreturn receiverAmbiguityGroups')()
test('separate ambiguous type and receiver, unique rows, reject stale selection',()=>{
 const r=(receiver_code,name,type_id_candidate,status='فعال')=>({receiver_code,name,name_key:name,type_id_candidate,status,eligible_reference:1})
 const refs={types:[{type_id:'2',label:'درمانی'},{type_id:'6',label:'داروخانه'}],receivers:[r('10','الف','2'),r('11','الف','2'),r('20','ب','2'),r('21','ب','6'),r('30','ج','6'),r('40','د','2','غیرفعال')]}
 const rows=['الف','ب','ج','د',''].map((customer,i)=>({customer,sale_line_id:'s'+i,invoice_no:'158',invoice_date:'1397/04/09',qty:5,receiver_code:'40'}))
 const a=group([...rows,{...rows[0]}],refs,[]),f=k=>a.find(x=>x.key===k)
 assert.equal(f('الف').typeAmbiguous,false);assert.equal(f('الف').receiverAmbiguous,true)
 assert.equal(f('ب').typeAmbiguous,true);assert.equal(f('ب').receiverAmbiguous,true)
 assert.equal(f('ج').typeAmbiguous,false);assert.equal(f('ج').receiverAmbiguous,false)
 assert.equal(f('د').receiverAmbiguous,true);assert.equal(f('').typeAmbiguous,true)
 assert.equal(f('الف').qty,5);assert.equal(f('الف').invoices.has('1397_158'),true);assert.equal(f('د').options.length,0)
 assert.equal(group(rows,refs,[{customer_key:'ب',type_id:'6',receiver_code:'21',evidence:'سند'}]).find(x=>x.key==='ب').receiverAmbiguous,false)
 assert.equal(group(rows,refs,[{customer_key:'ب',type_id:'2',receiver_code:'21',evidence:'سند'}]).find(x=>x.key==='ب').stale,true)
})
