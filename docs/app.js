const $=id=>document.getElementById(id);
const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
/* Theme: dark is the default; user toggle persists in localStorage. */
let dark=document.documentElement.dataset.theme!=='light';
function applyTheme(t){
 dark=t!=='light';
 document.documentElement.dataset.theme=dark?'dark':'light';
 try{localStorage.setItem('kasya-theme',dark?'dark':'light')}catch(e){}
 const img=dark?'assets/night.webp':'assets/sunrise.webp';
 $('welcomeBg').src=img;$('heroImg').src=img;$('trialBg').src=img;
 $('themeColor').content=dark?'#041c1a':'#fffbf2';
 $('themeBtn').textContent=dark?'☀️':'🌙';
 $('themeBtn').setAttribute('aria-label',dark?'Switch to light mode':'Switch to dark mode');
 $('themeDark').classList.toggle('on',dark);$('themeLight').classList.toggle('on',!dark);
}
$('themeBtn').onclick=()=>{buzz();applyTheme(dark?'light':'dark')};
$('themeDark').onclick=()=>{buzz();applyTheme('dark')};
$('themeLight').onclick=()=>{buzz();applyTheme('light')};
let db;const idb={open:()=>new Promise(r=>{const q=indexedDB.open('kasya',1);q.onupgradeneeded=()=>q.result.createObjectStore('kv');q.onsuccess=()=>{db=q.result;r()};q.onerror=()=>r()}),
get:k=>new Promise(r=>{if(!db)return r(localStorage.getItem(k));const q=db.transaction('kv').objectStore('kv').get(k);q.onsuccess=()=>r(q.result);q.onerror=()=>r(null)}),
set:(k,v)=>{localStorage.setItem(k,v);if(db)db.transaction('kv','readwrite').objectStore('kv').put(v,k)}};
let S={entries:[],bills:[],goals:[],opening:{Cash:0,GCash:0,BPI:0},payday:15,name:'',onboarded:false,syncUpdatedAt:0,scalarUpdatedAt:0,resetAt:0};
let demoMode=false;try{demoMode=localStorage.getItem('kasya-demo')==='1'}catch(e){}
let pending=[];
const buzz=()=>{try{navigator.vibrate&&navigator.vibrate(12)}catch(e){}};
const toast=m=>{const el=$('toast');el.textContent=m;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2300);buzz()};
const peso=n=>'₱'+Math.round(n).toLocaleString('en-PH');
const leafSVG='<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round"><path d="M5 19C5 10 12 4 20 4c0 8-5 15-13 15M5 19c3-6 7-9 11-11"/></svg>';
const empty=m=>`<div class="empty">${leafSVG}<br>${m}</div>`;
async function save(opts={}){S=ensureSyncIds(S);idb.set('state',JSON.stringify(S));render();
 if(opts.sync!==false&&!demoMode&&!tourSample)scheduleSync();}
function render(){
 const a=availableToday(S.entries,S.opening,S.bills,S.payday);
 $('avail').textContent=peso(a.perDay);
 $('availInfo').textContent=`${a.days} days to payday`;
 const ts=trialStatus(trialState);
 $('trialStatus').textContent=ts.active?(((trialState&&trialState.plan==='pro')?'Pro active ⭐ ':'Trial active 🌿 ')+ts.daysLeft+' ka adlaw pa (hangtod '+new Date(ts.expiresAt).toLocaleDateString('en-PH',{month:'short',day:'numeric',year:'numeric'})+').'):'Walay active trial/Pro.';
 $('greet').textContent=S.name?('Kumusta, '+S.name+'!'):'Kumusta, Pare!';
 const b=balances(S.entries,S.opening);
 const dots={Cash:'#0a7a3e',GCash:'#1b7fd4',BPI:'#c0272d',Maya:'#6c3fd4',Bank:'#f5a623'};
 $('wallets').innerHTML=Object.entries(b).map(([k,v])=>`<div class="wallet"><div class="dot" style="background:${dots[k]||'#0a7a3e'}"></div><div class="n">${k}</div><div class="v">${peso(v)}</div></div>`).join('');
 $('bills').innerHTML=S.bills.map((x,i)=>`<div class="row"><span>${x.name}</span><span><b>${peso(x.amount)}</b> <button class="paybtn" onclick="payBill(${i})">${x.paid?'✓ Paid':'Bayari'}</button></span></div>`).join('')||empty('Wala pa’y bill.<br>Mag-add sa ubos.');
 $('goals').innerHTML=S.goals.map(g=>{const saved=S.entries.filter(e=>e.kind==='save').reduce((s,e)=>s+e.amount,0);const pct=Math.min(100,g.amount?saved/g.amount*100:0);return `<div class="row" style="border:0;padding-bottom:0"><span>${g.name}</span><b>${peso(saved)} / ${peso(g.amount)}</b></div><div class="barwrap"><div class="bar" style="width:${pct}%"></div></div>`}).join('')||empty('Wala pa’y goal.<br>Sugdi ang ipon, bisag gamay.');
 const debts=S.entries.filter(e=>['lend','borrow'].includes(e.kind));
 $('debts').innerHTML=debts.map(e=>`<div class="row"><span>${e.kind==='lend'?'Pinautang':'Inutang'}${e.person?' kang '+e.person:''}</span><b>${peso(e.amount)}</b></div>`).join('')||empty('Walang utang.<br>Maayo kaayo, Pare!');
 $('records').innerHTML=[...S.entries].reverse().slice(0,30).map(e=>`<div class="row"><span>${e.title} <span class="pill">${e.direction==='in'?'Cash In':'Cash Out'} · ${e.category||e.kind}</span></span><b>${peso(e.amount)}</b></div>`).join('')||empty('Wala pa’y records.<br>Isulat ang una mong money note.');
 const spend=S.entries.filter(e=>e.direction==='out'&&e.kind!=='save').reduce((s,e)=>s+e.amount,0);
 const inc=S.entries.filter(e=>e.direction==='in').reduce((s,e)=>s+e.amount,0);
 $('insights').innerHTML=`<div class="row"><span>Kita / Income</span><b>${peso(inc)}</b></div><div class="row"><span>Gastos / Spending</span><b>${peso(spend)}</b></div><div class="row"><span>Records</span><b>${S.entries.length}</b></div><p class="hint" style="margin:14px 0 0">${spend>inc&&inc?'Mas dako ang gastos kaysa kita karon. Hinay-hinay lang, Pare.':'Ayos ang dagan sa imong Kahoy, Pare!'}</p>`;
}
window.payBill=i=>{S.bills[i].paid=!S.bills[i].paid;S.bills[i].updatedAt=Date.now();S.syncUpdatedAt=Date.now();save()};
function showTab(name){document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));['home','money','insights','settings'].forEach(t=>$('tab-'+t).classList.toggle('hidden',t!==name))}
document.querySelectorAll('nav button').forEach(btn=>btn.onclick=()=>{buzz();showTab(btn.dataset.tab);if(btn.dataset.tab==='settings'){loadRewards();renderSyncStatus()}scrollTo({top:0,behavior:'smooth'})});
document.querySelectorAll('.examples button').forEach(b=>b.onclick=()=>{$('note').value=b.dataset.ex;$('parseBtn').click()});
const AI_ENDPOINT=localStorage.getItem('kasya-ai-endpoint')||'https://kasya-ai.akashiangelroy.workers.dev';
// AI is the brain: when online, KASYA AI always decides category + Cash In/Out.
// The hardcoded parser in logic.js is an EMERGENCY OFFLINE fallback only,
// used when there is no connection or the AI is unreachable after retries.
async function organizeNote(note,onStatus){
 if(navigator.onLine){
  for(let attempt=1;attempt<=3;attempt++){
   try{
    if(onStatus)onStatus(attempt===1?'KASYA AI nag-organize…':'KASYA AI nag-organize… (try '+attempt+'/3)');
    const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),20000);
    const r=await fetch(AI_ENDPOINT.replace(/\/$/,'')+'/api/organize',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({note}),signal:ctl.signal});
    clearTimeout(t);
    const d=await r.json();
    if(d.source==='kasya-ai'&&d.entries&&d.entries.length)
     return{entries:d.entries.map(e=>({...e,id:(crypto.randomUUID?crypto.randomUUID():'e-'+Date.now()+'-'+Math.random()),createdAt:Date.now(),updatedAt:Date.now(),date:new Date().toISOString().slice(0,10)})),ai:true};
   }catch(e){/* retry */}
   if(attempt<3)await new Promise(r=>setTimeout(r,800*attempt));
  }
 }
 return{entries:parseNote(note),ai:false,offline:!navigator.onLine};
}
$('parseBtn').onclick=async()=>{
 const note=$('note').value.trim();if(!note)return;
 $('parseBtn').disabled=true;
 const res=await organizeNote(note,m=>$('parseBtn').textContent=m);
 pending=res.entries;
 $('parseBtn').disabled=false;$('parseBtn').textContent='Ayusin ni KASYA AI →';
 if(pending.length)toast(res.ai?'KASYA AI ✓':(res.offline?'Offline mode — emergency parser':'AI unreachable — emergency parser'));
 const src=res.ai?'<p class="hint" style="margin:12px 0 0">🤖 Gi-organize ni KASYA AI</p>'
  :'<p class="hint" style="margin:12px 0 0">⚠️ '+(res.offline?'Offline ka':'Dili maabot ang AI')+' — emergency parser lang ni, i-check ang Cash In/Out</p>';
 $('review').innerHTML=pending.length?src+pending.map(e=>`<div class="row"><span>${e.title} <span class="pill">${e.direction==='in'?'Cash In':'Cash Out'} · ${e.category||'Other'} · ${e.wallet}${e.person?' · '+e.person:''}${e.due?' · due '+e.due:''}</span></span><b>${peso(e.amount)}</b></div>`).join(''):'<p class="hint" style="margin-top:12px">Wala masabti. Sulayi: “Lunch 150”</p>';
 $('saveBtn').classList.toggle('hidden',!pending.length)};
