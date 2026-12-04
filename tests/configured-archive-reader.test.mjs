import {test} from 'node:test';import assert from 'node:assert/strict';import {sheetsEnabled,createConfiguredArchiveReader} from '../relay/private-original/configured-archive-reader.mjs';
const folder='syntheticFolderId123456789',id='syntheticSheetId1234567890',env={MYINVEST_NEWS_FOLDER_ID:folder,MYINVEST_NEWS_ARCHIVE_SHEET_ID:id,MYINVEST_PRIVATE_BRIEFINGS:'true',MYINVEST_NEWS_SHEETS_ENABLED:'true'},config={dedicated:true,loginOwner:true};
const read=(dates,reservedDates=dates)=>async({mode,date})=>mode==='list'?{success:true,dates,reservedDates}:{success:true,report:{date,content:'fixture',contentSha256:'a'.repeat(64)}};
const args={env,config,getToken:async()=> 'synthetic',legacyFactory:()=>read(['2026-12-01']),sheetsFactory:()=>read(['2026-12-03'])};
test('unset and false keep exact legacy reader and never instantiate sheet reader',()=>{for(const flag of [undefined,'false']){const original=read([]);assert.equal(createConfiguredArchiveReader({...args,env:{...env,MYINVEST_NEWS_SHEETS_ENABLED:flag},legacyFactory:()=>original,sheetsFactory:()=>{throw Error('unexpected')}}),original)}});
test('reject malformed flag',()=>assert.throws(()=>sheetsEnabled({...env,MYINVEST_NEWS_SHEETS_ENABLED:'yes'},config)));
test('reject missing owner authority or dedicated mode',()=>{for(const c of [{dedicated:false,loginOwner:true},{dedicated:true,loginOwner:false},{}])assert.throws(()=>sheetsEnabled(env,c))});
test('reject unconfigured private feature',()=>assert.throws(()=>sheetsEnabled({...env,MYINVEST_PRIVATE_BRIEFINGS:'false'},config)));
test('reject missing/invalid/aliased sheet pin',()=>{for(const v of [undefined,'bad',folder])assert.throws(()=>sheetsEnabled({...env,MYINVEST_NEWS_ARCHIVE_SHEET_ID:v},config))});
test('share one token provider, pin fixed sheet and folder',async()=>{let a,b;await createConfiguredArchiveReader({...args,legacyFactory:o=>(a=o,read([])),sheetsFactory:o=>(b=o,read([]))})({mode:'list'});assert.equal(a.getToken,b.getToken);assert.equal(a.folderId,folder);assert.equal(b.spreadsheetId,id);assert.equal(b.tab,'Archive');assert.equal(b.sheetId,0)});
test('unified list and legacy date remain readable',async()=>{const r=createConfiguredArchiveReader(args);assert.deepEqual((await r({mode:'list'})).dates,['2026-12-03','2026-12-01']);assert.equal((await r({mode:'date',date:'2026-12-01'})).report.date,'2026-12-01')});
test('latest chooses sheet',async()=>assert.equal((await createConfiguredArchiveReader(args)({mode:'latest'})).report.date,'2026-12-03'));
test('pending collision with legacy fails closed',async()=>{const r=createConfiguredArchiveReader({...args,sheetsFactory:()=>read([],['2026-12-01'])});assert.equal((await r({mode:'list'})).code,'PRIVATE_BRIEFING_DUPLICATE_DATE')});
test('sheet API error does not silently downgrade',async()=>{const r=createConfiguredArchiveReader({...args,sheetsFactory:()=>async()=>({success:false})});assert.equal((await r({mode:'list'})).code,'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE')});
test('no identifiers in merged response',async()=>{const s=JSON.stringify(await createConfiguredArchiveReader(args)({mode:'list'}));assert.ok(!s.includes(folder)&&!s.includes(id)&&!s.includes('reservedDates'))});

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const pending=()=>new Promise(()=>{});
test('one archive deadline bounds hung token wait',async()=>{
 let gets=0;const r=createConfiguredArchiveReader({...args,deadlineMs:20,getToken:pending,legacyFactory:o=>async()=>{await o.getToken();await o.fetcher('https://example.invalid');gets++;return {success:true,dates:[]}},sheetsFactory:()=>read([])});
 assert.equal((await r({mode:'list'})).code,'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE');assert.equal(gets,0);
});
test('deadline aborts actual scoped fetch signal',async()=>{
 let seen;const r=createConfiguredArchiveReader({...args,deadlineMs:20,fetcher:async(_u,i)=>{seen=i.signal;return pending()},legacyFactory:o=>async()=>{await o.fetcher('https://example.invalid',{signal:AbortSignal.timeout(1000)});return {success:true,dates:[]}},sheetsFactory:()=>read([])});
 assert.equal((await r({mode:'list'})).code,'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE');assert.equal(seen?.aborted,true);
});
test('late token cannot cause a post-timeout GET',async()=>{
 let release,started=0;const token=new Promise(r=>{release=r});const r=createConfiguredArchiveReader({...args,deadlineMs:20,getToken:()=>token,fetcher:async()=>{started++;return {}},legacyFactory:o=>async()=>{await o.getToken();await o.fetcher('https://example.invalid');return {success:true,dates:[]}},sheetsFactory:()=>read([])});
 assert.equal((await r({mode:'list'})).code,'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE');release('late-token');await sleep(5);assert.equal(started,0);
});
test('request deadlines independent during overlapping requests',async()=>{
 let call=0;const r=createConfiguredArchiveReader({...args,deadlineMs:40,legacyFactory:()=>{const n=++call;return n===1?pending:read(['2026-12-01'])},sheetsFactory:()=>read([])});
 const slow=r({mode:'list'}),fast=r({mode:'list'});assert.equal((await fast).success,true);assert.equal((await slow).code,'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE');
});
test('shared deadline includes list and selected report phase',async()=>{
 const r=createConfiguredArchiveReader({...args,deadlineMs:30,legacyFactory:()=>async({mode})=>{await sleep(20);if(mode==='list')return {success:true,dates:['2026-12-01']};return pending()},sheetsFactory:()=>read([])});
 assert.equal((await r({mode:'date',date:'2026-12-01'})).code,'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE');
});
test('deadline validation does not affect disabled legacy path',()=>{
 assert.throws(()=>createConfiguredArchiveReader({...args,deadlineMs:25001}));const f=read([]);assert.equal(createConfiguredArchiveReader({...args,env:{...env,MYINVEST_NEWS_SHEETS_ENABLED:'false'},deadlineMs:0,legacyFactory:()=>f}),f);
});
