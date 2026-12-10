// V2 (multi briefing) integrated into the 12/10 deployed private-original Worker snapshot.
// Synthetic only: fake GAS gateway, real RelayGate on in-memory storage, fake Google Drive/Sheets.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHandler,RelayGate} from '../relay/worker/private-original-v2-candidate/worker.mjs';
const c=createRequire(import.meta.url)('../server/private-briefing/briefing-multi-contract.cjs');

const host='myinvest-private.synthetic.workers.dev',owner='fixture-owner',inspector='fixture-inspector';
const folderId='fixturePrivateFolder0000001',spreadsheetId='fixtureArchiveSheet00000001',EXTRA_ID=20261210;
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
// Yesterday (KST): both rows are in the past whatever time the suite runs.
const today=new Date(Date.now()+9*3600000-86400000).toISOString().slice(0,10);
const savedAt=new Date(Date.parse(today+'T07:30:00+09:00')).toISOString().replace('.000','');
const genAt=new Date(Date.parse(today+'T12:00:00+09:00')).toISOString().replace('.000','');
const extraSaved=new Date(Date.parse(today+'T12:01:00+09:00')).toISOString().replace('.000','');
const RUN='12345678-1234-4234-8234-123456789abc';
const REGULAR_ROW=[today,'VERIFIED',savedAt,...c.encodeBody('SYNTHETIC_REGULAR_ORIGINAL')];
const EXTRA_ROW=[RUN,today,'intraday',genAt,'VERIFIED',extraSaved,...c.encodeBody('SYNTHETIC_INTRADAY_ORIGINAL')];

