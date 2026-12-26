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
assert.ok(fs.readFileSync(__dirname+'/../docs/sw.js','utf8').includes('kasya-v10'),'SW bumped');
console.log('guided tour pass (6 steps)');
