'use strict';
// Synthetic rights attestations test enforcement, not provider permission.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {openPrivateMarketStore}=require('../server/private-market-sqlite-v1.cjs');
const {createRuntime}=require('../server/shared-market-read-runtime-v1.cjs');
const {readSaved}=require('../server/public-news-collection-v1.cjs');
const {createNewsSectorLink}=require('../server/news-sector-link-runtime-v1.cjs');
const {createArchiveRuntime}=require('../server/news-disclosure-archive-runtime-v1.cjs');
const N=Date.parse('2026-11-25T12:00:00Z'),DAY=86400000;
const rights=['readAllowed','automationAllowed','storageAllowed','strategyUseAllowed'];
const contract=mask=>({...Object.fromEntries(rights.map((r,i)=>[r,Boolean(mask&(1<<i))])),validUntil:N+DAY});
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'news-rights-synthetic-')),store=openPrivateMarketStore(dir);
 t.after(async()=>{await store.close();fs.rmSync(dir,{recursive:true,force:true});});
 let time=N,calls=0,afterRead=()=>{};
 const now=()=>time;
 const runtime=createRuntime(store,{now,timeoutMs:500,windowsFor:()=>[{scope:'synthetic-news',start:N-1000,end:N+DAY,limit:100,closeReserve:2,cost:1}],adapters:{newsFeed:async q=>{
  calls++;afterRead();return {...q,verified:true,complete:true,items:[{verified:true,title:'Synthetic issuer',canonicalUrl:'https://example.invalid/synthetic',publishedAt:N-1000,updatedAt:N-1000,
   associations:[{market:'US',listingId:'US:NASDAQ:SYNTH',verified:true}],...(q.kind==='disclosure'?{authority:'SYNTHETIC',filingId:'synthetic-1'}:{})}]};
 }}});
 const target=(mask,kind='news')=>({source:'SYNTHETIC',market:'US',kind,contract:contract(mask)});
 const input=target=>({sector:{market:'US',source:'synthetic',basis:'unadjusted',methodVersion:'m1',universe:'synthetic',venue:'US_VENUE',session:'regular'},
  catalog:{verified:true,market:'US',venue:'US_VENUE',universe:'synthetic',revision:'r1',validUntil:N+DAY,rows:[{market:'US',listingId:'US:NASDAQ:SYNTH',symbol:'SYNTH',name:'Synthetic issuer',groups:['synthetic']}]},targets:[target]});
 const linker=createNewsSectorLink(store,{now,sectorAnalysis:{readSaved:async()=>null}});
 return {store,now,runtime,target,input,linker,calls:()=>calls,at:n=>time=n,onRead:fn=>afterRead=fn};
}

for(const kind of ['news','disclosure'])for(let mask=0;mask<16;mask++)test(`rights ${kind} mask=${mask}: feed and strategy independently gated`,async t=>{
 const f=fixture(t),target=f.target(mask,kind),canStore=(mask&7)===7,canAnalyze=mask===15;
 const result=await f.runtime.newsTick(target);
 assert.equal(result.status,canStore?'published':'contract-hold');assert.equal(f.calls(),canStore?1:0);
 const feed=await readSaved(f.store,target,{now:f.now});assert.equal(feed?.items.length??0,canStore?1:0);
 const linked=await f.linker.tick(f.input(target));assert.equal(linked.status,canAnalyze?'prepared':'contract-hold');
 assert.equal(linked.items?.length??0,canAnalyze?1:0);assert.equal(Boolean(await f.linker.readSaved(f.input(target))),canAnalyze);
 assert.equal(f.calls(),canStore?1:0,'analysis must not initiate another provider call');
});

for(const provider of ['NAVER_NEWS','DART'])for(let mask=0;mask<8;mask++)test(`archive ${provider} mask=${mask}: no unauthorized physical page`,async t=>{
 const f=fixture(t);let calls=0;
 const target={id:'synthetic',scope:'synthetic-only',provider,contract:contract(mask)};
 const runtime=createArchiveRuntime(f.store,{targets:[target],now:f.now,read:async q=>{
  calls++;return {httpStatus:200,body:provider==='DART'?{status:'000',list:[{rcept_no:'20261125000001',report_nm:'Synthetic disclosure',rcept_dt:'20261125',corp_code:'12345678',stock_code:'005930'}]}:
   {items:[{title:'Synthetic news',originallink:'https://example.invalid/synthetic',pubDate:new Date(N-1000).toUTCString().replace('GMT','+0000')}]},
   coverage:{start:q.start,end:q.end,page:q.page,stableSnapshot:true,snapshot:'synthetic',total:1,pageSize:1}};
 }});
 const result=await runtime.scan(target.id,'2026-11-25','2026-11-26');assert.equal(result.complete,mask===7);assert.equal(calls,mask===7?1:0);
 assert.equal((await runtime.readArchive(target.id))?.records.length??0,mask===7?1:0);
});

for(const right of rights)test(`saved evidence rejects revoked ${right}`,async t=>{
 const f=fixture(t),target=f.target(15);await f.runtime.newsTick(target);await f.linker.tick(f.input(target));
 assert.ok(await f.linker.readSaved(f.input(target)));target.contract[right]=false;
 assert.equal(await f.linker.readSaved(f.input(target)),null);assert.equal((await f.linker.tick(f.input(target))).status,'contract-hold');
 assert.equal(Boolean(await readSaved(f.store,target,{now:f.now})),right==='strategyUseAllowed');
 assert.equal(f.calls(),1);
});
for(const right of rights.slice(0,3))test(`revoked ${right} during physical response prevents storage`,async t=>{
 const f=fixture(t),target=f.target(15);f.onRead(()=>{target.contract[right]=false;});
 assert.equal((await f.runtime.newsTick(target)).status,'expired');assert.equal(f.calls(),1);
 target.contract[right]=true;assert.equal(await readSaved(f.store,target,{now:f.now}),null);
});
test('permission expiry after collection hides saved feed and strategy with no new call',async t=>{
 const f=fixture(t),target=f.target(15);target.contract.validUntil=N+100;
 await f.runtime.newsTick(target);await f.linker.tick(f.input(target));f.at(N+101);
 assert.equal(await readSaved(f.store,target,{now:f.now}),null);assert.equal(await f.linker.readSaved(f.input(target)),null);
 assert.equal((await f.runtime.newsTick(target)).status,'contract-hold');assert.equal(f.calls(),1);
});
for(const provider of ['NAVER_NEWS','DART'])test(`${provider} archive expiry during page prevents publication`,async t=>{
 const f=fixture(t),target={id:'synthetic',scope:'synthetic-only',provider,contract:contract(7)};target.contract.validUntil=N+100;
 const runtime=createArchiveRuntime(f.store,{targets:[target],now:f.now,read:async q=>{f.at(N+101);return {httpStatus:200,body:provider==='DART'?{status:'013',list:[]}:{items:[]},coverage:{start:q.start,end:q.end,page:q.page,stableSnapshot:true,snapshot:'synthetic',total:0,pageSize:1}};}});
 assert.equal((await runtime.scan(target.id,'2026-11-25','2026-11-26')).status,'HOLD');assert.equal(await runtime.readArchive(target.id),null);
 f.at(N);assert.equal(await runtime.readArchive(target.id),null,'expired response must not leave a saved archive');
});