const V2_ENV={MYINVEST_NEWS_SHEETS_ENABLED:'true',MYINVEST_NEWS_ARCHIVE_SHEET_ID:spreadsheetId,MYINVEST_NEWS_MULTI_ENABLED:'true',MYINVEST_NEWS_EXTRA_SHEET_ID:String(EXTRA_ID)};
function fixture({extraEnv=V2_ENV,extraRows=[EXTRA_ROW],regularRows=[REGULAR_ROW],extraGrid={id:EXTRA_ID,rows:181,cols:21},faults={}}={}){
 const rows=new Map(),sessions=new Map(),calls=[],google=[];let serial=0,legacyReads=0,tokenMints=0,revoked=false;
 const storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),transaction:async fn=>fn(storage)};
 const actor=new RelayGate({storage}),gate={fetch:async(u,o)=>actor.fetch(new Request(u,o))};
 const env={MYINVEST_ENABLED:'true',MYINVEST_GAS_URL:'https://script.google.com/macros/s/SYNTHETIC_ISOLATED/exec',MYINVEST_PUBLIC_HOST:host,MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_PUBLIC_MARKET:'false',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_PRIVATE_BRIEFINGS:'true',MYINVEST_PRIVATE_BRIEFING_PROVIDER:'dedicated-drive',MYINVEST_NEWS_AUTHORITY:'gas-login-owner-v1',MYINVEST_NEWS_OWNER_USER:owner,MYINVEST_NEWS_INSPECTOR_USER:inspector,MYINVEST_NEWS_DEPLOYMENT_MARKER:'7'.repeat(32),MYINVEST_NEWS_READER_EMAIL:'fixture-reader@synthetic-project.iam.gserviceaccount.com',MYINVEST_NEWS_READER_PEM:'-----BEGIN PRIVATE KEY-----\nYWJj\n-----END PRIVATE KEY-----',MYINVEST_NEWS_FOLDER_ID:folderId,GATE:{idFromName:()=>1,get:()=>gate},...extraEnv};
 const gateway={verify:async()=>({...expected,success:true,features:['changePassword']}),post:async body=>{
  calls.push(body.action);
  if(faults.gas&&body.action==='sessionInfo'){faults.gas--;throw Error('SYNTHETIC_GAS_TIMEOUT')}
  if(body.action==='login'){const token=String(++serial).padStart(64,'a');sessions.set(token,body.user);return {success:true,token,isAdmin:![inspector,'member'].includes(body.user),mustChangePassword:false}}
  if(body.action==='logout'){sessions.delete(body.token);return {success:true}}
  if(body.action==='sessionInfo')return {success:sessions.has(body.token)&&!revoked,isAdmin:![inspector,'member'].includes(sessions.get(body.token)),mustChangePassword:false};
  throw Error('UNEXPECTED_GAS_CALL');
 }};
 const cell=x=>({values:x.map(stringValue=>({userEnteredValue:{stringValue}}))});
 const fetcher=async(url,init)=>{
  url=new URL(url);assert.equal(init.headers.Authorization,'Bearer fixture-sa-token');
  if(faults.sheet&&url.hostname==='sheets.googleapis.com'&&url.searchParams.getAll('ranges')[0].startsWith('ArchiveExtra')){faults.sheet--;google.push('ArchiveExtra:fail');return new Response(JSON.stringify({error:{code:500,message:'SYNTHETIC_SECRET_DETAIL'}}),{status:500})}
  if(url.hostname==='www.googleapis.com'){google.push('drive');return Response.json({id:spreadsheetId,mimeType:'application/vnd.google-apps.spreadsheet',trashed:false,parents:[folderId]})}
  assert.equal(url.hostname,'sheets.googleapis.com');
  const ranges=url.searchParams.getAll('ranges'),tab=ranges[0].split('!')[0],isExtra=tab==='ArchiveExtra';
  google.push(tab+(ranges.length===2?':index':':body'));
  const all=isExtra?extraRows:regularRows,meta=isExtra?9:6,head=isExtra?c.EXTRA_HEADER:c.REGULAR_HEADER;
  let data;
  if(ranges.length===2)data=[{startRow:0,rowData:[cell(head)]},{startRow:1,rowData:all.map(r=>cell(r.slice(0,meta)))}];
  else{const n=Number(ranges[0].match(/!A(\d+)/)[1]);data=[{startRow:n-1,rowData:[cell(all[n-2])]}]}
  return Response.json({spreadsheetId,sheets:[{properties:isExtra?{sheetId:extraGrid.id,title:tab,gridProperties:{rowCount:extraGrid.rows,columnCount:extraGrid.cols}}:{sheetId:0,title:tab,gridProperties:{rowCount:91,columnCount:18}},data}]});
 };
 const handler=createHandler({gatewayFactory:()=>gateway,fetcher,serviceTokenFactory:()=>async()=>{tokenMints++;if(faults.token){faults.token--;throw Error('SYNTHETIC_TOKEN_FAIL')}return 'fixture-sa-token'},
  privateArchiveFactory:()=>async req=>{legacyReads++;return req?.mode==='list'?{success:true,dates:[]}:{success:true,private:true,cacheable:false,report:{content:'SYNTHETIC_LEGACY_DRIVE'}}}});
 const request=(body,token)=>new Request('https://'+host+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
 const send=async(body,token)=>{const r=await handler(request(body,token),env);return {status:r.status,...(await r.json())}};
 return {env,calls,google,sessions,set revoked(v){revoked=v},get tokenMints(){return tokenMints},send,
  login:async(user=owner)=>(await send({action:'login',user,pass:'SYNTHETIC_PASSWORD'})).token,
  v1:(t,mode='latest')=>send({action:'privateMorningBriefing',mode},t),
  v2:(t,mode='latest',id)=>send({action:'privateMorningBriefing',schemaVersion:2,mode,...(id?{id}:{})},t)};
}
const features=async f=>(await f.send({action:'appVersion'})).privateBriefingRelayFeatures;

