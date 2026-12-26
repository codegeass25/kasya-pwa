// KASYA sync backend (optional Pro): KV storage, owner key auth. Deploy: wrangler deploy
export default{async fetch(req,env){
 const cors={'Access-Control-Allow-Origin':'https://codegeass25.github.io','Access-Control-Allow-Headers':'Authorization,Content-Type','Access-Control-Allow-Methods':'GET,PUT,OPTIONS'};
 if(req.method==='OPTIONS')return new Response(null,{headers:cors});
 const url=new URL(req.url);
 if(url.pathname==='/health')return Response.json({ok:true,service:'kasya-sync'},{headers:cors});
 if(req.headers.get('Authorization')!=='Bearer '+env.OWNER_API_KEY)return Response.json({error:'unauthorized'},{status:401,headers:cors});
 const key='state:'+(url.searchParams.get('user')||'owner');
 if(req.method==='GET'){const v=await env.KASYA_KV.get(key);return Response.json(v?JSON.parse(v):null,{headers:cors})}
 if(req.method==='PUT'){await env.KASYA_KV.put(key,await req.text());return Response.json({ok:true},{headers:cors})}
 return Response.json({error:'not found'},{status:404,headers:cors});
}}
