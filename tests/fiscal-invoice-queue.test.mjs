import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../tampermonkey/IMED_Type2_Sepidar.user.js', import.meta.url), 'utf8');
assert.match(src, /^\/\/ @version \d+\.\d+$/m);
assert.match(src, /@updateURL https:\/\/raw\.githubusercontent\.com\/mahdi2028git\/imed-manager\/main\/tampermonkey\/IMED_Type2_Sepidar\.user\.js/);
const start = src.indexOf('  const sourceDate = value => {');
const end = src.indexOf('  const AFTER_158_REFERENCE = ', start);
assert.ok(start !== -1 && end > start, 'Date and fiscal helpers must remain together');
const code = src.slice(start, end);
// Execute only pure date helpers, never the userscript or any actual form action.
const helpers = new Function('norm', 'START_DATE', code +
  ';return {sourceDate,fiscalPeriodOf,invoiceKeyOf,saleDateReview,orderedRows};')(
  x => String(x ?? '').trim().replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776)),
  '1397/01/01'
);
const {sourceDate, fiscalPeriodOf, invoiceKeyOf, saleDateReview, orderedRows} = helpers;
assert.equal(invoiceKeyOf({date: '1397/10/09', no: '382'}), '97_382');
assert.equal(invoiceKeyOf({date: '1398/04/12', no: '74'}), '98_74');
assert.equal(invoiceKeyOf({date: '1399/04/12', no: '74'}), '99_74');
assert.equal(invoiceKeyOf({date: '1403/06/31', no: '74'}), '403-1_74');
assert.equal(invoiceKeyOf({date: '1403/07/01', no: '74'}), '403-2_74');
assert.equal(invoiceKeyOf({date: '1404/01/01', no: '74'}), '404_74');
assert.equal(invoiceKeyOf({date: '1405/08/16', no: '352'}), '405_352');
assert.equal(sourceDate('۱۳۹۷/۱۰/۰۹'), '1397/10/09');
assert.equal(saleDateReview('1405/07/14','1405/07/19').deltaDays, -5);
assert.equal(saleDateReview('1405/07/14','1405/07/19').status, 'BEFORE_WITHIN_7_DAYS');
assert.equal(saleDateReview('1405/07/19','1405/07/19').status, 'ON_OR_AFTER');
assert.equal(saleDateReview('1405/07/10','1405/07/19').status, 'EARLIER_REVIEW');
assert.equal(saleDateReview('1399/12/30','1400/01/01').deltaDays, -1);

const embeddedStart = src.indexOf('  const EMBEDDED = [');
const embeddedEnd = src.indexOf(';\n', embeddedStart);
assert.ok(embeddedStart >= 0 && embeddedEnd > embeddedStart);
const invoices = JSON.parse(src.slice(embeddedStart + '  const EMBEDDED = '.length, embeddedEnd));
assert.ok(invoices.length > 0);
const sorted = orderedRows(invoices);
assert.equal(sorted.length, invoices.length, 'No invoice is silently dropped by date filtering');
assert.ok(sorted.every((x,i) => i === 0 || sorted[i-1].date <= x.date), 'Chronological ordering');
const keys = invoices.map(invoiceKeyOf);
assert.ok(keys.every(Boolean), 'All invoices need a financial-period key');
assert.equal(new Set(keys).size, keys.length, 'No duplicate period + number within embedded queue');
assert.match(src, /const queue = \(\) => \{\s+const q=orderedRows\(EMBEDDED\)\.filter\(/);
assert.match(src, /status:eligible\?'READY_FOR_LIVE_REVIEW':'NEEDS_MATCHING'/);
assert.match(src, /typeof wanted==='string'\?EMBEDDED\.filter\(x=>invoiceKeyOf\(x\)===norm\(wanted\)\)/);
assert.match(src, /b\.processed\.some\(x=>x\.key===item\.key/);
assert.match(src, /if\(item\.referenceOnly\s*\|\|\s*!item\.rows\s*\|\|\s*item\.index===null\)/);
console.log('Fiscal invoice queue checks passed:', invoices.length, 'chronological invoices; keys', keys[0], keys.at(-1));
