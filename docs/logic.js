// KASYA parser: Tagalog/Bisaya/English money notes
const WALLETS=['GCash','Cash','BPI','Maya','Bank'];
function parseAmount(s){const m=s.replace(/,/g,'').match(/(?:₱|php|p)?\s*(\d+(?:\.\d+)?)\s*(k)?/i);if(!m)return null;let v=parseFloat(m[1]);if(m[2])v*=1000;return v}
function parseNote(text){
 const parts=text.split(/[,;\n]| at | ug | and /i).map(x=>x.trim()).filter(Boolean);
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
  const title=p.replace(/(?:₱|php)?\s*\d[\d,]*(?:\.\d+)?k?/i,'').trim()||kind;
  return {id:Date.now()+Math.random(),title,kind,category,direction,due,amount:amt,wallet,person,date:new Date().toISOString().slice(0,10)};
 }).filter(Boolean);
}
function balances(entries,opening={Cash:0,GCash:0,BPI:0}){
 const b={...opening};
 for(const e of entries){
  if(!(e.wallet in b))b[e.wallet]=0;
  if(['income','borrow','collect'].includes(e.kind))b[e.wallet]+=e.amount;
  else if(['expense','lend','repay','bill','save'].includes(e.kind))b[e.wallet]-=e.amount;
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
if(typeof module!=='undefined')module.exports={parseNote,balances,availableToday,parseAmount};
