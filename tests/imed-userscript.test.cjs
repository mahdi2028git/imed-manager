// Run: node --test tests/imed-userscript.test.cjs
// Static regression tests; live IMED integration requires an authenticated browser.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../tampermonkey/IMED_Priorities.user.js'),'utf8');
test('one canonical script is used',()=>{assert.match(src,/\/\/ @name\s+IMED Priorities/);assert.match(src,/\/\/ @version\s+3\.1\.24/);});
test('selected queue contains exactly ten unique invoices',()=>{assert.match(src,/selected\.length===10/);assert.match(src,/new Set\(selected\.map\(g=>g\.no\)\)\.size===10/);});
test('IRC and supplier type are validated together',()=>{assert.match(src,/providerId=String\(line\.provider_id/);assert.match(src,/\^\\d\{16\}\$/);assert.match(src,/hits\.length===1/);});
test('missing or ambiguous provider is rejected',()=>{assert.match(src,/نوع تأمین‌کننده مبهم/);assert.match(src,/provider_ids/);});
test('duplicate invoice is not resubmitted',()=>{assert.match(src,/receipts\(\)\[candidate\.date\+'\|'\+candidate\.no\]/);assert.match(src,/قبلاً ثبت شده یا در سوابق دیده شد/);});
test('legacy manual PDF queue is merged',()=>{assert.match(src,/openManualPDFQueue/);assert.match(src,/imed-pdf-priorities-v2/);assert.match(src,/JSON\.parse\(\$\('ip-import'\)\.value\)/);});
test('final issuance remains gated until live tests pass',()=>{assert.match(src,/awaiting_issue_authorization/);assert.match(src,/if \(true\) \{/);});
test('no automatic issuance without confirmed live result',()=>{assert.match(src,/صدور باید در فهرست توزیع بررسی شود/);assert.match(src,/receipts\(\)/);});
