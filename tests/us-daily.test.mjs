// 미국 일봉 서버 저장본: 확정된 날만 저장, 장 밖에서는 외부 조회 없이 응답, 장중에는 예비, 코드만 저장(합성 응답 + 실제 SQLite).
import test from 'node:test';
import assert from 'node:assert/strict';
import {sqliteD1} from './helpers/sqlite-d1.mjs';
import {chartText} from './helpers/us-daily-fixture.mjs';
import {createUsDaily,slimUsDaily,usDailyKey,usDailyOp,usDailyPicks,usDailyUrl,usQuiet,usSettledDay,US_DAILY} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/us-daily.mjs';
import {createGateway} from '../relay/worker/dev-relay-candidate/active-worker-1fd5de3a.mjs';
const ny=s=>Date.parse(s+':00-05:00'),Y3=c=>usDailyUrl(c).replace('1y','3mo'),DAY=86400000;
const memory=()=>{const m=new Map();return {m,get:async k=>structuredClone(m.get(k)),put:async(k,v)=>{m.set(k,structuredClone(v))}}};
const codeOf=u=>u.split('/chart/')[1].split('?')[0];
function rig(start){
 const c={t:ny(start),db:sqliteD1(),storage:memory(),asked:[],top:null,tops:0,reply:null};
 c.store=createUsDaily({db:c.db,now:()=>c.t});
 c.run=async when=>{if(when)c.t=ny(when);c.asked=[];return usDailyOp({storage:c.storage,env:{MARKET_D1:c.db},now:()=>c.t,usTop:async()=>{c.tops++;if(c.top instanceof Error)throw c.top;return c.top},
  fetchImpl:async u=>{const code=codeOf(u);c.asked.push(code);return c.reply?c.reply(code):new Response(chartText(code,usSettledDay(c.t)),{status:200})}})};
 return c;
}
test('확정 거래일: 마감 45분 뒤부터 그날, 그 전과 휴장일·주말은 직전 거래일',()=>{
 for(const [at,day,quiet] of [['2026-12-30T09:29','2026-12-29',true],['2026-12-30T09:30','2026-12-29',false],['2026-12-30T16:00','2026-12-29',false],['2026-12-30T16:44','2026-12-29',false],['2026-12-30T16:45','2026-12-30',true],['2026-12-30T23:59','2026-12-30',true],['2026-12-31T05:00','2026-12-30',true],['2027-01-01T12:00','2026-12-31',true],['2027-01-03T12:00','2026-12-31',true],['2027-01-04T08:00','2026-12-31',true],
  ['2026-12-24T13:44','2026-12-23',false],['2026-12-24T13:45','2026-12-24',true]])assert.deepEqual([usSettledDay(ny(at)),usQuiet(ny(at))],[day,quiet],at);
 assert.equal(usSettledDay(Date.parse('2027-07-06T16:45:00-04:00')),'2027-07-06','여름 시간');assert.equal(usSettledDay(Date.parse('2027-07-06T16:44:00-04:00')),'2027-07-02');
});
test('주소: 화면이 쓰는 1년·3개월 일봉만',()=>{
 assert.deepEqual(usDailyKey(usDailyUrl('AAPL')),{code:'AAPL',column:'y1'});assert.deepEqual(usDailyKey(Y3('BRK-B')),{code:'BRK-B',column:'m3'});
 for(const u of [null,usDailyUrl('005930.KS'),usDailyUrl('%5EDJI'),usDailyUrl('AAPL')+'&x=1',usDailyUrl('AAPL').replace('1y','1d'),usDailyUrl('aapl'),usDailyUrl('AAPL').replace('query1','query2')])assert.equal(usDailyKey(u),null,String(u));
});
test('저장 본문: 수정 종가를 빼고 값은 그대로, 3개월 본문은 같은 자료의 뒷부분',()=>{
 const text=chartText('AAPL','2026-12-30'),v=slimUsDaily(text,'AAPL','2026-12-30'),a=JSON.parse(text).chart.result[0],b=JSON.parse(v.y1).chart.result[0],m=JSON.parse(v.m3).chart.result[0];
 assert.deepEqual(b.meta,{...a.meta,range:'1y'});assert.deepEqual(b.timestamp,a.timestamp);assert.equal(b.indicators.adjclose,undefined);assert.deepEqual(b.indicators.quote[0].volume,a.indicators.quote[0].volume);
 for(const k of ['open','high','low','close'])b.indicators.quote[0][k].forEach((x,i)=>assert.ok(Math.abs(x/a.indicators.quote[0][k][i]-1)<1e-7));
 const n=m.timestamp.length;assert.ok(n>=61&&n<=66,String(n));assert.equal(m.meta.range,'3mo');assert.deepEqual(m.timestamp,a.timestamp.slice(-n));assert.equal(m.meta.chartPreviousClose,b.indicators.quote[0].close.at(-n-1));
 assert.ok(v.y1.length+v.m3.length<30000,'종목 하나 30KB 안: '+(v.y1.length+v.m3.length));
});
test('저장하지 않는 답: 다른 종목·통화·시간대·거래일, 빈 마지막 종가, 짝이 안 맞는 배열',()=>{
 const ok=(t,c='AAPL',d='2026-12-30')=>slimUsDaily(t,c,d);assert.ok(ok(chartText('AAPL','2026-12-30')));
 assert.equal(ok(chartText('MSFT','2026-12-30')),null);assert.equal(ok(chartText('AAPL','2026-12-29')),null,'아직 그날 봉이 없음');assert.equal(ok(chartText('AAPL','2026-12-31')),null);
 assert.equal(ok(chartText('AAPL','2026-12-30',{meta:{currency:'CAD'}})),null);assert.equal(ok(chartText('AAPL','2026-12-30',{meta:{exchangeTimezoneName:'America/Toronto'}})),null);
 assert.equal(ok(chartText('AAPL','2026-12-30',{meta:{regularMarketTime:ny('2026-12-29T16:00')/1000}})),null);
 assert.equal(ok(chartText('AAPL','2026-12-30',{close:(i,n)=>i===n-1?null:100})),null);assert.equal(ok('{'),null);assert.equal(ok('{}'),null);
 const j=JSON.parse(chartText('AAPL','2026-12-30'));j.chart.result[0].indicators.quote[0].volume.pop();assert.equal(ok(JSON.stringify(j)),null);
});
test('보낸 종목 올리기: 코드만, 모양이 틀리면 거절, 같은 목록은 다시 쓰지 않음, 기한은 줄지 않음',async()=>{
 const c=rig('2026-12-30T20:00');
 for(const bad of [null,'AAPL',['aapl'],['005930'],['AAPL','A;B'],[1],Array(61).fill('AAPL')])assert.equal((await c.store.watch(bad)).status,'invalid',JSON.stringify(bad));
 assert.throws(()=>c.db.raw.prepare('SELECT * FROM us_daily_v1').all(),'틀린 요청은 표도 만들지 않는다');
 assert.deepEqual(await c.store.watch(['AAPL','BRK-B','AAPL']),{status:'ok',count:2});
 const cols=c.db.raw.prepare('PRAGMA table_info(us_daily_v1)').all().map(x=>x.name);assert.deepEqual(cols,['code','until','day','at','y1','m3'],'누구의 종목인지·수량·금액 칸이 없다');
 const w=c.db.stats().writes;await c.store.watch(['AAPL','BRK-B']);assert.equal(c.db.stats().writes,w);
 await c.store.want(['AAPL'],US_DAILY.PICK_MS);assert.equal(c.db.raw.prepare("SELECT until FROM us_daily_v1 WHERE code='AAPL'").get().until,c.t+30*DAY);
 assert.deepEqual(await c.store.watch([]),{status:'ok',count:0});
});
test('표가 차면 새 종목은 받지 않고 있던 종목의 기한만 늘린다',async()=>{
 const c=rig('2026-12-30T20:00');const az='ABCDEFGHIJKLMNOPQRSTUVWXYZ',all=Array.from({length:US_DAILY.ROWS_MAX},(_,i)=>'Q'+az[Math.floor(i/26)%26]+az[i%26]);
 for(let i=0;i<all.length;i+=60)await c.store.want(all.slice(i,i+60),4*DAY);
 const n=()=>c.db.raw.prepare('SELECT COUNT(*) n FROM us_daily_v1').get().n;assert.equal(n(),300);
 assert.deepEqual(await c.store.watch(['AAPL',all[0]]),{status:'ok',count:1},'표에 있는 것만 센다');assert.equal(n(),300);assert.equal(c.db.raw.prepare('SELECT until FROM us_daily_v1 WHERE code=?').get(all[0]).until,c.t+30*DAY);
 c.t+=5*DAY;await c.store.prune();assert.equal(n(),1,'기한이 지난 것은 지운다');
});
test('예약 실행: 장중·마감 45분 전에는 쉬고, 그 뒤 12종목씩 받아 하루 한 번으로 끝낸다',async()=>{
 const c=rig('2026-12-30T12:00');await c.store.watch(Array.from({length:30},(_,i)=>'T'+String.fromCharCode(65+i%26)+(i>25?'B':'A')));
 assert.equal((await c.run()).status,'open');assert.equal((await c.run('2026-12-30T16:40')).status,'open');assert.equal(c.asked.length,0);
 let r=await c.run('2026-12-30T16:45');assert.deepEqual([r.status,r.saved,c.asked.length],['ok',12,12]);
 r=await c.run('2026-12-30T16:50');assert.equal(r.saved,12);r=await c.run('2026-12-30T16:55');assert.equal(r.saved,6);
 assert.equal((await c.run('2026-12-30T17:00')).status,'done');
 const reads=c.db.stats();for(let m=5;m<60;m+=5)assert.equal((await c.run('2026-12-30T17:'+String(m).padStart(2,'0'))).status,'done');assert.deepEqual(c.db.stats(),reads,'끝난 뒤 한 시간은 D1도 보지 않는다');
 await c.store.watch(['NEW']);await c.run('2026-12-30T18:00');assert.deepEqual(c.asked,['NEW'],'새로 올라온 종목만');
 await c.run('2026-12-31T17:00');assert.equal(c.asked.length,12,'다음 거래일에는 다시');
 await c.run('2026-12-31T17:05');await c.run('2026-12-31T17:10');await c.run('2027-01-02T10:00');await c.run('2027-01-02T11:30');assert.equal(c.asked.length,0,'연휴에는 받지 않는다');
});
test('예약 실행: 표도 종목도 없으면 외부 조회 없이 끝난다',async()=>{const c=rig('2026-12-30T17:00');assert.equal((await c.run()).status,'done');assert.equal(c.asked.length,0)});
test('원천이 막히면 30분 쉬고 저장본을 지키며, 틀린 종목은 하루 세 번까지만 묻는다',async()=>{
 const c=rig('2026-12-30T17:00');await c.store.watch(['AAPL','GONE']);
 c.reply=()=>new Response('x',{status:429});assert.equal((await c.run()).status,'blocked');assert.equal((await c.run('2026-12-30T17:25')).status,'rest');assert.equal(c.asked.length,0);
 c.reply=code=>code==='GONE'?new Response('{}',{status:404}):new Response(chartText(code,'2026-12-30'),{status:200});
 assert.deepEqual((({status,saved,failed})=>({status,saved,failed}))(await c.run('2026-12-30T17:30')),{status:'ok',saved:1,failed:1});
 await c.run('2026-12-30T17:35');await c.run('2026-12-30T17:40');assert.deepEqual(c.asked,['GONE']);
 assert.equal((await c.run('2026-12-30T17:45')).status,'done');await c.run('2026-12-30T19:00');assert.equal(c.asked.length,0);
 // 다음 날 원천이 막혀도 어제 저장본은 남는다.
 c.reply=()=>{throw Error('NET')};await c.run('2026-12-31T17:00');const f=await c.store.fallback(usDailyUrl('AAPL'));assert.match(f.body,/"symbol":"AAPL"/);assert.equal(await c.store.fresh(usDailyUrl('AAPL')),null,'어제 것을 오늘 것으로 주지 않는다');
});
test('주도주 후보: 주식만, 시총 20억 달러 이상(모르면 포함), 거래대금 순 60개, 거래일마다 한 번만 묻는다',async()=>{
 const row=(s,o={})=>({s,p:10,v:1000,mc:5e9,t:'EQ',...o}),at=ny('2026-12-30T17:00');
 assert.deepEqual(usDailyPicks({at,rows:[row('AAA'),row('BRK.B',{v:9000}),row('SPY',{t:'ETF'}),row('TINY',{mc:1e9}),row('UNK',{mc:null,v:2000}),row('BAD1')]},at),['BRK-B','UNK','AAA']);
 assert.deepEqual(usDailyPicks({at:at-5*DAY,rows:[row('AAA')]},at),[]);assert.deepEqual(usDailyPicks(null,at),[]);
 assert.equal(usDailyPicks({at,rows:Array.from({length:90},(_,i)=>row('A'+String.fromCharCode(65+i%26)+String.fromCharCode(65+Math.floor(i/26))))},at).length,60);
 const c=rig('2026-12-30T17:00');c.top=Error('X');assert.equal((await c.run()).status,'done');await c.run('2026-12-30T17:30');assert.equal(c.tops,1);
 c.top={at,rows:[row('AAA')]};const r=await c.run('2026-12-30T18:05');assert.equal(r.saved,1);assert.equal(c.tops,2);await c.run('2026-12-30T19:30');await c.run('2026-12-30T21:00');assert.equal(c.tops,2);
});
test('방금 새로 받은 목록에서도 후보가 남는다: 목록 시각이 실행 시작보다 늦고, 목록을 적은 쪽 시계가 조금 앞서도 된다',async()=>{
 const row=s=>({s,p:10,v:1000,mc:5e9,t:'EQ'}),at=ny('2026-12-30T17:00');
 // 받는 데 3초가 걸리고, 목록 시각은 받은 순간(앞선 시계면 그보다 늦은 시각)이다.
 for(const skew of [0,40,US_DAILY.SKEW_MS]){
  const c=rig('2026-12-30T17:00');Object.defineProperty(c,'top',{get(){c.t+=3000;return {at:c.t+skew,rows:[row('AAA'),row('BRK.B')]}}});
  const r=await c.run();assert.deepEqual([r.status,r.saved,c.tops],['ok',2,1],'시계 차이 '+skew);assert.deepEqual([...c.asked].sort(),['AAA','BRK-B']);
  assert.match((await c.store.fresh(usDailyUrl('BRK-B'))).body,/"symbol":"BRK-B"/);
  await c.run('2026-12-30T18:30');assert.equal(c.tops,1,'그 거래일에는 다시 묻지 않는다');
 }
 assert.deepEqual(usDailyPicks({at:at+US_DAILY.SKEW_MS+1,rows:[row('AAA')]},at),[],'먼 앞날의 시각은 믿지 않는다');assert.deepEqual(usDailyPicks({rows:[row('AAA')]},at),[]);
});
test('목록 시각의 여유는 딱 1분이다: 1분 앞선 것은 쓰고, 그보다 조금이라도 앞서면 쓰지 않는다',()=>{
 const at=ny('2026-12-30T17:00'),f=ahead=>usDailyPicks({at:at+ahead,rows:[{s:'AAA',p:10,v:1000,mc:5e9,t:'EQ'}]},at).length;
 assert.equal(f(60000),1);for(const ahead of [60001,61000,120000,600000])assert.equal(f(ahead),0,String(ahead));assert.equal(US_DAILY.SKEW_MS,60000);
});
// D1이 막힌 모양: 쓰기만(하루 쓰기 한도) 또는 읽기까지. 객체 저장소는 따로라 그대로 쓸 수 있다.
const blockable=(db,mode)=>{const stop=sql=>mode.on==='all'||mode.on==='write'&&!/^\s*(SELECT|WITH)/i.test(sql),no=()=>{mode.tried++;throw Error('D1_ERROR: Exceeded daily limit (synthetic)')};
 const wrap=x=>({sql:x.sql,args:x.args,run:async()=>stop(x.sql)?no():x.run(),all:async()=>stop(x.sql)?no():x.all(),first:async()=>stop(x.sql)?no():x.first(),bind:(...a)=>wrap(x.bind(...a))});
 return {...db,prepare:sql=>wrap(db.prepare(sql)),batch:async list=>list.some(x=>stop(x.sql))?no():db.batch(list)}};
