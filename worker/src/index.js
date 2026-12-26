// KASYA AI backend (Cloudflare Workers AI).
// The AI model — not hardcoded rules — decides where the money goes:
// kind, category, Cash In vs Cash Out, wallet, person, due day.
// This file only transports the note, prompts the model, and sanitizes
// the shape of its answer (types/enums), never re-deciding direction.
// Deploy: wrangler deploy  (needs [ai] binding; optional KV for Pro sync)
const ORIGINS=['https://kasya.mdmsportal.uk','https://codegeass25.github.io'];
const KINDS=['expense','income','lend','borrow','repay','collect','bill','save','transfer'];
const WALLETS=['Cash','GCash','BPI','Maya','Bank'];
const DEFAULT_MODEL='@cf/meta/llama-3.3-70b-instruct-fp8-fast';

function cors(req){const o=req.headers.get('Origin');return{'Access-Control-Allow-Origin':ORIGINS.includes(o)?o:ORIGINS[0],
 'Access-Control-Allow-Headers':'Authorization,Content-Type','Access-Control-Allow-Methods':'GET,PUT,POST,OPTIONS','Vary':'Origin'}}

// --- shape sanitizing only: normalize synonyms the model may emit ---
const KIND_SYN={spending:'expense',spend:'expense',purchase:'expense',payment:'expense',
 earning:'income',earnings:'income',salary:'income',received:'income',win:'income',
 loan_out:'lend',lent:'lend',loan_in:'borrow',borrowed:'borrow',repayment:'repay',
 collection:'collect',collected:'collect',utility:'bill',utilities:'bill',
 savings:'save',saving:'save',deposit:'save',send:'transfer',sent:'transfer'};
function normKind(k){k=String(k||'').toLowerCase().trim();return KINDS.includes(k)?k:(KIND_SYN[k]||'expense')}
function normWallet(w){w=String(w||'').trim();const f=WALLETS.find(x=>x.toLowerCase()===w.toLowerCase());return f||'Cash'}
function normAmount(a){
 if(typeof a==='string'){const s=a.replace(/[₱,\s]/g,'').toLowerCase();
  const m=s.match(/^([\d.]+)(k)?$/);if(m)return Math.abs(parseFloat(m[1])*(m[2]?1000:1));}
 return Math.abs(Number(a)||0);}
function normDirection(d){d=String(d||'').toLowerCase();
 if(/^(in|cash ?in|inflow|credit|\+)/.test(d))return 'in';
 if(/^(out|cash ?out|outflow|debit|-)/.test(d))return 'out';
 return null;} // unknown: keep null so caller can reject, never guess by rules

function sanitize(raw){
 let arr=null;
 const text=typeof raw==='string'?raw:JSON.stringify(raw||'');
 try{const m=text.match(/\[[\s\S]*\]/);if(m)arr=JSON.parse(m[0])}catch(e){}
 if(!Array.isArray(arr)){try{const o=JSON.parse(text);arr=o.entries||o.items||null}catch(e){}}
 if(!Array.isArray(arr))return null;
 const out=arr.slice(0,20).map(e=>{
  const direction=normDirection(e.direction);
  if(!direction)return null; // AI must decide direction; no hardcoded fallback
  return{title:String(e.title||'Note').slice(0,80),kind:normKind(e.kind),
   amount:normAmount(e.amount),wallet:normWallet(e.wallet),
   person:String(e.person||'').slice(0,40),
   category:String(e.category||'Other').slice(0,30), // AI's own category, kept as-is
   direction,due:String(e.due||'').replace(/\D/g,'').slice(0,2)};
 }).filter(e=>e&&e.amount>0);
 return out.length?out:null;
}

// Workers AI responses vary by model: {response}, chat choices, tool calls…
function extractText(r){
 if(!r)return '';
 if(typeof r==='string')return r;
 if(typeof r.response==='string')return r.response;
 const c=r.choices&&r.choices[0];
 if(c){if(c.message&&typeof c.message.content==='string')return c.message.content;
       if(typeof c.text==='string')return c.text;}
 if(r.result&&typeof r.result.response==='string')return r.result.response;
 return JSON.stringify(r);
}

