// EMERGENCY OFFLINE fallback parser ONLY. When online, KASYA AI (Worker)
// decides kind/category/Cash In-Out — never these hardcoded rules.
const WALLETS=['GCash','Cash','BPI','Maya','Bank'];
function parseAmount(s){
 const src=String(s||'');
 const re=/(?:₱|php\s*)?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k)?\b/gi;
 for(const m of src.matchAll(re)){
  const v=parseFloat(m[1].replace(/,/g,''))*(m[2]?1000:1);
  const before=src.slice(Math.max(0,m.index-18),m.index).toLowerCase();
  const after=src.slice(m.index+m[0].length,m.index+m[0].length+16).toLowerCase();
  if(!m[2]&&v<=31&&/(due(?:\s+sa)?|ika-?|petsa(?:ng)?|on\s+the)\s*$/.test(before))continue;
  if(v<=20&&/^\s*(ka|pcs?|pieces?|x\b|kilo|kg\b)/.test(after))continue;
  if(v>0)return v;
 }
 return null;
}
// Split a flowing note into one segment per amount — commas are NOT required.
// "nakadawat kog sweldo 20000 GCash nipalit kog bugas 500 ug nagpautang ko kang Pare 1000"
// -> 3 segments. Trailing wallet/person/due after an amount stays with that entry.
function splitNote(text){
 const src=String(text||'');
 const re=/(?:₱|php\s*)?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k)?\b/gi;
 const ms=[...src.matchAll(re)].filter(m=>{
  const val=parseFloat(m[1].replace(/,/g,''))*(m[2]?1000:1);
  const before=src.slice(Math.max(0,m.index-18),m.index).toLowerCase();
  const after=src.slice(m.index+m[0].length,m.index+m[0].length+16).toLowerCase();
  if(!m[2]&&val<=31&&/(due(?:\s+sa)?|ika-?|petsa(?:ng)?|on\s+the)\s*$/.test(before))return false; // due day, not money
  if(val<=20&&/^\s*(ka|pcs?|pieces?|x\b|kilo|kg\b)/.test(after))return false; // count, e.g. "2 ka bugas 500"
  return val>0;
 });
 const parts=[];let start=0;
 ms.forEach((m,i)=>{
  let end=m.index+m[0].length;
  const limit=i+1<ms.length?ms[i+1].index:src.length;
  // amount-first note ("500 lunch ..."): take the following words as its label
  if(!/[a-z]/i.test(src.slice(start,m.index))){
   const t=src.slice(end,limit).match(/^\s*[a-z]+(?:\s+(?!ug\b|at\b|and\b)[a-z]+)*/i);
   if(t)end+=t[0].length;
  }
  // trailing descriptors belong to this entry: wallet, person, due day, "pesos"
  for(;;){
   const rest=src.slice(end,limit);
   const t=rest.match(/^\s*(?:pesos?|php)\b/i)
    ||rest.match(/^\s*(?:(?:sa|via|through|using|gamit(?:\s+ang)?)\s+)?(?:gcash|cash|bpi|maya|bank)\b/i)
    ||rest.match(/^\s*(?:kang|kay|para\s+kang|para\s+kay)\s+[A-Z][a-z]+/)
    ||rest.match(/^\s*(?:due(?:\s+sa)?|ika-?)\s*\d{1,2}\b/i);
   if(!t)break;end+=t[0].length;
  }
  const seg=src.slice(start,end).replace(/^[\s,;.\n]+|[\s,;.\n]+$/g,'')
   .replace(/^(?:ug|at|and)\s+/i,'').replace(/\s+(?:ug|at|and)$/i,'').trim();
  if(seg)parts.push(seg);
  start=end;
 });
 return parts;
}
function parseNote(text){
 const parts=splitNote(text);
 return parts.map(p=>{
  const low=p.toLowerCase(); const amt=parseAmount(p); if(!amt)return null;
  let kind='expense';
  if(/sweldo|salary|payday|income|kita|bonus|allowance|win|won|daog|nakadaog|nanalo|panalo|prize|premyo|refund|rebate|cashback|reward|jackpot|lottery|lotto|swertres|gift|regalo|natanggap|nadawat|received|earning|kitaon/.test(low))kind='income';
  else if(/nagpautang|pinautang|pahiram|pinahiram|lend|lent/.test(low))kind='lend';
  else if(/nangutang|borrow|hiniram/.test(low))kind='borrow';
  else if(/bayad.*utang|nagbayad|repay|paid.*debt/.test(low))kind='repay';
  else if(/singil|collect|nabayaran ako|gibayaran/.test(low))kind='collect';
  else if(/bill|kuryente|tubig|internet|rent|upa|due/.test(low))kind='bill';
  else if(/save|ipon|tigom|goal/.test(low))kind='save';
  else if(/transfer|lipat|send.*gcash|padala/.test(low))kind='transfer';
  const wallet=WALLETS.find(w=>low.includes(w.toLowerCase()))||'Cash';
  const CATS=[['Income',/sweldo|salary|bonus|allowance|kita|win|won|daog|nakadaog|nanalo|panalo|prize|premyo|refund|rebate|cashback|reward|jackpot|lottery|lotto|swertres|gift|regalo|natanggap|nadawat|received/],['Food',/lunch|dinner|breakfast|kaon|pagkaon|food|rice|bugas|grocer|palengke|ulam|snack|kape|coffee/],
   ['Transport',/gas|gasolina|jeep|tricycle|taxi|grab|pamasahe|fare|toll|parking/],
   ['Bills',/bill|kuryente|electric|tubig|water|internet|wifi|rent|upa|load|subscription/],
   ['Shopping',/shopee|lazada|cod|order|palit|bili|shopping|damit|sapatos/],
   ['Health',/tambal|medicine|pharmacy|hospital|doctor|checkup|vitamin/],
   ['Family',/padala|mama|papa|anak|pamilya|tuition|school|baon/],
   ['Income',/sweldo|salary|bonus|allowance|kita/],['Debt',/utang|pautang|pahiram|hiram|singil/],
   ['Savings',/ipon|tigom|save|goal/]];
  const category=(CATS.find(([,re])=>re.test(low))||['Other'])[0];
  const direction=['income','borrow','collect'].includes(kind)?'in':'out';
  const due=(low.match(/due\s*(?:sa\s*)?(\d{1,2})/)||low.match(/(?:ika-?|on\s+the\s+)(\d{1,2})/)||[])[1]||'';
  const person=(p.match(/kang\s+([A-Z][a-z]+)/)||p.match(/kay\s+([A-Z][a-z]+)/)||[])[1]||'';
  let title=p;
  for(const m of p.matchAll(/(?:₱|php\s*)?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k)?\b/gi)){
   if(parseFloat(m[1].replace(/,/g,''))*(m[2]?1000:1)===amt){title=p.slice(0,m.index)+p.slice(m.index+m[0].length);break}
  }
  title=title.replace(/^[\s,;.]+|[\s,;.]+$/g,'').replace(/\s+/g,' ').trim()||kind;
  const ts=Date.now();return {id:'e-'+ts+'-'+Math.random().toString(36).slice(2),createdAt:ts,updatedAt:ts,title,kind,category,direction,due,amount:amt,wallet,person,date:new Date().toISOString().slice(0,10)};
 }).filter(Boolean);
}
function balances(entries,opening={Cash:0,GCash:0,BPI:0}){
 const b={...opening};
 for(const e of entries){
  if(!(e.wallet in b))b[e.wallet]=0;
  if(e.direction==='in')b[e.wallet]+=e.amount;
  else if(e.direction==='out')b[e.wallet]-=e.amount;
 }
 return b;
}
function availableToday(entries,opening,bills=[],paydayDay=15,now=new Date()){
 const total=Object.values(balances(entries,opening)).reduce((a,c)=>a+c,0);
 const reserved=bills.filter(x=>!x.paid).reduce((a,c)=>a+c.amount,0);
 let next=new Date(now.getFullYear(),now.getMonth(),paydayDay);
 if(next<=now)next=new Date(now.getFullYear(),now.getMonth()+1,paydayDay);
 const days=Math.max(1,Math.ceil((next-now)/864e5));
 return {total,reserved,days,perDay:Math.max(0,Math.floor((total-reserved)/days))};
}

