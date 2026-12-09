import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createHandler,RelayGate} from '../relay/private-original/worker-dev.mjs';
import {encodeRow,HEADER} from '../relay/private-original/sheets-archive-contract.mjs';
const host='myinvest-private.synthetic.workers.dev',owner='fixture-owner',sheetId='SYNTHETIC_Archive_Spreadsheet_00001';
const original='# 합성 브리핑\n\n|열|값|\n|---|---|\n|원문|가나다|\n';
const key=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',hash:'SHA-256',modulusLength:2048,publicExponent:new Uint8Array([1,0,1])},true,['sign','verify']);
const pem='-----BEGIN PRIVATE KEY-----\n'+Buffer.from(await crypto.subtle.exportKey('pkcs8',key.privateKey)).toString('base64')+'\n-----END PRIVATE KEY-----';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
const block=(startRow,rows)=>({startRow,startColumn:0,rowData:rows.map(row=>({values:row.map(stringValue=>({userEnteredValue:{stringValue}}))}))});
function fixture({flag='true',sheetFailure=false,duplicate=false}={}){
 const rows=new Map(),sessions=new Map(),calls=[];let serial=0,reads=0,forbidden=false,revoked=false,reset=false,broken=false;
 const storage={get:async key=>structuredClone(rows.get(key)),put:async(key,v)=>rows.set(key,structuredClone(v)),transaction:async fn=>fn(storage)};
 const actor=new RelayGate({storage}),gate={fetch:async(url,opts)=>{
  if(broken&&url.endsWith('/owner-bind'))return new Response(null,{status:503});
  return actor.fetch(new Request(url,opts));
 }};
 const env={MYINVEST_ENABLED:'true',MYINVEST_GAS_URL:'https://script.google.com/macros/s/SYNTHETIC_ISOLATED/exec',MYINVEST_PUBLIC_HOST:host,MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_PUBLIC_MARKET:'false',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_PRIVATE_BRIEFINGS:'true',MYINVEST_PRIVATE_BRIEFING_PROVIDER:'dedicated-drive',MYINVEST_NEWS_AUTHORITY:'gas-login-owner-v1',MYINVEST_NEWS_OWNER_USER:owner,MYINVEST_NEWS_DEPLOYMENT_MARKER:'7'.repeat(32),MYINVEST_NEWS_READER_EMAIL:'fixture-reader@synthetic-project.iam.gserviceaccount.com',MYINVEST_NEWS_READER_PEM:pem,MYINVEST_NEWS_SHEETS_ENABLED:flag,MYINVEST_NEWS_ARCHIVE_SHEET_ID:sheetId,MYINVEST_NEWS_FOLDER_ID:'fixturePrivateFolder0000001',GATE:{idFromName:()=>1,get:()=>gate}};
 const gateway={verify:async()=>({...expected,success:true,features:['changePassword']}),post:async body=>{
  calls.push(body.action);
  if(body.action==='login'){
   if(body.pass!=='SYNTHETIC_PASSWORD')return {success:false,code:'AUTH_REQUIRED'};
   const token=String(++serial).padStart(64,'a');sessions.set(token,body.user);
   return {success:true,token,isAdmin:body.user!=='member',mustChangePassword:false};
  }
  if(body.action==='logout'){sessions.delete(body.token);return {success:true}}
  if(body.action==='sessionInfo')return {success:sessions.has(body.token)&&!revoked,isAdmin:sessions.get(body.token)!=='member',mustChangePassword:reset,...(forbidden?{canReadPrivateBriefing:false}:{})};
  throw Error('UNEXPECTED_GAS_CALL');
 }};
 const network=[];
 const sheetDate=duplicate?'2026-11-27':'2026-11-30';
 const fetcher=async (url,init)=>{
  const u=new URL(url);network.push(u.hostname+u.pathname);
  assert.equal(init.method,u.hostname==='oauth2.googleapis.com'?'POST':'GET');
  if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'SYNTHETIC_GOOGLE_ACCESS',token_type:'Bearer',expires_in:3600});
  assert.equal(init.headers.Authorization,'Bearer SYNTHETIC_GOOGLE_ACCESS');
  if(u.hostname==='www.googleapis.com')return Response.json({id:sheetId,mimeType:'application/vnd.google-apps.spreadsheet',parents:[env.MYINVEST_NEWS_FOLDER_ID],trashed:false});
  assert.equal(u.hostname,'sheets.googleapis.com');
  if(sheetFailure)return new Response('PRIVATE_PROVIDER_CANARY',{status:403});
  const pending=await encodeRow(sheetDate,original,Date.parse(sheetDate+'T01:00:00.000Z'));pending[1]='VERIFIED';
  const ranges=u.searchParams.getAll('ranges');
  const data=ranges.length===2?[block(0,[HEADER]),block(1,[pending.slice(0,6)])]:[block(1,[pending])];
  return Response.json({spreadsheetId:sheetId,sheets:[{properties:{sheetId:0,title:'Archive',gridProperties:{rowCount:91,columnCount:18}},data}]});
 };
 const handler=createHandler({fetcher,gatewayFactory:()=>gateway,privateArchiveFactory:()=>async ({mode})=>{reads++;return {success:true,schemaVersion:1,dates:['2026-11-27'],latestDate:'2026-11-27',private:true,cacheable:false,...(mode==='list'?{}:{report:{date:'2026-11-27',content:'OLD_SYNTHETIC_ORIGINAL',contentSha256:createHash('sha256').update('OLD_SYNTHETIC_ORIGINAL').digest('hex'),format:'verbatim-text',origin:'scheduled-task-archive-unverified',savedAt:Date.parse('2026-11-27T01:00:00Z')}})}}});
 const request=(body,token)=>new Request('https://'+host+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
 return {network,rows,sessions,calls,actor,env,get reads(){return reads},set forbidden(v){forbidden=v},set revoked(v){revoked=v},set reset(v){reset=v},set broken(v){broken=v},async send(body,token){return handler(request(body,token),env)},async login(user=owner){return (await (await handler(request({action:'login',user,pass:'SYNTHETIC_PASSWORD'}),env)).json()).token}};
}

