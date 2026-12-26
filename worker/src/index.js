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


/* ===== Same-code account codes (multi-device sync) =====
   KV record code:<CODE> {plan,days,psidHash,accountKey,devices,
   issuedAt,activatedAt,expiresAt,revoked}. The code is the account
   key: it can be activated on up to DEVICE_LIMIT registered devices
   (hashed ids in acct:<accountKey>), same expiry on every device.
   Account identity is PSID-scoped when known, so trial -> Pro keeps
   the same synced records/rewards; otherwise it is code-lineage
   scoped. One trial per Messenger PSID. Requires KASYA_KV. */
async function sha256Hex(x){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(x)));
 return [...new Uint8Array(b)].map(v=>v.toString(16).padStart(2,'0')).join('')}
const CODE_ALPHA='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function randomCode(plan){const pre=plan==='pro'?'KPRO30':'KAHOY7';
 const r=crypto.getRandomValues(new Uint8Array(8));
 return pre+'-'+[...r].map(b=>CODE_ALPHA[b%CODE_ALPHA.length]).join('')}

/* ===== Plano A rewards: referral + suki (automatic crediting) =====
   Referral: friend's FIRST paid Pro activation => friend +7 days,
   referrer +15 days. Caps for referrer credits: max 30 days credited
   per rolling 30 days and max 60 banked (unexpired) referral days;
   excess waits in a pending ledger and is credited deterministically
   on later profile/activity/activation checks when caps allow.
   Suki: distinct Asia/Manila active days (server date, so backdating
   entries cannot farm). Trial 5 days => +3 once; Pro 20 days in a
   30-day cycle anchored at activation => +7 once per cycle.
   GCash payment itself is still verified manually by the owner
   (POST /api/pro/approve after receipt check); everything after the
   paid code activates is automatic. Rewards are non-transferable. */
const DAY_MS=864e5,REF_FRIEND_DAYS=7,REF_REFERRER_DAYS=15,
 REF_ROLLING_CAP=30,REF_BANKED_CAP=60,APP_URL='https://kasya.mdmsportal.uk';
function normalizeReferralCode(c){const s=String(c||'').trim().toUpperCase().replace(/\s+/g,'');
 return /^KREF-[A-Z2-9]{8}$/.test(s)?s:''}
function randomReferralCode(){const r=crypto.getRandomValues(new Uint8Array(8));
 return 'KREF-'+[...r].map(b=>CODE_ALPHA[b%CODE_ALPHA.length]).join('')}
function referralLink(ref){return APP_URL+'/?ref='+ref}
function manilaDate(now=Date.now()){
 return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));}
async function kvGetJson(env,key){if(!env.KASYA_KV)return null;
 try{const raw=await env.KASYA_KV.get(key);return raw?JSON.parse(raw):null}catch(e){return null}}
async function kvPutJson(env,key,val){await env.KASYA_KV.put(key,JSON.stringify(val))}
async function loadCodeRec(env,code){return kvGetJson(env,'code:'+code)}
async function saveCodeRec(env,code,rec){await kvPutJson(env,'code:'+code,rec)}
function ensureRewardFields(rec){
 if(!Array.isArray(rec.referralLedger))rec.referralLedger=[];
 if(!Array.isArray(rec.referralPending))rec.referralPending=[];
 if(!Array.isArray(rec.referredKeys))rec.referredKeys=[];
 if(!Array.isArray(rec.paidReferralKeys))rec.paidReferralKeys=[];
 if(!Array.isArray(rec.sukiDays))rec.sukiDays=[];
 if(!rec.sukiProDays||typeof rec.sukiProDays!=='object')rec.sukiProDays={};
 if(!Array.isArray(rec.sukiProRewardedCycles))rec.sukiProRewardedCycles=[];
 return rec;}

const DEVICE_LIMIT=3,SYNC_MAX_CIPHERTEXT=512*1024;
async function accountKeyFor(code,rec){
 if(rec.accountKey)return rec.accountKey;
 if(rec.psidHash)return 'acct-psid:'+rec.psidHash;
 return 'acct-code:'+(await sha256Hex('account-code:'+code));}
async function accountIdFor(accountKey){
 return (await sha256Hex('sync-account:'+accountKey)).slice(0,32);}
async function codeWrapIdFor(code){
 return (await sha256Hex('sync-code:'+code)).slice(0,32);}
async function ensureAccountFields(env,code,rec){
 ensureRewardFields(rec);
 if(!Array.isArray(rec.devices))rec.devices=[];
 if(rec.deviceHash&&!rec.devices.includes(rec.deviceHash))rec.devices.unshift(rec.deviceHash);
 rec.accountKey=await accountKeyFor(code,rec);
 return rec;}
async function loadAccount(env,accountKey){
 return kvGetJson(env,'acct:'+accountKey);}
async function saveAccount(env,accountKey,account){
 await kvPutJson(env,'acct:'+accountKey,account);}
/* Register/check a device against the account registry (max 3).
   Migrates legacy single deviceHash into the registry. */
