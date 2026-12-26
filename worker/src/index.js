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


/* ===== Trial codes (7-day access gate) =====
   Two validation paths, either works:
   1) KV: key `trial:<CODE>` -> {"expiresAt":ms,"days":7} or {"revoked":true}
      (seed/revoke the bot's shared campaign code here; needs KASYA_KV binding)
   2) Signed codes: K7.<expiryBase36>.<nonce>.<hmac16> minted by
      POST /api/trial/generate (OWNER_API_KEY + TRIAL_SECRET secrets).
      Stateless — no KV needed. The bot instant-reply can carry one
      signed code and it self-expires on its expiry date; rotate weekly.
   Unknown codes return {ok:false,reason:'unknown'} so the app can fall
   back to its bootstrap hash list (offline / pre-deploy). */
async function hmacHex(secret,msg){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(msg));
 return [...new Uint8Array(sig)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
async function signTrialCode(secret,days=7,now=Date.now(),plan='trial'){
 // All-uppercase code: safe under the app's code normalization.
 // Prefix K7 = trial, KP = Pro (30 days). Plan is inside the HMAC body.
 const exp=now+days*864e5,alpha='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
 const nonce=[...crypto.getRandomValues(new Uint8Array(6))].map(b=>alpha[b%alpha.length]).join('');
 const body=(plan==='pro'?'KP':'K7')+'.'+exp.toString(36).toUpperCase()+'.'+nonce;
 return{code:body+'.'+(await hmacHex(secret,body)).slice(0,16).toUpperCase(),expiresAt:exp,days,plan};
}
async function verifySignedTrialCode(secret,code,now=Date.now()){
 const m=String(code||'').trim().toUpperCase().match(/^(K7|KP)\.([0-9A-Z]+)\.([A-Z2-9]+)\.([0-9A-F]{16})$/);
 if(!m||!secret)return null;
 const body=m[1]+'.'+m[2]+'.'+m[3],plan=m[1]==='KP'?'pro':'trial';
 if((await hmacHex(secret,body)).slice(0,16).toUpperCase()!==m[4])return null;
 const exp=parseInt(m[2],36);
 return exp>now?{ok:true,plan,expiresAt:exp,days:Math.ceil((exp-now)/864e5),source:'signed'}
               :{ok:false,reason:'expired',plan,expiresAt:exp};
}
async function validateTrial(code,env,now=Date.now()){
 code=String(code||'').trim().toUpperCase().replace(/\s+/g,'');
 if(!code)return{ok:false,reason:'unknown'};
 if(env.KASYA_KV){
  for(const plan of ['pro','trial']){
   try{const raw=await env.KASYA_KV.get(plan+':'+code);
    if(raw){const rec=JSON.parse(raw);
     if(rec.revoked)return{ok:false,reason:'revoked',plan};
     const exp=rec.expiresAt||(now+(rec.days||(plan==='pro'?30:7))*864e5);
     return exp>now?{ok:true,plan,expiresAt:exp,days:Math.ceil((exp-now)/864e5),source:'kv'}
                   :{ok:false,reason:'expired',plan,expiresAt:exp};}}
   catch(e){/* fall through to signed */}
  }
 }
 const signed=await verifySignedTrialCode(env.TRIAL_SECRET,code,now);
 if(signed)return signed;
 return{ok:false,reason:'unknown'};
}


/* ===== Unique per-device codes (anti-share) =====
   KV record code:<CODE> {plan,days,psidHash,deviceHash,issuedAt,
   activatedAt,expiresAt,revoked}. First activation binds the code to
   ONE device id (hashed); same device re-activates idempotently with
   the SAME expiry, any other device gets reason:'bound'. Expiry runs
   from first activation: trial 7d, Pro 30d. One trial per Messenger
   PSID (psid:<hash> -> code). Requires KASYA_KV. */
async function sha256Hex(x){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(x)));
 return [...new Uint8Array(b)].map(v=>v.toString(16).padStart(2,'0')).join('')}
const CODE_ALPHA='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function randomCode(plan){const pre=plan==='pro'?'KPRO30':'KAHOY7';
 const r=crypto.getRandomValues(new Uint8Array(8));
 return pre+'-'+[...r].map(b=>CODE_ALPHA[b%CODE_ALPHA.length]).join('')}