test('authorized Worker reads selected Sheets original with exact bytes and shared token',async()=>{
 const f=fixture(),token=await f.login();const response=await f.send({action:'privateMorningBriefing',mode:'latest'},token),r=await response.json();
 assert.equal(r.archiveStorage,'google-sheets');assert.equal(r.report.content,original);assert.equal(r.report.contentSha256,createHash('sha256').update(original).digest('hex'));
 assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(f.network.length,4);assert.equal(f.network.filter(x=>x.startsWith('oauth2.')).length,1);
 assert.equal(f.reads,1);assert.ok(!JSON.stringify(r).includes(sheetId));
 const status=await (await f.send({action:'appVersion'})).json();assert.equal(status.developmentPrivateSheetsBriefings,true);
});
test('unauthorized, wrong-owner, other-admin and logged-out sessions never touch Google',async()=>{
 const f=fixture();await f.send({action:'privateMorningBriefing',mode:'latest'});
 for(const user of ['member','other-admin']){const token=await f.login(user);const r=await (await f.send({action:'privateMorningBriefing',mode:'latest'},token)).json();assert.equal(r.code,'PRIVATE_BRIEFING_FORBIDDEN')}
 const token=await f.login();await f.send({action:'logout'},token);const r=await (await f.send({action:'privateMorningBriefing',mode:'latest'},token)).json();assert.equal(r.code,'PRIVATE_BRIEFING_FORBIDDEN');assert.equal(f.network.length,0);
});
test('disabled Sheets preserves legacy reader without token mint or Sheets calls',async()=>{
 const f=fixture({flag:'false'}),token=await f.login();const r=await (await f.send({action:'privateMorningBriefing',mode:'latest'},token)).json();assert.equal(r.report.content,'OLD_SYNTHETIC_ORIGINAL');assert.equal(f.network.length,0);
});
test('configured source failure never silently presents old TXT as merged success',async()=>{
 const f=fixture({sheetFailure:true}),token=await f.login();const r=await (await f.send({action:'privateMorningBriefing',mode:'latest'},token)).json();assert.equal(r.code,'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE');assert.ok(!JSON.stringify(r).includes('PRIVATE_PROVIDER_CANARY'));assert.deepEqual(r.archiveDiagnostic,{stage:'SHEETS_INDEX',http:403});
});
test('cross-store duplicate is rejected and list never fetches a selected body',async()=>{
 const f=fixture({duplicate:true}),token=await f.login();const r=await (await f.send({action:'privateMorningBriefing',mode:'list'},token)).json();assert.equal(r.code,'PRIVATE_BRIEFING_DUPLICATE_DATE');assert.equal(f.network.length,3);
});
test('invalid opt-in flags fail closed before Google calls',async()=>{
 const f=fixture({flag:'TRUE'});assert.equal((await f.send({action:'appVersion'})).status,503);assert.equal(f.network.length,0);
});

