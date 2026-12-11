// Reads the latest active, access-controlled IMED/Sepidar matching report
// from the same data source as the matching page. Does not import from external portals.
async function mihanLiveGraph(request,env) {
  const user=await actor(request,env);
  if(!user||user.role!=='admin')return json({error:'دسترسی مدیر لازم است'},user?403:401);
  if(request.method!=='GET')return json({error:'درخواست نامعتبر'},405);
  try {
    const u=new URL('/api/mihan-v10/review',request.url);
    const reviewRequest=new Request(u,{method:'GET',headers:request.headers});
    const review=await mihanV10Route(reviewRequest,env);
    if(!review.ok)return json({error:'آخرین گزارش فعال قابل دریافت نیست'},review.status);
    const payload=await review.json();
    if(!Array.isArray(payload.stock)||!Array.isArray(payload.allocation)||!payload.summary)
      return json({error:'آخرین گزارش فعال ناقص است'},503);
    const run=await activeMihanRun(env.DB);
    return new Response(JSON.stringify({
      ...payload,source:'database',run_id:run,retrieved_at:new Date().toISOString(),
      auto_imported:false
    }),{status:200,headers:{
      'content-type':'application/json; charset=utf-8',
      'cache-control':'private, no-store',
      'x-content-type-options':'nosniff'
    }});
  }catch(error){
    console.error('MIHAN_GRAPH_REFRESH_ERROR',error?.message||String(error));
    return json({error:'دریافت آخرین گزارش فعال ناموفق بود'},503);
  }
}
