import assert from 'assert';
import worker,{sanitize,extractText,organize} from '../worker/src/index.js';

// Robust extraction: chat choices format (current Workers AI), fences, prose
const aiJson='[{"title":"Sweldo","kind":"income","amount":"20,000","wallet":"gcash","person":"","category":"Income","direction":"Cash In","due":""},{"title":"Bugas","kind":"expense","amount":500,"wallet":"Cash","person":"","category":"Food","direction":"out","due":""},{"title":"Pinautang","kind":"lend","amount":"1k","wallet":"Cash","person":"Pare","category":"Debt","direction":"out","due":""}]';
assert.strictEqual(extractText({choices:[{message:{content:aiJson}}]}),aiJson);
assert.strictEqual(extractText({response:aiJson}),aiJson);
let e=sanitize('```json\n'+aiJson+'\n```');
assert.strictEqual(e.length,3);
assert.deepStrictEqual(e.map(x=>[x.amount,x.direction,x.wallet]),[[20000,'in','GCash'],[500,'out','Cash'],[1000,'out','Cash']]);
// AI category kept as-is (not hardcoded list); missing direction rejected, never guessed
assert.strictEqual(sanitize('[{"title":"X","kind":"expense","amount":10,"category":"Pet Care","direction":"out"}]')[0].category,'Pet Care');
assert.strictEqual(sanitize('[{"title":"X","kind":"income","amount":10}]'),null);
assert.strictEqual(sanitize('no json here'),null);

// organize(): mock AI, multi-entry Bisaya no-comma, retry on bad first reply
let calls=0;
const env={AI:{run:async(model,opts)=>{calls++;
  assert.ok(model.includes('llama-3.3'));
  if(calls===1)return{choices:[{message:{content:'sorry, no'}}]};
  return{choices:[{message:{content:aiJson}}]};}}};
e=await organize('nakadawat kog sweldo 20000 GCash nipalit kog bugas 500 ug nagpautang ko kang Pare 1000',env);
assert.strictEqual(calls,2);assert.strictEqual(e.length,3);assert.strictEqual(e[2].person,'Pare');

