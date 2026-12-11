// The Worker embeds exact bytes of cloudflare/vendor/g6-5.0.49.min.js as MIHAN_G6_VENDOR_B64.
// Route: if(u.pathname==='/api/mihan-graph-library')return mihanGraphLibrary(request);
// SHA256: 9fcbc2d93e47b76dd9a32d66df29baa7f00024b01674f21c96aa384b33caa29d
async function mihanGraphLibrary(request){if(request.method!=='GET'&&request.method!=='HEAD')return new Response(null,{status:405,headers:{allow:'GET, HEAD'}});if(new URL(request.url).searchParams.get('v')!=='5.0.49')return new Response('Not found',{status:404});const headers={'content-type':'application/javascript; charset=utf-8','cache-control':'public, max-age=86400','x-content-type-options':'nosniff'};return new Response(request.method==='HEAD'?null:Uint8Array.from(atob(MIHAN_G6_VENDOR_B64),c=>c.charCodeAt(0)),{headers});}
