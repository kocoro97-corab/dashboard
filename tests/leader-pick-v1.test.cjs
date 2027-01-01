'use strict';
// 가상 종목과 지어낸 값만 쓴다.
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../js/leader-pick-v1.js'),A=require('../js/leader-rule-v1.js'),U=require('../js/us-top-v1.js');
globalThis.MYInvestMarketHolidays={list:()=>[{date:'2026-12-25',category:'holidayUS',title:'NYSE 휴장 · 성탄절'}]};
const F=['code','name','venue','price','rate','value','hi','t','v20','h20p','mcap','prevClose','ma5','ma20','h19'];
const row=(code,name,o={})=>{const x={code,name,venue:'KOSPI',price:100,rate:5,value:2e11,hi:101,t:'1005',v20:1e11,h20p:99,mcap:1e12,prevClose:95,ma5:90,ma20:80,h19:102,...o};return F.map(k=>x[k]??null)};
const reply=(rows,day='2026-12-28')=>({success:true,day,fields:F,rows});
const theme=(name,rate,rows)=>({name,rate,rows:rows.map(([code,r,val=1])=>({code,name:code,rate:r,val,price:100}))});
const at=(d,h,m)=>Date.parse(`2026-12-${d}T${h}:${m}:00+09:00`);

test('조건 네 가지: 경계는 넘은 것으로, 모르는 값은 모름으로, 판정은 공용 기준 하나와 같다',()=>{
 const j=P.judge({price:97,rate:2,value:1e11,h19:90,high:100},'KR');
 assert.equal(j.leader,true);assert.deepEqual(j.conds.map(c=>c.ok),[true,true,true,true]);assert.equal(j.met,4);
 assert.deepEqual(P.judge({price:96.9,rate:2,value:1e11,h19:90,high:100},'KR').conds.map(c=>c.ok),[true,true,false,false]);
 const old=P.judge({price:100,rate:5,value:2e11,h19:110,high:100},'KR');assert.deepEqual(old.conds.map(c=>c.ok),[true,true,true,false]);assert.equal(old.leader,false);assert.match(old.conds[3].text,/고점보다 -9\.1%/);
 const no=P.judge({price:100,rate:5,value:2e11,h19:null,high:100},'KR');assert.equal(no.leader,false);assert.deepEqual(no.unknown,['gap20']);assert.equal(no.conds[3].text,'모름');
 const low=P.judge({price:100,rate:1.9,value:2e11,h19:90,high:100},'KR');assert.equal(low.pass,false);assert.equal(low.leader,false);
 assert.match(P.judge({price:100,rate:5,value:9e8,h19:90,high:100},'US').conds[1].label,/10억 달러/);
 const R=A.LEADER_RULE,labels=P.conditions(A.features({}),'KR').map(c=>c.label).join(' ');for(const n of [R.gate.rate,R.near.gapDay,R.near.gap20])assert.ok(labels.includes(n+'%'));
 assert.ok(P.METHOD.some(x=>/재 보지 않았습니다/.test(x)));
});
test('일봉만 있는 종목: 마지막 봉을 오늘로 보고 같은 판정을 쓴다. 21봉이 안 되면 판정하지 않는다',()=>{
 const bars=Array.from({length:30},(_,i)=>({o:100,h:101,l:99,c:100,v:1e9}));bars.push({o:100,h:106,l:100,c:105,v:2e9});
 const j=P.judgeBars(bars,'KR');assert.equal(j.leader,true);assert.equal(Math.round(j.f.rate),5);assert.equal(P.judgeBars(bars.slice(-20),'KR'),null);
 bars[15]={...bars[15],h:200};assert.equal(P.judgeBars(bars,'KR').leader,false,'20일 안의 고점');bars[15].h=101;bars[10]={...bars[10],h:200};assert.equal(P.judgeBars(bars,'KR').leader,true,'20거래일 밖의 고점은 보지 않음');
 assert.equal(P.judgeBars(bars.map(b=>({...b,v:0})),'KR').conds[1].ok,null);
});
test('한국: 네 조건을 모두 넘은 종목만 종합 순으로, ETF는 빼고, 대장주는 관련주도 오르는 테마의 거래대금 1위 하나',()=>{
 const d=reply([row('000010','가상가',{value:3e11}),row('000020','가상나',{rate:9,value:2e11}),row('000030','가상다',{hi:120}),row('000040','가상라',{h19:null}),row('000050',null,{value:9e12}),row('000060','가상마',{rate:1}),row('000070','가상바',{price:null,rate:null,value:null,hi:null,t:null})]);
 const T=[theme('오르는 테마',3,[['000010',5],['000020',9],['000030',5]]),theme('혼자 오름',2,[['000020',9],['000080',-1],['000090',-2]]),theme('내린 테마',-1,[['000020',9]])];
 const v=P.krResult(d,T);
 assert.deepEqual(v.leaders.map(x=>x.code).sort(),['000010','000020']);assert.equal(v.leaders[0].rank,1);
 assert.equal(v.leaders.find(x=>x.code==='000010').top,'오르는 테마');assert.equal(v.leaders.find(x=>x.code==='000020').top,'');
 assert.deepEqual([v.passed,v.unknown,v.missing],[4,1,1]);assert.equal(v.t,'1005');assert.ok(!v.list.some(x=>x.code==='000050'));
 assert.equal(v.all.get('000060').leader,false,'기준에 못 미친 종목도 찾을 수 있다');
 assert.match(P.countText({ok:true,...v}),/고가를 몰라 뺀 종목 1개.*못 본 종목 1개/);
});
test('한국 조회: 장중 5분 동안 다시 묻지 않고, 테마만 바뀌면 받아 둔 기록으로 다시 고른다',async()=>{
 let t=at(28,'10','05'),calls=[];const post=async(a,b)=>{calls.push([a,b]);return reply([row('000010','가상가'),row('000020','가상나',{value:3e11})])};
 const s=P.create({post,now:()=>t});
 const a=await s.kr({});assert.equal(a.ok,true);assert.deepEqual(calls[0],['krxDayTop',{lead:true}]);
 const T=[theme('가',3,[['000010',5,2e5],['000020',5,3e5]])];
 await s.kr({themes:T});const n=calls.length;assert.ok(n<=2);
 const b=await s.kr({themes:[theme('나',4,[['000010',5,2e5]])]});assert.equal(calls.length,n,'테마만 바뀌면 묻지 않음');assert.equal(b.leaders.find(x=>x.code==='000010').top,'나');
 assert.equal(await s.kr({}),b,'테마 없이 물어도 앞의 결과');assert.equal(s.find('KR','000010').leader,true);
 t+=5*60000;await s.kr({themes:T});assert.equal(calls.length,n+1);
 const [x,y]=await Promise.all([s.kr({force:true}),s.kr({force:true})]);assert.equal(x,y);assert.equal(calls.length,n+2,'겹친 요청은 하나로');
});
test('한국 조회: 실패하면 앞의 결과를 까닭과 함께 두고, 1분 동안 다시 묻지 않는다',async()=>{
 let t=at(28,'10','05'),calls=0,fail=null;const post=async()=>{calls++;if(fail)throw Object.assign(Error('x'),{code:fail});return reply([row('000010','가상가')])};
 const s=P.create({post,now:()=>t});fail='RELAY_BAD_REQUEST';
 const a=await s.kr({});assert.equal(a.ok,false);assert.match(P.countText(a),/아직 올라가지 않았어요/);await s.kr({});assert.equal(calls,1);
 fail=null;t+=60000;assert.equal((await s.kr({})).ok,true);fail='RELAY_BUSY';t+=5*60000;const c=await s.kr({});assert.equal(c.ok,true);assert.equal(c.leaders.length,1);assert.match(c.note,/붐벼/);
 const T=[theme('가',3,[['000010',5]])];assert.match((await s.kr({themes:T})).leaders[0].top,/가/);
 const none=P.create({post:async()=>({success:false,code:'KRX_EMPTY'}),now:()=>t});assert.match((await none.kr({})).msg,/5분 기록이 아직 없어요/);
 const out=P.create({post:async()=>{throw Object.assign(Error('x'),{code:''})},now:()=>t});assert.doesNotMatch((await out.kr({})).msg,/로그인/);const gone=P.create({post:async()=>{throw Error('로그인이 필요합니다.')},now:()=>t});assert.match((await gone.kr({})).msg,/로그인 후 표시돼요/);
});
// 미국: 2026-12-28(월) 정규장. 뉴욕 11:00 = 세계시 16:00.
const live=Date.parse('2026-12-28T16:00:00Z'),day='2026-12-28';
const days=[];for(let d=new Date(day+'T00:00:00Z');days.length<40;d.setUTCDate(d.getUTCDate()-1))if(U.closing(d.toISOString().slice(0,10)).close)days.unshift(d.toISOString().slice(0,10));
const chart=(code,{px=100,hi=101,past=102,t=live,n=40,cur='USD'}={})=>{const ds=days.slice(-n);return JSON.stringify({chart:{result:[{meta:{symbol:code.replace('.','-'),currency:cur,exchangeTimezoneName:'America/New_York',regularMarketPrice:px,regularMarketDayHigh:hi,regularMarketTime:t/1000},timestamp:ds.map(d=>Date.parse(d+'T14:30:00Z')/1000),indicators:{quote:[{high:ds.map(d=>d===day?hi:past)}]}}]}})};
const usRow=(code,rate,usd,o={})=>({code,name:'Co '+code,price:100,rate,volume:usd/100,usd,etf:false,at:live,...o});
const list=(rows,o={})=>({ok:true,at:live,receivedAt:live,stale:false,rows,...o});
const topOf=v=>({load:async()=>v});
const codeOf=u=>decodeURIComponent(u.match(/chart\/([^?]+)/)[1]).replace('-','.');