$('saveBtn').onclick=()=>{const genuine=pending.length>0&&!tourSample&&!demoMode;
 const now=Date.now();pending.forEach(e=>{e.createdAt=e.createdAt||now;e.updatedAt=now});
 S.entries.push(...pending);S.syncUpdatedAt=now;pending=[];$('note').value='';$('review').innerHTML='';$('saveBtn').classList.add('hidden');save();toast('Na-save! Mitubo ang Kahoy 🌿');
 if(genuine)pingSukiActivity();}; // suki: genuine saved entry only, never blocks save
$('addBill').onclick=()=>{if($('billAmt').value){const now=Date.now();S.bills.push({id:(crypto.randomUUID?crypto.randomUUID():'b-'+now+'-'+Math.random()),createdAt:now,updatedAt:now,name:$('billName').value||'Bill',amount:+$('billAmt').value,paid:false});S.syncUpdatedAt=now;$('billName').value=$('billAmt').value='';save()}};
$('addGoal').onclick=()=>{if($('goalAmt').value){const now=Date.now();S.goals.push({id:(crypto.randomUUID?crypto.randomUUID():'g-'+now+'-'+Math.random()),createdAt:now,updatedAt:now,name:$('goalName').value||'Goal',amount:+$('goalAmt').value});S.syncUpdatedAt=now;$('goalName').value=$('goalAmt').value='';save()}};
$('saveSetup').onclick=()=>{S.name=$('name').value;S.payday=+$('payday').value||15;S.opening={Cash:+$('openCash').value||0,GCash:+$('openGCash').value||0,BPI:+$('openBPI').value||0};S.scalarUpdatedAt=S.syncUpdatedAt=Date.now();save();toast('Na-save ang setup ✓')};
function demo(){demoMode=true;try{localStorage.setItem('kasya-demo','1')}catch(e){}S={entries:[{id:'demo-1',createdAt:0,updatedAt:0,title:'Lunch',kind:'expense',category:'Food',direction:'out',due:'',amount:150,wallet:'Cash',person:'',date:new Date().toISOString().slice(0,10)}],bills:[{name:'Internet',amount:1699,paid:false}],goals:[{name:'Emergency fund',amount:10000}],opening:{Cash:4549,GCash:1250,BPI:8000},payday:15,name:'Angel',onboarded:true,syncUpdatedAt:0,scalarUpdatedAt:0,resetAt:0};enterApp(true);save({sync:false});renderSyncStatus();toast('Demo mode: Angel — dili ma-sync')}
$('demoBtn').onclick=demo;$('setupDemo').onclick=demo;
$('replayBtn').onclick=()=>{showWelcome()};
$('proBtn').onclick=()=>$('proMsg').textContent='Scan ang GCash QR, bayad ₱49, message sa Page “KASYA PRO” + resibo — makadawat ka og Pro code.';
$('exportBtn').onclick=()=>{const csv='date,title,kind,amount,wallet\n'+S.entries.map(e=>[e.date,'"'+String(e.title).replace(/"/g,'""')+'"',e.kind,e.amount,e.wallet].join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='kasya.csv';a.click()};
$('clearBtn').onclick=()=>{if(confirm('Burahin tanan data sa tanang devices?')){S=emptySyncState(Date.now());save();showWelcome()}};
let deferred;addEventListener('beforeinstallprompt',e=>{e.preventDefault();
 if(trialStatus(trialState).active)deferred=e;}); // no install prompt while locked/expired
$('installBtn').onclick=()=>{
 if(!trialStatus(trialState).active){showTrialGate(true);toast('Mag-Pro una para ma-install');return}
 deferred?deferred.prompt():toast('Browser menu → Add to Home Screen')};


/* ===== Guided tour: coach marks after onboarding (Bisaya, note-only) =====
   User only writes a note; AI sorts Cash In/Out + category + wallet.
   Skip anytime; replay from Settings. Shown once (kasya-tour-done). */
let tourIdx=-1,tourSample=false,tourPrevNote='';
function tourDone(){try{return !!localStorage.getItem('kasya-tour-done')}catch(e){return false}}
function markTourDone(){try{localStorage.setItem('kasya-tour-done','1')}catch(e){}}
function startTour(){
 if($('app').classList.contains('hidden'))return;
 tourPrevNote=$('note').value;
 if(!tourPrevNote)$('note').value='nakadawat kog sweldo 20000 GCash nipalit kog bugas 500';
 $('tour').classList.remove('hidden');
 tourStep(0);
}
function endTour(finished){
 markTourDone();tourIdx=-1;
 $('tour').classList.add('hidden');
 if(tourSample){tourSample=false;pending=[];$('review').innerHTML='';$('saveBtn').classList.add('hidden')}
 $('note').value=tourPrevNote;
 showTab('home');scrollTo({top:0,behavior:'smooth'});
 if(finished){toast('Andam na, Pare! Isulat ang una mong note 🌿');setTimeout(()=>$('note').focus({preventScroll:true}),450)}
}
function tourSampleReview(){
 if(pending.length||$('review').innerHTML)return;
 tourSample=true;
 $('review').innerHTML='<p class="hint" style="margin:12px 0 0">🤖 Sample — gi-organize ni KASYA AI</p>'
  +'<div class="row"><span>Sweldo <span class="pill">Cash In · Income · GCash</span></span><b>₱20,000</b></div>'
  +'<div class="row"><span>Bugas <span class="pill">Cash Out · Food · Cash</span></span><b>₱500</b></div>';
 $('saveBtn').classList.remove('hidden');
}
function placeTour(){
 if(tourIdx<0)return;
 const step=TOUR_STEPS[tourIdx],el=$(step.target);if(!el)return;
 const r=el.getBoundingClientRect(),pad=8;
 const spot=$('tourSpot');
 spot.style.left=(r.left-pad)+'px';spot.style.top=(r.top-pad)+'px';
 spot.style.width=(r.width+pad*2)+'px';spot.style.height=(r.height+pad*2)+'px';
 const card=$('tourCard'),ch=card.offsetHeight,vh=innerHeight;
 let top=r.bottom+pad+14;
 if(top+ch>vh-14)top=Math.max(14,r.top-pad-14-ch);
 card.style.top=top+'px';
}
function tourStep(i){
 tourIdx=Math.max(0,Math.min(TOUR_STEPS.length-1,i));
 const step=TOUR_STEPS[tourIdx];
 showTab(step.tab);
 if(step.target==='reviewWrap')tourSampleReview();
 $('tourCount').textContent='Lakang '+(tourIdx+1)+' / '+TOUR_STEPS.length;
 $('tourDots').innerHTML=TOUR_STEPS.map((_,n)=>'<i class="'+(n===tourIdx?'on':'')+'"></i>').join('');
 $('tourTitle').textContent=step.icon+' '+step.title;
 $('tourBody').textContent=step.body;
 $('tourBack').style.visibility=tourIdx===0?'hidden':'visible';
 $('tourNext').textContent=tourIdx===TOUR_STEPS.length-1?'Human — sugod na! 🌿':'Sunod →';
 const el=$(step.target);
 if(el)el.scrollIntoView({block:'center',behavior:reduced?'auto':'smooth'});
 setTimeout(placeTour,reduced?30:380);
}
$('tourNext').onclick=()=>{buzz();tourIdx>=TOUR_STEPS.length-1?endTour(true):tourStep(tourIdx+1)};
$('tourBack').onclick=()=>{buzz();tourStep(tourIdx-1)};
$('tourSkip').onclick=()=>{buzz();endTour(false);toast('Gi-laktawan ang tour — naa ra sa Settings kung gusto balikon')};
$('tour').addEventListener('click',e=>{if(e.target.id==='tour')placeTour()});
addEventListener('resize',placeTour);
addEventListener('keydown',e=>{
 if(tourIdx<0)return;
 if(e.key==='Escape')endTour(false);
 if(e.key==='ArrowRight')$('tourNext').click();
 if(e.key==='ArrowLeft'&&tourIdx>0)tourStep(tourIdx-1);
});
$('tourBtn').onclick=()=>{buzz();startTour()};

/* ===== Breeze: drifting leaves, coin glows, fireflies (port of iOS Breeze) ===== */
let breezeRAF;
function startBreeze(){
 const c=$('breeze'),x=c.getContext('2d');let W,H;
 const size=()=>{W=c.width=c.offsetWidth*devicePixelRatio;H=c.height=c.offsetHeight*devicePixelRatio};size();
 const leaves=Array.from({length:9},(_,i)=>({p:i/9,s:.7+Math.random()*.7}));
 const flies=Array.from({length:dark?42:20},(_,i)=>({x:Math.random(),y:.35+Math.random()*.6,ph:i*1.7}));
 function frame(ts){
  const t=ts/1000;x.clearRect(0,0,W,H);
  // coin glows over the Kahoy's ₱ coins
  [[.40,.665],[.63,.575],[.85,.665]].forEach(([cx,cy],i)=>{
   const r=W*.11*(1+.14*Math.sin(t*1.9+i*2.2)),g=x.createRadialGradient(cx*W,cy*H,0,cx*W,cy*H,r);
   g.addColorStop(0,'rgba(255,205,60,.34)');g.addColorStop(1,'rgba(255,205,60,0)');
   x.fillStyle=g;x.beginPath();x.arc(cx*W,cy*H,r,0,7);x.fill()});
  // fireflies / pollen
  flies.forEach(f=>{const a=.35+.55*Math.abs(Math.sin(t*1.4+f.ph));
   x.fillStyle=`rgba(255,220,90,${a})`;x.beginPath();
   x.arc((f.x+.02*Math.sin(t*.6+f.ph))*W,(f.y+.015*Math.cos(t*.5+f.ph))*H,2.1*devicePixelRatio,0,7);x.fill()});
  // drifting leaves
  leaves.forEach((L,i)=>{const f=(t/11+L.p)%1,lx=(.92-.95*f)*W,ly=(.30+.42*f+.05*Math.sin(t*.7+i))*H;
   x.save();x.translate(lx,ly);x.rotate(-.5+.45*Math.cos(t*1.2+i));x.scale(L.s*devicePixelRatio,L.s*devicePixelRatio);
   x.globalAlpha=Math.sin(Math.PI*f)*.9;
   const g=x.createLinearGradient(-9,0,9,2);g.addColorStop(0,'#046131');g.addColorStop(1,'#c9d62e');
   x.fillStyle=g;x.beginPath();x.moveTo(-9,0);x.quadraticCurveTo(0,-6,9,0);x.quadraticCurveTo(0,5,-9,0);x.fill();x.restore()});
  breezeRAF=requestAnimationFrame(frame);
 }
 if(!reduced)breezeRAF=requestAnimationFrame(frame);
}
function burst(x0,y0){
 const c=$('breeze'),x=c.getContext('2d'),W=c.width,H=c.height;
 const ps=Array.from({length:26},(_,i)=>({a:i/26*Math.PI*2,d:0}));
 const t0=performance.now();
 (function anim(ts){const k=Math.min(1,(ts-t0)/560);x.clearRect(0,0,W,H);
  ps.forEach(p=>{const d=k*W*.42;x.globalAlpha=1-k;x.fillStyle='#ffd23e';x.beginPath();
   x.arc(x0*devicePixelRatio+Math.cos(p.a)*d,y0*devicePixelRatio+Math.sin(p.a)*d-k*H*.12,4*devicePixelRatio,0,7);x.fill()});
  if(k<1)requestAnimationFrame(anim)})(t0);
}

/* ===== Growing Kahoy canvas (port of iOS GrowingTree stages) ===== */
let treeRAF,treeStage=1;
function drawTree(stage){
 cancelAnimationFrame(treeRAF);
 const c=$('treeCanvas'),x=c.getContext('2d');
 const W=c.width=c.offsetWidth*devicePixelRatio,H=c.height=c.offsetHeight*devicePixelRatio;
 const t0=performance.now();
 function frame(ts){
  const t=reduced?0:(ts-t0)/1000,grow=reduced?1:Math.min(1,(ts-t0)/900),ease=1-Math.pow(1-grow,3);
  x.clearRect(0,0,W,H);
  const sky=x.createLinearGradient(0,0,0,H);
  if(dark){sky.addColorStop(0,'#04262b');sky.addColorStop(1,'#046131')}
  else{sky.addColorStop(0,'rgba(153,224,135,.35)');sky.addColorStop(.6,'#fff0ba');sky.addColorStop(1,'#99e087')}
  x.fillStyle=sky;x.fillRect(0,0,W,H);
  // sun / moon glow
  const sx=W*.80,sy=H*.30;
  for(let i=9;i>0;i--){x.fillStyle='rgba(255,215,60,.07)';x.beginPath();x.arc(sx,sy,i*W*.016,0,7);x.fill()}
  x.fillStyle=dark?'#ffe27a':'rgba(255,255,255,.9)';x.beginPath();x.arc(sx,sy,W*.045,0,7);x.fill();
  // ridges
  for(let layer=0;layer<5;layer++){x.beginPath();x.moveTo(0,H);
   for(let i=0;i<=60;i++){const px=i/60;x.lineTo(W*px,H*(.55+layer*.085+Math.sin(px*7+layer*2)*.045+Math.cos(px*16+layer)*.02))}
   x.lineTo(W,H);x.fillStyle=dark?`rgba(0,0,0,${.16+layer*.1})`:`rgba(4,97,49,${.13+layer*.09})`;x.fill()}
  // grass
  const bx=W*.50,by=H*.93;
  x.lineWidth=1.4*devicePixelRatio;
  for(let i=0;i<120;i++){const gx=i/120*W,gy=by-Math.abs(bx-gx)*.06+Math.cos(i*5)*3*devicePixelRatio;
   x.strokeStyle=i%4?'rgba(120,220,110,.55)':'rgba(255,220,80,.6)';x.beginPath();x.moveTo(gx,gy);
   x.lineTo(gx+(5+Math.sin(t+i/9)*4)*devicePixelRatio,gy-Math.abs(Math.sin(i))*13*devicePixelRatio);x.stroke()}
  // the Kahoy
  const unit=Math.min(W*.85,H*1.35),scale=unit*(.30+.13*stage)*ease,sway=Math.sin(t*1.5)*.016;
  const P=(a,b)=>[bx+(a+sway*b)*scale,by-b*scale];
  const branches=Math.min(stage+2,7);
  for(let i=0;i<branches;i++){
   const a=Math.cos(i*2.4)*.34,b=.56+Math.sin(i*2.4)*.17;
   x.strokeStyle='#4a3017';x.lineCap='round';x.lineWidth=Math.max(2,scale*.034);
   x.beginPath();let p=P(0,0);x.moveTo(p[0],p[1]);
   const c1=P(-.16,.34),c2=P(.26,.28),e=P(a,b);x.bezierCurveTo(c1[0],c1[1],c2[0],c2[1],e[0],e[1]);x.stroke();
   const leaves=stage===1?16:34;
   for(let n=0;n<leaves;n++){
    const lp=P(a+Math.cos(n*17)*.16,b+Math.sin(n*9)*.095+n*.002),r=scale*.058;
    x.save();x.translate(lp[0],lp[1]);x.rotate(Math.cos(n)+Math.sin(t*2+i+n)*.15);
    x.fillStyle=`hsl(${118-n*1.2} 72% ${26+n*1.1}%)`;
    x.beginPath();x.ellipse(0,0,r,r/2,0,0,7);x.fill();x.restore()}
   if(stage>=4&&i%2===0){const cp=P(a,b-.11);
    x.fillStyle='rgba(255,190,40,.28)';x.beginPath();x.arc(cp[0],cp[1],scale*.07,0,7);x.fill();
    x.fillStyle='#f5a623';x.beginPath();x.arc(cp[0],cp[1],scale*.05,0,7);x.fill();
    x.fillStyle='#ffd23e';x.beginPath();x.arc(cp[0],cp[1],scale*.042,0,7);x.fill();
    x.fillStyle='#7a4a00';x.font=`800 ${scale*.055}px ui-rounded,system-ui`;x.textAlign='center';x.textBaseline='middle';
    x.fillText('₱',cp[0],cp[1]+1)}
  }
  // rising sparkles
  for(let i=1;i<=(stage>=4?40:16);i++){
   const yy=by-unit*((i*.37+t*.05)%0.85);
   x.fillStyle=`rgba(255,220,90,${.45+.4*Math.sin(i+t)})`;x.beginPath();
   x.arc(bx+Math.sin(i*9+t*.24)*unit*.55,yy,1.9*devicePixelRatio,0,7);x.fill()}
  if(!reduced)treeRAF=requestAnimationFrame(frame);
 }
 treeRAF=requestAnimationFrame(frame);
}

/* ===== Onboarding flow ===== */
const draft={name:'',currency:'PHP',payday:15,Cash:'',GCash:'',BPI:''};
let step=0;
const steps=[
 ()=>`<div class="step"><h2>What should<br>we call you?</h2><p></p>
   <div class="field"><input id="dName" placeholder="Preferred name" value="${draft.name}" autocomplete="given-name"></div></div>`,
 ()=>`<div class="step"><h2>Currency</h2><p>Choose your main currency.</p>
   ${[['Philippine Peso','PHP','₱','🇵🇭'],['US Dollar','USD','$','🇺🇸'],['Euro','EUR','€','🇪🇺']].map(([n,c,sym,f])=>`<button class="optrow ${draft.currency===c?'on':''}" data-cur="${c}"><span class="flag">${f}</span><span class="grow"><b>${n}</b><small>${c} ${sym}</small></span><span class="check">${draft.currency===c?'✓':''}</span></button>`).join('')}</div>`,
 ()=>`<div class="step"><h2>When is payday?</h2><p>Pick how often you get paid.</p>
   ${[['Twice a month',15],['Weekly',7],['Irregular',0]].map(([n,d])=>`<button class="optrow ${draft.payday===d?'on':''}" data-pay="${d}"><span class="cal">▦</span><span class="grow"><b>${n}</b>${d===15?'<small>15th &amp; last day</small>':''}</span><span class="check">${draft.payday===d?'✓':''}</span></button>`).join('')}</div>`,
 ()=>`<div class="step"><h2>Starting balances</h2><p>Add what you have now.</p>
   ${['Cash','GCash','BPI'].map(w=>`<div class="field"><label>${w} ₱</label><input id="d${w}" type="number" inputmode="numeric" placeholder="0" value="${draft[w]}"></div>`).join('')}</div>`
];
function showStep(back){
 $('setupBody').innerHTML=steps[step]();
 if(back)$('setupBody').firstElementChild.classList.add('back');
 [...$('dots').children].forEach((d,i)=>d.classList.toggle('on',i===step));
 $('setupBack').classList.toggle('hidden',step===0);
 $('setupNext').textContent=step===3?'Start using KASYA':'Continue →';
 drawTree(step+1);
 document.querySelectorAll('[data-cur]').forEach(b=>b.onclick=()=>{draft.currency=b.dataset.cur;showStep()});
 document.querySelectorAll('[data-pay]').forEach(b=>b.onclick=()=>{draft.payday=+b.dataset.pay;showStep()});
 const n=$('dName');if(n)n.focus({preventScroll:true});
}
function collect(){
 if(step===0)draft.name=$('dName').value.trim();
 if(step===3)['Cash','GCash','BPI'].forEach(w=>draft[w]=$('d'+w).value);
}
$('setupNext').onclick=()=>{buzz();collect();
 if(step<3){step++;showStep();return}
 S.name=draft.name;S.payday=draft.payday;
 S.opening={Cash:+draft.Cash||0,GCash:+draft.GCash||0,BPI:+draft.BPI||0};
 S.onboarded=true;S.scalarUpdatedAt=S.syncUpdatedAt=Date.now();enterApp(true);save();
 toast('Welcome to KASYA 🌱')};
$('setupBack').onclick=()=>{collect();if(step>0){step--;showStep(true)}};
function showWelcome(){
 $('app').classList.add('hidden');$('tabbar').classList.add('hidden');$('setup').classList.add('hidden');
 const w=$('welcome');w.classList.remove('hidden','leaving');startBreeze();
}
$('welcome').addEventListener('click',e=>{
 buzz();cancelAnimationFrame(breezeRAF);burst(e.clientX,e.clientY);
 const w=$('welcome');setTimeout(()=>{w.classList.add('leaving');
  setTimeout(()=>{w.classList.add('hidden');w.classList.remove('leaving');
   if(S.onboarded){enterApp()}else{step=0;$('setup').classList.remove('hidden');showStep()}
  },reduced?0:520)},reduced?0:340);
});
function enterApp(fromOnboarding){
 cancelAnimationFrame(treeRAF);
 $('welcome').classList.add('hidden');$('setup').classList.add('hidden');
 $('app').classList.remove('hidden');$('tabbar').classList.remove('hidden');
 $('name').value=S.name||'';$('payday').value=S.payday;
 $('openCash').value=S.opening.Cash||0;$('openGCash').value=S.opening.GCash||0;$('openBPI').value=S.opening.BPI||0;
 render();
 loadRewards();flushSukiQueue();renderSyncStatus();
 if(!tourDone())setTimeout(startTour,fromOnboarding?650:900);
}

/* ===== Plano A rewards UI: referral + suki =====
   Referral: share your KREF code/link; friend +7 days and you +15 days
   automatic on their first paid Pro. Suki: distinct active days with a
   genuine saved entry (server Asia/Manila date) — trial 5=>+3 once,
   Pro 20 in a 30-day cycle=>+7 once per cycle. Offline entry saves are
   queued and synced later; the sync day is what counts. */
let rewardsProfile=null;
function storedReferralCode(){
 try{return normalizeReferralCode(localStorage.getItem('kasya-ref')||'')}catch(e){return ''}}
function captureReferralFromUrl(){
 try{const r=new URLSearchParams(location.search).get('ref');
  if(r&&normalizeReferralCode(r))localStorage.setItem('kasya-ref',normalizeReferralCode(r));}catch(e){}
 const ref=storedReferralCode();
 if(ref&&$('trialRef')&&!$('trialRef').value)$('trialRef').value=ref;
 return ref;
}
async function rewardsFetch(path){
 if(!trialState||!trialState.code)return null;
 const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),6000);
 try{
  const r=await fetch(AI_ENDPOINT.replace(/\/$/,'')+path,
   {method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({code:trialState.code,deviceId:deviceId()}),signal:ctl.signal});
  clearTimeout(t);
  if(!r.ok)return null;
  return await r.json();
 }catch(e){clearTimeout(t);return null}
}
function applyRewardsExpiry(d){
 if(d&&d.ok&&d.expiresAt&&trialState&&d.expiresAt!==trialState.expiresAt){
  trialState={...trialState,plan:d.plan||trialState.plan,expiresAt:d.expiresAt};
  saveTrial();render();
 }
}
function renderRewards(){
 const el=$('rewardsBody');if(!el)return;
 if(!trialState||!trialState.code){
  el.innerHTML='<p class="hint">Para ma-activate ang rewards, i-redeem balik ang <b>samang code</b> nga imong gigamit sa Trial card sa ibabaw (dili ma-extend, ma-restore ra ang rewards profile nimo).</p>';
  return;
 }
 const d=rewardsProfile;
 if(!d||!d.ok){
  el.innerHTML='<p class="hint">Dili pa ma-load ang rewards (offline o wala pa na-sync). Mag-log lang og kita/gasto kada adlaw — ma-count ra na pagbalik sa internet.</p>'
   +'<button class="ghost" id="rewardsRetry">↻ Sulayi balik</button>';
  const b=$('rewardsRetry');if(b)b.onclick=()=>loadRewards(true);
  return;
 }
 const suki=d.suki||{activeDays:0,target:5,rewardDays:3,earned:false};
 const pct=Math.min(100,Math.round(suki.activeDays/suki.target*100));
 const ref=d.referralCode||'',link=d.referralLink||referralLink(ref);
 const msgLink='https://m.me/WhatIfPinoyStories?text='+encodeURIComponent('KASYA TRIAL '+ref);
 el.innerHTML=
  '<p class="hint">I-share imong referral code sa higala. Kung mo-start siya sa iyang <b>first paid Pro</b>, makakuha siyag <b>+7 days</b> ug ikaw <b>+15 days</b> automatic. Dili ma-transfer, dili ma-cash.</p>'
  +'<div class="refcode">'+ref+'</div>'
  +'<div class="rewardbtns"><button class="cta" id="shareRefBtn">📤 I-share ang link</button>'
  +'<button class="ghost" id="copyRefBtn">Kopyaha ang code</button></div>'
  +'<a class="msgbtn" href="'+msgLink+'" target="_blank" rel="noopener">💬 Messenger link para sa higala (“KASYA TRIAL '+ref+'”)</a>'
  +'<div class="row"><span>Paid referrals</span><b>'+(d.paidReferrals||0)+'</b></div>'
  +'<div class="row"><span>Referral days earned</span><b>'+(d.referralDaysEarned||0)+' ka adlaw</b></div>'
  +(d.referralDaysPending?'<div class="row"><span>Pending (cap)</span><b>'+d.referralDaysPending+' ka adlaw</b></div>':'')
  +'<div class="row" style="border:0;padding-bottom:0"><span>Suki: '+suki.activeDays+'/'+suki.target+' active days</span><b>'+(suki.earned?'Earned +'+suki.rewardDays+' ✓':'+'+suki.rewardDays+' days')+'</b></div>'
  +'<div class="barwrap"><div class="bar" style="width:'+pct+'%"></div></div>'
  +'<p class="hint" style="margin:0">Mag-log og tinuod nga kita o gasto sa lain-laing adlaw. '
  +(d.plan==='pro'?'20 ka active days sulod sa 30-day cycle = +7 days, kausa kada cycle.':'5 ka active days sulod sa trial = +3 days, kausa ra.')
  +' Kung offline ka, ma-queue ang entry ug ang adlaw sa pag-sync maoy ma-count.</p>';
 $('shareRefBtn').onclick=async()=>{buzz();
  const text=referralShareText(ref);
  if(navigator.share){try{await navigator.share({title:'KASYA',text,url:link});return}catch(e){if(e&&e.name==='AbortError')return}}
  try{await navigator.clipboard.writeText(text);toast('Na-kopya ang referral link ✓')}
  catch(e){toast(link)}};
 $('copyRefBtn').onclick=async()=>{buzz();
  try{await navigator.clipboard.writeText(ref);toast('Na-kopya: '+ref)}
  catch(e){toast(ref)}};
}
async function loadRewards(manual){
 if(!trialState||!trialState.code){renderRewards();return null}
 if(!navigator.onLine){renderRewards();return null}
 const d=await rewardsFetch('/api/rewards/profile');
 if(d&&d.ok){rewardsProfile=d;applyRewardsExpiry(d);
  if(d.referralDaysCreditedNow)toast('🎁 Referral reward: +'+d.referralDaysCreditedNow+' ka adlaw!');}
 else if(manual)toast('Dili ma-load ang rewards karon');
 renderRewards();
 return d;
}
function queueSukiPing(){
 try{const q=JSON.parse(localStorage.getItem('kasya-activity-queue')||'null');
  localStorage.setItem('kasya-activity-queue',JSON.stringify({count:((q&&q.count)||0)+1,queuedAt:Date.now()}));}catch(e){}
}
async function pingSukiActivity(fromQueue){
 if(!trialState||!trialState.code||!navigator.onLine){if(!fromQueue)queueSukiPing();return false}
 const d=await rewardsFetch('/api/rewards/activity');
 if(!d||!d.ok){if(!fromQueue)queueSukiPing();return false}
 rewardsProfile=d;applyRewardsExpiry(d);renderRewards();
 if(d.rewardGranted)setTimeout(()=>toast('🎉 Suki reward: +'+d.rewardGranted+' ka adlaw!'),600);
 else if(d.referralDaysCreditedNow)setTimeout(()=>toast('🎁 Referral reward: +'+d.referralDaysCreditedNow+' ka adlaw!'),600);
 return true;
}
async function flushSukiQueue(){
 let q=null;try{q=JSON.parse(localStorage.getItem('kasya-activity-queue')||'null')}catch(e){}
 if(!q||!q.count)return;
 // Same-day pings dedupe server-side, so one sync covers the queue;
 // the server (Asia/Manila) date of the sync is the counted day.
 if(await pingSukiActivity(true)){
  try{localStorage.removeItem('kasya-activity-queue')}catch(e){}}
}
addEventListener('online',()=>{flushSukiQueue();loadRewards();syncNow('online')});


/* ===== Account sync: same code, up to 3 devices, encrypted records =====
   Envelope encryption: a random AES-GCM-256 data key encrypts the
   whole state payload. The data key is wrapped with a key derived
   from the user's code via PBKDF2-HMAC-SHA-256 (210,000 iterations,
   random 16-byte salt per wrap). The Worker/KV stores ciphertext,
   IVs, salts and wrapped keys only — never plaintext records.
   Trial -> Pro: redeeming a new code while the old code is known
   rewraps the same data key for the new code, so records restore. */
let syncMeta={accountId:'',version:0,lastSyncedAt:0,dirty:false,devicesUsed:0};
try{syncMeta={...syncMeta,...JSON.parse(localStorage.getItem('kasya-sync')||'{}')}}catch(e){}
let syncStatus=demoMode?'demo':(navigator.onLine?'idle':'offline');
let syncInFlight=null,syncTimer=null;
function saveSyncMeta(){try{localStorage.setItem('kasya-sync',JSON.stringify(syncMeta))}catch(e){}}
function syncCryptoOk(){return !!(crypto&&crypto.subtle&&crypto.getRandomValues)}
function b64(bytes){let bin='';new Uint8Array(bytes).forEach(b=>bin+=String.fromCharCode(b));return btoa(bin)}
function unb64(str){const bin=atob(str);const out=new Uint8Array(bin.length);
 for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out}
async function syncCodeWrapId(code){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('sync-code:'+normalizeTrialCode(code)));
 return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('').slice(0,32);}
async function deriveWrapKey(code,salt){
 const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(normalizeTrialCode(code)),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:210000,hash:'SHA-256'},
  base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
async function wrapDataKey(dekRaw,code){
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const kek=await deriveWrapKey(code,salt);
 const wrapped=await crypto.subtle.encrypt({name:'AES-GCM',iv},kek,dekRaw);
 return{salt:b64(salt),iv:b64(iv),wrappedKey:b64(wrapped)};}
async function unwrapDataKey(wrap,code){
 const kek=await deriveWrapKey(code,unb64(wrap.salt));
 return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(wrap.iv)},kek,unb64(wrap.wrappedKey)));}
