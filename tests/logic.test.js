const {parseNote,balances,availableToday}=require('../docs/logic.js');const assert=require('assert');
let e=parseNote('Lunch 150, gas 500, nagpautang ko kang Mark 1000');
assert.strictEqual(e.length,3);assert.strictEqual(e[2].kind,'lend');assert.strictEqual(e[2].person,'Mark');
assert.strictEqual(parseNote('sweldo 20000 GCash')[0].kind,'income');
assert.strictEqual(parseNote('internet bill 1699')[0].kind,'bill');
assert.strictEqual(balances(e,{Cash:4549}).Cash,4549-150-500-1000);
let a=availableToday([],{Cash:3000},[{name:'Internet',amount:1500,paid:false}],15,new Date(2026,11,10));
assert.strictEqual(a.reserved,1500);assert.ok(a.perDay>0);
console.log('5/5 pass');
let w=parseNote('Lunch 1000, gasolina 500, Lottery Ticket Win 10000');
assert.strictEqual(w[2].kind,'income');assert.strictEqual(w[2].direction,'in');assert.strictEqual(w[2].category,'Income');
assert.strictEqual(parseNote('nakadaog ko 5000')[0].direction,'in');
assert.strictEqual(parseNote('refund Shopee 350 GCash')[0].kind,'income');
console.log('lottery win fix pass');
// No commas required: flowing Bisaya/Tagalog/English, spaces, ug/at/and, line breaks
let f=parseNote('nakadawat kog sweldo 20000 GCash nipalit kog bugas 500 ug nagpautang ko kang Pare 1000');
assert.strictEqual(f.length,3);
assert.deepStrictEqual(f.map(e=>[e.amount,e.kind,e.direction,e.wallet]),
 [[20000,'income','in','GCash'],[500,'expense','out','Cash'],[1000,'lend','out','Cash']]);
assert.strictEqual(f[1].category,'Food');assert.strictEqual(f[2].person,'Pare');
assert.strictEqual(parseNote('Lunch 150 gas 500 nagpautang ko kang Mark 1000').length,3);
assert.strictEqual(parseNote('nakadawat kog sweldo 20000 GCash\nnipalit kog bugas 500\nnagpautang ko kang Pare 1000').length,3);
assert.strictEqual(parseNote('bayad tubig 800 at pamasahe 100 and kaon 250').length,3);
let d=parseNote('sweldo 20k GCash bayad kuryente 1500 due 28 kaon 200');
assert.strictEqual(d.length,3);assert.strictEqual(d[0].amount,20000);assert.strictEqual(d[1].due,'28');
assert.strictEqual(parseNote('Lunch 1,000 gasolina 500 Lottery Ticket Win 10000')[0].amount,1000);
assert.strictEqual(parseNote('nipalit kog 2 ka bugas 500 ug load 50')[0].amount,500);
assert.strictEqual(parseNote('nagpautang 1000 kang Pare nipalit kog bugas 500')[0].amount,1000);
console.log('no-comma flowing note pass');
