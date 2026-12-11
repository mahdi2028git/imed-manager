import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const p=JSON.parse(readFileSync(new URL('../cloudflare/mihan-receiver-regex.json',import.meta.url),'utf8'))
const f=new Function(p.helper+'return {receiverLookupNames,receiverRegexCandidates,receiverAmbiguityGroups}')()
test('regex finds shortened names and parenthesized facility without accepting ambiguous codes',()=>{
 const refs={types:[{type_id:'2'},{type_id:'4'}],receivers:[{receiver_code:'1',name:'نمونه',type_id_candidate:'2',eligible_reference:1,status:'فعال'},{receiver_code:'2',name:'نمونه',type_id_candidate:'4',eligible_reference:1,status:'فعال'},{receiver_code:'3',name:'تولیدی و بازرگانی داروی مثال',type_id_candidate:null,eligible_reference:0,status:'فعال'},{receiver_code:'4',name:'آفتاب',type_id_candidate:'2',eligible_reference:1,status:'فعال'}]}
 const names=['بيمارستان فوق تخصصي نمونه','دارو مثال (داروخانه بیمارستان آفتاب)']
 const groups=f.receiverAmbiguityGroups(names.map((customer,i)=>({customer,sale_line_id:'s'+i,invoice_no:'1',invoice_date:'1405/01/01',qty:5})),refs,[])
 assert.equal(groups[0].similar.length,2)
 assert.equal(groups[1].similar.length,2)
 assert.equal(groups[0].receiverAmbiguous,true)
 assert.equal(groups[1].receiverAmbiguous,true)
 assert.equal(groups[1].options.length,1)
 assert.equal(f.receiverLookupNames(names).includes('تولیدی و بازرگانی داروی مثال'),true)
 assert.equal(f.receiverRegexCandidates('نمونه.*',refs.receivers).length,0)
})
