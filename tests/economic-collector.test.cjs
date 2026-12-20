'use strict';
const assert=require('node:assert/strict');
const {collect}=require('../scripts/collect-economic-calendar.cjs');
const sample=['BEGIN:VCALENDAR','BEGIN:VEVENT','UID:bls-cpi-fixture','DTSTART;TZID=America/New_York:20261124T083000','SUMMARY:Consumer Price Index for October 2026','END:VEVENT','END:VCALENDAR'].join('\r\n');
async function main(){
 const clock=new Date('2026-11-23T00:00:00Z');
 const success=async()=>({ok:true,text:async()=>sample});
 const snapshot=await collect({fetchImpl:success,now:clock});
 assert.equal(snapshot.schemaVersion,1);
 assert.equal(snapshot.source,'BLS');
 assert.equal(snapshot.events.length,1);
 assert.equal(snapshot.events[0].date,'2026-11-24');
 assert.equal(snapshot.events[0].startsAt,'2026-11-24T13:30:00.000Z');
 assert.deepEqual(snapshot.events.map(x=>x.type),['CPI']);
 assert.equal(snapshot.events[0].verified,true);
 await assert.rejects(()=>collect({fetchImpl:async()=>({ok:false}),now:clock}),/BLS_HTTP_FAILED/);
 // 403이면 다른 머리글로 한 번만 다시 묻는다. 두 번째도 403이면 실패(기존 자료 유지는 호출 쪽).
 const seen=[];const once=async(url,o)=>{seen.push(o.headers['User-Agent']);return seen.length===1?{ok:false,status:403}:{ok:true,status:200,text:async()=>sample}};
 assert.equal((await collect({fetchImpl:once,now:clock,wait:async()=>{}})).events.length,1);
 assert.equal(seen.length,2);assert.notEqual(seen[0],seen[1]);assert.ok(seen.every(u=>/^Mozilla\/5\.0 /.test(u)&&!/node/i.test(u)));
 let n=0;await assert.rejects(()=>collect({fetchImpl:async()=>{n++;return {ok:false,status:403}},now:clock,wait:async()=>{}}),/BLS_HTTP_FAILED_403/);assert.equal(n,2);
 n=0;await assert.rejects(()=>collect({fetchImpl:async()=>{n++;return {ok:false,status:500}},now:clock,wait:async()=>{}}),/BLS_HTTP_FAILED_500/);assert.equal(n,1,'403이 아니면 다시 묻지 않음');
 await assert.rejects(()=>collect({fetchImpl:async()=>({ok:true,text:async()=>'<html>broken</html>'}),now:clock}),/BLS_ICS_INVALID/);
 await assert.rejects(()=>collect({fetchImpl:async()=>({ok:true,text:async()=>sample.replace('Consumer Price Index','Unrelated Report')}),now:clock}),/BLS_NO_VERIFIED_EVENTS/);
 console.log('Economic calendar BLS collector PASS');
}
main().catch(e=>{console.error(e);process.exitCode=1});
