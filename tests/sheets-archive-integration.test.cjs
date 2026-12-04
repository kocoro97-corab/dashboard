'use strict';
// The existing synthetic CI executes *.test.cjs directly. Register the supplied
// module tests here as well, without changing or broadening any workflow.
(async()=>{
 await import('./sheets-archive-contract.test.mjs');
 await import('./sheets-archive-reader.test.mjs');
 await import('./configured-archive-reader.test.mjs');
 await import('./private-sheets-worker.test.mjs');
 await import('./sheets-api-field-contract.test.mjs');
})().catch(error=>{console.error(error);process.exitCode=1});
