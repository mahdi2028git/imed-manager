// Private service: the public application must authenticate the administrator first.
// No public routes. No write operations. URI must be a Worker secret.
import { MongoClient } from 'mongodb';

const safeFields = {
  _id:1, source:1, document_no:1, date:1, counterparty:1,
  product_code:1, item_name:1, unit_price_rial:1
};

export async function readGraph(db) {
  const active = await db.collection('matching_rules').findOne({_id:'active_release'});
  if (!active || active.release_status !== 'active_review') throw new Error('No active report');
  const [stock, groups, links, inbound, invoices] = await Promise.all([
    db.collection('matching_tree').find({remaining:{$gt:0}}).toArray(),
    db.collection('matching_paths').find({}).toArray(),
    db.collection('stock_inbound_links').find({}).toArray(),
    db.collection('imed_inbound_lines').find({}, {projection:{_id:1,document_no:1,distribution_date:1,product_name:1,qty:1,unit_price_rial:1,issuer:1,status:1,approved:1}}).toArray(),
    db.collection('matching_invoices').find({}, {projection:{_id:1,invoice_no:1,invoice_date:1,customer:1,qty:1,status:1}}).toArray()
  ]);
  const roots = new Map(stock.map(x=>[String(x._id),x]));
  const ids = [...new Set(groups.flatMap(g=>(g.paths||[]).flatMap(p=>[p.r,p.s])).filter(Boolean))];
  const documents = new Map();
  for(let i=0;i<ids.length;i+=500) {
    const lines=await db.collection('sepidar_document_lines').find({_id:{$in:ids.slice(i,i+500)}},{projection:safeFields}).toArray();
    for(const l of lines) documents.set(String(l._id),l);
  }
  const allocation=[], seen=new Set(), usage=new Map();
  for(const g of groups) {
    const root=roots.get(String(g._id));
    if(!root) throw new Error('Path has no eligible stock');
    for(const p of g.paths||[]) {
      const s=documents.get(String(p.s)),r=documents.get(String(p.r));
      const qty=Number(p.q);
      if(!p.i||seen.has(p.i)||!s||s.source!=='SALES'||!r||r.source!=='STORE'||!Number.isSafeInteger(qty)||qty<=0) throw new Error('Invalid graph path');
      seen.add(p.i);
      const key=String(root._id);usage.set(key,(usage.get(key)||0)+qty);
      allocation.push({_id:p.i,stock_id:root._id,inventory_code:root.inventory_code,irc:root.irc,receipt_id:r._id,purchase_no:r.document_no,purchase_date:r.date,product_code:r.product_code,sale_line_id:s._id,invoice_no:s.document_no,invoice_date:s.date,customer:s.counterparty,receiver_code:p.rc,qty,unit_price_rial:s.unit_price_rial,status:'proposed',live_validation:'تأیید زنده آیمد انجام نشده'});
    }
  }
  let derivedCorrections=0;
  for(const root of stock) {
    const used=usage.get(String(root._id))||0, remaining=Number(root.remaining);
    if(!Number.isSafeInteger(remaining)||remaining<=0||used>remaining)throw new Error('Stock allocation exceeds current remaining');
    if(used!==Number(root.allocated)||remaining-used!==Number(root.projected_remaining))derivedCorrections++;
    root.allocated=used;root.projected_remaining=remaining-used;
  }
  const inboundIds=new Set(inbound.map(x=>String(x._id)));
  const inbound_by_stock=Object.create(null);
  for(const l of links) {
    if(!roots.has(String(l.stock_id))||!inboundIds.has(String(l.inbound_line_id)))continue;
    (inbound_by_stock[String(l.stock_id)] ||= []).push({inbound_line_id:l.inbound_line_id,document_no:l.document_no,qty:l.qty,status:'candidate_only'});
  }
  const after=await db.collection('matching_rules').findOne({_id:'active_release'});
  if(!after||after.run_id!==active.run_id)throw new Error('Report changed during read');
  return {source:'live',derivedCorrections,summary:{snapshot:active.snapshot,run_id:active.run_id,selected_result:active.selected_result},stock,allocation,invoice:invoices,inbound_by_stock,inbound_documents:inbound};
}

export default {async fetch(request,env) {
  if(request.method!=='GET'||new URL(request.url).pathname!=='/graph')return new Response(null,{status:404});
  if(!env.MONGODB_URI)return Response.json({error:'not_configured'},{status:503});
  const client=new MongoClient(env.MONGODB_URI,{maxPoolSize:1,minPoolSize:0,serverSelectionTimeoutMS:5000,connectTimeoutMS:5000});
  try{await client.connect();return Response.json(await readGraph(client.db('imed_mihan')),{headers:{'cache-control':'no-store'}})}
  catch{return Response.json({error:'source_unavailable'},{status:503})}
  finally{await client.close().catch(()=>{})}
}};