async function encryptSyncState(state,dekRaw,wraps){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const dek=await crypto.subtle.importKey('raw',dekRaw,{name:'AES-GCM'},false,['encrypt']);
 const plain=new TextEncoder().encode(JSON.stringify({v:1,state:ensureSyncIds(state)}));
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},dek,plain);
 const firstWrap=Object.values(wraps)[0]||{};
 return{salt:firstWrap.salt||'',iv:b64(iv),ciphertext:b64(cipher),wraps,updatedAt:Date.now()};}
async function decryptSyncPayload(payload,codes){
 const wraps=payload.wraps||{};
 for(const code of codes.filter(Boolean)){
  const wrapId=await syncCodeWrapId(code);
  const wrap=wraps[wrapId];if(!wrap)continue;
  try{
   const dekRaw=await unwrapDataKey(wrap,code);
   const dek=await crypto.subtle.importKey('raw',dekRaw,{name:'AES-GCM'},false,['decrypt']);
   const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(payload.iv)},dek,unb64(payload.ciphertext));
   const parsed=JSON.parse(new TextDecoder().decode(plain));
   return{state:ensureSyncIds(parsed.state||parsed),dekRaw,usedCode:code};
  }catch(e){/* try next known code */}
 }
 return null;}
async function syncFetch(path,body){
 const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),12000);
 try{
  const r=await fetch(AI_ENDPOINT.replace(/\/$/,'')+path,{method:'POST',
   headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:ctl.signal});
  clearTimeout(t);return await r.json();
 }catch(e){clearTimeout(t);return null}}