const SYSTEM=`You are KASYA AI, the brain of a Filipino money-notes app. The user writes a money note in Bisaya, Tagalog, English, or a mix — often one flowing sentence with NO commas. You alone decide where the money goes. Think about what actually happened to the money: did it come IN to the user or go OUT? Who holds it now? What is it for?

Reply with ONLY a JSON array (no prose, no code fences). One object per money movement in the note:
{"title":"short label in the user's words","kind":"expense|income|lend|borrow|repay|collect|bill|save|transfer","amount":number,"wallet":"Cash|GCash|BPI|Maya|Bank","person":"name or empty","category":"your best category word","direction":"in|out","due":"day of month or empty"}

How to decide (reason from meaning, not keywords):
- direction "in" when money arrives to the user (earnings, winnings, refunds, gifts received, borrowed money received, debts repaid TO the user).
- direction "out" when money leaves the user (spending, bills, lending to someone, repaying a debt, sending money away, setting savings aside).
- kind: income = money earned/won/received; expense = spent on goods/services; lend = user gave a loan; borrow = user took a loan; repay = user paid back a debt; collect = someone paid the user back; bill = recurring obligation due/paid; save = set aside; transfer = moved/sent between accounts or people without it being a loan.
- category: choose the most fitting everyday category yourself (e.g. Food, Transport, Bills, Shopping, Health, Family, Income, Debt, Savings, Entertainment, Education, Work, Other).
- wallet: where the money is/was, if stated or clearly implied; otherwise "Cash".
- person: the other person involved, if any.
- Amounts: "20k"=20000, "1,000"=1000. A due day or a count of items is NOT an amount.
- Several amounts in one flowing sentence = several objects, in order. Words after an amount (wallet, person, due) belong to that amount.`;

const FEWSHOT=[
 {role:'user',content:'Note: "nakadawat kog sweldo 20000 GCash nipalit kog bugas 500 ug nagpautang ko kang Pare 1000"'},
 {role:'assistant',content:'[{"title":"Sweldo","kind":"income","amount":20000,"wallet":"GCash","person":"","category":"Income","direction":"in","due":""},{"title":"Bugas","kind":"expense","amount":500,"wallet":"Cash","person":"","category":"Food","direction":"out","due":""},{"title":"Pinautang kang Pare","kind":"lend","amount":1000,"wallet":"Cash","person":"Pare","category":"Debt","direction":"out","due":""}]'},
 {role:'user',content:'Note: "nakadaog ko sa lottery 5000 bayad kuryente 1500 due 28"'},
 {role:'assistant',content:'[{"title":"Lottery win","kind":"income","amount":5000,"wallet":"Cash","person":"","category":"Income","direction":"in","due":""},{"title":"Kuryente","kind":"bill","amount":1500,"wallet":"Cash","person":"","category":"Bills","direction":"out","due":"28"}]'},
];

async function organize(note,env){
 if(!env.AI)return null;
 const model=env.AI_MODEL||DEFAULT_MODEL;
 for(let attempt=0;attempt<2;attempt++){
  const messages=[{role:'system',content:SYSTEM},...FEWSHOT,
   {role:'user',content:'Note: '+JSON.stringify(note)+(attempt?'\nReply ONLY the JSON array, one object per amount, each with direction in or out.':'')}];
  const r=await env.AI.run(model,{messages,max_tokens:900,temperature:0});
  const entries=sanitize(extractText(r));
  if(entries)return entries;
 }
 return null;
}

export default{async fetch(req,env){
 const c=cors(req),url=new URL(req.url);
 if(req.method==='OPTIONS')return new Response(null,{headers:c});
 if(url.pathname==='/health')return Response.json({ok:true,service:'kasya',ai:!!env.AI,model:env.AI_MODEL||DEFAULT_MODEL},{headers:c});
 if(url.pathname==='/api/organize'&&req.method==='POST'){
  let body;try{body=await req.json()}catch(e){return Response.json({error:'bad json'},{status:400,headers:c})}
  const note=String(body.note||'').slice(0,500);
  if(!note)return Response.json({error:'note required'},{status:400,headers:c});
  try{const entries=await organize(note,env);
   if(entries)return Response.json({source:'kasya-ai',entries},{headers:c});
  }catch(e){/* client retries, then emergency offline parser */}
  return Response.json({source:'fallback',entries:null},{headers:c});
 }
 // Optional Pro sync (owner key)
 if(!env.OWNER_API_KEY||req.headers.get('Authorization')!=='Bearer '+env.OWNER_API_KEY)
  return Response.json({error:'unauthorized'},{status:401,headers:c});
 if(!env.KASYA_KV)return Response.json({error:'sync not configured'},{status:501,headers:c});
 const key='state:'+(url.searchParams.get('user')||'owner');
 if(req.method==='GET'){const v=await env.KASYA_KV.get(key);return Response.json(v?JSON.parse(v):null,{headers:c})}
 if(req.method==='PUT'){await env.KASYA_KV.put(key,await req.text());return Response.json({ok:true},{headers:c})}
 return Response.json({error:'not found'},{status:404,headers:c});
}}
export{sanitize,extractText,organize};
