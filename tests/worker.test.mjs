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
