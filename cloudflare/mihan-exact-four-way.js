// Pure read-only evidence service. Does NOT change V10/V11 stock, sales or XML.
// Reconstruct only source-proven full four-way paths from the historical report.
function mihanSourceVerifiedFourWay(activeStocks,oldStocks,oldSales,inboundDocuments,receiptOriginalQty,inboundByStock){
 const current=new Map((activeStocks||[]).map(x=>[String(x._id),x]));
 const documents=new Map((inboundDocuments||[]).map(x=>[String(x.document_no),x]));
 const grouped=new Map();
 for(const row of oldSales||[]){
   const key=String(row.stock_id)+'|'+String(row.receipt_id);
   if(!grouped.has(key))grouped.set(key,[]);
   grouped.get(key).push(row);
 }
 const ordinal=date=>{
   const m=String(date||'').match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
   if(!m)return null;
   const y=+m[1],mon=+m[2],day=+m[3];
   if(mon<1||mon>12||day<1||day>31)return null;
   return y*366+(mon<=6?(mon-1)*31:186+(mon-7)*30)+day;
 };
 const candidates=[];
 for(const historic of oldStocks||[]){
   const stock=current.get(String(historic._id)),receipt=historic.receipt||{};
   const rid=String(receipt.rid||receipt.receipt_id||'');
   const doc=documents.get(String(receipt.inbound_doc||''));
   const qty=Number(stock?.remaining),received=receiptOriginalQty?.[rid];
   if(!(qty>0)||!rid||!doc||doc.approved!==true||received?.source!=='STORE')continue;
   if(String(stock.irc)!==String(doc.irc))continue;
   if(Number(doc.qty)!==qty||Number(received.original_qty)!==qty)continue;
   if(!(inboundByStock?.[String(stock._id)]||[]).some(link=>
      String(link.inbound_line_id)===String(doc._id)))continue;
   const rows=grouped.get(String(stock._id)+'|'+rid)||[];
   if(!rows.length||rows.some(row=>!Number.isSafeInteger(Number(row.qty))||Number(row.qty)<=0))continue;
   const total=rows.reduce((sum,row)=>sum+Number(row.qty),0);
   if(total!==qty)continue;
   const sourceIds=rows.map(row=>String(row.sale_line_id||''));
   if(sourceIds.some(id=>!id)||new Set(sourceIds).size!==sourceIds.length)continue;
   const issued=ordinal(doc.distribution_date),entered=ordinal(receipt.purchase_date);
   if(issued===null||entered===null||Math.abs(entered-issued)>3)continue;
   if(rows.some(row=>{const saleDate=ordinal(row.invoice_date);return saleDate===null||saleDate<issued||saleDate<entered;}))continue;
   candidates.push({
     stock_id:String(stock._id),inventory_code:String(stock.inventory_code),
     inbound_line_id:String(doc._id),document_no:String(doc.document_no),
     receipt_id:rid,receipt_no:receipt.purchase_no||received.document_no||'',
     qty,received_qty:Number(received.original_qty),sale_qty:total,
     date_gap:Math.abs(entered-issued),status:'historical_source_verified_preflight',
     sales:rows.map(row=>({...row,receipt_id:rid,receipt_qty:Number(received.original_qty),
       historic_source:'V10_H_strict_history'}))
   });
 }
 // Global anti-duplication: each IMED line, physical receipt and sales line
 // may appear in one selected source-proven path only.
 candidates.sort((a,b)=>a.date_gap-b.date_gap||
    b.qty-a.qty||a.stock_id.localeCompare(b.stock_id));
 const usedImed=new Set(),usedReceipts=new Set(),usedSales=new Set(),result={};
 for(const c of candidates){
   if(usedImed.has(c.inbound_line_id)||usedReceipts.has(c.receipt_id)||
     c.sales.some(x=>usedSales.has(String(x.sale_line_id))))continue;
   usedImed.add(c.inbound_line_id);usedReceipts.add(c.receipt_id);
   for(const row of c.sales)usedSales.add(String(row.sale_line_id));
   result[c.stock_id]=c;
 }
 return result;
}