async function registerDevice(env,code,rec,deviceHash,now=Date.now(),register=true){
 await ensureAccountFields(env,code,rec);
 let account=await loadAccount(env,rec.accountKey);
 if(!account){ // first registry creation: migrate legacy deviceHash/devices
  account={devices:[...new Set(rec.devices.filter(Boolean))],createdAt:now,updatedAt:now};}
 if(!Array.isArray(account.devices))account.devices=[];
 // Once a registry exists it is authoritative (owner reset must not
 // resurrect devices from a stale entitlement mirror).
 const already=account.devices.includes(deviceHash);
 if(!already){
  if(!register)return{ok:false,reason:'device-not-registered',account,
   devicesUsed:account.devices.length,deviceLimit:DEVICE_LIMIT};
  if(account.devices.length>=DEVICE_LIMIT)return{ok:false,reason:'device-limit',account,
   devicesUsed:account.devices.length,deviceLimit:DEVICE_LIMIT};
  account.devices.push(deviceHash);
 }
 account.createdAt=account.createdAt||now;account.updatedAt=now;
 await saveAccount(env,rec.accountKey,account);
 rec.devices=[...account.devices];
 rec.deviceHash=rec.devices[0]||'';
 return{ok:true,account,already,devicesUsed:account.devices.length,
  deviceLimit:DEVICE_LIMIT,accountId:await accountIdFor(rec.accountKey)};}
async function validateDeviceEntitlement(env,{code,deviceId,now=Date.now(),requireActive=false}={}){
 code=String(code||'').trim().toUpperCase().replace(/\s+/g,'');
 if(!code||!deviceId)return{ok:false,reason:'device-required'};
 if(!env.KASYA_KV)return{ok:false,reason:'kv-not-configured'};
 const rec=await loadCodeRec(env,code);
 if(!rec)return{ok:false,reason:'unknown'};
 if(rec.revoked)return{ok:false,reason:'revoked',plan:rec.plan};
 await ensureAccountFields(env,code,rec);
 if(!rec.activatedAt)return{ok:false,reason:'not-activated',plan:rec.plan};
 if(requireActive&&(rec.expiresAt||0)<=now)
  return{ok:false,reason:'expired',plan:rec.plan,expiresAt:rec.expiresAt};
 const deviceHash=await sha256Hex('device:'+deviceId);
 const reg=await registerDevice(env,code,rec,deviceHash,now,false);
 if(!reg.ok)return{ok:false,reason:reg.reason,plan:rec.plan,
  devicesUsed:reg.devicesUsed,deviceLimit:DEVICE_LIMIT};
 await saveCodeRec(env,code,rec); // persist migration fields
 return{ok:true,code,rec,deviceHash,devicesUsed:reg.devicesUsed,
  deviceLimit:DEVICE_LIMIT,accountId:reg.accountId};}
function validSyncString(v,max){return typeof v==='string'&&v.length>0&&v.length<=max&&/^[A-Za-z0-9+/=_-]+$/.test(v)}
function validateSyncPayload(payload){
 if(!payload||typeof payload!=='object'||Array.isArray(payload))return false;
 const allowed=new Set(['salt','iv','ciphertext','wraps','updatedAt','deviceId']);
 if(Object.keys(payload).some(k=>!allowed.has(k)))return false; // ciphertext only, no plaintext fields
 if(!validSyncString(payload.iv,128)||!validSyncString(payload.ciphertext,SYNC_MAX_CIPHERTEXT))return false;
 if(payload.salt!==undefined&&!validSyncString(payload.salt,256))return false;
 if(!payload.wraps||typeof payload.wraps!=='object'||Array.isArray(payload.wraps))return false;
 const wraps=Object.entries(payload.wraps);
 if(!wraps.length||wraps.length>8)return false;
 return wraps.every(([id,w])=>/^[a-f0-9]{16,64}$/.test(id)&&w&&typeof w==='object'
  &&validSyncString(w.salt,256)&&validSyncString(w.iv,128)&&validSyncString(w.wrappedKey,1024));}
async function syncPull(env,{code,deviceId,now=Date.now()}={}){
 const v=await validateDeviceEntitlement(env,{code,deviceId,now,requireActive:true});
 if(!v.ok)return v;
 const blob=await kvGetJson(env,'sync:'+v.rec.accountKey);
 return{ok:true,plan:v.rec.plan,expiresAt:v.rec.expiresAt,accountId:v.accountId,
  codeWrapId:await codeWrapIdFor(v.code),devicesUsed:v.devicesUsed,deviceLimit:DEVICE_LIMIT,
  version:blob?blob.version||0:0,updatedAt:blob?blob.updatedAt||0:0,
  payload:blob?blob.payload:null};}
async function syncPush(env,{code,deviceId,baseVersion=0,payload,now=Date.now()}={}){
 const v=await validateDeviceEntitlement(env,{code,deviceId,now,requireActive:true});
 if(!v.ok)return v;
 if(!validateSyncPayload(payload))return{ok:false,reason:'invalid-payload',plan:v.rec.plan};
 const key='sync:'+v.rec.accountKey;
 const current=await kvGetJson(env,key);
 const currentVersion=current?current.version||0:0;
 if((+baseVersion||0)!==currentVersion)
  return{ok:false,reason:'version-conflict',plan:v.rec.plan,accountId:v.accountId,
   codeWrapId:await codeWrapIdFor(v.code),devicesUsed:v.devicesUsed,deviceLimit:DEVICE_LIMIT,
   version:currentVersion,updatedAt:current?current.updatedAt||0:0,
   payload:current?current.payload:null};
 const blob={version:currentVersion+1,updatedAt:now,deviceHash:v.deviceHash,
  payload:{salt:payload.salt||'',iv:payload.iv,ciphertext:payload.ciphertext,
   wraps:payload.wraps,updatedAt:+payload.updatedAt||now}};
 await kvPutJson(env,key,blob);
 return{ok:true,plan:v.rec.plan,expiresAt:v.rec.expiresAt,accountId:v.accountId,
  codeWrapId:await codeWrapIdFor(v.code),devicesUsed:v.devicesUsed,deviceLimit:DEVICE_LIMIT,
  version:blob.version,updatedAt:blob.updatedAt};}