/* ===== Trial access (7 days) =====
   Soft marketing gate, not security: the authoritative check is the
   Cloudflare Worker (/api/trial/validate — KV lookup or HMAC-signed
   code). The hash list below is only a bootstrap so the bot's shared
   campaign code works before/without the Worker, and offline.
   The raw code is kept only on the user's own device (localStorage)
   because it is the account key for rewards + encrypted sync.
   Rotate: issue a new code (Worker /api/trial/generate or
   tools/generate-trial-codes.mjs), update the bot reply + this list,
   or revoke the old code in Worker KV (trial:<CODE> {"revoked":true}). */
const TRIAL_DAYS=7;
const TRIAL_CODE_HASHES=['0cdc8efe8de52730367b8e04ccec06e3','ad929558ac5efb138d48983c1e480c37'];
const PRO_DAYS=30;
const PRO_CODE_HASHES=['bb399b5eacef38d76e1fa0f2b2d72bd6'];
function normalizeTrialCode(c){return String(c||'').trim().toUpperCase().replace(/\s+/g,'')}
// cyrb53 (public domain) double-seeded — obfuscation for the bootstrap list
function trialCodeHash(code){
 const s=normalizeTrialCode(code);let out='';
 for(const seed of [7,131]){
  let h1=0xdeadbeef^seed,h2=0x41c6ce57^seed;
  for(let i=0;i<s.length;i++){const ch=s.charCodeAt(i);
   h1=Math.imul(h1^ch,2654435761);h2=Math.imul(h2^ch,1597334677);}
  h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
  h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
  out+=(h2>>>0).toString(16).padStart(8,'0')+(h1>>>0).toString(16).padStart(8,'0');
 }
 return out;
}
function isBootstrapTrialCode(code){return TRIAL_CODE_HASHES.includes(trialCodeHash(code))}
function isBootstrapProCode(code){return PRO_CODE_HASHES.includes(trialCodeHash(code))}
// state: {codeHash,activatedAt,expiresAt,source} | null
function trialStatus(state,now=Date.now()){
 if(!state||!state.expiresAt)return{active:false,expired:false,daysLeft:0,expiresAt:0};
 const ms=state.expiresAt-now;
 return{active:ms>0,expired:ms<=0,daysLeft:Math.max(0,Math.ceil(ms/864e5)),expiresAt:state.expiresAt};
}
function activateTrial(code,now=Date.now(),days=TRIAL_DAYS,source='local',expiresAt,plan='trial'){
 // Raw code is kept locally (this device only): it is the account key
 // for rewards + encrypted sync (same code, up to 3 devices).
 return{code:normalizeTrialCode(code),codeHash:trialCodeHash(code),plan,activatedAt:now,
  expiresAt:expiresAt&&expiresAt>now?expiresAt:now+days*864e5,source};
}

