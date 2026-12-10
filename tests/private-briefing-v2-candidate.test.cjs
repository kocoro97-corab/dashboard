'use strict';
// CI runs tests/*.test.cjs only; this runs the ES-module suites that cover the V2 Worker candidate.
const {test}=require('node:test'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const SUITES=['tests/private-briefing-v2-candidate.test.mjs','tests/private-inspector-reader.test.mjs','tests/briefing-integrated/sheets-multi-reader.test.mjs','tests/briefing-integrated/worker-multi-binding.test.mjs'];
for(const file of SUITES)test(file,()=>{
  const env={...process.env};delete env.NODE_TEST_CONTEXT;
  const run=spawnSync(process.execPath,['--test','--test-reporter=tap',file],{encoding:'utf8',env,timeout:120000});
  assert.equal(run.status,0,run.stdout.slice(-3000)+run.stderr.slice(-1000));
  assert.match(run.stdout,/# fail 0/);assert.doesNotMatch(run.stdout,/# pass 0\n/);
});
