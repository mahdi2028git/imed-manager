import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const src = readFileSync(new URL('../tampermonkey/IMED_Type2_Sepidar.user.js', import.meta.url), 'utf8');
assert.match(src, /^\/\/ @version 2\.71$/m);
const start = src.indexOf('  const isType2Hospital = customer => {');
const end = src.indexOf('  let helperIndex=null;',start);
assert.ok(start>0 && end>start);
const helpers = new Function('sourceDate','fail',src.slice(start,end)+';return {isType2Hospital,helperValidate};')(
  x=>/^14\d{2}\/\d{2}\/\d{2}$/.test(x)||/^139\d\/\d{2}\/\d{2}$/.test(x)?x:'',
  m=>{throw new Error(m);}
);
const {isType2Hospital,helperValidate}=helpers;
assert.equal(isType2Hospital('بيمارستان عرفان نيايش'),true);
assert.equal(isType2Hospital('صبا داروي ميلاد (بيمارستان كيان)'),true);
assert.equal(isType2Hospital('داروخانه بیمارستان هاجر'),false,'Do not auto classify pharmacy as Type 2');
assert.equal(isType2Hospital('کلینیک ناشناخته'),false);
const fixture={v:1,docs:[
  ['93396793','8945817261364109','1397/10/30','سیستم درناژ بسته','درن سایز ۱۳',[['1145134',10],['1147347',30]],'236900'],
  ['84848484','1234567890123456','1398/04/12','کالای دیگر','مدل',[['1111111',5]],'']
],invoices:[
  ['97_414','1397/10/30','بيمارستان فوق تخصصي ساسان',1,[[0,3]],[]],
  ['98_74','1398/04/12','بيمارستان عرفان',2,[[1,2]],[]]
]};
assert.equal(helperValidate(fixture),fixture);
const duplicate=structuredClone(fixture);duplicate.invoices.push(duplicate.invoices[0]);
assert.throws(()=>helperValidate(duplicate),/Duplicate fiscal invoice key/);
const pharmacy=structuredClone(fixture);pharmacy.invoices[0][2]='داروخانه بیمارستان عرفان';
assert.throws(()=>helperValidate(pharmacy),/Invalid Type2 invoice/);
const badIndex=structuredClone(fixture);badIndex.invoices[0][4]=[[999,3]];
assert.throws(()=>helperValidate(badIndex),/Invalid document\/invoice link/);