test('real TXT reader reuses its request snapshot instead of listing twice',async()=>{
 const {createDedicatedDriveArchiveReader}=await import('../relay/private-original/drive-archive.mjs');
 const {createCombinedArchiveReader}=await import('../relay/private-original/sheets-archive-reader.mjs');
 const calls=[],folder='SYNTHETIC_Folder_000000000001',file='SYNTHETIC_File_00000000000001',text='SYNTHETIC TXT\r\n';
 const legacy=createDedicatedDriveArchiveReader({folderId:folder,getToken:async()=>'synthetic-token',now:()=>Date.parse('2026-12-02T01:00:00Z'),fetcher:async(url)=>{
  const u=new URL(url);calls.push(u.pathname);
  if(u.pathname==='/drive/v3/files')return Response.json({files:[{id:file,name:'2026-11-27.txt',mimeType:'text/plain',size:String(Buffer.byteLength(text)),modifiedTime:'2026-11-27T01:00:00Z',parents:[folder]}]});
  assert.equal(u.search,'?alt=media');return new Response(text);
 }});
 const sheets=async()=>({success:true,dates:[],reservedDates:[]});
 const combined=createCombinedArchiveReader({legacy,sheets});
 const latest=await combined({mode:'latest'});assert.equal(latest.report,undefined);assert.deepEqual(latest.dates,['2026-11-27']);assert.equal(latest.latestVerifiedDate,null);
 const r=await combined({mode:'date',date:'2026-11-27'});
 assert.equal(r.report.content,text);assert.equal(r.archiveStorage,'private-txt');assert.deepEqual(calls,['/drive/v3/files','/drive/v3/files','/drive/v3/files/'+file]);
 const snap=await legacy.snapshot();assert.equal((await snap.readSelected('2026-11-27')).success,true);assert.equal((await snap.readSelected('2026-11-27')).success,false);
});

test('public metadata rejects bearer headers while normal owner private reads keep them',async()=>{
 const f=fixture(),token=await f.login();
 const rejected=await f.send({action:'appVersion'},token);
 assert.equal(rejected.status,400);assert.equal((await rejected.json()).code,'RELAY_BAD_REQUEST');
 assert.equal((await f.send({action:'appVersion'})).status,200);assert.equal(f.network.length,0);
});

test('unwired extra tab keeps the real regular owner route, never advertises or calls V2',async()=>{
 const f=fixture();f.env.MYINVEST_NEWS_MULTI_ENABLED='true';
 for(const missing of [undefined,'0','not-a-tab-id']){
  f.env.MYINVEST_NEWS_EXTRA_SHEET_ID=missing;
  const status=await (await f.send({action:'appVersion'})).json();
  assert.equal(status.developmentPrivateSheetsBriefings,true);
  assert.deepEqual(status.privateBriefingRelayFeatures,['privateMorningBriefing']);
  const token=await f.login(),before=f.network.length;
  const unsupported=await f.send({action:'privateMorningBriefing',schemaVersion:2,mode:'latest'},token);
  assert.equal(unsupported.status,400);assert.equal(f.network.length,before,'unwired optional route must not touch Google');
  const regular=await (await f.send({action:'privateMorningBriefing',mode:'latest'},token)).json();
  assert.equal(regular.archiveStorage,'google-sheets');
  assert.equal(regular.report.contentSha256,createHash('sha256').update(original).digest('hex'));
 }
});