// Full fetch handler with mock AI
const req=new Request('https://x/api/organize',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://kasya.mdmsportal.uk'},body:JSON.stringify({note:'nakadaog ko 5000'})});
const res=await worker.fetch(req,{AI:{run:async()=>({response:'[{"title":"Daog","kind":"income","amount":5000,"wallet":"Cash","person":"","category":"Income","direction":"in","due":""}]'})}});
const d=await res.json();
assert.strictEqual(d.source,'kasya-ai');assert.strictEqual(d.entries[0].direction,'in');
console.log('worker AI tests pass');

// Trial codes: signed generate/validate, tamper, expiry, KV revoke/seed
import {signTrialCode,verifySignedTrialCode,validateTrial} from '../worker/src/index.js';
const secret='test-secret-not-real';
const now=Date.UTC(2026,11,26);
const gen=await signTrialCode(secret,7,now);
assert.ok(gen.code.startsWith('K7.'));
let v=await validateTrial(gen.code,{TRIAL_SECRET:secret},now+864e5);
assert.strictEqual(v.ok,true);assert.strictEqual(v.days,6);
v=await validateTrial(gen.code,{TRIAL_SECRET:secret},now+8*864e5);
assert.deepStrictEqual([v.ok,v.reason],[false,'expired']);
assert.strictEqual(await verifySignedTrialCode(secret,gen.code.replace(/.$/,'0'),now),null);
assert.strictEqual((await validateTrial('KAHOY7-37QJ74',{},now)).reason,'unknown');
const kv={get:async k=>({'trial:KAHOY7-37QJ74':JSON.stringify({days:7}),
 'trial:OLD-CODE':JSON.stringify({revoked:true})}[k]||null)};
assert.strictEqual((await validateTrial('kahoy7-37qj74',{KASYA_KV:kv},now)).ok,true);
assert.strictEqual((await validateTrial('OLD-CODE',{KASYA_KV:kv},now)).reason,'revoked');
// fetch route: validate + generate auth
let r=await worker.fetch(new Request('https://x/api/trial/validate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:gen.code})}),{TRIAL_SECRET:secret});
assert.strictEqual((await r.json()).ok,true);
r=await worker.fetch(new Request('https://x/api/trial/generate',{method:'POST',body:'{}'}),{TRIAL_SECRET:secret,OWNER_API_KEY:'owner'});
assert.strictEqual(r.status,401);
r=await worker.fetch(new Request('https://x/api/trial/generate',{method:'POST',headers:{Authorization:'Bearer owner'},body:JSON.stringify({days:7})}),{TRIAL_SECRET:secret,OWNER_API_KEY:'owner'});
assert.ok((await r.json()).code.startsWith('K7.'));
console.log('worker trial tests pass');

// Pro signed codes: KP prefix, plan in validation, KV pro seed
const proGen=await signTrialCode(secret,30,now,'pro');
assert.ok(proGen.code.startsWith('KP.'));
v=await validateTrial(proGen.code,{TRIAL_SECRET:secret},now+864e5);
assert.deepStrictEqual([v.ok,v.plan,v.days],[true,'pro',29]);
const kvPro={get:async k=>k==='pro:KASYAPRO-GXWGR6'?JSON.stringify({days:30}):null};
v=await validateTrial('KASYAPRO-GXWGR6',{KASYA_KV:kvPro},now);
assert.deepStrictEqual([v.ok,v.plan],[true,'pro']);
console.log('worker pro tests pass');

// Unique per-device codes: issue, bind, anti-share, expiry, one trial/PSID
import {issueCode,activateCode,handleMessengerEvent} from '../worker/src/index.js';
const store=new Map();
const kv2={get:async k=>store.get(k)||null,put:async(k,v)=>store.set(k,v)};
const env2={KASYA_KV:kv2};
let issued=await issueCode(env2,{plan:'trial',psid:'psid-1',now});
assert.ok(issued.ok&&/^KAHOY7-[A-Z2-9]{8}$/.test(issued.code));
let again=await issueCode(env2,{plan:'trial',psid:'psid-1',now});
assert.strictEqual(again.code,issued.code);assert.strictEqual(again.reused,true); // same user, same code
let other=await issueCode(env2,{plan:'trial',psid:'psid-2',now});
assert.notStrictEqual(other.code,issued.code); // unique per user
let act=await activateCode(env2,{code:issued.code,deviceId:'phone-A',now});
assert.deepStrictEqual([act.ok,act.plan,act.days],[true,'trial',7]);
let react=await activateCode(env2,{code:issued.code,deviceId:'phone-A',now:now+2*864e5});
assert.strictEqual(react.ok,true);assert.strictEqual(react.expiresAt,act.expiresAt); // idempotent, expiry unchanged
let shared=await activateCode(env2,{code:issued.code,deviceId:'phone-B',now});
assert.deepStrictEqual([shared.ok,shared.reason],[false,'bound']); // anti-share
// Bot loop fix: messaging again after binding must NOT return same unusable
// code — fresh code, old revoked, SAME expiry (no trial extension)
let reissued=await issueCode(env2,{plan:'trial',psid:'psid-1',now:now+864e5});
assert.strictEqual(reissued.ok,true);assert.strictEqual(reissued.reissued,true);
assert.notStrictEqual(reissued.code,issued.code);
assert.strictEqual(reissued.expiresAt,act.expiresAt);
assert.strictEqual((await activateCode(env2,{code:issued.code,deviceId:'phone-A',now:now+864e5})).reason,'revoked');
let actB=await activateCode(env2,{code:reissued.code,deviceId:'phone-B',now:now+864e5});
assert.deepStrictEqual([actB.ok,actB.expiresAt],[true,act.expiresAt]); // unlocks new device
assert.strictEqual((await activateCode(env2,{code:reissued.code,deviceId:'phone-C',now:now+864e5})).reason,'bound');
let expiredAct=await activateCode(env2,{code:reissued.code,deviceId:'phone-B',now:now+8*864e5});
assert.strictEqual(expiredAct.reason,'expired');
let usedTrial=await issueCode(env2,{plan:'trial',psid:'psid-1',now:now+8*864e5});
assert.strictEqual(usedTrial.reason,'trial-used'); // no second free trial
let proIssued=await issueCode(env2,{plan:'pro',psid:'psid-1',now});
assert.ok(proIssued.code.startsWith('KPRO30-'));
let proAct=await activateCode(env2,{code:proIssued.code,deviceId:'phone-A',now});
assert.deepStrictEqual([proAct.ok,proAct.plan,proAct.days],[true,'pro',30]);
assert.strictEqual((await activateCode(env2,{code:proIssued.code,deviceId:'phone-B',now})).reason,'bound');
assert.strictEqual((await activateCode(env2,{code:'KAHOY7-XXXXXX',deviceId:'phone-A',now})).reason,'unknown');
assert.strictEqual((await activateCode({},{code:issued.code,deviceId:'phone-A',now})).reason,'kv-not-configured');
// pool + reset-device + webhook verify via fetch
let r2=await worker.fetch(new Request('https://x/api/code/pool',{method:'POST',headers:{Authorization:'Bearer own'},body:JSON.stringify({count:3,plan:'trial'})}),{KASYA_KV:kv2,OWNER_API_KEY:'own'});
let pool=await r2.json();assert.strictEqual(new Set(pool.codes).size,3);
r2=await worker.fetch(new Request('https://x/api/code/reset-device',{method:'POST',headers:{Authorization:'Bearer own'},body:JSON.stringify({code:proIssued.code})}),{KASYA_KV:kv2,OWNER_API_KEY:'own'});
assert.strictEqual((await r2.json()).ok,true);
assert.strictEqual((await activateCode(env2,{code:proIssued.code,deviceId:'phone-B',now})).ok,true); // owner reset rebinds
r2=await worker.fetch(new Request('https://x/webhook/messenger?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=123'),{META_VERIFY_TOKEN:'vt'});
assert.strictEqual(await r2.text(),'123');
console.log('worker unique-device code tests pass');
