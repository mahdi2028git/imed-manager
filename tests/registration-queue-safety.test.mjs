import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source = readFileSync(new URL('../assets/js/registration-queue-safety.js', import.meta.url),'utf8');
const {validateInvoice, prioritize, safeDraftQueue} = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const ready = (invoice='52',qty=10) => ({
 invoice,date:'1404/07/26',period:'404',university:'تهران',receiver:'بیمارستان',
 stock_verified_live:true,duplicate_checked_live:true,status:'APPROVED_FOR_DRAFT',
 items:[{irc:'8945817261364109',inventory_id:'1147347',qty,imed_unit_rials:240500,
 remaining:100,match:'CONFIRMED',inventory_verified_live:true}]
});
assert.deepEqual(validateInvoice(ready()),[]);
assert.equal(safeDraftQueue([ready()]).length,1);
assert.ok(validateInvoice({...ready(),stock_verified_live:false}).includes('LIVE_STOCK_UNVERIFIED'));
assert.ok(validateInvoice({...ready(),duplicate_checked_live:false}).includes('DUPLICATE_UNVERIFIED'));
assert.ok(validateInvoice({...ready(),items:[{...ready().items[0],irc:'BAD'}]}).includes('IRC:0'));
assert.ok(validateInvoice({...ready(),items:[{...ready().items[0],remaining:0}]}).includes('STOCK:0'));
assert.ok(validateInvoice({...ready(),items:[{...ready().items[0],inventory_verified_live:false}]}).includes('INVENTORY_UNVERIFIED:0'));
assert.ok(validateInvoice({...ready(),period:'unknown'}).includes('FISCAL_PERIOD'));
assert.equal(safeDraftQueue([ready(),ready()]).length,1);
assert.deepEqual(prioritize([ready('1',1),ready('2',20)]).map(x=>x.invoice.invoice),['2','1']);
assert.equal(safeDraftQueue([ready('1'),{...ready('2'),status:'NEEDS_REVIEW'}]).length,1);
console.log('Registration queue safety tests passed');
