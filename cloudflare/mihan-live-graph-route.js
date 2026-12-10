// Add to the existing application dispatcher, after authentication helper definition.
// MIHAN_GRAPH_SOURCE is a private service binding, not a public URL.
async function mihanLiveGraph(request,env) {
  const user=await actor(request,env);
  if(!user||user.role!=='admin')return json({error:'دسترسی مجاز نیست'},user?403:401);
  if(request.method!=='GET')return json({error:'درخواست نامعتبر'},405);
  if(!env.MIHAN_GRAPH_SOURCE)return json({error:'source_not_configured'},503);
  try{
    const r=await env.MIHAN_GRAPH_SOURCE.fetch('https://internal/graph',{method:'GET'});
    if(!r.ok)return json({error:'source_unavailable'},503);
    const body=await r.json();
    if(body.source!=='live'||!Array.isArray(body.stock)||!Array.isArray(body.allocation))return json({error:'source_unavailable'},503);
    return json(body);
  }catch{return json({error:'source_unavailable'},503);}
}
