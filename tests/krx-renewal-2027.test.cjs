'use strict';
// KRX 이용기간 갱신: 값 하나로 기한·2027년 일정·읽기 권한·밀린 종가 채우기가 함께 따라오는지. 갱신 전에는 아무것도 늘지 않는지.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {pathToFileURL}=require('node:url');
let sqlite;try{sqlite=require('node:sqlite')}catch{}
const BASE=path.join(__dirname,'../relay/worker/dev-relay-candidate'),SUB='myinvest-index-close-worker-local';
const kst=s=>Date.parse(s+':00+09:00'),load=(root,f)=>import(pathToFileURL(path.join(root,SUB,f)));
let renewedDir;
function renewed(until){
 renewedDir=fs.mkdtempSync(path.join(os.tmpdir(),'krx-renew-'));fs.cpSync(BASE,renewedDir,{recursive:true});
 const f=path.join(renewedDir,SUB,'krx-publication-policy.mjs'),s=fs.readFileSync(f,'utf8'),n=s.replace('export const krxRightsRenewedUntil=null;','export const krxRightsRenewedUntil='+until+';');
 assert.notEqual(n,s);fs.writeFileSync(f,n);return renewedDir;
}
test.after(()=>{if(renewedDir)fs.rmSync(renewedDir,{recursive:true,force:true})});
function d1(){
 const db=new sqlite.DatabaseSync(':memory:');
 db.exec("CREATE TABLE ic5_heads(k TEXT PRIMARY KEY);CREATE TABLE ic5_jobs(k TEXT PRIMARY KEY,lease INTEGER,state TEXT,attempt INTEGER,next_at INTEGER,mode TEXT);CREATE TABLE ic5_rights(scope TEXT PRIMARY KEY,epoch INTEGER,valid_until INTEGER)");
 return {raw:db,prepare:q=>({bind:(...a)=>{const s=db.prepare(q);return {all:async()=>({success:true,results:s.all(...a)}),run:async()=>s.run(...a)}}})};
}
const env=()=>({MYINVEST_KRX_PERIODIC_MODE:'verified-krx-free-v1',MYINVEST_KRX_PILOT_POLICY_JSON:JSON.stringify({
 calendar:{schedule:{verified:true,market:'KR',zone:'Asia/Seoul',venue:'KRX',version:'krx-dec26-regular-v1',evidenceRef:'krx-kind-notice-11637'},requiredFrom:'2026-12-03'},
 rights:{ref:'krx-approval-20261202',epoch:1,collect:true,storage:true,analysis:true,validUntil:kst('2027-01-01T00:00')},
 budget:{evidenceRef:'t',provider:{scope:'krx:t',limit:100,reserve:2},platform:{mode:'cloudflare-free-hard-cap',scope:'platform:t',limit:100,reserve:2}}})});

