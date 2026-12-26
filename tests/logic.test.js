const {parseNote,balances,availableToday}=require('../docs/logic.js');const assert=require('assert');
let e=parseNote('Lunch 150, gas 500, nagpautang ko kang Mark 1000');
assert.strictEqual(e.length,3);assert.strictEqual(e[2].kind,'lend');assert.strictEqual(e[2].person,'Mark');
assert.strictEqual(parseNote('sweldo 20000 GCash')[0].kind,'income');
assert.strictEqual(parseNote('internet bill 1699')[0].kind,'bill');
assert.strictEqual(balances(e,{Cash:4549}).Cash,4549-150-500-1000);
let a=availableToday([],{Cash:3000},[{name:'Internet',amount:1500,paid:false}],15,new Date(2026,11,10));
assert.strictEqual(a.reserved,1500);assert.ok(a.perDay>0);
console.log('5/5 pass');