function applySyncAccountInfo(d){
 if(!d)return;
 if(d.accountId)syncMeta.accountId=d.accountId;
 if(d.devicesUsed!==undefined)syncMeta.devicesUsed=d.devicesUsed;
 if(trialState&&(d.accountId||d.codeWrapId||d.devicesUsed!==undefined)){
  trialState={...trialState,accountId:d.accountId||trialState.accountId,
   codeWrapId:d.codeWrapId||trialState.codeWrapId,
   devicesUsed:d.devicesUsed!==undefined?d.devicesUsed:trialState.devicesUsed};
  saveTrial();}
 saveSyncMeta();}
function renderSyncStatus(){
 const el=$('syncBody');if(!el)return;
 const last=syncMeta.lastSyncedAt?new Date(syncMeta.lastSyncedAt).toLocaleString('en-PH',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'wala pa';
 const devices=syncMeta.devicesUsed||(trialState&&trialState.devicesUsed)||0;
 const label=demoMode?'Demo mode — dili ma-sync ang demo records.'
  :syncStatus==='syncing'?'Nag-sync…'
  :syncStatus==='synced'?'Synced ✓'
  :syncStatus==='offline'?'Offline — ma-sync ra pagbalik sa internet.'
  :syncStatus==='recovery'?'Naa kay synced records, pero kinahanglan ang daan nga code para ma-unlock dinhi. Ibutang sa ubos.'
  :syncStatus==='device-limit'?'Naabot na ang 3-device limit. Message sa Page para ma-reset ang devices.'
  :syncStatus==='unavailable'?'Dili available ang encrypted sync ani nga browser; local records ra usa.'
  :syncMeta.dirty?'Naa pay wala na-sync nga changes.':'Andam mo-sync.';
 el.innerHTML='<p class="hint">Ang samang code pwede gamiton sa hangtod <b>3 ka devices</b>. '
  +'Mo-appear didto ang imong records kay encrypted sync ni — ang server ciphertext ra ang tipigan, dili mabasa ang imong kwarta records.</p>'
  +'<div class="row"><span>Status</span><b>'+label+'</b></div>'
  +'<div class="row"><span>Devices</span><b>'+(devices?devices+' / 3':'— / 3')+'</b></div>'
  +'<div class="row" style="border:0"><span>Last synced</span><b>'+last+'</b></div>'
  +'<button class="cta" id="syncNowBtn" style="margin-top:12px">↻ Sync now</button>'
  +(syncStatus==='recovery'?'<div class="inline"><input id="syncOldCode" placeholder="Daan nga trial/Pro code" autocapitalize="characters" spellcheck="false"><button class="addbtn" id="syncRecoverBtn" style="font-size:15px;width:auto;padding:0 18px">Unlock</button></div>':'');
 const btn=$('syncNowBtn');if(btn)btn.onclick=()=>{buzz();syncNow('manual',true)};
 const rec=$('syncRecoverBtn');
 if(rec)rec.onclick=()=>{const old=normalizeTrialCode($('syncOldCode').value);
  if(old){try{localStorage.setItem('kasya-sync-prev-code',old)}catch(e){}syncNow('recovery',true)}};
}
function scheduleSync(){
 if(demoMode||tourSample)return;
 syncMeta.dirty=true;saveSyncMeta();
 if(syncStatus!=='syncing')syncStatus=navigator.onLine?'idle':'offline';
 renderSyncStatus();
 clearTimeout(syncTimer);
 syncTimer=setTimeout(()=>syncNow('save'),1200);}
async function syncNow(reason,manual){
 if(demoMode||tourSample){syncStatus=demoMode?'demo':syncStatus;renderSyncStatus();return false}
 if(!trialState||!trialState.code||!trialStatus(trialState).active)return false;
 if(!syncCryptoOk()){syncStatus='unavailable';renderSyncStatus();return false}
 if(!navigator.onLine){syncStatus='offline';syncMeta.dirty=true;saveSyncMeta();renderSyncStatus();return false}
 if(syncInFlight)return syncInFlight;
 syncInFlight=(async()=>{
  syncStatus='syncing';renderSyncStatus();
  try{
   for(let attempt=0;attempt<3;attempt++){
    const pull=await syncFetch('/api/sync/pull',{code:trialState.code,deviceId:deviceId()});
    if(!pull||!pull.ok){
     syncStatus=pull&&pull.reason==='device-limit'?'device-limit':'offline';
     if(pull)applySyncAccountInfo(pull);
     renderSyncStatus();return false;}
    applySyncAccountInfo(pull);
    let dekRaw=null,wraps={},remoteState=null;
    if(pull.payload){
     let prevCode='';try{prevCode=localStorage.getItem('kasya-sync-prev-code')||''}catch(e){}
     const decrypted=await decryptSyncPayload(pull.payload,[trialState.code,prevCode]);
     if(!decrypted){syncStatus='recovery';renderSyncStatus();return false}
     remoteState=decrypted.state;dekRaw=decrypted.dekRaw;wraps={...(pull.payload.wraps||{})};
     S=mergeSyncStates(S,remoteState);
     await save({sync:false});
    }else{
     S=ensureSyncIds(S);
    }
    const currentWrapId=await syncCodeWrapId(trialState.code);
    const needsPush=!pull.payload||syncMeta.dirty||!wraps[currentWrapId]
     ||JSON.stringify(ensureSyncIds(S))!==JSON.stringify(remoteState);
    if(!needsPush){
     syncMeta.version=pull.version;syncMeta.lastSyncedAt=Date.now();syncMeta.dirty=false;
     saveSyncMeta();syncStatus='synced';renderSyncStatus();render();return true;}
    if(!dekRaw)dekRaw=crypto.getRandomValues(new Uint8Array(32));
    if(!wraps[currentWrapId])wraps[currentWrapId]=await wrapDataKey(dekRaw,trialState.code);
    const payload=await encryptSyncState(S,dekRaw,wraps);
    const pushed=await syncFetch('/api/sync/push',{code:trialState.code,deviceId:deviceId(),
     baseVersion:pull.version||0,payload});
    if(pushed&&pushed.ok){
     applySyncAccountInfo(pushed);
     syncMeta.version=pushed.version;syncMeta.lastSyncedAt=Date.now();syncMeta.dirty=false;
     saveSyncMeta();syncStatus='synced';renderSyncStatus();render();
     if(manual)toast('Synced ✓');
     return true;}
    if(pushed&&pushed.reason==='version-conflict')continue; // pull+merge again
    syncStatus=pushed&&pushed.reason==='device-limit'?'device-limit':'offline';
    syncMeta.dirty=true;saveSyncMeta();renderSyncStatus();return false;
   }
   syncStatus='offline';renderSyncStatus();return false;
  }catch(e){
   syncStatus='offline';syncMeta.dirty=true;saveSyncMeta();renderSyncStatus();return false;
  }finally{syncInFlight=null}
 })();
 return syncInFlight;
}

/* ===== Trial gate: 7 days, code from the Page bot =====
   Validation order: Worker /api/trial/validate (KV revocation/expiry or
   HMAC-signed code) is authoritative when it answers ok/revoked/expired;
   unknown/unreachable/not-configured falls back to the bootstrap hash
   list in logic.js so the bot code also works offline. Same code =
   account key on up to 3 devices; records sync encrypted. */
let trialState=null;
function deviceId(){let id=null;try{id=localStorage.getItem('kasya-device-id')}catch(e){}
 if(!id){id=(crypto.randomUUID?crypto.randomUUID():'dev-'+Date.now()+'-'+Math.random().toString(36).slice(2));
  try{localStorage.setItem('kasya-device-id',id)}catch(e){}}return id}
try{trialState=JSON.parse(localStorage.getItem('kasya-trial')||'null')}catch(e){}
function saveTrial(){try{localStorage.setItem('kasya-trial',JSON.stringify(trialState))}catch(e){}}
async function redeemTrial(rawCode,referralInput){
 const code=normalizeTrialCode(rawCode);
 if(!code)return{ok:false,msg:'Ibutang una ang code, Pare.'};
 const prev=trialState;
 // Referral attribution: gate field wins, else stored ?ref= capture.
 // Server locks the earliest valid code; later changes are ignored.
 let referralCode=normalizeReferralCode(referralInput||'')||storedReferralCode();
 if(referralCode)try{localStorage.setItem('kasya-ref',referralCode)}catch(e){}
 if(navigator.onLine){
  try{
   const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),6000);
   const r=await fetch(AI_ENDPOINT.replace(/\/$/,'')+'/api/trial/validate',
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,deviceId:deviceId(),referralCode}),signal:ctl.signal});
   clearTimeout(t);
   if(r.ok){const d=await r.json();
    if(d.ok){
     const prevCode=prev&&prev.code?prev.code:'';
     const prevAccount=(prev&&prev.accountId)||syncMeta.accountId||'';
     if(prevCode&&prevCode!==code)try{localStorage.setItem('kasya-sync-prev-code',prevCode)}catch(e){}
     if(demoMode||(prevAccount&&d.accountId&&prevAccount!==d.accountId)){
      // Never merge demo or another account's local records into this account.
      S={entries:[],bills:[],goals:[],opening:{Cash:0,GCash:0,BPI:0},payday:15,name:'',onboarded:false,syncUpdatedAt:0,scalarUpdatedAt:0,resetAt:0};
      demoMode=false;try{localStorage.removeItem('kasya-demo')}catch(e){}
      syncMeta={accountId:d.accountId||'',version:0,lastSyncedAt:0,dirty:false,devicesUsed:d.devicesUsed||0};
      idb.set('state',JSON.stringify(S));
     }
     trialState={...activateTrial(code,Date.now(),d.days||(d.plan==='pro'?PRO_DAYS:TRIAL_DAYS),'worker',d.expiresAt,d.plan==='pro'?'pro':'trial'),
      accountId:d.accountId||'',codeWrapId:d.codeWrapId||'',devicesUsed:d.devicesUsed||0};
     saveTrial();applySyncAccountInfo(d);return{ok:true,plan:trialState.plan}}
    if(d.reason==='revoked')return{ok:false,msg:'Dili na valid kana nga code. Message sa Page para sa bag-o.'};
    if(d.reason==='expired')return{ok:false,msg:'Expired na kana nga code. Message sa Page para sa bag-ong code.'};
    if(d.reason==='device-limit')return{ok:false,msg:'Naabot na ang 3-device limit ani nga code, Pare. Gamita usa sa imong registered devices, o message sa Page para ma-reset ang devices.'};
    if(d.reason==='kv-not-configured'||d.reason==='unknown'){
     /* Migration: shared bootstrap codes are REVOKED once the Worker
        reports uniqueCodes (KV bound). Before that, bootstrap keeps
        the gate working; after, only unique account codes pass. */
     try{const h=await (await fetch(AI_ENDPOINT.replace(/\/$/,'')+'/health')).json();
      if(h.uniqueCodes)return{ok:false,msg:'Dili na valid ang daan nga shared code. Message sa Page: “KASYA TRIAL” para sa imong unique code.'};}catch(e){}
    }
    /* reason unknown: fall through to bootstrap list */
   }
  }catch(e){/* offline/unreachable: bootstrap list below */}
 }
 if(prev&&trialStatus(prev).expired&&prev.codeHash===trialCodeHash(code)&&prev.plan!=='pro')
  return{ok:false,msg:'Expired na kana nga trial code. Mag-Pro na lang, Pare — scan ang QR sa ubos.'};
 if(isBootstrapProCode(code)){
  trialState=activateTrial(code,Date.now(),PRO_DAYS,'local',0,'pro');saveTrial();return{ok:true,plan:'pro'};
 }
 if(isBootstrapTrialCode(code)){
  trialState=activateTrial(code,Date.now(),TRIAL_DAYS,'local');saveTrial();return{ok:true,plan:'trial'};
 }
 return{ok:false,msg:'Sayop ang code. I-check ang spelling, o message sa Page: “KASYA TRIAL” / “KASYA PRO”.'};
}
function showTrialGate(expired){
 $('app').classList.add('hidden');$('tabbar').classList.add('hidden');
 $('welcome').classList.add('hidden');$('setup').classList.add('hidden');
 $('gatePro').classList.toggle('hidden',!expired);
 if(expired){$('trialTitle').textContent='Human na ang trial 🌿';
  $('trialMsg').textContent='Dili na ma-open ang KASYA hangtod mag-Pro ka. Ibutang ang imong Pro code, o bayad ₱49 via GCash QR sa ubos.';}
 $('trialGate').classList.remove('hidden');
 setTimeout(()=>$('trialCode').focus({preventScroll:true}),350);
}
async function unlockWithCode(inputEl,errEl,btn){
 btn.disabled=true;const old=btn.textContent;btn.textContent='Nag-check…';
 const res=await redeemTrial(inputEl.value,$('trialRef')?$('trialRef').value:'');
 btn.disabled=false;btn.textContent=old;
 if(!res.ok){if(errEl)errEl.textContent=res.msg;else toast(res.msg);buzz();return false}
 if(errEl)errEl.textContent='';
 $('trialGate').classList.add('hidden');
 const daysLeft=trialStatus(trialState).daysLeft;
 toast(trialState&&trialState.plan==='pro'?'Pro unlocked! '+daysLeft+' ka adlaw ⭐':'Trial unlocked! '+daysLeft+' ka adlaw 🌿');
 await syncNow('redeem');
 loadRewards();flushSukiQueue();
 if(S.onboarded)enterApp();else showWelcome();
 return true;
}
$('trialBtn').onclick=()=>unlockWithCode($('trialCode'),$('trialErr'),$('trialBtn'));
$('trialCode').addEventListener('keydown',e=>{if(e.key==='Enter')$('trialBtn').click()});
$('trialBtn2').onclick=()=>unlockWithCode($('trialCode2'),null,$('trialBtn2'));
async function startApp(){
 if(!trialStatus(trialState).active){showTrialGate(!!(trialState&&trialStatus(trialState).expired));return}
 await syncNow('load');
 if(S.onboarded)enterApp();else showWelcome();
}
(async()=>{applyTheme(dark?'dark':'light');await idb.open();const raw=await idb.get('state');if(raw)try{S={...S,...JSON.parse(raw)}}catch(e){}
 captureReferralFromUrl();
 const urlCode=normalizeTrialCode(new URLSearchParams(location.search).get('code')||localStorage.getItem('kasya-pending-code'));
 if(!urlCode&&new URLSearchParams(location.search).get('ref'))history.replaceState(null,'',location.pathname);
 if(urlCode&&!trialStatus(trialState).active){
  /* Deep link (?code=): auto-fill + auto-redeem on THIS device/browser.
     Keep the code visible in the field and show the exact error if it
     fails (device limit, expired, offline) so the user is
     never stuck at a blank gate; strip the URL only after success. */
  showTrialGate(!!(trialState&&trialStatus(trialState).expired));
  $('trialCode').value=urlCode;
  const ok=await unlockWithCode($('trialCode'),$('trialErr'),$('trialBtn'));
  if(ok){try{localStorage.removeItem('kasya-pending-code')}catch(e){}history.replaceState(null,'',location.pathname)}
 }else{
  if(urlCode){try{localStorage.removeItem('kasya-pending-code')}catch(e){}history.replaceState(null,'',location.pathname)}
  await startApp();
 }
 if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js?v=14',{updateViaCache:'none'})})();