const lookupStart=src.indexOf('  const helperLookupData=(data,number)=>');
const lookupEnd=src.indexOf('  const helperFindDocument=number=>',lookupStart);
assert.ok(lookupStart>0&&lookupEnd>lookupStart);
const lookup=new Function('norm',src.slice(lookupStart,lookupEnd)+';return helperLookupData;')(
  x=>String(x??'').replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776)).trim()
);
const rows=lookup(fixture,'۹۳۳۹۶۷۹۳');
assert.equal(rows.length,1);assert.equal(rows[0].key,'97_414');
assert.equal(rows[0].doc[5].length,2,'Preserve multiple inventory IDs for one IRC');
assert.deepEqual(lookup(fixture,'11111111'),[]);
assert.match(src,/helperStart = entry=>\{\s+if\(entry\.evidence<2\)fail/);
assert.match(src,/helperCopyText=entry=>/);
assert.match(src,/fileInput\.addEventListener\('change'/);
assert.match(src,/\!isType2Hospital\(g\.customer\)/);
console.log('Type2 document helper tests passed');

// Exercise the installed entry point with an inert mock of the original portal.
const fakeStorage = () => {
  const values=new Map();
  return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
};
const runFixture = (initial='1',withControl=true,disabledType=null,pending=null,script=src) => {
  const localStorage=fakeStorage(),sessionStorage=fakeStorage(),form={},clicks=[],changes=[];
  if(pending)sessionStorage.setItem('IMED.draft.sepidar.v37',JSON.stringify(pending));
  const irc={value:'',form,dispatchEvent(){}};
  const type={value:initial,form,name:'ctl00$MainContent$drpType',tagName:'SELECT',isConnected:true,
    matches:()=>false,dispatchEvent(event){changes.push([event.type,this.value]);},
    options:['1','2','3','4','5'].map(value=>({value,disabled:value===disabledType}))};
  const search={form,disabled:false,click:()=>clicks.push([irc.value,type.value])};
  const elements={aspnetForm:form,ctl00_MainContent_txt_IRC:irc,ctl00_MainContent_btn_search:search};
  if(withControl)elements.ctl00_MainContent_drpType=type;
  const document={readyState:'loading',addEventListener(){},querySelector:()=>null,getElementById:id=>elements[id]??null,getElementsByName:()=>[]};
  const window={};window.top=window;
  const location={origin:'https://register.imed.ir',pathname:'/SaleDistribution/Dist/Dist_QuotaDistribution.aspx'};
  const console={info(){},warn(){},log(){},table(){}};
  class Event { constructor(type) {this.type=type;} }
  const fakeInvoice={date:'1397/01/02',no:'999999',customer:'بیمارستان آزمایشی',rows:[{irc:'1111222233334444',ids:['1000001','1000002','1000003'],quantity:20,price:100,product:'آزمایشی'}]};
  const fixtureScript=script.replace('const EMBEDDED = [','const EMBEDDED = ['+JSON.stringify(fakeInvoice)+',')
    .replace('const POSITIVE_IRCS = new Set([','const POSITIVE_IRCS = new Set(["1111222233334444",')
    .replace('const PDF_INVOICE_LEDGER = [','const PDF_INVOICE_LEDGER = [{"no":"999999","date":"1397/01/02","registered":false},');
  const boot=new Function('window','document','location','localStorage','sessionStorage','Event','console',fixtureScript);
  boot(window,document,location,localStorage,sessionStorage,Event,console);
  return {imed:window.IMED,clicks,changes,type,sessionStorage,localStorage,elements,form};
};
const fixtureIRC='1111222233334444';
const importFile={v:1,pairs:[[fixtureIRC,'1000001','1'],[fixtureIRC,'1000002','2'],[fixtureIRC,'1000003','5']]};
const portalFixture=runFixture();
assert.equal(portalFixture.imed.importSupplierTypes(importFile).pairs,3);
portalFixture.imed.load('97_999999');
assert.deepEqual(portalFixture.clicks,[[fixtureIRC,'1']]);
assert.deepEqual(portalFixture.changes,[],'Importer must preserve native default without events');
portalFixture.imed.resume();
assert.deepEqual(portalFixture.clicks,[[fixtureIRC,'1'],[fixtureIRC,'2']]);
portalFixture.imed.resume();
assert.deepEqual(portalFixture.clicks,[[fixtureIRC,'1'],[fixtureIRC,'2'],[fixtureIRC,'5']]);
assert.match(portalFixture.imed.resume(),/No available stock/);
assert.equal(portalFixture.clicks.length,3,'Each known supplier type is searched once');
assert.equal(JSON.parse(portalFixture.sessionStorage.getItem('IMED.draft.sepidar.v37')).skipped.length,1);
const reset=runFixture('5');
reset.imed.importSupplierTypes(importFile);
reset.imed.load('97_999999');
assert.deepEqual(reset.clicks,[[fixtureIRC,'1']]);
assert.deepEqual(reset.changes,[['input','1'],['change','1']],'Reset a previous non-default');
const missing=runFixture('1',false);
missing.imed.importSupplierTypes(importFile);
assert.throws(()=>missing.imed.load('97_999999'),/supplier-type selector/);
assert.deepEqual(missing.clicks,[]);
const disabled=runFixture('1',true,'2');
disabled.imed.importSupplierTypes({v:1,pairs:[[fixtureIRC,'1000002','2']]});
assert.throws(()=>disabled.imed.load('97_999999'),/option unavailable/);
assert.deepEqual(disabled.clicks,[]);
const unknown=runFixture();
assert.throws(()=>unknown.imed.load('97_999999'),/Import the supplier-type JSON/);
unknown.imed.importSupplierTypes({v:1,pairs:[['1111111111111111','1111111','5']]});
assert.equal(unknown.imed.load('97_999999'),null);
assert.deepEqual(unknown.clicks,[]);
const conflicting=runFixture();
const imported=conflicting.imed.importSupplierTypes([{rows:[{irc:fixtureIRC,ids:['1000001','1000002'],inventorySupplierTypes:[
  {inventoryId:'1000001',supplierTypeId:'2'},{inventoryId:'1000001',supplierTypeId:'5'},
  {inventoryId:'1000002',supplierTypeId:'1'},{inventoryId:'1000003',supplierTypeId:'1'}
]}]}]);
assert.equal(imported.pairs,1);assert.equal(imported.conflicts,1);
conflicting.imed.load('97_999999');assert.deepEqual(conflicting.clicks,[[fixtureIRC,'1']]);
console.log('Supplier-type filter and lookup tests passed');


// Uploaded PDF order is a strict batch allowlist, not just a ranking hint.
const pdfFixture=runFixture();
const orderKey='IMED.pdf.exact-order.v269';
assert.ok(pdfFixture.imed.priorityQueue().length>2);
pdfFixture.localStorage.setItem(orderKey,JSON.stringify(['97_254','97_158','97_217','97_999998']));
assert.deepEqual(pdfFixture.imed.priorityQueue().map(item=>item.key),['97_254','97_217'],
  'Only ranked, unregistered entries present in the current ledger are eligible');
const pendingState={temporalPolicyVersion:2,lines:[{no:'999999',date:'1397/01/02'}],index:0,
  tempSave:{invoice:'999999',requestedAt:'2026-12-03T00:00:00Z',alloc:[]}};
const blocked=runFixture('1',true,null,pendingState);
blocked.localStorage.setItem(orderKey,JSON.stringify(['97_217']));
blocked.localStorage.setItem('IMED.supplier-type-map.v1',JSON.stringify({types:{}}));
const stateKey='IMED.draft.sepidar.v37';
assert.throws(()=>blocked.imed.batchStart(),/خارج از فهرست PDF/);
assert.throws(()=>blocked.imed.resume(),/خارج از فهرست PDF/);
assert.equal(blocked.sessionStorage.getItem(stateKey),JSON.stringify(pendingState));
assert.equal(blocked.localStorage.getItem('IMED.unverified.saves.v1'),null);
assert.deepEqual(blocked.clicks,[]);
const batchKey='IMED.batch.v241';
blocked.sessionStorage.setItem(batchKey,JSON.stringify({running:true,cursor:0,processed:[],current:{key:'97_217'}}));
assert.equal(blocked.imed.batchTick().stage,'outside-pdf-scope',
  'A stale in-scope cursor is not allowed to override the saved invoice identity');
assert.equal(blocked.sessionStorage.getItem(stateKey),JSON.stringify(pendingState));
assert.deepEqual(blocked.clicks,[]);
const inScope=runFixture('1',true,null,pendingState);
inScope.localStorage.setItem(orderKey,JSON.stringify(['97_999999']));
inScope.sessionStorage.setItem(batchKey,JSON.stringify({running:true,cursor:0,processed:[]}));
assert.equal(inScope.imed.batchTick().stage,'awaiting-server-save-verification',
  'An in-scope pending save still needs verification');
inScope.localStorage.setItem(orderKey,'[]');
inScope.sessionStorage.setItem(batchKey,JSON.stringify({running:true,cursor:0,processed:[]}));
assert.equal(inScope.imed.batchTick().stage,'pdf-order-missing',
  'A running batch cannot broaden scope if the PDF order disappears');
assert.deepEqual(inScope.clicks,[]);
console.log('PDF strict batch scope tests passed');

const installDraft = (fixture) => {
  const p='ctl00$MainContent$GV_transfer$ctl02$';
  const qty={name:p+'txt_comment',id:(p+'txt_comment').replace(/\$/g,'_'),form:fixture.form,value:'0'};
  const price={name:p+'txt_Rials',id:(p+'txt_Rials').replace(/\$/g,'_'),form:fixture.form,type:'text',value:'0'};
  fixture.elements[price.id]=price;
  const texts=['','1000001','1111222233334444','','','','','','','Model','100','',''];
  const row={cells:texts.map(textContent=>({textContent})),querySelector:()=>qty,contains:e=>e===price};
  fixture.elements.ctl00_MainContent_GV_transfer={rows:[row]};
  return {qty,price};
};
const incompleteState={temporalPolicyVersion:2,sourceRowsOmitted:0,index:2,
  lines:[{no:'217',date:'1397/06/13'},{no:'217',date:'1397/06/13'}],
  completed:[{alloc:[{id:'1000001',irc:'1111222233334444',quantity:20,price:100}]}],
  skipped:[{index:1,irc:'1111222233335555',reason:'no live stock'}]};
const incomplete=runFixture('1',true,null,incompleteState);
const savedDraft=installDraft(incomplete);
incomplete.localStorage.setItem(orderKey,JSON.stringify(['97_217']));
incomplete.sessionStorage.setItem(batchKey,JSON.stringify({running:true,cursor:0,processed:[]}));
assert.equal(incomplete.imed.batchTick().stage,'manual-review-incomplete-invoice');
assert.equal(incomplete.sessionStorage.getItem(stateKey),JSON.stringify(incompleteState));
assert.equal(savedDraft.qty.value,'0');
assert.equal(savedDraft.price.value,'0');
assert.deepEqual(incomplete.clicks,[]);
const omitted=runFixture('1',true,null,{...incompleteState,skipped:[],sourceRowsOmitted:1});
installDraft(omitted);
omitted.localStorage.setItem(orderKey,JSON.stringify(['97_217']));
omitted.sessionStorage.setItem(batchKey,JSON.stringify({running:true,cursor:0,processed:[]}));
assert.equal(omitted.imed.batchTick().stage,'manual-review-incomplete-invoice');
assert.deepEqual(omitted.clicks,[]);
assert.throws(()=>incomplete.imed.resume(),/Type 2 control unavailable/,
  'The strict incomplete rule does not replace the separate manual-flow checks');
console.log('Incomplete batch drafts are preserved without temporary save');


// Build from synthetic data only. The rendered private file is never checked in.
const builderPath=fileURLToPath(new URL('../tampermonkey/build_private_userscript.py',import.meta.url));
const driver=[
  'import json, runpy, sys',
  'build = runpy.run_path(sys.argv[1])["build_private_userscript"]',
  'source, keys, pairs = json.load(sys.stdin)',
  'sys.stdout.buffer.write(build(source, keys, pairs).encode("utf-8"))'
].join('\n');
const builtScript=execFileSync('python3',['-B','-c',driver,builderPath],{
  input:JSON.stringify([src,['97_999999'],[[fixtureIRC,'1000003','5']]]),
  encoding:'utf8',maxBuffer:8_000_000
});
assert.match(builtScript,/^\/\/ @version 2\.71\.1$/m);
assert.doesNotMatch(builtScript,/@(?:updateURL|downloadURL)/);
const bundled=runFixture('1',true,null,null,builtScript);
bundled.localStorage.setItem(orderKey,JSON.stringify(['97_254']));
bundled.localStorage.setItem('IMED.supplier-type-map.v1','{"types":{}}');
assert.deepEqual(bundled.imed.priorityQueue().map(item=>item.key),['97_999999']);
assert.equal(bundled.imed.batchStart().stage,'invoice-in-progress');
assert.deepEqual(bundled.clicks,[[fixtureIRC,'5']]);
assert.equal(bundled.localStorage.getItem(orderKey),'["97_254"]');
assert.equal(bundled.localStorage.getItem('IMED.supplier-type-map.v1'),'{"types":{}}');
const pausedBundle=runFixture('1',true,null,pendingState,builtScript);
pausedBundle.sessionStorage.setItem(batchKey,JSON.stringify({running:true,cursor:0,processed:[]}));
assert.equal(pausedBundle.imed.batchTick().stage,'private-bundle-scope-blocked');
assert.equal(pausedBundle.sessionStorage.getItem(stateKey),JSON.stringify(pendingState));
assert.deepEqual(pausedBundle.clicks,[]);
const invalidBundle=runFixture('1',true,null,null,builtScript.replace('"types":{"1111222233334444|1000003":"5"}','"types":{}'));
assert.deepEqual(invalidBundle.imed.priorityQueue(),[]);
assert.throws(()=>invalidBundle.imed.batchStart(),/معتبر نیست/);
assert.deepEqual(invalidBundle.clicks,[]);
console.log('Private single-file bundle builder passed synthetic scope and validation checks');