/* ===== Plano A rewards (referral + suki) helpers ===== */
function normalizeReferralCode(c){
 const s=String(c||'').trim().toUpperCase().replace(/\s+/g,'');
 return /^KREF-[A-Z2-9]{8}$/.test(s)?s:'';
}
function referralLink(ref){const r=normalizeReferralCode(ref);
 return r?'https://kasya.mdmsportal.uk/?ref='+r:''}
function referralShareText(ref){const r=normalizeReferralCode(ref);
 return 'Pare, sulayi ang KASYA — isulat lang nimo imong kita ug gasto, si KASYA AI na mo-sort. '
  +'7-day free trial dinhi: '+referralLink(r)
  +' (referral code '+r+'). Kung mag-Pro ka una nga higayon, +7 days ka.'}


/* ===== Account sync merge (pure; used before push / after pull) =====
   Same code = account on up to 3 devices. Records are encrypted on
   the client; this merge runs locally on plaintext states only.
   Entries/bills/goals union by stable id; scalars last-write-wins by
   scalarUpdatedAt; clear-all writes a resetAt tombstone that filters
   items created at/before it, so cleared records cannot resurrect
   from another device, while items created after the reset survive. */
function syncHash(str){
 let h1=0xdeadbeef,h2=0x41c6ce57;const s=String(str);
 for(let i=0;i<s.length;i++){const ch=s.charCodeAt(i);
  h1=Math.imul(h1^ch,2654435761);h2=Math.imul(h2^ch,1597334677);}
 h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
 h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
 return (h2>>>0).toString(16).padStart(8,'0')+(h1>>>0).toString(16).padStart(8,'0');}
function legacyItemId(kind,item,occurrence){
 const base=kind==='entry'
  ?[item.title,item.kind,item.amount,item.wallet,item.person,item.category,item.direction,item.date].join('|')
  :[item.name,item.amount].join('|');
 return 'legacy-'+kind+'-'+syncHash(base)+'-'+occurrence;}
function ensureSyncIds(state){
 const out={...(state||{})};
 out.entries=Array.isArray(out.entries)?out.entries:[];
 out.bills=Array.isArray(out.bills)?out.bills:[];
 out.goals=Array.isArray(out.goals)?out.goals:[];
 out.opening=out.opening&&typeof out.opening==='object'?out.opening:{Cash:0,GCash:0,BPI:0};
 const seen={};
 const assign=(kind,items)=>items.map(item=>{
  const it={...item};
  if(it.id===undefined||it.id===null||it.id===''){
   const probe=legacyItemId(kind,it,0);
   const occ=seen[probe]||0;seen[probe]=occ+1;
   it.id=legacyItemId(kind,it,occ);}
  it.id=String(it.id);
  it.createdAt=+it.createdAt||0;
  it.updatedAt=+it.updatedAt||it.createdAt||0;
  return it;});
 out.entries=assign('entry',out.entries);
 out.bills=assign('bill',out.bills);
 out.goals=assign('goal',out.goals);
 out.payday=+out.payday||15;out.name=out.name||'';out.onboarded=!!out.onboarded;
 out.syncUpdatedAt=+out.syncUpdatedAt||0;
 out.scalarUpdatedAt=+out.scalarUpdatedAt||out.syncUpdatedAt||0;
 out.resetAt=+out.resetAt||0;
 return out;}
