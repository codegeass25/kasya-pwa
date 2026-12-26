const assert=require('assert'),fs=require('fs');
const {TOUR_STEPS}=require('../docs/logic.js');
const html=fs.readFileSync(__dirname+'/../docs/index.html','utf8');
const app=fs.readFileSync(__dirname+'/../docs/app.js','utf8');
assert.strictEqual(TOUR_STEPS.length,6);
assert.deepStrictEqual(TOUR_STEPS.map(s=>s.target),['note','parseBtn','reviewWrap','heroCard','walletsCard','trialCard']);
// Bisaya note-only story: write note, AI sorts Cash In/Out/category/wallet, review/save, available, trial/Pro
const all=TOUR_STEPS.map(s=>s.title+' '+s.body).join(' ');
for(const w of ['Isulat ra','walay comma','Cash In','Cash Out','category','wallet','I-save','Available today','Trial','Pro ₱49'])assert.ok(all.includes(w),'missing: '+w);
for(const id of ['note','parseBtn','reviewWrap','heroCard','walletsCard','trialCard','tour','tourSpot','tourCard','tourSkip','tourBack','tourNext','tourBtn'])
 assert.ok(html.includes('id="'+id+'"'),'missing element #'+id);
assert.ok(html.includes('Laktawi'),'skip label');
assert.ok(html.includes('Balika ang guided tour'),'replay in Settings');
assert.ok(app.includes('kasya-tour-done'),'shown-once persistence');
assert.ok(app.includes('if(!tourDone())setTimeout(startTour'),'auto-start after onboarding');
assert.ok(app.includes("$('tourBtn').onclick"),'replay wired');
assert.ok(app.includes('tourSampleReview'),'sample review step');
assert.ok(fs.readFileSync(__dirname+'/../docs/sw.js','utf8').includes('kasya-v14'),'SW bumped');
// Plano A rewards UI: Settings card, gate referral field, v14 assets
for(const id of ['rewardsCard','rewardsBody','trialRef'])
 assert.ok(html.includes('id="'+id+'"'),'missing element #'+id);
assert.ok(html.includes('Referral ug Suki Rewards'),'rewards card title');
assert.ok(html.includes('logic.js?v=14')&&html.includes('app.js?v=14'),'v14 assets');
assert.ok(app.includes("sw.js?v=14"),'SW registration v14');
assert.ok(app.includes('pingSukiActivity'),'suki ping wired');
assert.ok(app.includes('kasya-activity-queue'),'offline suki queue');
assert.ok(app.includes('captureReferralFromUrl'),'ref deep-link capture');
assert.ok(app.includes('navigator.share'),'share button');
assert.ok(!app.includes('v=13'),'no stale v13');
// Account sync UI/crypto/demo guard
for(const id of ['syncCard','syncBody'])assert.ok(html.includes('id="'+id+'"'),'missing element #'+id);
assert.ok(html.includes('Account sync'),'sync card title');
assert.ok(html.includes('3 ka devices'),'device limit copy');
assert.ok(html.includes('mo-sync ang records')||html.includes('mo-appear didto ang imong synced records'),'gate sync copy');
assert.ok(app.includes('/api/sync/pull')&&app.includes('/api/sync/push'),'sync endpoints wired');
assert.ok(app.includes('PBKDF2')&&app.includes('210000')&&app.includes('AES-GCM'),'envelope encryption params');
assert.ok(app.includes('kasya-demo'),'demo flag persisted');
assert.ok(app.includes('demoMode'),'demo no-sync guard');
assert.ok(app.includes('device-limit'),'device-limit UI message');
assert.ok(!app.includes('usa ra ka device'),'no one-device copy');
assert.ok(!html.includes('usa ra ka device'),'no one-device HTML copy');
console.log('guided tour pass (6 steps)');
