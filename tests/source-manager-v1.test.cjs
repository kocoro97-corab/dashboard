'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const SM=require('../js/source-manager-v1.js');

function clock(start=Date.UTC(2026,11,11,1,0)){let t=start;return {now:()=>t,add:ms=>{t+=ms}}}
function feed(m,c,kind,provider,n,{ok=true,ms=200}={}){for(let i=0;i<n;i++){m.record(kind,provider,{ok,ms});c.add(1000)}}

test('표본이 적으면 기본 순서를 유지한다',()=>{
 const c=clock(),m=SM.create({now:c.now,persist:false});
 feed(m,c,'krIndex','Y',5,{ms:100});feed(m,c,'krIndex','N',2,{ok:false});
 assert.deepEqual([...m.order('krIndex')],['N','Y']);
 assert.equal(m.skip('krIndex','N'),false);
});

test('연속 실패 3회면 쉬게 하고 5분 뒤 복귀한다',()=>{
 const c=clock(),m=SM.create({now:c.now,persist:false});
 feed(m,c,'krStock','N',3,{ok:false});
 assert.deepEqual([...m.order('krStock')],['NH','D','Y','N']);
 assert.equal(m.skip('krStock','N'),true);
 const snap=m.snapshot().find(x=>x.kind==='krStock');
 assert.equal(snap.providers.find(p=>p.provider==='N').state,'resting');
 c.add(SM.REST_MS);
 assert.deepEqual([...m.order('krStock')],['N','NH','D','Y']);
});

test('점수 차가 충분하면 더 빠르고 안정된 조회처를 먼저 쓴다',()=>{
 const c=clock(),m=SM.create({now:c.now,persist:false});
 for(let i=0;i<10;i++){m.record('worldIndex','N',{ok:i%2===0,ms:2500});m.record('worldIndex','Y',{ok:true,ms:300});c.add(1000)}
 assert.equal(m.first('worldIndex'),'Y');
 assert.ok(m.score('worldIndex','Y')>m.score('worldIndex','N'));
});

test('점수 차가 작으면 현재 조회처를 유지한다(흔들림 방지)',()=>{
 const c=clock(),m=SM.create({now:c.now,persist:false});
 for(let i=0;i<10;i++){m.record('macro','N',{ok:true,ms:600});m.record('macro','Y',{ok:true,ms:500});c.add(1000)}
 const a=m.score('macro','Y'),b=m.score('macro','N');
 assert.ok(a>=b&&a-b<5,`점수 ${a} ${b}`);
 // 처음 순서가 N이었다면 근소한 차이로 바뀌지 않는다.
 const m2=SM.create({now:c.now,persist:false});m2.order('macro');
 for(let i=0;i<10;i++){m2.record('macro','N',{ok:true,ms:600});m2.record('macro','Y',{ok:true,ms:500});c.add(1000)}
 assert.equal(m2.first('macro'),'N');
});

test('고정·제외 설정이 순서에 반영된다',()=>{
 const c=clock(),m=SM.create({now:c.now,persist:false});
 m.setPref('krClose',{pin:'N'});
 assert.deepEqual([...m.order('krClose')],['N','KRX','Y']);
 m.setPref('krClose',{pin:null,off:['KRX']});
 assert.deepEqual([...m.order('krClose')],['N','Y']);
 m.setPref('krClose',{off:['KRX','N','Y']});
 assert.ok(m.order('krClose').length>=1,'전부 제외해도 하나는 남는다');
 assert.equal(m.setPref('nope',{pin:'N'}),false);
});

test('중계 대기(429·503)는 조회처 실패로 세지 않는다',async()=>{
 const c=clock(),m=SM.create({now:c.now,persist:false});
 for(let i=0;i<3;i++)await assert.rejects(m.measure('krIndex','N',async()=>{throw Object.assign(new Error('x'),{code:'RELAY_BUSY'})}));
 assert.equal(m.snapshot().find(x=>x.kind==='krIndex').providers[0].samples,0);
 const v=await m.measure('krIndex','N',async()=>({p:1}),x=>x.p>0);
 assert.deepEqual(v,{p:1});
 await m.measure('krIndex','N',async()=>null);
 const p=m.snapshot().find(x=>x.kind==='krIndex').providers[0];
 assert.equal(p.samples,2);assert.equal(p.successRate,0.5);assert.equal(p.lastReason,'값 없음');
});

test('모르는 종류·조회처는 기록하지 않는다',()=>{
 const c=clock(),m=SM.create({now:c.now,persist:false});
 m.record('krIndex','KRX',{ok:true,ms:1});m.record('x','N',{ok:true,ms:1});
 assert.equal(m.snapshot().find(x=>x.kind==='krIndex').providers.every(p=>p.samples===0),true);
});

test('표본은 최근 50개만 유지하고 중앙값·P90을 계산한다',()=>{
 const c=clock(),m=SM.create({now:c.now,persist:false});
 for(let i=1;i<=60;i++){m.record('krDaily','KRX',{ok:true,ms:i*10});c.add(10)}
 const p=m.snapshot().find(x=>x.kind==='krDaily').providers[0];
 assert.equal(p.samples,50);assert.equal(p.medianMs,355);assert.equal(p.p90Ms,550);
});
