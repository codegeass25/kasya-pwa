const $=id=>document.getElementById(id);
let db;const idb={open:()=>new Promise(r=>{const q=indexedDB.open('kasya',1);q.onupgradeneeded=()=>q.result.createObjectStore('kv');q.onsuccess=()=>{db=q.result;r()};q.onerror=()=>r()}),
get:k=>new Promise(r=>{if(!db)return r(localStorage.getItem(k));const q=db.transaction('kv').objectStore('kv').get(k);q.onsuccess=()=>r(q.result);q.onerror=()=>r(null)}),
set:(k,v)=>{localStorage.setItem(k,v);if(db)db.transaction('kv','readwrite').objectStore('kv').put(v,k)}};
let S={entries:[],bills:[],goals:[],opening:{Cash:0,GCash:0,BPI:0},payday:15,name:''};
let pending=[];
const buzz=()=>{try{navigator.vibrate&&navigator.vibrate(12)}catch(e){}};
const toast=m=>{const el=$('toast');if(el){el.textContent=m;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2200)}buzz()};
const empty=(ic,m)=>`<div class="empty"><b>${ic}</b>${m}</div>`;
const peso=n=>'₱'+Math.round(n).toLocaleString('en-PH');
async function save(){idb.set('state',JSON.stringify(S));render()}
function render(){
 const a=availableToday(S.entries,S.opening,S.bills,S.payday);
 $('avail').textContent=peso(a.perDay);
 $('availInfo').textContent=`Total ${peso(a.total)} · Bills reserved ${peso(a.reserved)} · ${a.days} days to payday`;
 const b=balances(S.entries,S.opening);
 $('wallets').innerHTML=Object.entries(b).map(([k,v])=>`<div class="row"><span>${k}</span><b>${peso(v)}</b></div>`).join('');
 $('bills').innerHTML=S.bills.map((x,i)=>`<div class="row"><span>${x.name}</span><span>${peso(x.amount)} <button style="width:auto;padding:6px" onclick="payBill(${i})">${x.paid?'✓ Paid':'Pay'}</button></span></div>`).join('')||empty('🧾','Wala pang bill.<br>Mag-add sa ubos.');
 $('goals').innerHTML=S.goals.map(g=>{const saved=S.entries.filter(e=>e.kind==='save').reduce((s,e)=>s+e.amount,0);const pct=Math.min(100,saved/g.amount*100);return `<div>${g.name} <b>${peso(saved)}</b> / ${peso(g.amount)}<div class="barwrap"><div class="bar" style="width:${pct}%"></div></div></div>`}).join('')||empty('🎯','Wala pang goal.<br>Simulan ang ipon.');
 const debts=S.entries.filter(e=>['lend','borrow'].includes(e.kind));
 $('debts').innerHTML=debts.map(e=>`<div class="row"><span>${e.kind==='lend'?'Pinautang':'Inutang'} ${e.person||''}</span><b>${peso(e.amount)}</b></div>`).join('')||empty('🎉','Walang utang.<br>Maayo kaayo, Pare!');
 $('records').innerHTML=[...S.entries].reverse().slice(0,30).map(e=>`<div class="row"><span>${e.title} <span class="pill">${e.kind}</span></span><b>${peso(e.amount)}</b></div>`).join('')||empty('📋','Wala pang records.<br>Isulat ang una mong money note.');
 const spend=S.entries.filter(e=>e.kind==='expense').reduce((s,e)=>s+e.amount,0);
 const inc=S.entries.filter(e=>e.kind==='income').reduce((s,e)=>s+e.amount,0);
 $('insights').innerHTML=`<div class="row"><span>Income</span><b>${peso(inc)}</b></div><div class="row"><span>Spending</span><b>${peso(spend)}</b></div><div class="row"><span>Records</span><b>${S.entries.length}</b></div><p>${spend>inc&&inc?'⚠️ Mas malaki gastos kaysa kita.':'✅ Ayos ang takbo, Pare!'}</p>`;
}
window.payBill=i=>{S.bills[i].paid=!S.bills[i].paid;save()};
document.querySelectorAll('nav button').forEach(btn=>btn.onclick=()=>{buzz();document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b===btn));['home','money','insights','settings'].forEach(t=>$('tab-'+t).classList.toggle('hidden',t!==btn.dataset.tab));scrollTo({top:0,behavior:'smooth'})});
$('parseBtn').onclick=()=>{pending=parseNote($('note').value);
 $('review').innerHTML=pending.length?pending.map(e=>`<div class="row"><span>${e.title} <span class="pill">${e.kind} · ${e.wallet}${e.person?' · '+e.person:''}</span></span><b>${peso(e.amount)}</b></div>`).join(''):'Walang naintindihan. Subukan: "Lunch 150"';
 $('saveBtn').classList.toggle('hidden',!pending.length)};
$('saveBtn').onclick=()=>{S.entries.push(...pending);pending=[];$('note').value='';$('review').innerHTML='';toast('✓ Saved!');$('saveBtn').classList.add('hidden');save()};
$('addBill').onclick=()=>{if($('billAmt').value){S.bills.push({name:$('billName').value||'Bill',amount:+$('billAmt').value,paid:false});save()}};
$('addGoal').onclick=()=>{if($('goalAmt').value){S.goals.push({name:$('goalName').value||'Goal',amount:+$('goalAmt').value});save()}};
$('saveSetup').onclick=()=>{S.name=$('name').value;S.payday=+$('payday').value||15;S.opening={Cash:+$('openCash').value||0,GCash:+$('openGCash').value||0,BPI:+$('openBPI').value||0};save();toast('Saved ✓')};
$('demoBtn').onclick=()=>{S={entries:parseNote('Lunch 150'),bills:[{name:'Internet',amount:1699,paid:false}],goals:[{name:'Emergency',amount:10000}],opening:{Cash:4549,GCash:1250,BPI:8000},payday:15,name:'Angel'};save()};
$('proBtn').onclick=()=>$('proMsg').textContent='Salamat! Mag-message sa What If Pinoy Stories Page: "KASYA Pro" para sa GCash instructions.';
$('exportBtn').onclick=()=>{const csv='date,title,kind,amount,wallet\n'+S.entries.map(e=>[e.date,e.title,e.kind,e.amount,e.wallet].join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='kasya.csv';a.click()};
$('clearBtn').onclick=()=>{if(confirm('Burahin lahat?')){S={entries:[],bills:[],goals:[],opening:{Cash:0,GCash:0,BPI:0},payday:15,name:''};save()}};
let deferred;addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e});
$('installBtn').onclick=()=>deferred?deferred.prompt():toast('Browser menu → Add to Home Screen');
(async()=>{await idb.open();const raw=await idb.get('state');if(raw)try{S=JSON.parse(raw)}catch(e){}render();
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js')})();
