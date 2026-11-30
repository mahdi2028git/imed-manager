import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../tampermonkey/IMED_Type2_Sepidar.user.js', import.meta.url), 'utf8');
assert.match(src, /\/\/ @version 2\.44/);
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