/* Add a key wrap for the current code (trial -> Pro rewrap) without
   touching ciphertext/version. Server never sees keys or plaintext. */
async function syncWrap(env,{code,deviceId,wrap,now=Date.now()}={}){
 const v=await validateDeviceEntitlement(env,{code,deviceId,now,requireActive:true});
 if(!v.ok)return v;
 if(!wrap||!validSyncString(wrap.salt,256)||!validSyncString(wrap.iv,128)
  ||!validSyncString(wrap.wrappedKey,1024))return{ok:false,reason:'invalid-payload'};
 const key='sync:'+v.rec.accountKey;
 const blob=await kvGetJson(env,key);
 if(!blob||!blob.payload)return{ok:false,reason:'no-sync-data'};
 const wrapId=await codeWrapIdFor(v.code);
 blob.payload.wraps={...(blob.payload.wraps||{}),[wrapId]:wrap};
 blob.updatedAt=now;
 await kvPutJson(env,key,blob);
 return{ok:true,version:blob.version||0,updatedAt:blob.updatedAt,codeWrapId:wrapId,
  accountId:v.accountId,devicesUsed:v.devicesUsed,deviceLimit:DEVICE_LIMIT};}

async function ensureReferralCode(env,code,rec){
 ensureRewardFields(rec);
 if(rec.ownReferralCode&&normalizeReferralCode(rec.ownReferralCode)){
  const owner=await env.KASYA_KV.get('ref:'+rec.ownReferralCode);
  if(!owner||owner===code){if(!owner)await env.KASYA_KV.put('ref:'+rec.ownReferralCode,code);
   return rec.ownReferralCode;}
  rec.ownReferralCode=''; // transferred to a newer entitlement
 }
 for(let i=0;i<5;i++){const ref=randomReferralCode();
  if(await env.KASYA_KV.get('ref:'+ref))continue;
  rec.ownReferralCode=ref;await env.KASYA_KV.put('ref:'+ref,code);
  await saveCodeRec(env,code,rec);return ref;}
 return '';}
async function referralOwner(env,ref){
 ref=normalizeReferralCode(ref);if(!ref||!env.KASYA_KV)return null;
 const code=await env.KASYA_KV.get('ref:'+ref);if(!code)return null;
 const rec=await loadCodeRec(env,code);if(!rec)return null;
 return{code,rec:ensureRewardFields(rec),ref};}
function isSelfReferral(owner,{psidHash='',deviceHash='',code=''}={}){
 if(!owner)return true;
 if(code&&owner.code===code)return true;
 if(psidHash&&owner.rec.psidHash&&owner.rec.psidHash===psidHash)return true;
 if(deviceHash&&((owner.rec.devices||[]).includes(deviceHash)||owner.rec.deviceHash===deviceHash))return true;
 return false;}
/* Lock the earliest VALID attribution for a PSID. Invalid/self codes do
   not lock, so a later genuine code before first payment still counts. */
async function captureAttribution(env,{psid='',psidHash='',referralCode='',source=''}={},now=Date.now()){
 if(!env.KASYA_KV)return{ok:false,reason:'kv-not-configured'};
 psidHash=psidHash||(psid?await sha256Hex('psid:'+psid):'');
 if(!psidHash)return{ok:false,reason:'psid-required'};
 const existing=await kvGetJson(env,'psid-ref:'+psidHash);
 if(existing&&existing.referralCode)
  return{ok:true,referralCode:existing.referralCode,locked:true,reused:true,at:existing.at||0};
 const ref=normalizeReferralCode(referralCode);
 if(!ref)return{ok:false,reason:'invalid-referral'};
 const owner=await referralOwner(env,ref);
 if(!owner)return{ok:false,reason:'unknown-referral'};
 if(isSelfReferral(owner,{psidHash}))return{ok:false,reason:'self-referral'};
 await kvPutJson(env,'psid-ref:'+psidHash,{referralCode:ref,at:now,source});
 if(!owner.rec.referredKeys.includes('psid:'+psidHash)){
  owner.rec.referredKeys.push('psid:'+psidHash);
  await saveCodeRec(env,owner.code,owner.rec);}
 return{ok:true,referralCode:ref,locked:true,reused:false,at:now};}
function bankedReferralDays(rec,now){
 let banked=0;
 for(const e of rec.referralLedger||[]){
  const segStart=e.segmentStart||e.creditedAt||0,segEnd=e.segmentEnd||segStart+(e.days||0)*DAY_MS;
  if(segEnd>now)banked+=Math.min(e.days||0,Math.max(0,(segEnd-Math.max(now,segStart))/DAY_MS));}
 return Math.round(banked*1000)/1000;}
function referralDaysEarned(rec){return (rec.referralLedger||[]).reduce((s,e)=>s+(e.days||0),0)}
function referralDaysPending(rec){return (rec.referralPending||[]).reduce((s,e)=>s+(e.days||0),0)}
/* Credit as much pending referral reward as the caps allow right now.
   Mutates rec (expiry + ledger + pending); caller persists. */