test('V2 off (deployed settings): V1 owner and inspector reads work, V2 not advertised and refused',async()=>{
 const f=fixture({extraEnv:{MYINVEST_NEWS_SHEETS_ENABLED:'true',MYINVEST_NEWS_ARCHIVE_SHEET_ID:spreadsheetId}});
 assert.deepEqual(await features(f),['privateMorningBriefing']);
 const o=await f.login(),i=await f.login(inspector);
 for(const t of [o,i]){const r=await f.v1(t);assert.equal(r.success,true);assert.equal(r.report.content,'SYNTHETIC_REGULAR_ORIGINAL')}
 const r=await f.v2(o,'list');assert.equal(r.status,400);assert.equal(r.code,'RELAY_BAD_REQUEST');
});
test('V2 on: sheet 20261210 (181x21) — owner lists, reads latest (intraday) and the regular original by id',async()=>{
 const f=fixture();assert.deepEqual(await features(f),['privateMorningBriefing','privateMorningBriefingV2']);
 const o=await f.login();
 const list=await f.v2(o,'list');assert.equal(list.success,true);assert.equal(list.report,null);assert.equal(list.cacheable,false);
 assert.deepEqual(list.records.map(x=>x.kind).sort(),['intraday','regular']);assert.equal(list.latestId,RUN);
 const latest=await f.v2(o,'latest');assert.equal(latest.report.content,'SYNTHETIC_INTRADAY_ORIGINAL');assert.equal(latest.report.kind,'intraday');
 const reg=await f.v2(o,'id','regular:'+today);assert.equal(reg.report.content,'SYNTHETIC_REGULAR_ORIGINAL');
 assert.ok(f.google.includes('ArchiveExtra:index')&&f.google.includes('ArchiveExtra:body'));
 // V1 keeps working beside V2.
 assert.equal((await f.v1(o)).report.content,'SYNTHETIC_REGULAR_ORIGINAL');
});
test('V2 on: inspector, other members, logged-out and revoked sessions never reach Google for V2',async()=>{
 const f=fixture();const i=await f.login(inspector),m=await f.login('member');
 for(const t of [i,m]){f.google.length=0;const mints=f.tokenMints;const r=await f.v2(t,'latest');
  assert.equal(r.success,false);assert.equal(r.code,'PRIVATE_BRIEFING_AUTH_REQUIRED');assert.equal(f.google.length,0);assert.equal(f.tokenMints,mints)}
 assert.equal((await f.v1(i)).success,true,'inspector V1 read access is unchanged');
 assert.equal((await f.v1(m)).code,'PRIVATE_BRIEFING_FORBIDDEN');
 const o=await f.login();await f.send({action:'logout'},o);assert.equal((await f.v2(o,'list')).code,'PRIVATE_BRIEFING_AUTH_REQUIRED');
 const o2=await f.login();f.revoked=true;assert.equal((await f.v2(o2,'list')).code,'PRIVATE_BRIEFING_AUTH_REQUIRED');
});
test('V2 on with an empty ArchiveExtra: the regular briefing is still listed, latest and readable (V1 and V2)',async()=>{
 const f=fixture({extraRows:[]});const o=await f.login();
 const list=await f.v2(o,'list');assert.equal(list.success,true);assert.deepEqual(list.records.map(x=>x.id),['regular:'+today]);
 assert.equal((await f.v2(o,'latest')).report.content,'SYNTHETIC_REGULAR_ORIGINAL');
 assert.equal((await f.v1(o)).report.content,'SYNTHETIC_REGULAR_ORIGINAL');
 const none=fixture({extraRows:[],regularRows:[]}),t=await none.login();const r=await none.v2(t,'latest');assert.equal(r.success,true);assert.equal(r.report,null);assert.deepEqual(r.records,[]);
});
test('invalid or partial V2 settings keep V2 off and never stop V1',async()=>{
 const base={MYINVEST_NEWS_SHEETS_ENABLED:'true',MYINVEST_NEWS_ARCHIVE_SHEET_ID:spreadsheetId};
 for(const bad of [{MYINVEST_NEWS_MULTI_ENABLED:'yes',MYINVEST_NEWS_EXTRA_SHEET_ID:'20261210'},{MYINVEST_NEWS_MULTI_ENABLED:'true'},{MYINVEST_NEWS_MULTI_ENABLED:'true',MYINVEST_NEWS_EXTRA_SHEET_ID:'abc'},
   {MYINVEST_NEWS_MULTI_ENABLED:'true',MYINVEST_NEWS_EXTRA_SHEET_ID:'0'},{MYINVEST_NEWS_MULTI_ENABLED:'true',MYINVEST_NEWS_EXTRA_SHEET_ID:'99999999999'},{MYINVEST_NEWS_MULTI_ENABLED:'false',MYINVEST_NEWS_EXTRA_SHEET_ID:'20261210'},{MYINVEST_NEWS_EXTRA_SHEET_ID:'20261210'}]){
  const f=fixture({extraEnv:{...base,...bad}});const label=JSON.stringify(bad);
  assert.deepEqual(await features(f),['privateMorningBriefing'],label);
  const o=await f.login();assert.equal((await f.v1(o)).report.content,'SYNTHETIC_REGULAR_ORIGINAL',label);
  assert.equal((await f.v2(o,'list')).code,'RELAY_BAD_REQUEST',label);
 }
 // V2 requested without the regular Sheets reader: V2 stays off, V1 (Drive) still answers.
 const f=fixture({extraEnv:{MYINVEST_NEWS_MULTI_ENABLED:'true',MYINVEST_NEWS_EXTRA_SHEET_ID:'20261210'}});
 assert.deepEqual(await features(f),['privateMorningBriefing']);const o=await f.login();assert.equal((await f.v1(o)).success,true);
});
test('V2 on but the real tab differs from 20261210 / 181x21: V2 read fails closed, V1 unaffected',async()=>{
 for(const grid of [{id:7,rows:181,cols:21},{id:EXTRA_ID,rows:180,cols:21},{id:EXTRA_ID,rows:181,cols:20}]){
  const f=fixture({extraGrid:grid});const o=await f.login();
  const r=await f.v2(o,'list');assert.equal(r.success,false,JSON.stringify(grid));assert.match(r.code,/^PRIVATE_BRIEFING_/);
  assert.equal((await f.v1(o)).report.content,'SYNTHETIC_REGULAR_ORIGINAL');
 }
});
test('V2 request shape is strict (unknown keys, bad ids, extra fields refused before any read)',async()=>{
 const f=fixture();const o=await f.login();f.google.length=0;
 for(const body of [{schemaVersion:2,mode:'latest',date:today},{schemaVersion:2,mode:'id',id:'nope'},{schemaVersion:3,mode:'latest'},{schemaVersion:2,mode:'date'},{schemaVersion:2,mode:'id'}]){
  const r=await f.send({action:'privateMorningBriefing',...body},o);assert.equal(r.status,400,JSON.stringify(body));
 }
 assert.equal(f.google.length,0);
});
test('existing V1 regressions (inspector and owner-login suites) pass unchanged against the candidate',()=>{
 const dir=mkdtempSync(join(tmpdir(),'v2cand-'));
 try{
  const target=resolve('relay/worker/private-original-v2-candidate/worker.mjs');
  for(const [file,from] of [['tests/private-inspector-reader.test.mjs','../relay/worker/private-original-deployed-snapshot/worker.mjs'],['tests/private-owner-login.test.mjs','../relay/private-original/worker-dev.mjs']]){
   const src=readFileSync(file,'utf8');assert.ok(src.includes(from),file);
   const out=join(dir,file.split('/').pop());writeFileSync(out,src.replace(from,'file://'+target));
   const env={...process.env};delete env.NODE_TEST_CONTEXT;
   const run=spawnSync(process.execPath,['--test','--test-reporter=tap',out],{encoding:'utf8',env});
   assert.equal(run.status,0,file+'\n'+run.stdout.slice(-2000));
   assert.match(run.stdout,/# fail 0/);
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
});

// ---- Failure recovery and auth races (added 2026-12-11) ----
const noLeak=r=>{const j=JSON.stringify(r);assert.ok(!/SYNTHETIC_(SECRET_DETAIL|GAS_TIMEOUT|TOKEN_FAIL|INTRADAY_ORIGINAL|REGULAR_ORIGINAL)/.test(j),j.slice(0,200))};
test('GAS sessionInfo failure: V2 fails closed with no Google call, and the very next request recovers (no cached failure)',async()=>{
 const faults={};const f=fixture({faults});const o=await f.login();
 faults.gas=1;f.google.length=0;const mints=f.tokenMints;
 const r=await f.v2(o,'latest');assert.equal(r.success,false);noLeak(r);assert.equal(f.google.length,0);assert.equal(f.tokenMints,mints);
 assert.equal((await f.v2(o,'latest')).report.content,'SYNTHETIC_INTRADAY_ORIGINAL');
 assert.equal((await f.v1(o)).report.content,'SYNTHETIC_REGULAR_ORIGINAL');
});
test('service-account token failure: V2 fails with a safe code and recovers on the next request',async()=>{
 const faults={};const f=fixture({faults});const o=await f.login();
 faults.token=1;const r=await f.v2(o,'list');assert.equal(r.success,false);assert.match(r.code,/^PRIVATE_BRIEFING_/);noLeak(r);
 assert.equal((await f.v2(o,'list')).success,true);
});
test('ArchiveExtra read failure (Sheets 500): V2 fails closed without upstream detail; V1 still reads the regular original',async()=>{
 const faults={};const f=fixture({faults});const o=await f.login();
 faults.sheet=1;const r=await f.v2(o,'list');assert.equal(r.success,false);assert.match(r.code,/^PRIVATE_BRIEFING_/);noLeak(r);
 assert.equal((await f.v1(o)).report.content,'SYNTHETIC_REGULAR_ORIGINAL');
 assert.equal((await f.v2(o,'latest')).report.content,'SYNTHETIC_INTRADAY_ORIGINAL','recovers after the upstream error');
});
test('every V2 read re-checks the GAS session: no auth result is reused across requests',async()=>{
 const f=fixture();const o=await f.login();f.calls.length=0;
 const per=[];for(let i=0;i<3;i++){const n=f.calls.length;await f.v2(o,'list');per.push(f.calls.slice(n).filter(a=>a==='sessionInfo').length)}
 assert.ok(per.every(n=>n>=1&&n===per[0]),JSON.stringify(per));
});
test('race: parallel V2 reads with a logout in between — everything after the logout is refused',async()=>{
 const f=fixture();const o=await f.login();
 const first=await Promise.all([f.v2(o,'list'),f.v2(o,'latest'),f.v2(o,'id','regular:'+today)]);
 assert.ok(first.every(r=>r.success===true));
 await f.send({action:'logout'},o);f.google.length=0;
 const after=await Promise.all([f.v2(o,'list'),f.v2(o,'latest'),f.v1(o)]);
 assert.ok(after.slice(0,2).every(r=>r.success===false&&r.code==='PRIVATE_BRIEFING_AUTH_REQUIRED'),JSON.stringify(after.map(r=>r.code)));
 assert.equal(after[2].success,false);assert.match(after[2].code,/^PRIVATE_BRIEFING_(AUTH_REQUIRED|FORBIDDEN)$/,'V1 is refused too');
 assert.equal(f.google.length,0);after.forEach(noLeak);
});
test('race: a session revoked in GAS while V2 reads are in flight is refused on the next request',async()=>{
 const f=fixture();const o=await f.login();
 const inflight=f.v2(o,'latest');f.revoked=true;await inflight;
 const r=await f.v2(o,'list');assert.equal(r.code,'PRIVATE_BRIEFING_AUTH_REQUIRED');noLeak(r);
});
