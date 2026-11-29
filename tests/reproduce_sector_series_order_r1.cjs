// Standalone proof against an extracted immutable 9784244 source tree.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(process.argv[2],'utf8');
const {series}=vm.runInNewContext(src.slice(src.indexOf('const SERIES_CACHE='),src.indexOf('function seriesDay('))+'\n({series})',{Date,root:{}});
const symbol='SPY';
const payload=price=>JSON.stringify({chart:{result:[{
 meta:{symbol,currency:'USD',exchangeName:'PCX'},timestamp:[1704000000,1704086400],
 indicators:{quote:[{close:[100,price]}]}}]}});
(async()=>{
 let release;
 const a={data:{publicRead:()=>new Promise(r=>release=r)}},b={data:{publicRead:async()=>payload(300)}};
 const old=series(a,symbol),fresh=await series(b,symbol);
 release(payload(200));await old;
 const final=(await series(b,symbol)).bars.at(-1);
 assert.deepEqual([fresh.bars.at(-1),final],[300,200]);
 console.log(JSON.stringify({source:'9784244',requestB:300,finalAfterA:final,expected:300}));
})().catch(error=>{console.error(error);process.exitCode=1});
