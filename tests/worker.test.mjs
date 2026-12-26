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

// Same-code account codes: up to 3 devices, same expiry, one trial/PSID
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
let second=await activateCode(env2,{code:issued.code,deviceId:'phone-B',now:now+864e5});
assert.deepStrictEqual([second.ok,second.expiresAt,second.devicesUsed],[true,act.expiresAt,2]); // same code, 2nd device
let third=await activateCode(env2,{code:issued.code,deviceId:'phone-C',now:now+864e5});
assert.deepStrictEqual([third.ok,third.devicesUsed],[true,3]);
let fourth=await activateCode(env2,{code:issued.code,deviceId:'phone-D',now:now+864e5});
assert.deepStrictEqual([fourth.ok,fourth.reason,fourth.devicesUsed],[false,'device-limit',3]);
// Re-messaging returns the SAME active code, same expiry — no revoke/extension
let reissued=await issueCode(env2,{plan:'trial',psid:'psid-1',now:now+864e5});
assert.strictEqual(reissued.ok,true);assert.strictEqual(reissued.reused,true);
assert.strictEqual(reissued.code,issued.code);
assert.strictEqual(reissued.expiresAt,act.expiresAt);
let expiredAct=await activateCode(env2,{code:issued.code,deviceId:'phone-B',now:now+8*864e5});
assert.strictEqual(expiredAct.reason,'expired');
let usedTrial=await issueCode(env2,{plan:'trial',psid:'psid-1',now:now+8*864e5});
assert.strictEqual(usedTrial.reason,'trial-used'); // no second free trial
let proIssued=await issueCode(env2,{plan:'pro',psid:'psid-1',now});
assert.ok(proIssued.code.startsWith('KPRO30-'));
let proAct=await activateCode(env2,{code:proIssued.code,deviceId:'phone-A',now});
assert.deepStrictEqual([proAct.ok,proAct.plan,proAct.days],[true,'pro',30]);
assert.strictEqual(proAct.accountId,act.accountId); // trial -> Pro same account
assert.strictEqual((await activateCode(env2,{code:proIssued.code,deviceId:'phone-B',now})).ok,true);
assert.strictEqual((await activateCode(env2,{code:'KAHOY7-XXXXXX',deviceId:'phone-A',now})).reason,'unknown');
assert.strictEqual((await activateCode({},{code:issued.code,deviceId:'phone-A',now})).reason,'kv-not-configured');
// pool + reset-device + webhook verify via fetch
let r2=await worker.fetch(new Request('https://x/api/code/pool',{method:'POST',headers:{Authorization:'Bearer own'},body:JSON.stringify({count:3,plan:'trial'})}),{KASYA_KV:kv2,OWNER_API_KEY:'own'});
let pool=await r2.json();assert.strictEqual(new Set(pool.codes).size,3);
r2=await worker.fetch(new Request('https://x/api/code/reset-device',{method:'POST',headers:{Authorization:'Bearer own'},body:JSON.stringify({code:proIssued.code})}),{KASYA_KV:kv2,OWNER_API_KEY:'own'});
assert.strictEqual((await r2.json()).ok,true);
let afterReset=await activateCode(env2,{code:proIssued.code,deviceId:'phone-B',now});
assert.deepStrictEqual([afterReset.ok,afterReset.devicesUsed],[true,1]); // owner reset clears registry, no resurrection
r2=await worker.fetch(new Request('https://x/webhook/messenger?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=123'),{META_VERIFY_TOKEN:'vt'});
assert.strictEqual(await r2.text(),'123');
console.log('worker multi-device account code tests pass');

// ===== Plano A: referral + suki automation =====
import {rewardsProfile,rewardsActivity,captureAttribution,normalizeReferralCode,manilaDate} from '../worker/src/index.js';
const D=864e5;
function freshEnv(){const m=new Map();
 return{env:{KASYA_KV:{get:async k=>m.get(k)||null,put:async(k,v)=>m.set(k,v)}},store:m};}
async function makeReferrer(env,psid,device,t){
 const issued=await issueCode(env,{plan:'trial',psid,now:t});
 const act=await activateCode(env,{code:issued.code,deviceId:device,now:t});
 assert.strictEqual(act.ok,true);
 assert.ok(/^KREF-[A-Z2-9]{8}$/.test(act.ownReferralCode),'referral code issued');
 return{code:issued.code,ref:act.ownReferralCode,expiresAt:act.expiresAt};
}
assert.strictEqual(normalizeReferralCode(' kref-abcd2345 '),'KREF-ABCD2345');
assert.strictEqual(normalizeReferralCode('KREF-SHORT'),'');
assert.strictEqual(manilaDate(Date.UTC(2026,11,26,16,30)),'2026-12-27'); // UTC+8

