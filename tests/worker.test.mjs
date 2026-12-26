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