test('미국 일봉 답: 오늘 고가와 앞선 19거래일 고점, 종목·통화가 다르거나 날이 모자라면 모름',()=>{
 const e=P.parseChart(chart('AAA'),'AAA',live);assert.deepEqual(P.usHighs(e,day),{price:100,high:101,h19:102});
 assert.equal(P.parseChart(chart('AAA'),'BBB',live),null);assert.equal(P.parseChart(chart('AAA',{cur:'CAD'}),'AAA',live),null);assert.equal(P.parseChart('x','AAA',live),null);
 assert.equal(P.usHighs(P.parseChart(chart('AAA',{n:19}),'AAA',live),day).h19,null);assert.equal(P.usHighs(P.parseChart(chart('AAA',{n:20}),'AAA',live),day).h19,102);
 assert.deepEqual(P.usHighs(e,'2026-12-24'),{price:null,high:102,h19:102},'시세의 날이 다르면 그날 봉의 고가만 쓴다');
});
test('미국: 등락률·거래대금을 넘은 종목만 종합 순으로 일봉을 물어 3개를 채우면 멈춘다. ETF와 내린 종목은 묻지 않는다',async()=>{
 const rows=[usRow('ETFX',5,9e10,{etf:true}),usRow('DOWN',-3,9e10),usRow('TINY',9,9e8),...Array.from({length:14},(_,i)=>usRow('A'+String.fromCharCode(65+i),20-i,3e10-i*1e9))];
 const asked=[];const read=async u=>{const c=codeOf(u);asked.push(c);return chart(c,c==='AA'?{hi:120}:{})};
 const s=P.create({read,top:topOf(list(rows)),now:()=>live});const v=await s.us({need:3});
 assert.equal(v.ok,true);assert.equal(asked.length,6);assert.ok(!asked.some(c=>['ETFX','DOWN','TINY'].includes(c)));assert.ok(!v.leaders.some(x=>x.code==='AA'),'오늘 고가에서 먼 종목');
 assert.deepEqual(v.leaders.slice(0,3).map(x=>x.code),['AB','AC','AD']);assert.equal(v.left,8);assert.equal(v.leaders[0].top,'');
 const w=await s.us({need:20});assert.equal(asked.length,14,'이미 받은 일봉은 다시 묻지 않음');assert.deepEqual(w.leaders.slice(0,3).map(x=>x.code),['AB','AC','AD'],'더 찾아도 앞 순서는 그대로');assert.equal(w.left,0);
 assert.equal(await s.us({need:3}),w);assert.match(P.basisText(w,live),/12\/28 미국장 기준/);
});
test('미국: 장이 끝나면 다시 고르지 않아도 기준 글이 정규장에서 바뀌고, 지난 값으로 본다',async()=>{
 const s=P.create({read:async u=>chart(codeOf(u)),top:topOf(list([usRow('AAA',5,3e9)])),now:()=>live}),v=await s.us({need:3}),end=Date.parse('2026-12-28T21:00:30Z');
 assert.match(P.basisText(v,live),/^정규장 · 12\/28/);assert.equal(P.late(v,live),false);
 assert.match(P.basisText(v,end),/^장 후\(마감 전에 받은 값\) · 12\/28/);assert.equal(P.late(v,end),true);
 assert.match(P.basisText(v,end+86400000-7200000),/^정규장\(지난 정규장 값\)/,'다음 날 장중에는 지난 값');
});
test('미국: 서버가 붐비면 거기서 멈추고 확인 못 한 수를 알린다. 목록을 못 받으면 까닭을 말한다',async()=>{
 const rows=Array.from({length:14},(_,i)=>usRow('A'+String.fromCharCode(65+i),20-i,3e10-i*1e9));let n=0;
 const s=P.create({read:async(u,o)=>{if(++n>6){o.onReadError({code:'RELAY_BUSY'});throw Error('x')}return chart(codeOf(u),{hi:120})},top:topOf(list(rows)),now:()=>live});
 const v=await s.us({need:3});assert.equal(v.leaders.length,0);assert.equal(v.left,8);assert.match(P.countText(v),/모두 채운 종목이 없어요.*확인하지 못한 종목 8개.*붐벼/);
 const bad=P.create({read:async()=>'',top:topOf({ok:false,message:'가상 까닭'}),now:()=>live});assert.equal((await bad.us()).msg,'가상 까닭');
 const same=P.create({read:async u=>chart(codeOf(u)),top:topOf(list([usRow('XYA',5,3e9,{name:'Xylo Inc. Class A'}),usRow('XYC',5,2e9,{name:'Xylo Inc. Class C'})])),now:()=>live});assert.deepEqual((await same.us()).leaders.map(x=>x.code),['XYA'],'같은 회사는 한 번만');
});
test('미국: 행에 시각이 없는 예비 목록은 달력으로 거래일을 정한다(장 전에는 지난 정규장)',()=>{
 assert.equal(P.usDay({at:live,rows:[]}),day);assert.equal(P.usDay({at:Date.parse('2026-12-28T13:00:00Z'),rows:[]}),'2026-12-24');assert.equal(P.usDay({rows:[]}),null);
});
test('한국: 중계가 아닌 직접 연결이면 요청하지 않고 까닭만 말하며, 중계로 바뀌면 다시 묻는다',async()=>{
 let t=at('28','10','00'),relay=false;const asked=[],keep={post:globalThis.extPost,tr:globalThis.DashboardTransport};
 globalThis.extPost=async a=>{asked.push(a);return reply([row('000010','가상가')])};globalThis.DashboardTransport={isRelay:()=>relay};
 try{
  const s=P.create({now:()=>t});const v=await s.kr();
  assert.equal(v.ok,false);assert.match(v.msg,/중계로 연결했을 때만/);assert.equal(await s.kr(),v,'같은 결과를 돌려줘 화면이 되풀이해 그리지 않음');assert.deepEqual(asked,[]);
  relay=true;t+=61000;const w=await s.kr();assert.deepEqual(asked,['krxDayTop']);assert.equal(w.ok,true);assert.deepEqual(w.leaders.map(x=>x.code),['000010']);
 }finally{globalThis.extPost=keep.post;globalThis.DashboardTransport=keep.tr}
});
