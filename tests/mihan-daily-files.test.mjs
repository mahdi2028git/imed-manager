import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const server=readFileSync(new URL('../cloudflare/mihan-daily-files.js',import.meta.url),'utf8')
const source=readFileSync(new URL('../cloudflare/mihan-graph.js',import.meta.url),'utf8')
const state=new Function(server+'\nreturn mihanDailyState')()
const kinds=['daily_sepidar','daily_stock_1','daily_stock_2','daily_stock_3','daily_inbound','daily_xml_results']
const files=kinds.map((kind,i)=>({kind,version:String(i)}))
const active={snapshot:'1405/09/20',run_id:'test',source_versions:Object.fromEntries(files.map(x=>[x.kind,x.version])),previous_results_checked:true}
const now=new Date('2026-12-11T12:00:00Z')
test('daily export requires current source versions, snapshot and previous XML review',()=>{
 assert.equal(state([],{},now).missing.length,6)
 assert.equal(state([],{},now).ready_for_daily_xml,false)
 assert.equal(state(files,active,now).ready_for_daily_xml,true)
 assert.equal(state(files,{...active,previous_results_checked:false},now).ready_for_daily_xml,false)
 assert.equal(state(files,{...active,snapshot:'1405/09/19'},now).ready_for_daily_xml,false)
 assert.equal(state(files.map((x,i)=>i===1?{...x,version:'new'}:x),active,now).changed.length,1)
 assert.equal(state(files.slice(1),active,now).applied,false)
 assert.equal(state(files,{...active,source_versions:{}},now).ready_for_daily_xml,false)
 assert.equal(state(files,{...active,snapshot:'۱۴۰۵/۹/۲۰'},now).ready_for_daily_xml,true)
 assert.equal(state(files,active,new Date('2026-12-11T21:00:00Z')).today,'1405/09/21')
})
test('daily XML button blocks stale or different run while preserving review exports',()=>{
 assert.ok(source.includes("if(review===false&&(!freshness.ready_for_daily_xml||!sameRun))"))
 assert.ok(source.includes("const batches=graphXmlBatchPlan(inv)"))
 assert.ok(source.includes("graphXmlSerialize(b.invoices,true)"))
 assert.ok(source.includes("_REVIEW_ONLY.xml"))
 assert.ok(server.includes("user.role!=='admin'"))
 assert.ok(server.includes("request.headers.get('origin')!==new URL(request.url).origin"))
})
