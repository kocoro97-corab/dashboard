'use strict';
// KRX 이용기간 갱신: 값 하나로 기한·2027년 일정·읽기 권한·밀린 종가 채우기가 함께 따라오는지. 갱신 전에는 아무것도 늘지 않는지.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {pathToFileURL}=require('node:url');
let sqlite;try{sqlite=require('node:sqlite')}catch{}
const BASE=path.join(__dirname,'../relay/worker/dev-relay-candidate'),SUB='myinvest-index-close-worker-local';
const kst=s=>Date.parse(s+':00+09:00'),load=(root,f)=>import(pathToFileURL(path.join(root,SUB,f)));
const dirs=[],UNTIL=kst('2027-12-14T00:00'); // 이용기간 2027-12-13까지(그날 포함)
// 갱신 값을 다르게 넣은 사본(비어 있을 때, 다음 해 갱신)
function renewed(until){
 const renewedDir=fs.mkdtempSync(path.join(os.tmpdir(),'krx-renew-'));dirs.push(renewedDir);fs.cpSync(BASE,renewedDir,{recursive:true});
 const f=path.join(renewedDir,SUB,'krx-publication-policy.mjs'),s=fs.readFileSync(f,'utf8'),n=s.replace(/^export const krxRightsRenewedUntil=.*;$/m,'export const krxRightsRenewedUntil='+until+';');
 assert.notEqual(n,s);fs.writeFileSync(f,n);return renewedDir;
}
test.after(()=>{for(const d of dirs)fs.rmSync(d,{recursive:true,force:true})});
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
 const dir=renewed(null),P=await load(dir,'krx-publication-policy.mjs'),E=await load(dir,'worker/krx-pilot-entry-candidate.mjs'),input=E.readDeploymentInputs(env());
 assert.equal(P.krxRightsRenewedUntil,null);assert.equal(P.krxPilotNewReadExpiresAt,kst('2027-01-01T00:00'));
 assert.equal(E.renewInputs(input),input);assert.equal(await E.renewStoredRights({prepare(){throw Error('쓰면 안 됨')}}),'none');
 assert.equal(P.krxPublicationPlan({now:kst('2027-01-04T09:00'),schedule:{},requiredFrom:'2026-12-03'}).status,'hold');
});
test('갱신한 기한이면 12월 30일 종가부터 최근 순서로 밀린 것을 채운다',{skip:!sqlite&&'node:sqlite unavailable'},async()=>{
 const until=UNTIL,dir=BASE,E=await load(dir,'worker/krx-pilot-entry-candidate.mjs'),H=await load(dir,'worker/krx-pilot-host.mjs');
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
test('이용기간 2027-12-13: 그날 자정 직전까지 묻고, 14일 0시부터 묻지도 보여 주지도 않는다',{skip:!sqlite&&'node:sqlite unavailable'},async()=>{
 const P=await load(BASE,'krx-publication-policy.mjs'),E=await load(BASE,'worker/krx-pilot-entry-candidate.mjs'),H=await load(BASE,'worker/krx-pilot-host.mjs');
 assert.equal(P.krxRightsRenewedUntil,UNTIL);assert.equal(P.krxPilotNewReadExpiresAt,UNTIL);assert.equal(new Date(UNTIL-1+9*3600000).toISOString().slice(0,10),'2027-12-13');
 // 배포된 설정(기한 2027-01-01, 12월 일정)을 고치지 않아도 새 기한과 새 일정으로 움직인다.
 const input=E.renewInputs(E.readDeploymentInputs(env()));assert.equal(input.rights.validUntil,UNTIL);assert.equal(input.calendar.schedule.through,'2027-12-31');
 const ask=async t=>{const now=typeof t==='number'?t:kst(t),h=H.createKrxPilotHost({...input,now:()=>now});return h&&(await h.loadDue('KR',{now,db:d1(),limit:2})).map(j=>{assert.ok(j.expiresAt<=UNTIL);assert.ok(h.authorizeJob(j,now));return j.target.tradingDay})};
 // 해가 바뀌는 때: 1월 1~3일은 물을 것이 없고, 4일 아침 8시부터 12월 30일 값을 받는다.
 assert.deepEqual(await ask('2027-01-01T00:00'),[]);assert.deepEqual(await ask('2027-01-04T07:59'),[]);assert.deepEqual(await ask('2027-01-04T08:00'),['2026-12-30','2026-12-30']);
 // 끝나는 때: 13일(월) 아침에 10일(금) 값을 받고, 13일 값은 14일 아침에 공개되므로 갱신해야 받을 수 있다.
 assert.deepEqual(await ask('2027-12-13T08:00'),['2027-12-10','2027-12-10']);assert.deepEqual(await ask(UNTIL-1),['2027-12-10','2027-12-10']);
 assert.equal(await ask(UNTIL),null);assert.equal(await ask('2027-12-14T08:00'),null);
 // 저장된 값을 보여 주는 권한 표도 같은 시각까지다. 설정이 새 기한보다 길게 적혀 있어도 늘어나지 않는다.
 const db=d1(),scope=JSON.stringify(['KR','^KS11','INDEX:KOSPI','krx','KRX','kospi_dd_trd','krx-approval-20261202']);db.raw.prepare('INSERT INTO ic5_rights VALUES(?,1,?)').run(scope,kst('2027-01-01T00:00'));
 assert.equal(await E.renewStoredRights(db),'ok');assert.equal(db.raw.prepare('SELECT valid_until v FROM ic5_rights').get().v,UNTIL);
 assert.equal(H.createKrxPilotHost({...input,rights:{...input.rights,validUntil:UNTIL+1},now:()=>kst('2027-06-01T12:00')}),null);
});
