// Generate bootstrap trial codes + hashes for docs/logic.js TRIAL_CODE_HASHES.
// Usage: node tools/generate-trial-codes.mjs [count] [prefix]
// Put ONE code in the Page bot instant reply (TRIAL-BOT-SETUP.md);
// keep the rest private for manual giving / rotation.
import {randomBytes} from 'crypto';
import {createRequire} from 'module';
const require=createRequire(import.meta.url);
const logic=require('../docs/logic.js');
const count=Math.min(50,Math.max(1,+process.argv[2]||5));
const prefix=(process.argv[3]||'KAHOY7').toUpperCase();
const alpha='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
for(let i=0;i<count;i++){
 const suffix=[...randomBytes(6)].map(b=>alpha[b%alpha.length]).join('');
 const code=`${prefix}-${suffix}`;
 console.log(code, logic.trialCodeHash(code));
}
console.log('\nPaste hashes into TRIAL_CODE_HASHES in docs/logic.js, bump sw.js cache, push.');