async function issueCode(env,{plan='trial',psid='',days,now=Date.now()}={}){
 if(!env.KASYA_KV)return{ok:false,reason:'kv-not-configured'};
 plan=plan==='pro'?'pro':'trial';days=Math.min(90,Math.max(1,+days||(plan==='pro'?30:7)));
 const psidHash=psid?await sha256Hex('psid:'+psid):'';
 let carry=null; // reissue state when previous code is device-bound
 if(plan==='trial'&&psidHash){
  const prev=await env.KASYA_KV.get('psid:'+psidHash);
  if(prev){const rec=JSON.parse(await env.KASYA_KV.get('code:'+prev)||'null');
   if(rec&&!rec.revoked&&(!rec.expiresAt||rec.expiresAt>now)){
    if(!rec.deviceHash) // not yet activated anywhere: same code still works
     return{ok:true,code:prev,plan,days:rec.days,reused:true,activated:false,expiresAt:rec.expiresAt||0};
    // Bound to a device (maybe a lost/other browser): returning the same
    // code loops forever — it can never unlock here. Revoke it and issue
    // a FRESH code carrying the SAME expiry, so re-asking never extends
    // the free trial. Capped to stop code farming.
    if((rec.reissues||0)>=5)return{ok:false,reason:'trial-used',plan};
    rec.revoked=true;await env.KASYA_KV.put('code:'+prev,JSON.stringify(rec));
    carry={expiresAt:rec.expiresAt,activatedAt:rec.activatedAt,reissues:(rec.reissues||0)+1,
     days:Math.max(1,Math.ceil((rec.expiresAt-now)/864e5))};
   }else return{ok:false,reason:'trial-used',plan};} // one free trial per Messenger user
 }
 for(let i=0;i<5;i++){const code=randomCode(plan);
  if(await env.KASYA_KV.get('code:'+code))continue;
  const rec={plan,days:carry?carry.days:days,psidHash,deviceHash:'',issuedAt:now,
   activatedAt:carry?carry.activatedAt:0,expiresAt:carry?carry.expiresAt:0,
   reissues:carry?carry.reissues:0,revoked:false};
  await env.KASYA_KV.put('code:'+code,JSON.stringify(rec));
  if(plan==='trial'&&psidHash)await env.KASYA_KV.put('psid:'+psidHash,code);
  return{ok:true,code,plan,days:rec.days,reused:false,reissued:!!carry,expiresAt:rec.expiresAt};}
 return{ok:false,reason:'collision'};
}
async function activateCode(env,{code,deviceId,now=Date.now()}={}){
 code=String(code||'').trim().toUpperCase().replace(/\s+/g,'');
 if(!code||!deviceId)return{ok:false,reason:'device-required'};
 if(!env.KASYA_KV)return{ok:false,reason:'kv-not-configured'};
 const deviceHash=await sha256Hex('device:'+deviceId);
 let raw=await env.KASYA_KV.get('code:'+code),rec=raw?JSON.parse(raw):null;
 if(!rec){ // legacy KV seeds trial:/pro: and signed codes: adopt + bind on first activation
  const v=await validateTrial(code,env,now);
  if(!v.ok)return v;
  rec={plan:v.plan,days:v.plan==='pro'?30:7,psidHash:'',deviceHash:'',issuedAt:now,activatedAt:0,expiresAt:0,revoked:false,legacy:true};
 }
 if(rec.revoked)return{ok:false,reason:'revoked',plan:rec.plan};
 if(rec.deviceHash&&rec.deviceHash!==deviceHash)return{ok:false,reason:'bound',plan:rec.plan};
 if(!rec.activatedAt){rec.activatedAt=now;rec.deviceHash=deviceHash;
  rec.expiresAt=now+(rec.days||(rec.plan==='pro'?30:7))*864e5;
  await env.KASYA_KV.put('code:'+code,JSON.stringify(rec));}
 else if(!rec.deviceHash){rec.deviceHash=deviceHash; // reissued code: bind, keep carried expiry
  await env.KASYA_KV.put('code:'+code,JSON.stringify(rec));}
 if(rec.expiresAt<=now)return{ok:false,reason:'expired',plan:rec.plan,expiresAt:rec.expiresAt};
 return{ok:true,plan:rec.plan,expiresAt:rec.expiresAt,activatedAt:rec.activatedAt,
  days:Math.ceil((rec.expiresAt-now)/864e5),source:'unique-device'};
}

