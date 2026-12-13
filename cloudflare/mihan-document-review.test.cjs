
const assert=require('node:assert/strict'),vm=require('node:vm'),{DatabaseSync}=require('node:sqlite');
async function run(server,client,schema,sourceSchema,supplierSchema,migration){
 const sql=new DatabaseSync(':memory:');sql.exec(schema+sourceSchema+supplierSchema+migration+"CREATE TABLE mihan_inbound_default_20261210(payload TEXT);");
 const db={prepare(q){const st=sql.prepare(q);const bound=(...p)=>({first:async()=>st.get(...p)||null,all:async()=>({results:st.all(...p)}),run:async()=>st.run(...p)});return {...bound(),bind:bound}},async batch(a){sql.exec('BEGIN');try{for(const s of a)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
 const ctx={Response,Request,URL,JSON,console,actor:async req=>req.headers.get('x-test-role')==='admin'?{id:1,role:'admin'}:null};vm.createContext(ctx);vm.runInContext(server+'\nglobalThis.route=mihanDocumentReviewRoute;',ctx);
 new vm.Script(client);
 const r={_id:'a',receipt_key:'403_2:414',period:'403_2',document_no:'414',date:'1403/06/05',product_code:'ABC',item_name:'گان',counterparty:'شرکت نمونه',quantity:50,unit_price_rial:10000};
 const s={...r,_id:'b',product_code:'DEF',item_name:'شان',quantity:20};
 const insert=sql.prepare('INSERT INTO mihan_receipt_review_source VALUES(?,?,?,?,?,?,?,?)');
 for(const x of [r,s])insert.run(x._id,x.receipt_key,x.document_no,x.date,x.product_code,x.item_name,x.counterparty,JSON.stringify(x));
 const req=async(body,role='admin',origin='https://test.invalid')=>{const response=await ctx.route(new Request('https://test.invalid/api/mihan-document-review',{method:body?'POST':'GET',headers:{'x-test-role':role,origin,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),{DB:db});return {status:response.status,body:await response.json()}};
 sql.prepare('INSERT INTO mihan_receipt_suppliers VALUES(?,?,?)').run('شرکت نمونه','SUP1','شرکت نمونه');
 sql.prepare('INSERT INTO mihan_inbound_default_20261210 VALUES(?)').run(JSON.stringify({document_no:'10001',issuer:'شرکت نمونه'}));
 sql.prepare('INSERT INTO mihan_receipt_suppliers VALUES(?,?,?)').run('شرکت دیگر','SUP2','شرکت دیگر');
 const data={op:'confirm',issuer_name:'شرکت نمونه',supplier_code:'SUP1',original_invoice_no:'INV-123',header_checked:true,document_no:'10001',keys:['403_2:414'],checked:true,lines:[r,s].map(x=>({source_id:x._id,name:x.item_name,party:x.counterparty,irc:'1234567890123456',date:x.date,qty:x.quantity,price:x.unit_price_rial,identity_checked:true,reason:''}))};
 assert.equal((await req(null,'none')).status,401);
 assert.equal((await req(data,'admin','https://other.invalid')).status,403);
 assert.equal((await req({op:'search',query:'403_2_414'})).body.rows.length,1);
 assert.equal((await req({op:'receipt',keys:data.keys})).body.rows.length,2);
 assert.equal((await req({...data,lines:[data.lines[0]]})).status,400);
 assert.equal((await req({...data,lines:[{...data.lines[0],price:1},data.lines[1]]})).status,400);
 assert.equal((await req({...data,issuer_name:'شرکت دیگر'})).status,400);
 assert.equal((await req({...data,supplier_code:'SUP2'})).status,400);
 assert.equal((await req(data)).status,200);
 const second={...r,_id:'c',receipt_key:'404:777',document_no:'777'};
 insert.run(second._id,second.receipt_key,second.document_no,second.date,second.product_code,second.item_name,second.counterparty,JSON.stringify(second));
 const check=await req({op:'save-check',issuer_name:'شرکت نمونه',header_checked:true,supplier_code:'SUP1',original_invoice_no:'INV-123',document_no:'10003'});assert.equal(check.body.status,'duplicate');assert.equal(check.body.previous_imed_no,'10001');
 const secondDup=await req({...data,document_no:'10004',keys:['404:777'],lines:[{...data.lines[0],source_id:'c'}]});assert.equal(secondDup.status,409);
 const page=await req({op:'list-receipts',query:'403_2_414',offset:0});assert.equal(page.body.rows[0].previous_imed_no,'10001');
 const dup=await req({...data,document_no:'10002'});assert.equal(dup.status,409);assert.match(dup.body.error,/10001/);
 assert.equal((await req({op:'search',query:'414'})).body.rows[0].previous_imed_no,'10001');
 assert.equal(sql.prepare('SELECT count(*) n FROM mihan_document_reviews').get().n,1);
 assert.equal(sql.prepare('SELECT invoice_key FROM mihan_document_review_claims').get().invoice_key,null);
 console.log('PASS: stored IMED issuer mismatch and wrong accounting account rejected; supplier invoice duplicate on a different receipt, saved duplicate status, read-only receipt list, full receipt matching, unit price mismatch, incomplete receipt rejection, role and origin, duplicate across new IMED document number, receipt-level lock, no sales exclusion; client syntax OK');
}

const fs=require('node:fs'),path=require('node:path');
run(...['mihan-document-review-route.js','mihan-document-review-client.js','mihan-document-reviews.sql','mihan-receipt-review-source.sql','mihan-supplier-invoice-links.sql','mihan-issuer-identity-migration.sql'].map(f=>fs.readFileSync(path.join(__dirname,f),'utf8'))).catch(e=>{console.error(e);process.exitCode=1});