function processReferralPending(rec,now=Date.now()){
 ensureRewardFields(rec);
 let creditedNow=0;
 if(rec.revoked)return creditedNow;
 while(rec.referralPending.length){
  const rolling=(rec.referralLedger||[])
   .filter(e=>(e.creditedAt||0)>now-30*DAY_MS).reduce((s,e)=>s+(e.days||0),0);
  const room=Math.min(REF_ROLLING_CAP-rolling,REF_BANKED_CAP-bankedReferralDays(rec,now));
  if(room<=0)break;
  const head=rec.referralPending[0],give=Math.min(head.days,Math.floor(room));
  if(give<=0)break;
  const segStart=Math.max(now,rec.expiresAt||0),segEnd=segStart+give*DAY_MS;
  rec.expiresAt=segEnd;
  rec.referralLedger.push({friendKey:head.friendKey||'',days:give,creditedAt:now,
   earnedAt:head.earnedAt||now,segmentStart:segStart,segmentEnd:segEnd});
  head.days-=give;creditedNow+=give;
  if(head.days<=0)rec.referralPending.shift();else break;
 }
 return creditedNow;}
async function creditReferrer(env,owner,friendKey,now){
 ensureRewardFields(owner.rec);
 if(!owner.rec.paidReferralKeys.includes(friendKey))owner.rec.paidReferralKeys.push(friendKey);
 if(!owner.rec.referredKeys.includes(friendKey))owner.rec.referredKeys.push(friendKey);
 const already=owner.rec.referralLedger.some(e=>e.friendKey===friendKey)
  ||owner.rec.referralPending.some(e=>e.friendKey===friendKey);
 let credited=0;
 if(!already){
  owner.rec.referralPending.push({friendKey,days:REF_REFERRER_DAYS,earnedAt:now});
  credited=processReferralPending(owner.rec,now);
 }else credited=processReferralPending(owner.rec,now);
 await saveCodeRec(env,owner.code,owner.rec);
 return{creditedDays:credited,pendingDays:referralDaysPending(owner.rec),
  earnedDays:referralDaysEarned(owner.rec),expiresAt:owner.rec.expiresAt};}
function sukiProgress(rec,now=Date.now()){
 ensureRewardFields(rec);
 if(rec.plan==='pro'){
  const anchor=rec.activatedAt||now;
  const cycle=Math.max(0,Math.floor((now-anchor)/(30*DAY_MS)));
  const days=(rec.sukiProDays[String(cycle)]||[]).length;
  return{plan:'pro',activeDays:days,target:20,rewardDays:7,cycle,
   earned:rec.sukiProRewardedCycles.includes(cycle)};
 }
 return{plan:'trial',activeDays:rec.sukiDays.length,target:5,rewardDays:3,
  earned:!!rec.sukiTrialRewarded};}
async function rewardsProfile(env,{code,deviceId,now=Date.now()}={}){
 const v=await validateDeviceEntitlement(env,{code,deviceId,now});
 if(!v.ok)return v;
 code=v.code;const rec=v.rec;
 ensureRewardFields(rec);
 const credited=processReferralPending(rec,now);
 if(credited)await saveCodeRec(env,code,rec);
 const ref=await ensureReferralCode(env,code,rec);
 return{ok:true,plan:rec.plan,expiresAt:rec.expiresAt,
  days:Math.max(0,Math.ceil(((rec.expiresAt||0)-now)/DAY_MS)),
  referralCode:ref,referralLink:ref?referralLink(ref):'',
  referredCount:rec.referredKeys.length,paidReferrals:rec.paidReferralKeys.length,
  referralDaysEarned:referralDaysEarned(rec),referralDaysPending:referralDaysPending(rec),
  referralDaysCreditedNow:credited,suki:sukiProgress(rec,now),
  accountId:v.accountId,devicesUsed:v.devicesUsed,deviceLimit:DEVICE_LIMIT};}
async function rewardsActivity(env,{code,deviceId,now=Date.now()}={}){
 const v=await validateDeviceEntitlement(env,{code,deviceId,now,requireActive:true});
 if(!v.ok)return v;
 code=v.code;const rec=v.rec;
 ensureRewardFields(rec);
 const today=manilaDate(now);let rewardGranted=0,alreadyRecorded=false;
 if(rec.plan==='pro'){
  const cycle=Math.max(0,Math.floor((now-rec.activatedAt)/(30*DAY_MS))),key=String(cycle);
  if(!Array.isArray(rec.sukiProDays[key]))rec.sukiProDays[key]=[];
  if(rec.sukiProDays[key].includes(today))alreadyRecorded=true;
  else rec.sukiProDays[key].push(today);
  if(rec.sukiProDays[key].length>=20&&!rec.sukiProRewardedCycles.includes(cycle)){
   rec.sukiProRewardedCycles.push(cycle);rec.expiresAt+=7*DAY_MS;rewardGranted=7;}
 }else{
  if(rec.sukiDays.includes(today))alreadyRecorded=true;
  else rec.sukiDays.push(today);
  if(rec.sukiDays.length>=5&&!rec.sukiTrialRewarded){
   rec.sukiTrialRewarded=true;rec.expiresAt+=3*DAY_MS;rewardGranted=3;}
 }
 const credited=processReferralPending(rec,now);
 await saveCodeRec(env,code,rec);
 const profile=await rewardsProfile(env,{code,deviceId,now});
 return{...profile,activityDate:today,alreadyRecorded,rewardGranted,
  referralDaysCreditedNow:(profile.referralDaysCreditedNow||0)+credited};}
