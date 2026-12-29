'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parse,collect}=require('../scripts/collect-policy-calendar.cjs');
const reader=require('../js/economic-policy-calendar.js');
const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
const original=require('../js/economic-fomc-schedule.js'),bok=require('../js/economic-bok-policy.js');
const html=[2026,2027].map(y=>'<div class="panel-heading"><h4>'+y+' FOMC Meetings</h4></div>'+original.list(y).map(e=>{const m=Number(e.date.slice(5,7)),d=Number(e.date.slice(8));return '<div class="fomc-meeting__month"><strong>'+months[m-1]+'</strong></div><div class="fomc-meeting__date">'+(d-1)+'-'+d+'</div>'}).join('')).join('');
const korean='syear=2026 통화정책방향 '+bok.list(2026).map(e=>'<th>'+Number(e.date.slice(5,7))+'월 '+Number(e.date.slice(8))+'일(목)</th>').join('');
const revision='except the October 26-27 meeting. dedicated to discussion of broad monetary policy strategy issues';
const now=new Date('2026-11-23T07:15:00Z');
test('official HTML yields 16 Fed and 8 Korean date-only meetings',()=>{const d=parse(html,korean,revision,{now});assert.equal(d.events.length,24);assert.ok(d.events.every(e=>e.startsAt==null&&e.timeStatus==='unconfirmed'));assert.equal(d.events.find(e=>e.date==='2027-10-27').type,'FOMC_STRATEGY');assert.equal(d.events.filter(e=>e.publisher==='FED').length,16)});
test('missing meetings, unsupported strategy classification and bad clock fail closed',()=>{assert.throws(()=>parse(html.replace('28-29','MISSING'),korean,revision,{now}));assert.throws(()=>parse(html,korean,'not verified',{now}),/CLASSIFICATION/);const d=parse(html,korean,revision,{now});assert.throws(()=>reader.normalize({...d,events:[{...d.events[0],startsAt:now.toISOString()}]},now.getTime()),/CLOCK/);assert.throws(()=>reader.normalize(d,now.getTime()+73*3600000),/STALE/)});
test('one cached snapshot is shared by both meeting consumers and forced refresh fetches again',async()=>{let calls=0;const d=parse(html,korean,revision,{now:new Date()});const fetcher=async()=>{calls++;return {ok:true,text:async()=>JSON.stringify(d)}};await reader.refresh(true,fetcher);assert.equal(reader.list(2026,'FED').length,8);assert.equal(reader.list(2026,'BOK').length,8);await reader.refresh(false,fetcher);assert.equal(calls,1);await reader.refresh(true,fetcher);assert.equal(calls,2);reader.reset();assert.equal(reader.current().status,'unavailable')});
test('trusted collector requests four fixed official sources only',async()=>{const urls=[];const d=await collect({now,fetchImpl:async url=>{urls.push(url);return {ok:true,text:async()=>url===reader.FED?html:url===reader.BOK?korean:revision}}});assert.equal(d.events.length,24);assert.deepEqual(new Set(urls),new Set([reader.FED,reader.BOK,reader.BOK_NEXT,reader.REVISION]))});
test('다음 해 금통위는 한국은행이 8번을 모두 올린 뒤에만 넣고, 없거나 못 읽어도 올해 일정은 지킨다',async()=>{
 const next=bok.list(2027).map(e=>'<th>'+Number(e.date.slice(5,7))+'월 '+Number(e.date.slice(8))+'일(목)</th>'),page=(rows,head='syear=2027 통화정책방향 ')=>head+rows.join('');
 const run=async body=>(await collect({now,fetchImpl:async url=>url===reader.BOK_NEXT&&body===null?{ok:false}:{ok:true,text:async()=>url===reader.FED?html:url===reader.BOK?korean:url===reader.BOK_NEXT?body:revision}})).events.filter(e=>e.publisher==='BOK'&&e.date.startsWith('2027-'));
 const got=await run(page(next));assert.equal(got.length,8);assert.ok(got.every(e=>e.verified&&e.sourceUrl===reader.BOK_NEXT));
 assert.equal((await run(null)).length,0);assert.equal((await run(page(next.slice(1)))).length,0,'일부만 올라온 때');
 assert.equal((await run(korean.replace('syear=2026','syear=2027'))).length,0,'올해 일정이 되풀이된 답');
});
test('공식 수집본에 2027년이 없으면 공지 확인 전 날짜를 달력에만 보이고 위험 점검은 덜 갖춘 것으로 둔다',()=>{
 const vm=require('vm'),fs=require('fs'),box={console};box.globalThis=box;
 for(const f of ['economic-bok-policy','economic-policy-calendar','invest-event-context'])vm.runInNewContext(fs.readFileSync(require.resolve('../js/'+f+'.js'),'utf8'),box);
 assert.equal(box.MYInvestBokPolicySchedule.list(2027).length,8);assert.equal(box.MYInvestBokPolicySchedule.list(2026).length,0,'확인된 해는 공식 수집본만');
 const r=box.MYInvestEventContext.collect({now,from:'2027-01-10',to:'2027-01-20'});assert.equal(r.events.length,0);assert.equal(r.coverage.BOK_MPC,false);
});
test('a US-local meeting remains in risk checks after KST midnight',()=>{const vm=require('vm'),fs=require('fs'),e={id:'synthetic-fed-boundary',date:'2026-11-23',title:'Synthetic meeting',publisher:'FED',source:'FED',sourceUrl:reader.FED,type:'FOMC_DECISION',priority:'critical',category:'policy',verified:true,dateBasis:'America/New_York',timeStatus:'unconfirmed',retrievedAt:'2026-11-23T12:00:00Z'};const box={MYInvestOfficialPolicyCalendar:{current:()=>({status:'ready',events:[e]})},MYInvestFomcSchedule:{list:()=>[e],current:()=>({status:'ready'})},MYInvestBokPolicySchedule:{list:()=>[]}};vm.runInNewContext(fs.readFileSync(require.resolve('../js/invest-event-context.js'),'utf8'),box);const context=box.MYInvestEventContext,now=Date.parse('2026-11-23T16:00:00Z');const risk=context.assessment({now,mode:'day'});assert.ok(risk.events.some(x=>x.id===e.id));assert.equal(risk.events.find(x=>x.id===e.id).retrievedAt,e.retrievedAt);assert.equal(context.collect({now,from:'2026-11-24',to:'2026-11-26'}).events.some(x=>x.id===e.id),false)});