{ // referral capture -> first paid: friend +7 (37d), referrer +15, idempotent, renewal no retrigger
 const {env}=freshEnv();const t=now;
 const referrer=await makeReferrer(env,'ref-psid','ref-phone',t);
 // friend captures attribution via trial issue (Messenger path uses same)
 const friendTrial=await issueCode(env,{plan:'trial',psid:'friend-psid',now:t,referralCode:referrer.ref});
 assert.strictEqual(friendTrial.referralCode,referrer.ref);
 await activateCode(env,{code:friendTrial.code,deviceId:'friend-phone',now:t});
 // earliest lock: a second referral code cannot replace attribution
 const other=await makeReferrer(env,'other-psid','other-phone',t);
 const cap2=await captureAttribution(env,{psid:'friend-psid',referralCode:other.ref},t);
 assert.strictEqual(cap2.referralCode,referrer.ref);assert.strictEqual(cap2.reused,true);
 // free/pool Pro must NOT trigger rewards
 const freePro=await issueCode(env,{plan:'pro',psid:'friend-psid',now:t});
 const freeAct=await activateCode(env,{code:freePro.code,deviceId:'friend-phone',now:t});
 assert.strictEqual(freeAct.days,30);assert.strictEqual(freeAct.referral,null);
 let prof=await rewardsProfile(env,{code:referrer.code,deviceId:'ref-phone',now:t});
 assert.strictEqual(prof.paidReferrals,0);assert.strictEqual(prof.referralDaysEarned,0);
 // first PAID Pro: friend 37 days, referrer +15
 const paidPro=await issueCode(env,{plan:'pro',psid:'friend-psid',now:t,paid:true});
 const paidAct=await activateCode(env,{code:paidPro.code,deviceId:'friend-phone',now:t});
 assert.strictEqual(paidAct.days,37);
 assert.deepStrictEqual([paidAct.referral.firstPaid,paidAct.referral.friendBonusDays,paidAct.referral.referrerCreditedDays],[true,7,15]);
 prof=await rewardsProfile(env,{code:referrer.code,deviceId:'ref-phone',now:t});
 assert.strictEqual(prof.expiresAt,referrer.expiresAt+15*D);
 assert.deepStrictEqual([prof.paidReferrals,prof.referralDaysEarned,prof.referralDaysPending],[1,15,0]);
 assert.ok(prof.referredCount>=1);
 // idempotent repeat activation + profile: no double credit
 const again=await activateCode(env,{code:paidPro.code,deviceId:'friend-phone',now:t+D});
 assert.strictEqual(again.expiresAt,paidAct.expiresAt);
 prof=await rewardsProfile(env,{code:referrer.code,deviceId:'ref-phone',now:t+D});
 assert.strictEqual(prof.referralDaysEarned,15);
 // renewal (second paid Pro) never re-triggers
 const renewal=await issueCode(env,{plan:'pro',psid:'friend-psid',now:t+40*D,paid:true});
 const renewalAct=await activateCode(env,{code:renewal.code,deviceId:'friend-phone',now:t+40*D});
 assert.strictEqual(renewalAct.days,30);
 assert.strictEqual(renewalAct.referral.firstPaid,false);
 prof=await rewardsProfile(env,{code:referrer.code,deviceId:'ref-phone',now:t+40*D});
 assert.strictEqual(prof.referralDaysEarned,15);
 // wrong device cannot read profile / ping activity
 assert.strictEqual((await rewardsProfile(env,{code:referrer.code,deviceId:'stranger',now:t})).reason,'device-not-registered');
 assert.strictEqual((await rewardsActivity(env,{code:referrer.code,deviceId:'stranger',now:t})).reason,'device-not-registered');
 console.log('plano A referral first-paid tests pass');
}
{ // self-referral blocked: same PSID and same device; unknown code does not lock
 const {env}=freshEnv();const t=now;
 const me=await makeReferrer(env,'me-psid','me-phone',t);
 const capSelf=await captureAttribution(env,{psid:'me-psid',referralCode:me.ref},t);
 assert.strictEqual(capSelf.ok,false);assert.strictEqual(capSelf.reason,'self-referral');
 const capUnknown=await captureAttribution(env,{psid:'new-psid',referralCode:'KREF-ZZZZZZZZ'},t);
 assert.strictEqual(capUnknown.ok,false);
 // unknown did not lock: genuine code still captures after
 const capOk=await captureAttribution(env,{psid:'new-psid',referralCode:me.ref},t);
 assert.strictEqual(capOk.ok,true);
 // same-device self-referral at activation: no bonus
 const {env:env2}=freshEnv();
 const me2=await makeReferrer(env2,'a-psid','shared-phone',t);
 const pro=await issueCode(env2,{plan:'pro',psid:'b-psid',now:t,paid:true,referralCode:me2.ref});
 const act=await activateCode(env2,{code:pro.code,deviceId:'shared-phone',now:t});
 assert.strictEqual(act.days,30);assert.strictEqual(act.referral.friendBonusDays,0);
 const prof=await rewardsProfile(env2,{code:me2.code,deviceId:'shared-phone',now:t});
 assert.strictEqual(prof.paidReferrals,0);
 console.log('plano A self-referral tests pass');
}
{ // app ?ref= attribution at trial activation, carried to paid Pro
 const {env}=freshEnv();const t=now;
 const referrer=await makeReferrer(env,'r2-psid','r2-phone',t);
 const trial=await issueCode(env,{plan:'trial',psid:'f2-psid',now:t});
 await activateCode(env,{code:trial.code,deviceId:'f2-phone',now:t,referralCode:referrer.ref});
 const pro=await issueCode(env,{plan:'pro',psid:'f2-psid',now:t,paid:true});
 const act=await activateCode(env,{code:pro.code,deviceId:'f2-phone',now:t});
 assert.strictEqual(act.days,37);
 console.log('plano A app-ref attribution tests pass');
}
{ // caps: rolling 30d cap -> pending, credited later when window opens
 const {env}=freshEnv();const t=now;
 const referrer=await makeReferrer(env,'cap-psid','cap-phone',t);
 for(let i=0;i<3;i++){
  const pro=await issueCode(env,{plan:'pro',psid:'cap-friend-'+i,now:t,paid:true,referralCode:referrer.ref});
  const act=await activateCode(env,{code:pro.code,deviceId:'cap-friend-phone-'+i,now:t});
  assert.strictEqual(act.days,37);
 }
 let prof=await rewardsProfile(env,{code:referrer.code,deviceId:'cap-phone',now:t});
 assert.deepStrictEqual([prof.paidReferrals,prof.referralDaysEarned,prof.referralDaysPending],[3,30,15]);
 // 31 days later rolling window opened: pending credits on profile check
 prof=await rewardsProfile(env,{code:referrer.code,deviceId:'cap-phone',now:t+31*D});
 assert.deepStrictEqual([prof.referralDaysEarned,prof.referralDaysPending],[45,0]);
 assert.strictEqual(prof.expiresAt,referrer.expiresAt+45*D);
 console.log('plano A rolling-cap pending tests pass');
}
{ // caps: 60 banked-day cap -> deterministic partial credit + pending
 const {env}=freshEnv();const t=now;
 const issued=await issueCode(env,{plan:'pro',psid:'bank-psid',days:90,now:t,paid:true});
 const act0=await activateCode(env,{code:issued.code,deviceId:'bank-phone',now:t});
 const ref=act0.ownReferralCode;
 // 30 credited at t and 30 at t+31 (rolling cap each time); segments
 // [t+90,t+150) are fully banked, so the 5th friend at t+62 pends.
 for(const [i,at] of [[0,t],[1,t],[2,t+31*D],[3,t+31*D],[4,t+62*D]]){
  const pro=await issueCode(env,{plan:'pro',psid:'bank-friend-'+i,now:at,paid:true,referralCode:ref});
  await activateCode(env,{code:pro.code,deviceId:'bank-friend-phone-'+i,now:at});
 }
 let prof=await rewardsProfile(env,{code:issued.code,deviceId:'bank-phone',now:t+62*D});
 assert.deepStrictEqual([prof.referralDaysEarned,prof.referralDaysPending,prof.paidReferrals],[60,15,5]);
 // At t+100 only 50 banked days remain unexpired: partial credit 10, 5 pending.
 prof=await rewardsProfile(env,{code:issued.code,deviceId:'bank-phone',now:t+100*D});
 assert.deepStrictEqual([prof.referralDaysEarned,prof.referralDaysPending],[70,5]);
 console.log('plano A banked-cap partial tests pass');
}
{ // suki trial: 5 distinct Manila days => +3 once; same-day dedupe
 const {env}=freshEnv();const t=Date.UTC(2026,11,26,0,0); // Manila 08:00
 const trial=await issueCode(env,{plan:'trial',psid:'suki-psid',now:t});
 const act=await activateCode(env,{code:trial.code,deviceId:'suki-phone',now:t});
 let out;
 for(let i=0;i<5;i++)out=await rewardsActivity(env,{code:trial.code,deviceId:'suki-phone',now:t+i*D});
 assert.strictEqual(out.rewardGranted,3);
 assert.strictEqual(out.expiresAt,act.expiresAt+3*D);
 assert.deepStrictEqual([out.suki.activeDays,out.suki.target,out.suki.earned],[5,5,true]);
 out=await rewardsActivity(env,{code:trial.code,deviceId:'suki-phone',now:t+4*D}); // same day repeat
 assert.strictEqual(out.alreadyRecorded,true);assert.strictEqual(out.rewardGranted,0);
 out=await rewardsActivity(env,{code:trial.code,deviceId:'suki-phone',now:t+5*D}); // 6th day, no second reward
 assert.strictEqual(out.rewardGranted,0);assert.strictEqual(out.expiresAt,act.expiresAt+3*D);
 console.log('plano A suki trial tests pass');
}
{ // suki Pro: 20 days in cycle => +7 once per cycle, next cycle earns again
 const {env}=freshEnv();const t=Date.UTC(2026,11,26,0,0);
 const pro=await issueCode(env,{plan:'pro',psid:'pro-suki',days:90,now:t,paid:true});
 const act=await activateCode(env,{code:pro.code,deviceId:'pro-phone',now:t});
 let out;
 for(let i=0;i<20;i++)out=await rewardsActivity(env,{code:pro.code,deviceId:'pro-phone',now:t+i*D});
 assert.strictEqual(out.rewardGranted,7);
 assert.strictEqual(out.expiresAt,act.expiresAt+7*D);
 out=await rewardsActivity(env,{code:pro.code,deviceId:'pro-phone',now:t+20*D});
 assert.strictEqual(out.rewardGranted,0); // same cycle, no repeat
 for(let i=0;i<20;i++)out=await rewardsActivity(env,{code:pro.code,deviceId:'pro-phone',now:t+(30+i)*D});
 assert.strictEqual(out.rewardGranted,7); // cycle 2 earns again
 assert.strictEqual(out.expiresAt,act.expiresAt+14*D);
 assert.strictEqual(out.suki.cycle,1);
 console.log('plano A suki pro tests pass');
}
{ // Messenger: TRIAL with ref, REFER progress, PRO with ref; trial reissue carries attribution
 const {env}=freshEnv();const t=now;
 const referrer=await makeReferrer(env,'msg-ref-psid','msg-ref-phone',t);
 const sent=[];
 const menv={...env,MESSENGER_SEND:async(psid,message)=>{sent.push({psid,message});return true}};
 await handleMessengerEvent(menv,{sender:{id:'msg-friend'},message:{text:'KASYA TRIAL '+referrer.ref}},t);
 assert.ok(sent.at(-1).message.text.includes('KAHOY7-'));
 assert.ok(sent.at(-1).message.text.includes(referrer.ref));
 // activate friend trial, then REFER returns own code + progress
 const friendCode=sent.at(-1).message.text.match(/KAHOY7-[A-Z2-9]{8}/)[0];
 await activateCode(env,{code:friendCode,deviceId:'msg-friend-phone',now:t});
 await handleMessengerEvent(menv,{sender:{id:'msg-friend'},message:{text:'KASYA REFER'}},t);
 assert.ok(/KREF-[A-Z2-9]{8}/.test(sent.at(-1).message.text));
 assert.ok(sent.at(-1).message.text.includes('https://kasya.mdmsportal.uk/?ref=KREF-'));
 assert.ok(sent.at(-1).message.text.includes('Suki:'));
 // stranger with no entitlement is prompted to trial
 await handleMessengerEvent(menv,{sender:{id:'msg-stranger'},message:{text:'KASYA REWARDS'}},t);
 assert.ok(sent.at(-1).message.text.includes('KASYA TRIAL'));
 // PRO with ref captures attribution + QR flow preserved
 await handleMessengerEvent(menv,{sender:{id:'msg-pro-friend'},message:{text:'KASYA PRO '+referrer.ref}},t);
 assert.ok(sent.at(-2).message.attachment,'QR image sent');
 assert.ok(sent.at(-1).message.text.includes('+7 days'));
 // re-messaging returns same code/expiry and keeps attribution; copy says sync
 const re=await issueCode(env,{plan:'trial',psid:'msg-friend',now:t+D});
 assert.strictEqual(re.code,friendCode);assert.strictEqual(re.reused,true);
 assert.strictEqual(re.referralCode,referrer.ref);
 await handleMessengerEvent(menv,{sender:{id:'msg-friend'},message:{text:'KASYA TRIAL'}},t+D);
 assert.ok(sent.at(-1).message.text.includes(friendCode));
 assert.ok(sent.at(-1).message.text.includes('3 ka devices'));
 assert.ok(sent.at(-1).message.text.includes('mo-sync'));
 console.log('plano A messenger tests pass');
}
{ // owner approve: auth, paid issuance tied to PSID, bonus preview, activation credits
 const {env}=freshEnv();const t=now;
 const referrer=await makeReferrer(env,'own-ref-psid','own-ref-phone',t);
 await captureAttribution(env,{psid:'buyer-psid',referralCode:referrer.ref},t);
 let r=await worker.fetch(new Request('https://x/api/pro/approve',{method:'POST',body:JSON.stringify({psid:'buyer-psid'})}),{...env,OWNER_API_KEY:'own'});
 assert.strictEqual(r.status,401);
 r=await worker.fetch(new Request('https://x/api/pro/approve',{method:'POST',headers:{Authorization:'Bearer own'},body:JSON.stringify({})}),{...env,OWNER_API_KEY:'own'});
 assert.strictEqual(r.status,400);
 r=await worker.fetch(new Request('https://x/api/pro/approve',{method:'POST',headers:{Authorization:'Bearer own'},body:JSON.stringify({psid:'buyer-psid'})}),{...env,OWNER_API_KEY:'own'});
 const approved=await r.json();
 assert.strictEqual(approved.ok,true);assert.strictEqual(approved.paid,true);
 assert.deepStrictEqual([approved.referral.attributed,approved.referral.friendBonusDays],[true,7]);
 assert.ok(approved.message.includes(approved.code));
 const act=await activateCode(env,{code:approved.code,deviceId:'buyer-phone',now:Date.now()});
 assert.strictEqual(act.days,37);
 const prof=await rewardsProfile(env,{code:referrer.code,deviceId:'own-ref-phone',now:Date.now()});
 assert.strictEqual(prof.referralDaysEarned,15);
 // rewards endpoints via fetch
 r=await worker.fetch(new Request('https://x/api/rewards/profile',{method:'POST',body:JSON.stringify({code:referrer.code,deviceId:'own-ref-phone'})}),env);
 assert.strictEqual((await r.json()).ok,true);
 r=await worker.fetch(new Request('https://x/api/rewards/activity',{method:'POST',body:JSON.stringify({code:referrer.code,deviceId:'wrong'})}),env);
 assert.strictEqual((await r.json()).reason,'device-not-registered');
 console.log('plano A owner approve tests pass');
}