// 06:45 KST(뉴욕 16:45)부터 한도가 풀리는 09:00 KST(뉴욕 19:00)까지, 그리고 그 뒤 한 시간을 5분마다 돌린다.
async function evening({mode='write',watch=[],top=null}){
 const c=rig('2026-12-30T10:00'),b={on:null,tried:0},plain=c.db;c.db=blockable(plain,b);if(watch.length)await c.store.watch(watch);c.top=top;
 const log=[];b.on=mode;for(let m=45;m<255;m+=5){const at=ny('2026-12-30T16:00')+m*60000;c.t=at;if(m>=180)b.on=null;const n=b.tried,r=await c.run();log.push({m,status:r.status,asked:c.asked.length,tried:b.tried-n,tops:c.tops})}
 return {c,plain,log,during:log.filter(x=>x.m<180),after:log.filter(x=>x.m>=180)};
}
test('D1에 쓰지 못하면 5분마다 되풀이하지 않고 30분씩 쉬며, 풀리면 이어서 저장한다',async()=>{
 const codes=Array.from({length:14},(_,i)=>'T'+String.fromCharCode(65+i)),x=await evening({watch:codes});
 assert.deepEqual(x.during.filter(r=>r.status!=='rest').map(r=>[r.m,r.status]),[[45,'unsaved'],[75,'unsaved'],[105,'unsaved'],[135,'unsaved'],[165,'unsaved']]);
 assert.ok(x.during.reduce((n,r)=>n+r.asked,0)<=5*US_DAILY.PER_RUN,'바깥 조회는 30분에 한 번 몫뿐');assert.ok(x.during.filter(r=>r.status==='rest').every(r=>r.asked===0&&r.tried===0),'쉬는 동안에는 Yahoo도 D1도 건드리지 않는다');
 assert.equal(x.after.find(r=>r.status==='ok').m,195,'쉬는 시간이 끝나면 바로');assert.equal(x.plain.raw.prepare("SELECT COUNT(*) n FROM us_daily_v1 WHERE day='2026-12-30'").get().n,14);
 assert.equal(x.c.storage.m.get(US_DAILY.KEY).saved,14,'저장하지 못한 것은 저장했다고 세지 않는다');
});
test('후보를 올리지 못해도 쉬고, 풀리면 한 시간을 더 기다리지 않고 다시 올려 저장한다',async()=>{
 const top={at:ny('2026-12-30T16:40'),rows:['AAA','BBB'].map(s=>({s,p:10,v:1000,mc:5e9,t:'EQ'}))};
 for(const watch of [[],['MSFT']]){
  const x=await evening({watch,top});assert.equal(x.during.filter(r=>r.status==='unsaved').length,5);assert.equal(x.during.reduce((n,r)=>n+r.asked,0),0,'올리지 못했으면 받지도 않는다');assert.equal(x.during.at(-1).tops,5);
  assert.equal(x.after.find(r=>r.status==='ok').m,195);assert.equal(x.plain.raw.prepare("SELECT COUNT(*) n FROM us_daily_v1 WHERE day='2026-12-30'").get().n,2+watch.length);
 }
});
test('D1을 읽지도 못할 때와, 올릴 목록은 없는데 지난 종목을 지우지 못할 때도 쉰다',async()=>{
 const x=await evening({mode:'all',watch:['AAPL']});assert.equal(x.during.filter(r=>r.status==='unsaved').length,5);assert.equal(x.during.reduce((n,r)=>n+r.asked,0),0);assert.equal(x.after.find(r=>r.status==='ok').m,195);
 // 후보를 이미 올린 뒤(그날 두 번째 실행부터)에 읽기가 막힌 때.
 const c=rig('2026-12-30T17:00'),b={on:null,tried:0};c.db=blockable(c.db,b);c.top={at:c.t,rows:Array.from({length:14},(_,i)=>({s:'T'+String.fromCharCode(65+i),p:10,v:1000,mc:5e9,t:'EQ'}))};
 assert.equal((await c.run()).saved,12);b.on='all';assert.equal((await c.run('2026-12-30T17:05')).status,'unsaved');assert.equal((await c.run('2026-12-30T17:30')).status,'rest');b.on=null;
 const r=await c.run('2026-12-30T17:35');assert.deepEqual([r.status,r.saved,c.tops],['ok',2,1]);assert.equal((await c.run('2026-12-30T17:40')).status,'done');
 // 쉬는 표시는 그날 것이다. 다음 거래일에는 처음부터 다시 본다.
 b.on='all';c.t=ny('2026-12-31T05:00');await c.run('2026-12-31T05:00');b.on=null;assert.equal((await c.run('2026-12-31T16:45')).status,'ok');
});
const GAS='https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec',expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
test('공개 읽기: 장 밖에서는 저장본, 장중에는 외부, 외부 실패면 지난 저장본이라고 알린다',async()=>{
 const c=rig('2026-12-30T17:00');await c.store.watch(['AAPL']);await c.run();let up=200;const calls=[],who={isAdmin:true};let info=0;
 const fetcher=async(url,opts)=>{if(url===GAS){const b=JSON.parse(opts.body);return Response.json(b.action==='appVersion'?{success:true,...expected}:(info++,{success:true,mustChangePassword:false,...who}))}calls.push(url);return new Response(up===200?'{"live":1}':'x',{status:up})};
 const g=createGateway({upstream:GAS,expected},fetcher,{},null,[],null,null,c.store);await g.verify();const tok='a'.repeat(64),ask=async(...u)=>g.publicBatch(u,tok);
 let [a,b,z]=await ask(usDailyUrl('AAPL'),Y3('AAPL'),usDailyUrl('MSFT'));assert.equal(a.source,'snap');assert.equal(a.stale,undefined);assert.match(a.text,/"range":"1y"/);assert.match(b.text,/"range":"3mo"/);assert.equal(a.receivedAt,c.t);assert.match(z.text,/live/);assert.deepEqual(calls,[usDailyUrl('MSFT')]);
 c.t=ny('2026-12-31T09:00');assert.equal((await ask(usDailyUrl('AAPL')))[0].source,'snap','개장 전');
 c.t=ny('2026-12-31T10:00');const before=c.db.stats().reads;[a]=await ask(usDailyUrl('AAPL'));assert.match(a.text,/live/);assert.equal(c.db.stats().reads,before,'장중에는 저장소를 보지 않는다');
 up=502;[a]=await ask(usDailyUrl('AAPL'));assert.equal(a.stale,true);assert.match(a.text,/"symbol":"AAPL"/);[a]=await ask(usDailyUrl('MSFT'));assert.equal(a.ok,false);
 c.t=ny('2027-01-12T10:00');[a]=await ask(usDailyUrl('AAPL'));assert.equal(a.ok,false,'열흘이 지난 저장본은 쓰지 않는다');
 up=200;c.db.raw.exec('DROP TABLE us_daily_v1');c.t=ny('2027-01-12T18:00');[a]=await ask(usDailyUrl('AAPL'));assert.match(a.text,/live/,'표가 없어도 지금처럼 동작');
});
test('미국 일봉 저장본은 주인에게만: 다른 로그인 계정은 저장본이 있든 없든 똑같이 원천 답이나 실패를 받고, 저장소도 읽지 않는다',async()=>{
 const c=rig('2026-12-30T17:00');await c.store.watch(['AAPL']);await c.run();let up=200,ok=true;const calls=[],asked=[];
 const fetcher=async(url,opts)=>{if(url===GAS){const b=JSON.parse(opts.body);asked.push(b.action);return Response.json(b.action==='appVersion'?{success:true,...expected}:{success:ok,mustChangePassword:false,isAdmin:false})}calls.push(url);return new Response(up===200?'{"live":1}':'x',{status:up})};
 const marks=[],g=createGateway({upstream:GAS,expected},fetcher,{},null,marks,null,null,c.store);await g.verify();const tok='b'.repeat(64),before=c.db.stats().reads,shape=({url,receivedAt,...x})=>x;
 for(const at of ['2026-12-30T17:00','2026-12-31T10:00'])for(up of [200,502]){c.t=ny(at);const [a,b]=await g.publicBatch([usDailyUrl('AAPL'),usDailyUrl('MSFT')],tok);assert.deepEqual(shape(a),shape(b),at+' '+up);assert.equal(a.ok,up===200);assert.equal(a.source,up===200?'direct':undefined)}
 up=200;const info={};assert.match(await g.public(usDailyUrl('AAPL'),tok,info),/live/);assert.equal(info.source,'direct');assert.equal(c.db.stats().reads,before);assert.ok(!marks.some(m=>m.startsWith('snap')));assert.equal(calls.length,9);
 const n=asked.length;await g.publicBatch(['https://query1.finance.yahoo.com/v8/finance/chart/%5EVIX?interval=1d&range=1d'],tok);assert.equal(asked.length,n,'다른 시세의 로그인 확인은 그대로 60초 재사용');
 ok=false;for(const f of [()=>g.public(usDailyUrl('AAPL'),'c'.repeat(64)),()=>g.publicBatch([usDailyUrl('AAPL')],'c'.repeat(64))])await assert.rejects(f,e=>e.code==='AUTH_REQUIRED'&&e.status===401);
});
