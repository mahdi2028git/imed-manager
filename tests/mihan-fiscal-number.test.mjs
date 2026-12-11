import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../cloudflare/mihan-graph.js',import.meta.url),'utf8')
const end=/init\(\);window\.MihanGraph=\{refresh\};\s*\}\)\(\);\s*$/
const a=new Function('return '+source.replace(end,'return {fiscalInvoice,computeMatchCycle,sepidarPublicNumber,sepidarPublicText};})();'))()
test('fiscal year derives from real invoice date, not existing prefix',()=>{
 assert.equal(a.fiscalInvoice('158','1397/04/09').id,'1397_158')
 assert.equal(a.fiscalInvoice('1405_158','1397/04/09').conflict,true)
 assert.equal(a.fiscalInvoice('1405_158','1397/04/09').id,'1397_158')
 assert.equal(a.fiscalInvoice('158','1397/13/01').id,'')
 assert.equal(a.fiscalInvoice('۱۳۹۷_۱۵۸','۱۳۹۷/۴/۹').id,'1397_158')
 assert.equal(a.fiscalInvoice('factors_all_158','1397/04/09').id,'')
})
test('technical Sepidar references are not treated as actual document numbers',()=>{
 assert.equal(a.sepidarPublicNumber('factors_all_123','158'),'158')
 assert.equal(a.sepidarPublicNumber('factors_all_123'),'نامشخص')
 assert.equal(a.sepidarPublicText('factors_all_123'),'ردیف مرجع سپیدار 123')
})