async function issueCode(env,{plan='trial',psid='',days,now=Date.now(),paid=false,referralCode=''}={}){
 if(!env.KASYA_KV)return{ok:false,reason:'kv-not-configured'};
 plan=plan==='pro'?'pro':'trial';days=Math.min(90,Math.max(1,+days||(plan==='pro'?30:7)));
 const psidHash=psid?await sha256Hex('psid:'+psid):'';
 // Attribution: earliest valid lock wins (Messenger/app capture before payment)
 let attributedRef='';
 if(psidHash){
  if(referralCode){const cap=await captureAttribution(env,{psidHash,referralCode,source:'issue'},now);
   if(cap.ok)attributedRef=cap.referralCode;}
  if(!attributedRef){const locked=await kvGetJson(env,'psid-ref:'+psidHash);
   if(locked&&locked.referralCode)attributedRef=locked.referralCode;}
 }else if(referralCode&&normalizeReferralCode(referralCode)){
  const owner=await referralOwner(env,referralCode);
  if(owner)attributedRef=owner.ref;
 }
 if(plan==='trial'&&psidHash){
  const prev=await env.KASYA_KV.get('psid:'+psidHash);
  if(prev){const rec=await loadCodeRec(env,prev);
   if(rec&&!rec.revoked&&(!rec.expiresAt||rec.expiresAt>now)){
    // Same code is the account key on up to 3 devices: re-messaging
    // returns the SAME active code/expiry — never revoke, never extend.
    await ensureAccountFields(env,prev,rec);
    if(attributedRef&&!rec.referralCode)rec.referralCode=attributedRef;
    await saveCodeRec(env,prev,rec);
    const account=await loadAccount(env,rec.accountKey);
    return{ok:true,code:prev,plan,days:rec.days,reused:true,
     activated:!!rec.activatedAt,expiresAt:rec.expiresAt||0,
     referralCode:rec.referralCode||attributedRef||'',
     accountId:await accountIdFor(rec.accountKey),
     devicesUsed:((account&&account.devices)||[]).length,deviceLimit:DEVICE_LIMIT};}
   return{ok:false,reason:'trial-used',plan};} // one free trial per Messenger user
 }
 // Carry referral ownership/ledger from the user's previous entitlement
 // (trial -> Pro, or Pro renewal) so pending rewards are never stranded.
 let inherit=null;
 if(psidHash){
  const prevPro=await env.KASYA_KV.get('psid-pro:'+psidHash);
  const prevTrial=await env.KASYA_KV.get('psid:'+psidHash);
  for(const prevCode of [prevPro,prevTrial]){
   if(!prevCode)continue;
   const prevRec=await loadCodeRec(env,prevCode);
   if(prevRec&&(prevRec.ownReferralCode||(prevRec.referralPending||[]).length)){
    ensureRewardFields(prevRec);
    inherit={fromCode:prevCode,ownReferralCode:prevRec.ownReferralCode||'',
     referralLedger:prevRec.referralLedger,referralPending:prevRec.referralPending,
     referredKeys:prevRec.referredKeys,paidReferralKeys:prevRec.paidReferralKeys};
    break;}
  }
 }
 for(let i=0;i<5;i++){const code=randomCode(plan);
  if(await env.KASYA_KV.get('code:'+code))continue;
  const rec=ensureRewardFields({plan,days,psidHash,deviceHash:'',devices:[],
   accountKey:psidHash?'acct-psid:'+psidHash:'acct-code:'+(await sha256Hex('account-code:'+code)),
   issuedAt:now,activatedAt:0,expiresAt:0,revoked:false,paid:plan==='pro'&&!!paid,
   referralCode:attributedRef||'',
   ownReferralCode:(inherit&&inherit.ownReferralCode)||'',
   referralLedger:(inherit&&inherit.referralLedger)||[],
   referralPending:(inherit&&inherit.referralPending)||[],
   referredKeys:(inherit&&inherit.referredKeys)||[],
   paidReferralKeys:(inherit&&inherit.paidReferralKeys)||[],
   sukiDays:[],sukiTrialRewarded:false});
  await saveCodeRec(env,code,rec);
  if(plan==='trial'&&psidHash)await env.KASYA_KV.put('psid:'+psidHash,code);
  if(plan==='pro'&&psidHash)await env.KASYA_KV.put('psid-pro:'+psidHash,code);
  if(rec.ownReferralCode)await env.KASYA_KV.put('ref:'+rec.ownReferralCode,code);
  if(inherit&&inherit.fromCode!==code){
   const fromRec=await loadCodeRec(env,inherit.fromCode);
   if(fromRec&&fromRec.ownReferralCode===rec.ownReferralCode){
    fromRec.ownReferralCode='';fromRec.referralPending=[];fromRec.referralLedger=[];
    await saveCodeRec(env,inherit.fromCode,fromRec);}}
  const account=await loadAccount(env,rec.accountKey);
  return{ok:true,code,plan,days:rec.days,reused:false,reissued:false,
   expiresAt:rec.expiresAt,paid:!!rec.paid,referralCode:rec.referralCode||'',
   accountId:await accountIdFor(rec.accountKey),
   devicesUsed:((account&&account.devices)||[]).length,deviceLimit:DEVICE_LIMIT};}
 return{ok:false,reason:'collision'};
}
async function activateCode(env,{code,deviceId,now=Date.now(),referralCode=''}={}){
 code=String(code||'').trim().toUpperCase().replace(/\s+/g,'');
 if(!code||!deviceId)return{ok:false,reason:'device-required'};
 if(!env.KASYA_KV)return{ok:false,reason:'kv-not-configured'};
 const deviceHash=await sha256Hex('device:'+deviceId);
 let rec=await loadCodeRec(env,code);
 if(!rec){ // legacy KV seeds trial:/pro: and signed codes: adopt + bind on first activation
  const v=await validateTrial(code,env,now);
  if(!v.ok)return v;
  rec={plan:v.plan,days:v.plan==='pro'?30:7,psidHash:'',deviceHash:'',devices:[],issuedAt:now,activatedAt:0,expiresAt:0,revoked:false,legacy:true,paid:false};
 }
 await ensureAccountFields(env,code,rec);
 if(rec.revoked)return{ok:false,reason:'revoked',plan:rec.plan};
 if(rec.activatedAt&&(rec.expiresAt||0)<=now)
  return{ok:false,reason:'expired',plan:rec.plan,expiresAt:rec.expiresAt};
 const reg=await registerDevice(env,code,rec,deviceHash,now,true);
 if(!reg.ok)return{ok:false,reason:reg.reason,plan:rec.plan,
  devicesUsed:reg.devicesUsed,deviceLimit:DEVICE_LIMIT};
 const firstActivation=!rec.activatedAt;
 // Resolve referral attribution BEFORE first paid activation completes:
 // locked PSID attribution > code-record attribution > app-supplied ref.
 let attributedRef=normalizeReferralCode(rec.referralCode);
 if(rec.psidHash){
  const locked=await kvGetJson(env,'psid-ref:'+rec.psidHash);
  if(locked&&locked.referralCode)attributedRef=locked.referralCode;
  else if(referralCode&&!attributedRef){
   const cap=await captureAttribution(env,{psidHash:rec.psidHash,referralCode,source:'activate'},now);
   if(cap.ok)attributedRef=cap.referralCode;}
 }else if(referralCode&&!attributedRef){
  const owner=await referralOwner(env,referralCode);
  if(owner&&!isSelfReferral(owner,{deviceHash,code}))attributedRef=owner.ref;
 }
 if(attributedRef&&!rec.referralCode)rec.referralCode=attributedRef;
 if(attributedRef){ // record referred identity on the referrer (counts)
  const owner=await referralOwner(env,attributedRef);
  if(owner&&!isSelfReferral(owner,{psidHash:rec.psidHash,deviceHash,code})){
   const key=rec.psidHash?'psid:'+rec.psidHash:'device:'+deviceHash;
   if(!owner.rec.referredKeys.includes(key)){
    owner.rec.referredKeys.push(key);await saveCodeRec(env,owner.code,owner.rec);}}
 }
 if(firstActivation){rec.activatedAt=now;
  rec.expiresAt=now+(rec.days||(rec.plan==='pro'?30:7))*864e5;}
 if(rec.expiresAt<=now){await saveCodeRec(env,code,rec);
  return{ok:false,reason:'expired',plan:rec.plan,expiresAt:rec.expiresAt};}
 // Plano A referral reward: first PAID Pro activation only, idempotent.
 let referral=null;
 if(rec.plan==='pro'&&rec.paid&&!rec.referralRewardApplied){
  const psidFirst=rec.psidHash?await kvGetJson(env,'psid-firstpaid:'+rec.psidHash):null;
  const deviceFirst=await kvGetJson(env,'device-firstpaid:'+deviceHash);
  const isFirstPaid=!psidFirst&&!deviceFirst;
  if(isFirstPaid){
   if(rec.psidHash)await kvPutJson(env,'psid-firstpaid:'+rec.psidHash,{code,at:now});
   await kvPutJson(env,'device-firstpaid:'+deviceHash,{code,at:now});
   rec.firstPaidAt=now;
   let friendBonusDays=0,referrer=null;
   if(attributedRef){
    const owner=await referralOwner(env,attributedRef);
    if(owner&&!isSelfReferral(owner,{psidHash:rec.psidHash,deviceHash,code})){
     friendBonusDays=REF_FRIEND_DAYS;rec.expiresAt+=REF_FRIEND_DAYS*864e5;
     const friendKey=rec.psidHash?'psid:'+rec.psidHash:'device:'+deviceHash;
     referrer=await creditReferrer(env,owner,friendKey,now);
    }
   }
   rec.referralRewardApplied=true;rec.friendBonusDays=friendBonusDays;
   referral={attributed:!!attributedRef,referralCode:attributedRef||'',
    firstPaid:true,friendBonusDays,
    referrerCreditedDays:referrer?referrer.creditedDays:0,
    referrerPendingDays:referrer?referrer.pendingDays:0};
  }else{
   rec.referralRewardApplied=true;rec.friendBonusDays=0;
   referral={attributed:!!attributedRef,referralCode:attributedRef||'',
    firstPaid:false,friendBonusDays:0,referrerCreditedDays:0,referrerPendingDays:0};
  }
 }else if(rec.plan==='pro'&&rec.paid&&rec.referralRewardApplied){
  referral={attributed:!!attributedRef,referralCode:attributedRef||'',
   firstPaid:!!rec.firstPaidAt,friendBonusDays:rec.friendBonusDays||0,
   referrerCreditedDays:0,referrerPendingDays:0,alreadyApplied:true};
 }
 const credited=processReferralPending(rec,now);
 await saveCodeRec(env,code,rec);
 const ownRef=await ensureReferralCode(env,code,rec);
 return{ok:true,plan:rec.plan,expiresAt:rec.expiresAt,activatedAt:rec.activatedAt,
  days:Math.ceil((rec.expiresAt-now)/864e5),source:'account-code',
  referral,ownReferralCode:ownRef,referralLink:ownRef?referralLink(ownRef):'',
  referralDaysCreditedNow:credited,accountId:reg.accountId,
  codeWrapId:await codeWrapIdFor(code),
  devicesUsed:reg.devicesUsed,deviceLimit:DEVICE_LIMIT,sync:true};
}