{ // Account sync: ciphertext roundtrip, device registry, trial->Pro same account
 const {syncPull,syncPush,syncWrap,DEVICE_LIMIT}=await import('../worker/src/index.js');
 assert.strictEqual(DEVICE_LIMIT,3);
 const {env,store}=freshEnv();const t=Date.UTC(2026,11,26,0,0);
 const trial=await issueCode(env,{plan:'trial',psid:'sync-psid',now:t});
 const actA=await activateCode(env,{code:trial.code,deviceId:'sync-phone-A',now:t});
 const actB=await activateCode(env,{code:trial.code,deviceId:'sync-phone-B',now:t});
 assert.strictEqual(actB.expiresAt,actA.expiresAt);
 assert.strictEqual(actB.accountId,actA.accountId);
 // rewards from second registered device; suki same Manila day dedupes across devices
 let prof=await rewardsProfile(env,{code:trial.code,deviceId:'sync-phone-B',now:t});
 assert.deepStrictEqual([prof.ok,prof.devicesUsed],[true,2]);
 let activity=await rewardsActivity(env,{code:trial.code,deviceId:'sync-phone-A',now:t});
 assert.strictEqual(activity.suki.activeDays,1);
 activity=await rewardsActivity(env,{code:trial.code,deviceId:'sync-phone-B',now:t+3600e3});
 assert.strictEqual(activity.alreadyRecorded,true);
 assert.strictEqual(activity.suki.activeDays,1);
 // opaque ciphertext payload (client-encrypted; server cannot read it)
 const payload={salt:'c2FsdA==',iv:'aXY=',ciphertext:'Y2lwaGVydGV4dA==',
  wraps:{[actA.codeWrapId]:{salt:'c2FsdA==',iv:'aXY=',wrappedKey:'d3JhcHBlZA=='}},
  updatedAt:t};
 let pull=await syncPull(env,{code:trial.code,deviceId:'sync-phone-B',now:t});
 assert.deepStrictEqual([pull.ok,pull.version,pull.payload],[true,0,null]);
 let push=await syncPush(env,{code:trial.code,deviceId:'sync-phone-A',baseVersion:0,payload,now:t});
 assert.deepStrictEqual([push.ok,push.version],[true,1]);
 pull=await syncPull(env,{code:trial.code,deviceId:'sync-phone-B',now:t});
 assert.strictEqual(pull.payload.ciphertext,payload.ciphertext);
 assert.ok(!JSON.stringify([...store.values()]).includes('Sweldo')); // no plaintext records server-side
 // stale base version conflicts and returns current blob for client merge
 const conflict=await syncPush(env,{code:trial.code,deviceId:'sync-phone-B',baseVersion:0,payload,now:t});
 assert.deepStrictEqual([conflict.ok,conflict.reason,conflict.version],[false,'version-conflict',1]);
 push=await syncPush(env,{code:trial.code,deviceId:'sync-phone-B',baseVersion:1,
  payload:{...payload,ciphertext:'bmV3Y2lwaGVy'},now:t+D});
 assert.strictEqual(push.version,2);
 // wrong/unregistered/expired/plaintext payloads rejected
 assert.strictEqual((await syncPull(env,{code:'KAHOY7-XXXXXX',deviceId:'sync-phone-A',now:t})).reason,'unknown');
 assert.strictEqual((await syncPull(env,{code:trial.code,deviceId:'stranger',now:t})).reason,'device-not-registered');
 assert.strictEqual((await syncPush(env,{code:trial.code,deviceId:'sync-phone-A',baseVersion:2,
  payload:{...payload,state:{entries:[{title:'Sweldo'}]}},now:t})).reason,'invalid-payload');
 assert.strictEqual((await syncPush(env,{code:trial.code,deviceId:'sync-phone-A',baseVersion:2,
  payload:{...payload,ciphertext:'A'.repeat(512*1024+1)},now:t})).reason,'invalid-payload');
 assert.strictEqual((await syncPull(env,{code:trial.code,deviceId:'sync-phone-A',now:t+8*D})).reason,'expired');
 // Pro for same PSID: same account, same synced blob, wrap can be added for new code
 const pro=await issueCode(env,{plan:'pro',psid:'sync-psid',now:t+8*D,paid:true});
 const proAct=await activateCode(env,{code:pro.code,deviceId:'sync-phone-C',now:t+8*D});
 assert.strictEqual(proAct.ok,true);assert.strictEqual(proAct.accountId,actA.accountId);
 assert.strictEqual(proAct.devicesUsed,3);
 assert.strictEqual((await activateCode(env,{code:pro.code,deviceId:'sync-phone-D',now:t+8*D})).reason,'device-limit');
 pull=await syncPull(env,{code:pro.code,deviceId:'sync-phone-C',now:t+8*D});
 assert.strictEqual(pull.version,2);
 assert.strictEqual(pull.payload.ciphertext,'bmV3Y2lwaGVy');
 const wrapped=await syncWrap(env,{code:pro.code,deviceId:'sync-phone-C',
  wrap:{salt:'c2FsdA==',iv:'aXY=',wrappedKey:'bmV3d3JhcA=='},now:t+8*D});
 assert.strictEqual(wrapped.ok,true);
 pull=await syncPull(env,{code:pro.code,deviceId:'sync-phone-A',now:t+8*D});
 assert.ok(pull.payload.wraps[proAct.codeWrapId]);
 // sync routes via fetch + health flag
 let r=await worker.fetch(new Request('https://x/api/sync/pull',{method:'POST',
  body:JSON.stringify({code:pro.code,deviceId:'sync-phone-A'})}),env);
 assert.strictEqual((await r.json()).ok,true);
 r=await worker.fetch(new Request('https://x/health'),env);
 const health=await r.json();
 assert.deepStrictEqual([health.sync,health.deviceLimit],[true,3]);
 console.log('account sync tests pass');
}
console.log('plano A rewards tests pass');
