'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
test('saved read integration uses only the separately hashed review entry',()=>{
 const r=spawnSync(process.execPath,['--test','tests/market-saved-d1-bridge.test.mjs',
  'tests/market-saved-host-rollover.test.mjs','tests/nh-saved-display-bridge.test.mjs'],{encoding:'utf8'});
 assert.equal(r.status,0,r.stdout+'\n'+r.stderr);
});