/* Messenger webhook: unique code per PSID (Meta instant-reply can only
   send ONE shared text, so dynamic codes need this webhook).
   Secrets: META_VERIFY_TOKEN, META_APP_SECRET (signature check),
   PAGE_ACCESS_TOKEN (Send API). Subscribe Page to messages webhook. */
async function messengerSend(env,psid,message){
 if(typeof env.MESSENGER_SEND==='function')return env.MESSENGER_SEND(psid,message); // test seam
 if(!env.PAGE_ACCESS_TOKEN)return false;
 const r=await fetch('https://graph.facebook.com/v21.0/me/messages?access_token='+encodeURIComponent(env.PAGE_ACCESS_TOKEN),
  {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({recipient:{id:psid},message})});
 return r.ok;
}
async function handleMessengerEvent(env,ev,now=Date.now()){
 const psid=ev.sender&&ev.sender.id,text=String((ev.message&&ev.message.text)||'').trim().toUpperCase();
 if(!psid||!text||ev.message.is_echo)return;
 const refMatch=text.match(/KREF-[A-Z2-9]{8}/);
 const referralCode=refMatch?refMatch[0]:'';
 if(/KASYA REFER|KASYA REWARDS|^REFER\b|^REWARDS\b/.test(text)){
  const psidHash=await sha256Hex('psid:'+psid);
  let code=env.KASYA_KV&&await env.KASYA_KV.get('psid-pro:'+psidHash);
  let rec=code?await loadCodeRec(env,code):null;
  if(!rec||rec.revoked){code=env.KASYA_KV&&await env.KASYA_KV.get('psid:'+psidHash);
   rec=code?await loadCodeRec(env,code):null;}
  if(!rec||rec.revoked||!rec.activatedAt){
   await messengerSend(env,psid,{text:'Kumusta, Pare! 🌿 Mag-trial usa: type KASYA TRIAL, i-activate ang code sa app, dayon type KASYA REFER para sa imong referral code ug rewards progress.'});
   return;}
  ensureRewardFields(rec);
  const credited=processReferralPending(rec,now);
  if(credited)await saveCodeRec(env,code,rec);
  const ref=await ensureReferralCode(env,code,rec);
  const suki=sukiProgress(rec,now);
  await messengerSend(env,psid,{text:'🎁 Imong KASYA referral code, Pare:\n\n'+ref+'\n\nI-share ni nga link sa imong higala:\n'+referralLink(ref)+'\n\nO ingna siya mo-message dinhi: “KASYA TRIAL '+ref+'”.\nKung mo-start siya sa iyang first paid Pro, makakuha siyag +7 days ug ikaw +15 days automatic.\n\nProgress nimo: '+rec.paidReferralKeys.length+' paid referral(s), '+referralDaysEarned(rec)+' referral day(s) earned'+(referralDaysPending(rec)?', '+referralDaysPending(rec)+' pending (cap)':'')+'.\nSuki: '+suki.activeDays+'/'+suki.target+' active days para sa +'+suki.rewardDays+' days'+(suki.earned?' (earned na ✓)':'')+'.'});
  return;}
 if(/KASYA PRO|^PRO\b|BAYAD|GCASH|QR/.test(text)){
  let captured=null;
  if(referralCode)captured=await captureAttribution(env,{psid,referralCode,source:'messenger-pro'},now);
  await messengerSend(env,psid,{attachment:{type:'image',payload:{url:'https://kasya.mdmsportal.uk/assets/gcash-qr.png',is_reusable:true}}});
  await messengerSend(env,psid,{text:'⭐ KASYA Pro ₱49/month, Pare!\n1) Scan ang GCash QR sa taas (QR only, walay number).\n2) Bayad ₱49.\n3) I-send dinhi ang resibo.\nHatagan ka og UNIQUE Pro code (30 ka adlaw). Ang samang code pwede sa hangtod 3 ka devices ug mo-sync ang imong records.'+(captured&&captured.ok?'\n\n🎁 Referral code na-save: '+captured.referralCode+'. Kung first paid Pro nimo ni, +7 days ka automatic (37 ka adlaw total).':'')});
  return;}
 if(/KASYA|TRIAL|CODE|KAHOY/.test(text)){
  const out=await issueCode(env,{plan:'trial',psid,now,referralCode});
  if(out.ok)await messengerSend(env,psid,{text:'Kumusta, Pare! 🌿 Mao ni IMONG unique KASYA 7-day FREE trial code (ayaw i-share):\n\n'+out.code+'\n\nI-open dinhi: https://kasya.mdmsportal.uk/?code='+out.code+'\nAng samang code pwede gamiton sa hangtod 3 ka devices — mo-sync ang imong records didto.\nIsulat lang imong kwarta sama sa chat — si KASYA AI na mo-sort sa Cash In / Cash Out.\n\n🎁 Suki: mag-log og kita/gasto sa 5 ka lain-laing adlaw sulod sa trial, +3 days automatic. Type KASYA REFER para sa imong referral code.'+(out.referralCode?'\nReferral sa imong higala na-save ('+out.referralCode+') — +7 days ka sa imong first paid Pro.':'')});
  else if(out.reason==='trial-used')await messengerSend(env,psid,{text:'Nahuman na imong free trial, Pare 🌿 Type KASYA PRO para sa ₱49/month Pro (unique code, 30 ka adlaw), o KASYA REFER para sa rewards progress nimo.'});
  else await messengerSend(env,psid,{text:'Kadiyot lang, Pare — message balik “KASYA TRIAL” unya.'});
  return;}
 await messengerSend(env,psid,{text:'Kumusta, Pare! 🌿 Type KASYA TRIAL para sa free 7-day KASYA trial code, KASYA PRO para sa ₱49/month, o KASYA REFER para sa referral/rewards. App: kasya.mdmsportal.uk'});
}