/* Messenger webhook: unique code per PSID (Meta instant-reply can only
   send ONE shared text, so dynamic codes need this webhook).
   Secrets: META_VERIFY_TOKEN, META_APP_SECRET (signature check),
   PAGE_ACCESS_TOKEN (Send API). Subscribe Page to messages webhook. */
async function messengerSend(env,psid,message){
 if(!env.PAGE_ACCESS_TOKEN)return false;
 const r=await fetch('https://graph.facebook.com/v21.0/me/messages?access_token='+encodeURIComponent(env.PAGE_ACCESS_TOKEN),
  {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({recipient:{id:psid},message})});
 return r.ok;
}
async function handleMessengerEvent(env,ev,now=Date.now()){
 const psid=ev.sender&&ev.sender.id,text=String((ev.message&&ev.message.text)||'').trim().toUpperCase();
 if(!psid||!text||ev.message.is_echo)return;
 if(/KASYA PRO|^PRO\b|BAYAD|GCASH|QR/.test(text)){
  await messengerSend(env,psid,{attachment:{type:'image',payload:{url:'https://kasya.mdmsportal.uk/assets/gcash-qr.png',is_reusable:true}}});
  await messengerSend(env,psid,{text:'⭐ KASYA Pro ₱49/month, Pare!\n1) Scan ang GCash QR sa taas (QR only, walay number).\n2) Bayad ₱49.\n3) I-send dinhi ang resibo.\nHatagan ka og UNIQUE Pro code (30 ka adlaw, usa ra ka device).'});
  return;}
 if(/KASYA|TRIAL|CODE|KAHOY/.test(text)){
  const out=await issueCode(env,{plan:'trial',psid,now});
  if(out.ok)await messengerSend(env,psid,{text:'Kumusta, Pare! 🌿 '+(out.reissued?'Bag-o ni nga code — ang daan dili na mugana. ':'Mao ni IMONG unique KASYA 7-day FREE trial code ')+'(usa ra ka device, ayaw i-share):\n\n'+out.code+'\n\nI-open DINHI sa device/browser nga imo gamiton: https://kasya.mdmsportal.uk/?code='+out.code+'\nIsulat lang imong kwarta sama sa chat — si KASYA AI na mo-sort sa Cash In / Cash Out.'});
  else if(out.reason==='trial-used')await messengerSend(env,psid,{text:'Nahuman na imong free trial, Pare 🌿 Type KASYA PRO para sa ₱49/month Pro (unique code, 30 ka adlaw).'});
  else await messengerSend(env,psid,{text:'Kadiyot lang, Pare — message balik “KASYA TRIAL” unya.'});
  return;}
 await messengerSend(env,psid,{text:'Kumusta, Pare! 🌿 Type KASYA TRIAL para sa free 7-day KASYA trial code, o KASYA PRO para sa ₱49/month. App: kasya.mdmsportal.uk'});
}