test('화면과 중계의 일정이 같고 휴장일 달력과도 맞는다',async()=>{
 const {krxSchedule2027}=await load(BASE,'krx-schedule-2027.mjs'),relay=krxSchedule2027();
 const src=fs.readFileSync(path.join(__dirname,'../js/krx-saved-close-panel.js'),'utf8'),a=src.indexOf(' const CLOSED='),b=src.indexOf(' const date=',a);
 const screen=vm.runInNewContext(src.slice(a,b)+';schedule');
 assert.deepEqual(JSON.parse(JSON.stringify(screen)),relay);
 const cal=require('../js/calendar-korean-holidays.js'),closed=new Set([2026,2027].flatMap(y=>cal.list(y)).filter(e=>e.category==='closeKRX').map(e=>e.date));
 for(const d of relay.days){const w=new Date(d.day).getUTCDay();assert.equal(d.status,w%6===0||closed.has(d.day)?'closed':'regular',d.day)}
 assert.equal(relay.days.find(d=>d.day==='2027-01-04').openMinute,600);
 // 12월 30일 종가는 다음 거래일인 1월 4일 아침 8시에 공개된다.
 const C=require('../js/kr-completed-session-calendar-v1.js'),pub=t=>C.lastOfficialPublication({now:kst(t),schedule:relay,requiredFrom:relay.from})?.tradingDay;
 assert.equal(pub('2027-01-04T07:59'),'2026-12-29');assert.equal(pub('2027-01-04T08:00'),'2026-12-30');assert.equal(pub('2027-09-17T09:00'),'2027-09-13');
});
test('갱신 값이 비어 있으면 기한과 일정, 권한 표가 그대로다',async()=>{
 const P=await load(BASE,'krx-publication-policy.mjs'),E=await load(BASE,'worker/krx-pilot-entry-candidate.mjs'),input=E.readDeploymentInputs(env());
 assert.equal(P.krxRightsRenewedUntil,null);assert.equal(P.krxPilotNewReadExpiresAt,kst('2027-01-01T00:00'));
 assert.equal(E.renewInputs(input),input);assert.equal(await E.renewStoredRights({prepare(){throw Error('쓰면 안 됨')}}),'none');
 assert.equal(P.krxPublicationPlan({now:kst('2027-01-04T09:00'),schedule:{},requiredFrom:'2026-12-03'}).status,'hold');
});
test('갱신 값을 넣으면 12월 30일 종가부터 최근 순서로 밀린 것을 채운다',{skip:!sqlite&&'node:sqlite unavailable'},async()=>{
 const until=kst('2028-01-01T00:00'),dir=renewed(until),E=await load(dir,'worker/krx-pilot-entry-candidate.mjs'),H=await load(dir,'worker/krx-pilot-host.mjs');
 const db=d1(),input=E.renewInputs(E.readDeploymentInputs(env()));
 assert.equal(input.rights.validUntil,until);assert.equal(input.calendar.requiredFrom,'2026-12-03');
 // 갱신이 1월 7일 낮에야 확인된 때: 12-30, 1-4, 1-5, 1-6 값이 밀려 있다. 12-29는 하루가 지나 다시 묻지 않는다.
 const now=kst('2027-01-07T12:00'),host=H.createKrxPilotHost({...input,now:()=>now});assert.ok(host);
 const order=[];for(let i=0;i<6;i++){const jobs=await host.loadDue('KR',{now,db,limit:2});if(!jobs.length)break;
  for(const j of jobs){assert.ok(host.authorizeJob(j,now));order.push(j.target.tradingDay+j.target.indexId);db.raw.prepare('INSERT INTO ic5_heads VALUES(?)').run(JSON.stringify(['KR',j.target.indexId,j.target.tradingDay,'REGULAR_CLOSE']))}}
 assert.deepEqual(order,['2027-01-06','2027-01-05','2027-01-04','2026-12-30'].flatMap(d=>[d+'^KS11',d+'^KQ11']));
 // 한 달 넘게 늦어도 12월 30일 값까지 닿고, 묻는 개수는 한 번에 2건을 넘지 않는다.
 const late=kst('2027-02-10T12:00'),h2=H.createKrxPilotHost({...input,now:()=>late}),db2=d1();let n=0,last;
 for(;n<60;n++){const jobs=await h2.loadDue('KR',{now:late,db:db2,limit:2});if(!jobs.length)break;assert.ok(jobs.length<=2);for(const j of jobs){last=j.target.tradingDay;db2.raw.prepare('INSERT INTO ic5_heads VALUES(?)').run(JSON.stringify(['KR',j.target.indexId,last,'REGULAR_CLOSE']))}}
 assert.equal(last,'2026-12-30');
 // 읽기 권한 표는 이 승인 건만, 더 늦은 날로만 바뀐다.
 const scope=JSON.stringify(['KR','^KS11','INDEX:KOSPI','krx','KRX','kospi_dd_trd','krx-approval-20261202']),other=scope.replace('krx-approval-20261202','other');
 for(const s of [scope,other])db.raw.prepare('INSERT INTO ic5_rights VALUES(?,1,?)').run(s,kst('2027-01-01T00:00'));
 assert.equal(await E.renewStoredRights(db),'ok');
 assert.deepEqual(db.raw.prepare('SELECT scope,valid_until v FROM ic5_rights ORDER BY scope=?').all(scope).map(r=>r.v),[kst('2027-01-01T00:00'),until]);
 assert.equal(await E.renewStoredRights({prepare(){throw Error('x')}}),'failed','권한 표를 못 고쳐도 다른 예약 작업은 이어진다');
});
