// KASYA backend: KASYA AI note organizing (Cloudflare Workers AI) + optional Pro sync (KV).
// Provider-agnostic: swap env.AI model / add another provider behind /api/organize.
// Deploy: wrangler deploy  (needs [ai] binding in wrangler.toml; KV optional for sync)
const ORIGINS=['https://kasya.mdmsportal.uk','https://codegeass25.github.io'];
const KINDS=['expense','income','lend','borrow','repay','collect','bill','save','transfer'];
const WALLETS=['Cash','GCash','BPI','Maya','Bank'];
function cors(req){const o=req.headers.get('Origin');return{'Access-Control-Allow-Origin':ORIGINS.includes(o)?o:ORIGINS[0],
 'Access-Control-Allow-Headers':'Authorization,Content-Type','Access-Control-Allow-Methods':'GET,PUT,POST,OPTIONS','Vary':'Origin'}}
function sanitize(raw){
 let arr;try{arr=JSON.parse(String(raw).match(/\[[\s\S]*\]/)[0])}catch(e){return null}
 if(!Array.isArray(arr))return null;
 const out=arr.slice(0,20).map(e=>({title:String(e.title||'Note').slice(0,80),
  kind:KINDS.includes(e.kind)?e.kind:'expense',
  amount:Math.abs(Number(e.amount)||0),
  wallet:WALLETS.includes(e.wallet)?e.wallet:'Cash',
  person:String(e.person||'').slice(0,40),category:String(e.category||'Other').slice(0,20),direction:e.direction==='in'?'in':'out',due:String(e.due||'').slice(0,10)})).filter(e=>e.amount>0);
 return out.length?out:null;
}
async function organize(note,env){
 if(!env.AI)return null;
 const prompt=`You organize Filipino money notes (Tagalog/Bisaya/English) into JSON. Reply ONLY a JSON array, no prose.
Each item: {"title":short label,"kind":one of ${KINDS.join('|')},"amount":number in pesos,"wallet":one of ${WALLETS.join('|')} (default Cash),"person":name or "","category":"Food|Transport|Bills|Shopping|Health|Family|Income|Debt|Savings|Other","direction":"in for income/borrow/collect else out","due":"day number or empty"}
Rules: commas are NOT required — a note may be one flowing sentence with several amounts separated only by spaces, "ug/at/and", or line breaks; return one item per amount, attaching trailing wallet/person/due words to the amount before them. Example: "nakadawat kog sweldo 20000 GCash nipalit kog bugas 500 ug nagpautang ko kang Pare 1000" = 3 items (income 20000 GCash; expense Food 500; lend 1000 person Pare). A due day ("due 28") is not an amount. sweldo/salary/win/daog/nakadaog/prize/bonus/refund=income Cash In; nagpautang/pinautang=lend; nangutang=borrow; bayad utang=repay; singil/nabayaran=collect; bill/kuryente/tubig/internet/rent=bill; ipon/save=save; padala/transfer=transfer; else expense. "1k"=1000.
Note: ${JSON.stringify(note)}`;
 const r=await env.AI.run(env.AI_MODEL||'@cf/meta/llama-3.1-8b-instruct-fast',
  {messages:[{role:'system',content:'Reply only with a JSON array.'},{role:'user',content:prompt}],max_tokens:600,temperature:0.1});
 return sanitize(r.response||r);
}
export default{async fetch(req,env){
 const c=cors(req),url=new URL(req.url);
 if(req.method==='OPTIONS')return new Response(null,{headers:c});
 if(url.pathname==='/health')return Response.json({ok:true,service:'kasya',ai:!!env.AI},{headers:c});
 if(url.pathname==='/api/organize'&&req.method==='POST'){
  let body;try{body=await req.json()}catch(e){return Response.json({error:'bad json'},{status:400,headers:c})}
  const note=String(body.note||'').slice(0,500);
  if(!note)return Response.json({error:'note required'},{status:400,headers:c});
  try{const entries=await organize(note,env);
   if(entries)return Response.json({source:'kasya-ai',entries},{headers:c});
  }catch(e){/* fall through to offline parser on client */}
  return Response.json({source:'fallback',entries:null},{headers:c});
 }
 // Optional Pro sync (owner key)
 if(req.headers.get('Authorization')!=='Bearer '+env.OWNER_API_KEY)return Response.json({error:'unauthorized'},{status:401,headers:c});
 if(!env.KASYA_KV)return Response.json({error:'sync not configured'},{status:501,headers:c});
 const key='state:'+(url.searchParams.get('user')||'owner');
 if(req.method==='GET'){const v=await env.KASYA_KV.get(key);return Response.json(v?JSON.parse(v):null,{headers:c})}
 if(req.method==='PUT'){await env.KASYA_KV.put(key,await req.text());return Response.json({ok:true},{headers:c})}
 return Response.json({error:'not found'},{status:404,headers:c});
}}