export default{async fetch(req,env){
 const c=cors(req),url=new URL(req.url);
 if(req.method==='OPTIONS')return new Response(null,{headers:c});
 if(url.pathname==='/health')return Response.json({ok:true,service:'kasya',ai:!!env.AI,model:env.AI_MODEL||DEFAULT_MODEL,trial:!!(env.TRIAL_SECRET||env.KASYA_KV),uniqueCodes:!!env.KASYA_KV,rewards:!!env.KASYA_KV,sync:!!env.KASYA_KV,deviceLimit:DEVICE_LIMIT,webhook:!!(env.META_VERIFY_TOKEN&&env.PAGE_ACCESS_TOKEN)},{headers:c});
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
 if((url.pathname==='/api/rewards/profile'||url.pathname==='/api/rewards/activity')&&req.method==='POST'){
  let body;try{body=await req.json()}catch(e){return Response.json({error:'bad json'},{status:400,headers:c})}
  const out=url.pathname.endsWith('/activity')
   ?await rewardsActivity(env,body):await rewardsProfile(env,body);
  return Response.json(out,{headers:c});
 }
 if((url.pathname==='/api/sync/pull'||url.pathname==='/api/sync/push'||url.pathname==='/api/sync/wrap')&&req.method==='POST'){
  let body;try{body=await req.json()}catch(e){return Response.json({error:'bad json'},{status:400,headers:c})}
  const out=url.pathname.endsWith('/pull')?await syncPull(env,body)
   :url.pathname.endsWith('/push')?await syncPush(env,body):await syncWrap(env,body);
  return Response.json(out,{headers:c});
 }
 if(url.pathname==='/api/pro/approve'&&req.method==='POST'){
  // Owner-only: call AFTER manually checking the GCash receipt.
  // Issues a PAID Pro code tied to the buyer's PSID; stored referral
  // attribution then credits friend +7 / referrer +15 automatically
  // when the buyer activates. Returns the code for the owner to send.
  if(!env.OWNER_API_KEY||req.headers.get('Authorization')!=='Bearer '+env.OWNER_API_KEY)
   return Response.json({error:'unauthorized'},{status:401,headers:c});
  let body={};try{body=await req.json()}catch(e){}
  if(!body.psid)return Response.json({error:'psid required'},{status:400,headers:c});
  const now=Date.now();
  const out=await issueCode(env,{plan:'pro',psid:String(body.psid),days:body.days||30,
   paid:true,referralCode:body.referralCode||'',now});
  if(!out.ok)return Response.json(out,{headers:c});
  const psidHash=await sha256Hex('psid:'+String(body.psid));
  const alreadyFirstPaid=!!(await kvGetJson(env,'psid-firstpaid:'+psidHash));
  const friendBonusDays=out.referralCode&&!alreadyFirstPaid?REF_FRIEND_DAYS:0;
  return Response.json({...out,referral:{referralCode:out.referralCode||'',
    attributed:!!out.referralCode,alreadyFirstPaid,friendBonusDays,
    referrerDays:friendBonusDays?REF_REFERRER_DAYS:0},
   message:'⭐ Salamat, Pare! Mao ni imong UNIQUE KASYA Pro code (ayaw i-share):\n\n'+out.code+'\n\nI-open dinhi: https://kasya.mdmsportal.uk/?code='+out.code+'\nAng samang code pwede sa hangtod 3 ka devices ug mo-sync ang imong records.\n'+(friendBonusDays?'🎁 Referral bonus: 37 ka adlaw ni (30 + 7) kay first paid Pro nimo.':'30 ka adlaw ni nga Pro.')},{headers:c});
 }
 if(url.pathname==='/api/trial/validate'&&req.method==='POST'){
  let body;try{body=await req.json()}catch(e){return Response.json({error:'bad json'},{status:400,headers:c})}
  if(body.deviceId)return Response.json(await activateCode(env,body),{headers:c}); // validate=activate+register device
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
  const rec=JSON.parse(raw);await ensureAccountFields(env,code,rec);
  rec.deviceHash='';rec.devices=[];await saveCodeRec(env,code,rec);
  await saveAccount(env,rec.accountKey,{devices:[],createdAt:Date.now(),updatedAt:Date.now()});
  return Response.json({ok:true,reset:code,note:'device registry cleared; next activations register up to 3 devices; expiry unchanged'},{headers:c});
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
export{sanitize,extractText,organize,signTrialCode,verifySignedTrialCode,validateTrial,issueCode,activateCode,handleMessengerEvent,
 normalizeReferralCode,referralLink,manilaDate,captureAttribution,rewardsProfile,rewardsActivity,
 processReferralPending,bankedReferralDays,sukiProgress,syncPull,syncPush,syncWrap,DEVICE_LIMIT};