export default{async fetch(req,env){
 const c=cors(req),url=new URL(req.url);
 if(req.method==='OPTIONS')return new Response(null,{headers:c});
 if(url.pathname==='/health')return Response.json({ok:true,service:'kasya',ai:!!env.AI,model:env.AI_MODEL||DEFAULT_MODEL,trial:!!(env.TRIAL_SECRET||env.KASYA_KV),uniqueCodes:!!env.KASYA_KV,webhook:!!(env.META_VERIFY_TOKEN&&env.PAGE_ACCESS_TOKEN)},{headers:c});
 if(url.pathname==='/api/organize'&&req.method==='POST'){
  let body;try{body=await req.json()}catch(e){return Response.json({error:'bad json'},{status:400,headers:c})}
  const note=String(body.note||'').slice(0,500);
  if(!note)return Response.json({error:'note required'},{status:400,headers:c});
  try{const entries=await organize(note,env);
   if(entries)return Response.json({source:'kasya-ai',entries},{headers:c});
  }catch(e){/* client retries, then emergency offline parser */}
  return Response.json({source:'fallback',entries:null},{headers:c});
 }


 if(url.pathname==='/webhook/messenger'){
  if(req.method==='GET'){const ok=url.searchParams.get('hub.mode')==='subscribe'&&env.META_VERIFY_TOKEN&&url.searchParams.get('hub.verify_token')===env.META_VERIFY_TOKEN;
   return new Response(ok?url.searchParams.get('hub.challenge'):'forbidden',{status:ok?200:403,headers:c});}
  if(req.method==='POST'){const raw=await req.text();
   if(env.META_APP_SECRET){const sig=(req.headers.get('x-hub-signature-256')||'').replace('sha256=','');
    const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.META_APP_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const mac=[...new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(raw)))].map(x=>x.toString(16).padStart(2,'0')).join('');
    if(sig!==mac)return new Response('bad signature',{status:403,headers:c});}
   let body;try{body=JSON.parse(raw)}catch(e){return new Response('bad json',{status:400,headers:c})}
   for(const entry of body.entry||[])for(const ev of entry.messaging||[])await handleMessengerEvent(env,ev);
   return new Response('EVENT_RECEIVED',{headers:c});}
 }
 if(url.pathname==='/api/code/activate'&&req.method==='POST'){
  let body;try{body=await req.json()}catch(e){return Response.json({error:'bad json'},{status:400,headers:c})}
  return Response.json(await activateCode(env,body),{headers:c});
 }
 if(url.pathname==='/api/trial/validate'&&req.method==='POST'){
  let body;try{body=await req.json()}catch(e){return Response.json({error:'bad json'},{status:400,headers:c})}
  if(body.deviceId)return Response.json(await activateCode(env,body),{headers:c}); // validate=activate+bind
  return Response.json(await validateTrial(body.code,env),{headers:c});
 }
 if((url.pathname==='/api/code/issue'||url.pathname==='/api/code/pool'||url.pathname==='/api/code/reset-device')&&req.method==='POST'){
  if(!env.OWNER_API_KEY||req.headers.get('Authorization')!=='Bearer '+env.OWNER_API_KEY)
   return Response.json({error:'unauthorized'},{status:401,headers:c});
  let body={};try{body=await req.json()}catch(e){}
  if(url.pathname==='/api/code/issue')return Response.json(await issueCode(env,body),{headers:c});
  if(url.pathname==='/api/code/pool'){const n=Math.min(100,Math.max(1,+body.count||10)),codes=[];
   for(let i=0;i<n;i++){const o=await issueCode(env,{plan:body.plan,days:body.days});if(o.ok)codes.push(o.code);}
   return Response.json({ok:true,plan:body.plan==='pro'?'pro':'trial',codes},{headers:c});}
  const code=String(body.code||'').trim().toUpperCase(),raw=env.KASYA_KV&&await env.KASYA_KV.get('code:'+code);
  if(!raw)return Response.json({error:'code not found'},{status:404,headers:c});
  const rec=JSON.parse(raw);rec.deviceHash='';await env.KASYA_KV.put('code:'+code,JSON.stringify(rec));
  return Response.json({ok:true,reset:code,note:'next activation binds new device; expiry unchanged'},{headers:c});
 }
 if((url.pathname==='/api/trial/generate'||url.pathname==='/api/trial/revoke')&&req.method==='POST'){
  if(!env.OWNER_API_KEY||req.headers.get('Authorization')!=='Bearer '+env.OWNER_API_KEY)
   return Response.json({error:'unauthorized'},{status:401,headers:c});
  let body={};try{body=await req.json()}catch(e){}
  if(url.pathname==='/api/trial/generate'){
   if(!env.TRIAL_SECRET)return Response.json({error:'TRIAL_SECRET not set'},{status:501,headers:c});
   const plan=body.plan==='pro'?'pro':'trial';
   const out=await signTrialCode(env.TRIAL_SECRET,Math.min(90,Math.max(1,+body.days||(plan==='pro'?30:7))),Date.now(),plan);
   if(env.KASYA_KV&&body.store)await env.KASYA_KV.put(plan+':'+out.code,JSON.stringify({expiresAt:out.expiresAt}));
   return Response.json(out,{headers:c});
  }
  if(!env.KASYA_KV)return Response.json({error:'KASYA_KV not configured'},{status:501,headers:c});
  const code=String(body.code||'').trim().toUpperCase();
  if(!code)return Response.json({error:'code required'},{status:400,headers:c});
  await env.KASYA_KV.put('trial:'+code,JSON.stringify({revoked:true}));const _r=await env.KASYA_KV.get('code:'+code);if(_r){const _o=JSON.parse(_r);_o.revoked=true;await env.KASYA_KV.put('code:'+code,JSON.stringify(_o));}
  await env.KASYA_KV.put('pro:'+code,JSON.stringify({revoked:true}));
  return Response.json({ok:true,revoked:code},{headers:c});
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
export{sanitize,extractText,organize,signTrialCode,verifySignedTrialCode,validateTrial,issueCode,activateCode,handleMessengerEvent};