function mergeSyncItems(a,b,resetAt){
 const byId=new Map();
 for(const item of [...a,...b]){
  if(resetAt&&item.createdAt<=resetAt)continue; // cleared by tombstone
  const prev=byId.get(item.id);
  if(!prev||item.updatedAt>=prev.updatedAt)byId.set(item.id,item);}
 return [...byId.values()].sort((x,y)=>
  (x.createdAt-y.createdAt)||String(x.id).localeCompare(String(y.id)));}
function mergeSyncStates(local,remote){
 const a=ensureSyncIds(local),b=ensureSyncIds(remote);
 const resetAt=Math.max(a.resetAt,b.resetAt);
 const scalarWinner=b.scalarUpdatedAt>a.scalarUpdatedAt?b:a;
 return{
  entries:mergeSyncItems(a.entries,b.entries,resetAt),
  bills:mergeSyncItems(a.bills,b.bills,resetAt),
  goals:mergeSyncItems(a.goals,b.goals,resetAt),
  opening:{...scalarWinner.opening},
  payday:scalarWinner.payday,name:scalarWinner.name,
  onboarded:scalarWinner.onboarded,
  syncUpdatedAt:Math.max(a.syncUpdatedAt,b.syncUpdatedAt,resetAt),
  scalarUpdatedAt:scalarWinner.scalarUpdatedAt,
  resetAt};}
function emptySyncState(now=Date.now()){
 return{entries:[],bills:[],goals:[],opening:{Cash:0,GCash:0,BPI:0},
  payday:15,name:'',onboarded:false,syncUpdatedAt:now,
  scalarUpdatedAt:now,resetAt:now};}

/* ===== Guided tour (Bisaya, note-only) =====
   Coach-mark steps shown after onboarding. The user only writes a note;
   KASYA AI sorts Cash In/Out, category and wallet. */
const TOUR_STEPS=[
 {target:'note',tab:'home',icon:'✍️',title:'Isulat ra dinhi, Pare',
  body:'Mao ra ni imong trabaho: isulat ang nahitabo sama sa chat. Bisaya, Tagalog o English — walay comma kinahanglan. Pananglitan: “nakadawat kog sweldo 20000 GCash nipalit kog bugas 500”.'},
 {target:'parseBtn',tab:'home',icon:'🤖',title:'Pindota, si AI na bahala',
  body:'Si KASYA AI mo-sort tanan: Cash In ba o Cash Out, unsa nga category, ug asa nga wallet (Cash, GCash, BPI). Dili naka magpili og category.'},
 {target:'reviewWrap',tab:'home',icon:'👀',title:'I-check, dayon I-save',
  body:'Tan-awa ang gi-sort ni AI — ingon ani ang sample. Kung sakto, pindota ang “I-save”. Human ana, updated na imong kwarta.'},
 {target:'heroCard',tab:'home',icon:'🌿',title:'Available today',
  body:'Kini ang luwas nimo gastuhon karong adlawa hangtod sa sunod payday. Automatic ni ma-update kada note nimo.'},
 {target:'walletsCard',tab:'home',icon:'👛',title:'Imong wallets',
  body:'Dinhi makita ang nahabilin sa Cash, GCash ug BPI. Si AI na mo-deduct o mo-dugang base sa imong note.'},
 {target:'trialCard',tab:'settings',icon:'⭐',title:'Trial ug Pro',
  body:'7 ka adlaw libre ang trial. Ang samang code pwede gamiton sa hangtod 3 ka devices ug mo-sync ang records. Human ana, KASYA Pro ₱49/month ra via GCash QR dinhi sa Settings. Human na, Pare! Isulat na ang una mong note. 🌿'}
];

if(typeof module!=='undefined')module.exports={parseNote,splitNote,balances,availableToday,parseAmount,TRIAL_DAYS,PRO_DAYS,normalizeTrialCode,trialCodeHash,isBootstrapTrialCode,isBootstrapProCode,trialStatus,activateTrial,normalizeReferralCode,referralLink,referralShareText,ensureSyncIds,mergeSyncStates,emptySyncState,TOUR_STEPS};
