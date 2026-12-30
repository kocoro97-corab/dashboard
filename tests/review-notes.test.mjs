// 복기: 선정 기록·잠금·채점·규칙 비교. 지어낸 종목과 값, 실제 SQLite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {sqliteD1} from './helpers/sqlite-d1.mjs';
import * as rule from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/review-rule.mjs';
import {createReview,dayPlan,laterDays,parseYahooBars,PLAN,PICK_FIELDS,REVIEW,ODD_HOURS} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/review-notes.mjs';
import {usAfterClose,usNextDays,US_TOP,usTopGateOp} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/us-top.mjs';
import {createIntradayCollector} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-intraday-collect.mjs';
import {krxSchedule2027} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/krx-schedule-2027.mjs';
import {createKrxStockHistory} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/krx-stock-history.mjs';
const require=createRequire(import.meta.url),at=s=>Date.parse(s+'+09:00');
// 시험용 기준. 실제 기준 값이 아니다.
const RULE={version:'test-1',gate:{rate:2,KR:1e11,US:1e9},near:{gapDay:3,gap20:3},theme:{rise:0.5}};
// 비어 있는 기준. 실제 기준이 채워진 뒤에도 '기준이 없을 때' 시험이 그대로 돌게 직접 넘긴다.
const EMPTY={version:null,gate:{rate:null,KR:null,US:null},near:{},theme:{rise:null}};

test('실제 기준은 사용자가 정한 값이고, 화면과 중계의 기준은 같으며, 기준이 비면 기록하지 않는다',async()=>{
 assert.equal(rule.ruleReady(),true);assert.deepEqual(JSON.parse(JSON.stringify(rule.LEADER_RULE)),{version:'leader-1',gate:{rate:2,KR:1e11,US:1e9},near:{gapDay:3,gap20:3},theme:{rise:.5}});
 const ui=require('../js/leader-rule-v1.js');
 assert.deepEqual(JSON.parse(JSON.stringify(ui.LEADER_RULE)),JSON.parse(JSON.stringify(rule.LEADER_RULE)));
 const body=s=>s.slice(s.indexOf('const LEADER_RULE'),s.lastIndexOf('return out;')).replace(/export /g,'');
 const here=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 assert.equal(body(here('js/leader-rule-v1.js')),body(here('relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/review-rule.mjs')),'계산도 글자까지 같음');
 const r=createReview({db:sqliteD1(),fetchImpl:()=>{throw Error('조회 없음')},rule:EMPTY});assert.equal(await r.inMarket({day:'2027-01-05',t:'1000'}),'no-rule');
});
test('기준 검사: 빈 값·엉뚱한 값은 준비 안 됨',()=>{
 assert.equal(rule.ruleReady(RULE),true);
 for(const bad of [{version:null},{version:'A B'},{gate:{rate:2,KR:null,US:1e9}},{near:{}},{near:{gapDay:3}},{near:{gapDay:3,gap20:'3'}},{near:{gapDay:0,gap20:3}},{theme:{}},{theme:{rise:50}}])assert.equal(rule.ruleReady({...RULE,...bad}),false,JSON.stringify(bad));
 assert.equal(rule.ruleReady(null),false);
});
test('판정: 네 조건을 모두 넘어야 주도주, 모르는 값은 넘은 것으로 치지 않는다',()=>{
 const f=rule.features({price:12000,rate:12,value:3e11,base:1e11,h19:12100,h60:11900,high:12050}),r=v=>Math.round(v*100)/100;
 assert.deepEqual({...f,gap20:r(f.gap20),gapDay:r(f.gapDay)},{rate:12,value:3e11,mult:3,gap20:-0.83,new60:true,gapDay:-0.41});
 assert.deepEqual(rule.judgeLeader(f,'KR',RULE),{hit:['gapDay','gap20'],unknown:[],leader:true});
 assert.deepEqual(rule.judgeLeader(rule.features({price:100,rate:3,value:2e11}),'KR',RULE),{hit:[],unknown:['gapDay','gap20'],leader:false});
 assert.equal(rule.judgeLeader({...f,rate:1.9},'KR',RULE),null,'등락률 기준 미달');assert.equal(rule.judgeLeader({...f,value:9e10},'KR',RULE),null,'거래대금 미달');
 const J=x=>rule.judgeLeader(rule.features({rate:2,value:1e11,...x}),'KR',RULE);
 // 고가의 97%는 통과, 한 끗 아래는 탈락. 반올림해서 -3.00%로 보이는 값도 통과시키지 않는다.
 assert.equal(J({price:9700,high:10000,h19:9000}).leader,true);assert.deepEqual(J({price:96999,high:100000,h19:90000}).hit,[]);
 // 20일 고점에는 오늘 고가도 들어간다. 오늘 고가를 모르면 앞선 고점을 알아도 모름이다.
 assert.deepEqual(J({price:9800,high:9800,h19:10200}).hit,['gapDay']);assert.deepEqual(J({price:9800,h19:9000}).unknown,['gapDay','gap20']);assert.deepEqual(J({price:9800,high:9800}),{hit:['gapDay'],unknown:['gap20'],leader:false});
 // 순서: 주도주 먼저, 그 안에서 등락률·거래대금 순위 평균.
 assert.deepEqual(rule.orderLeaders([{code:'A',rate:20,value:9,leader:false},{code:'B',rate:3,value:2,leader:true},{code:'C',rate:5,value:5,leader:true}]).map(x=>x.code),['C','B','A']);
 const l=[{code:'A',value:5},{code:'B',value:9}],T=[{name:'가',rate:3,codes:['A','B'],up:3,count:4},{name:'나',rate:2,codes:['B'],up:4,count:4},{name:'다',rate:5,codes:['A'],up:1,count:9}];
 assert.deepEqual([...rule.topOfThemes(l,T,RULE)],[['B','가']],'한 종목은 한 번, 관련주가 못 오르는 테마는 빠짐');
});
test('하루 규칙 비교: 종가 정리, 눌림 분할, +3% 절반 익절, −5% 손절',()=>{
 const T=(...v)=>v.map((p,i)=>[['1000','1005','1010','1015','1530'][i],p]);
 // 100에 사서 104(익절 절반) → 98 마감: (3−2)/2=0.5
 let g=dayPlan(T(100,104,103,102,98),'1000',100);assert.equal(g[5],0.5);assert.equal(g[0],-2);assert.deepEqual(g.slice(1,5),[4,'1005',-2,'1530']);
 // 눌림: 고점 104에서 −3%(100.88), −6%(97.76) 두 번 → 평단 99.32, 마감 98. 98은 −5% 손절에 닿지 않음.
 g=dayPlan(T(100,104,100,97,98),'1000',100);assert.equal(g[6],2);assert.equal(g[7],-0.68);assert.equal(g[8],-1.33);assert.equal(g[9],-1.33);
 // 손절: 100에 산 것이 94에 닿으면 그때 값으로 끝, 뒤에 올라도 그대로.
 g=dayPlan(T(100,94,99,105,110),'1000',100);assert.equal(g[5],-6);assert.equal(g[0],10);
 // 눌림이 없으면 사지 않음으로 남긴다.
 g=dayPlan(T(100,101,102,103,104),'1000',100);assert.deepEqual(g.slice(6),[0,null,null,null]);
 assert.equal(dayPlan(T(100,101,102,103),'1000',100),null,'마감 기록이 없으면 채점하지 않음');assert.equal(dayPlan([],'1000',100),null);
 assert.deepEqual([PLAN.pull,PLAN.take,PLAN.stop],[[3,6,9],3,5]);
 assert.deepEqual([...PLAN.pull],[...require('../js/leader-radar-v1.js').RULES.pullback],'레이더의 눌림 원칙과 같음');
});
test('눌림: 기준은 그날 고점이고, 장 마지막 값에서 산 것도 끝 수익률에 들어간다',()=>{
 // 10시 앞의 고점 106에서 −3%(102.82) 아래로 내려온 102.8에서 한 번 산다(10시 값보다 비싸도 고점 기준이면 눌림).
 const g=dayPlan([['0930',106],['1000',100],['1005',102.8],['1530',103]],'1000',100);assert.deepEqual(g.slice(6,9),[1,2.82,.18]);
 // 마지막 값에서 두 번째 눌림에 닿으면 그 매입까지 넣은 평단으로 끝난다. 익절·손절이 없었으므로 '마감까지'와 같다.
 const e=dayPlan([['1000',100],['1525',99],['1530',93.5]],'1000',100);assert.deepEqual(e.slice(6),[2,-4.5,-2.09,-2.09]);
 // 앞에서 산 뒤 마지막 값에서 또 산 것, 절반 익절 뒤에는 더 사지 않는 것.
 const n=dayPlan([['1000',100],['1005',97],['1530',93.9]],'1000',100);assert.equal(n[6],2);assert.equal(n[8],n[9]);
 const h=dayPlan([['1000',100],['1005',96.9],['1010',100],['1530',93.9]],'1000',100);assert.equal(h[6],1);assert.equal(h[9],-.1);
});
test('다음 날·5일 뒤: 등락률을 이어 붙여 액면분할이 있어도 맞다',()=>{
 assert.deepEqual(laterDays([{open:101,high:112,low:99,close:110,prev:100}]),[1,12,-1,10]);
 // 이틀째 5분의 1 분할: 앞 종가는 22로 되짚는다.
 assert.deepEqual(laterDays([{open:101,high:112,low:99,close:110,prev:100},{open:22,high:24.2,low:21,close:24.2,prev:22}]),[1,21,-1,21]);
 assert.deepEqual(laterDays([null]),[null,null,null,null],'거래정지');
});

const theme=(rows)=>({stocks:rows.map(([c,r])=>({itemCode:c,fluctuationsRatio:String(Math.abs(r)),compareToPreviousPrice:{code:r<0?'5':'2'}}))});
function market(){
 const db=sqliteD1(),calls=[];let price={},themeOk=true;
 const J=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'Content-Type':'application/json'}});
 const f=async url=>{calls.push(url);
  if(url.endsWith('/stocks/theme?page=1&pageSize=100'))return themeOk?J({groups:[{no:7,name:'가테마',changeRate:'4.1'},{no:8,name:'나테마',changeRate:'-1'}]}):J({},500);
  if(url.includes('/theme/7?'))return J(theme([['100001',12],['100002',5],['900009',15],['100003',-1]]));
  if(url.includes('polling')){const day='2027-01-05',c=url.split('/').pop().split(',');return J({datas:c.filter(x=>price[x]).map(x=>({itemCode:x,closePrice:String(price[x][0]),fluctuationsRatio:String(price[x][1]),accumulatedTradingValueRaw:String(price[x][2]),highPrice:String(price[x][3]||price[x][0]),accumulatedTradingVolume:'1',localTradedAt:day+'T10:00:00+09:00'}))})}
  throw Error('뜻밖의 조회 '+url)};
 return {db,f,calls,set:p=>{price=p},theme:v=>{themeOk=v}};
}
async function krSeed(db){
 const h=createKrxStockHistory({db});await h.days();
 const st=db.raw.prepare("INSERT INTO krx_stat2_v1 (code,day,name,close,high,h20p,h60p,v20,n) VALUES (?,'2027-01-04',?,1000,?,?,?,?,200)");
 // 앞선 19거래일 일봉(5번째 날에 최고가).
 const past=[];for(let d=Date.parse('2027-01-04');past.length<19;d-=86400000){const x=new Date(d);if(x.getUTCDay()%6)past.push(x.toISOString().slice(0,10))}
 const bar=db.raw.prepare('INSERT INTO krx_bar_v1 VALUES (?,?,?,?,?,?,?,?)');past.forEach((d,i)=>{db.raw.prepare('INSERT INTO krx_bar_day_v1 VALUES (?,4,1)').run(d);for(const [c,h] of [['100001',1100],['100002',2000],['100003',1000],['900009',1050]])bar.run(d,c,900,i===4?h:950,900,900,0,1)});
 st.run('100001','가나전자',1010,1100,1105,1e11);st.run('100002','다라화학',1000,2000,2000,1e11);st.run('100003','마바',1000,1000,1000,1e11);st.run('900009','사아바이오',1000,1050,1060,2e10);
}
test('10시 선정 기록: 전날 상위 밖 테마 종목도 담고, 고정하고, 다시 넣거나 고칠 수 없다',async()=>{
 const m=market();await krSeed(m.db);
 const c=createIntradayCollector({db:m.db,fetchImpl:m.f,now:()=>at('2027-01-05T10:00:30')});await c.watch(['100001','100002','100003']);
 m.set({'100001':[1120,12,3e11],'100002':[1050,5,2e11],'100003':[990,-1,5e11],'900009':[1150,15,1.5e11,1160]});
 await c.collect(at('2027-01-05T10:00:30'));
 const r=createReview({db:m.db,fetchImpl:m.f,rule:RULE}),slot={day:'2027-01-05',t:'1000'};
 assert.equal(await r.inMarket(slot,at('2027-01-05T10:00:40')),'picked:2');
 const v=await r.read({days:5});assert.deepEqual([v.days,v.more,v.rule],[['2027-01-05'],false,'test-1']);
 const b=JSON.parse(v.picks[0][4]),i=Object.fromEntries(PICK_FIELDS.map((k,n)=>[k,n])),by=Object.fromEntries(b.picks.map(p=>[p[0],p]));
 assert.deepEqual(b.picks.map(p=>p[0]),['100001','900009','100002']);assert.equal(b.up,66.67);assert.deepEqual(b.themes,[['가테마',4.1,3,4]]);
 assert.equal(by['100001'][i.kind],2,'테마 거래대금 1위 주도주=대장주');assert.equal(by['900009'][i.kind],1);assert.equal(by['100002'][i.kind],0,'20일 고점에서 멀면 후보로만');
 assert.equal(by['900009'][i.hit],'gapDay,gap20');assert.equal(by['900009'][i.gap20],-.86);assert.deepEqual(by['100001'][i.themes],['가테마']);
 assert.deepEqual(m.db.raw.prepare('SELECT code FROM krx_pin_v1 ORDER BY code').all().map(x=>x.code),['100001','900009']);
 assert.equal(await r.inMarket(slot),'done');
 assert.throws(()=>m.db.raw.exec("UPDATE review_pick_v1 SET body='x'"),/REVIEW_LOCKED/);assert.throws(()=>m.db.raw.exec('DELETE FROM review_pick_v1'),/REVIEW_LOCKED/);
 m.db.raw.exec("INSERT OR REPLACE INTO review_pick_v1 VALUES ('KR','2027-01-05','10','x',1,'{}')");assert.equal(m.db.raw.prepare('SELECT rule FROM review_pick_v1').get().rule,'test-1','덮어쓰기도 막힘');
 // 고정한 종목은 다음 슬롯부터 5분 기록에 들어간다.
 await c.collect(at('2027-01-05T10:05:30'));assert.ok(m.db.raw.prepare("SELECT 1 ok FROM krx_tick_v1 WHERE code='900009' AND t='1005'").get());
});
test('테마를 못 받으면 10시 20분까지 다시 해 보고, 끝내 없으면 대장주 없이 남긴다. 휴장일은 기록이 없다',async()=>{
 const m=market();await krSeed(m.db);m.theme(false);m.set({'100001':[1120,12,3e11]});
 const c=createIntradayCollector({db:m.db,fetchImpl:m.f});await c.watch(['100001']);const r=createReview({db:m.db,fetchImpl:m.f,rule:RULE});
 await c.collect(at('2027-01-05T10:00:10'));assert.equal(await r.inMarket({day:'2027-01-05',t:'1000'}),'retry');
 await c.collect(at('2027-01-05T10:20:10'));assert.equal(await r.inMarket({day:'2027-01-05',t:'1020'}),'picked:1');
 const b=JSON.parse((await r.read()).picks[0][4]);assert.equal(b.themes,null);assert.equal(b.t,'1020');assert.equal(b.picks[0][11],1);
 assert.equal(await r.inMarket({day:'2027-01-06',t:'1000'}),'no-ticks');assert.equal(await r.inMarket({day:'2027-01-05',t:'1100'}),null);
});
test('마감 뒤: 10시 기록을 그날 채점, 일봉이 들어오면 다음 날·5일 뒤를 잇고, 빠진 날이 있으면 기다린다',async()=>{
 const m=market();await krSeed(m.db);const c=createIntradayCollector({db:m.db,fetchImpl:m.f});await c.watch(['100001']);const r=createReview({db:m.db,fetchImpl:m.f,rule:RULE});
 m.set({'100001':[1120,12,3e11]});await c.collect(at('2027-01-05T10:00:10'));await r.inMarket({day:'2027-01-05',t:'1000'});
 m.set({'100001':[1160,16,4e11,1170]});await c.collect(at('2027-01-05T13:00:10'));m.set({'100001':[1140,14,5e11,1170]});await c.collect(at('2027-01-05T15:35:10'));
 assert.equal(await r.offMarket(at('2027-01-05T15:45:00')),null,'30분에 한 번');
 assert.match(await r.offMarket(at('2027-01-05T15:40:00')),/^kr-picked/,'마감 기록이 빠졌으면 저장된 요약으로 채움');
 assert.equal(await r.offMarket(at('2027-01-05T16:10:00')),'kr-d0:2027-01-05');
 const v=await r.read(),g=JSON.parse(v.grades[0][4]).rows.find(x=>x[0]==='100001');assert.deepEqual(g.slice(0,7),['100001',1.79,3.57,'1300',0,'1000',2.39]);
 const bar=(d,rate,close)=>{m.db.raw.prepare('INSERT INTO krx_bar_v1 VALUES (?,?,?,?,?,?,?,?)').run(d,'100001',close,close,close,close,rate,1);m.db.raw.prepare('INSERT INTO krx_bar_day_v1 VALUES (?,1,1)').run(d)};
 m.db.raw.exec("INSERT INTO krx_tick_day_v1 VALUES ('2027-01-06',1)");bar('2027-01-07',10,1254);
 assert.equal(await r.offMarket(at('2027-01-07T16:10:00')),'kr-wait','1월 6일 일봉이 아직 없음');
 bar('2027-01-06',0,1140);assert.equal(await r.offMarket(at('2027-01-08T08:10:00')),'kr-d1:2027-01-05');assert.equal(await r.offMarket(at('2027-01-08T08:40:00')),'kr-d1:2027-01-05');
 for(const [d,x] of [['2027-01-08',0],['2027-01-11',0]])bar(d,x,1254);assert.equal(await r.offMarket(at('2027-01-12T16:10:00')),'kr-wait');
 bar('2027-01-12',10,1379);assert.equal(await r.offMarket(at('2027-01-13T08:10:00')),'kr-d5:2027-01-05');
 const all=(await r.read()).grades;assert.deepEqual(all.map(x=>x[1]+x[2]),['10d0','10d1','10d5','closed1']);
 assert.equal(JSON.parse(all[2][4]).to,'2027-01-12');assert.equal(JSON.parse(all[2][4]).rows[0][4],21);
 assert.throws(()=>m.db.raw.exec("UPDATE review_grade_v1 SET body='x'"),/REVIEW_LOCKED/);
});
test('미국: 마감 뒤 한 번 기록, 다음 날부터 채점, 휴장·조기 폐장 달력',async()=>{
 assert.deepEqual(usNextDays('2026-12-31',2),['2027-01-04','2027-01-05']);
 assert.deepEqual(usAfterClose(at('2027-01-06T06:20:00')),{day:'2027-01-05',after:20});assert.equal(usAfterClose(at('2027-01-06T05:50:00')).after,null);
 assert.equal(usAfterClose(Date.parse('2026-12-24T18:30:00Z')).after,30,'조기 폐장');
 const db=sqliteD1(),sec=d=>Date.parse(d+'T14:30:00Z')/1000,calls=[];
 const days=[];for(let d=Date.parse('2026-09-01');d<=Date.parse('2027-01-05');d+=86400000){const x=new Date(d);if(x.getUTCDay()%6)days.push(x.toISOString().slice(0,10))}
 let extra=[];const f=async url=>{calls.push(url);const all=[...days,...extra],c=all.map(d=>d==='2027-01-05'?112:d>'2027-01-05'?123.2:100);
  return new Response(JSON.stringify({chart:{result:[{timestamp:all.map(sec),indicators:{quote:[{open:c,high:c,low:c,close:c,volume:c.map((_,i)=>all[i]==='2027-01-05'?3e7:1e7)}]}}]}}))};
 const us=(rows,t)=>createReview({db,fetchImpl:f,rule:RULE,usRead:async()=>({status:'ok',at:at(t),src:'Y',rows})});
 const rows=[{s:'AAAA',n:'가상 회사',p:112,c:12,v:3e7,av:1e7,t:'EQ',at:at('2027-01-06T06:00:00')},{s:'EEEE',n:'가상 ETF',p:112,c:12,v:3e7,t:'ETF'},{s:'BBBB',n:'작은 회사',p:10,c:9,v:1e6,t:'EQ'}];
 assert.equal(await us(rows,'2027-01-06T05:50:00').offMarket(at('2027-01-06T06:15:00')),'us-wait','장중에 받은 목록은 쓰지 않음');
 const r=us(rows,'2027-01-06T06:15:00');assert.equal(await r.offMarket(at('2027-01-06T06:16:00')),'us-list:1');assert.equal(calls.length,0,'첫 실행은 목록만');assert.equal(await r.offMarket(at('2027-01-06T06:21:00')),'us-picked:1');assert.equal(calls.length,1);
 const v=await r.read({market:'US'}),p=JSON.parse(v.picks[0][4]).picks;assert.equal(p.length,1);assert.equal(p[0][9],'gapDay,gap20');assert.equal(p[0][5],3.36);assert.equal(p[0][11],1,'미국은 대장주를 따로 정하지 않음');
 assert.equal(await r.offMarket(at('2027-01-06T06:26:00')),null);assert.equal(await r.offMarket(at('2027-01-06T06:30:00')),'us-none');
 const quiet=createReview({db,fetchImpl:f,rule:EMPTY});assert.equal(await quiet.offMarket(at('2027-01-07T06:30:00')),'us-retry','다음 날 값이 아직 없으면 저장하지 않고 기다림');
 extra=['2027-01-06'];assert.equal(await quiet.offMarket(at('2027-01-07T07:00:00')),'us-d1:2027-01-05','기준이 비어도 있는 기록의 채점은 이어 감');
 assert.deepEqual(JSON.parse((await r.read({market:'US'})).grades[0][4]).rows,[['AAAA',10,10,10,10]]);
 assert.equal(parseYahooBars({}),null);
});
function usMany(n=10){
 const db=sqliteD1(),calls=[],bad=new Set(),days=[];for(let d=Date.parse('2026-09-01');d<=Date.parse('2027-01-06');d+=86400000){const x=new Date(d);if(x.getUTCDay()%6)days.push(x.toISOString().slice(0,10))}
 const ctl={down:false,bad,upto:'2027-01-05'},f=async url=>{const s=/chart\/([A-Z]+)/.exec(url)[1];calls.push(s);if(ctl.down||bad.has(s))throw Error('끊김');const use=days.filter(d=>d<=ctl.upto),c=use.map(d=>d==='2027-01-05'?112:100);
  return new Response(JSON.stringify({chart:{result:[{timestamp:use.map(d=>Date.parse(d+'T14:30:00Z')/1000),indicators:{quote:[{open:c,high:c,low:c,close:c,volume:c.map(()=>1e7)}]}}]}}))};
 const rows=Array.from({length:n},(_,i)=>({s:'AA'+String.fromCharCode(65+i),n:'가상'+i,p:112,c:12,v:3e7+i,av:1e7,t:'EQ'}));let lists=0;
 // 예약 실행처럼 매번 새로 만든다(중간 결과가 메모리가 아니라 D1에 남는지 본다).
 const run=t=>createReview({db,fetchImpl:f,rule:RULE,usRead:async()=>{lists++;return {status:'ok',at:at(t.slice(0,11)+'06:15:00'),src:'Y',rows}}}).offMarket(at(t));
 return {db,calls,ctl,run,get lists(){return lists},read:()=>createReview({db,rule:RULE}).read({market:'US'})};
}
test('미국 차트는 한 번에 4개씩 나눠 받고, 중간 결과를 이어 쓴 뒤 지운다',async()=>{
 const u=usMany(10);assert.equal(REVIEW.CHARTS,4);
 assert.equal(await u.run('2027-01-06T06:16:00'),'us-list:10');assert.equal(await u.run('2027-01-06T06:21:00'),'us-charts:4');assert.equal(await u.run('2027-01-06T06:26:00'),'us-charts:8');assert.equal(u.calls.length,8);
 assert.equal((await u.read()).days.length,0,'다 받기 전에는 기록이 없음');assert.equal(await u.run('2027-01-06T06:31:00'),'us-picked:10');assert.equal(u.calls.length,10);assert.equal(new Set(u.calls).size,10,'받은 것은 다시 묻지 않음');assert.equal(u.lists,1);
 assert.equal(u.db.raw.prepare('SELECT COUNT(*) n FROM review_work_v1').get().n,0);assert.ok(JSON.parse((await u.read()).picks[0][4]).picks.every(p=>p[10]===''),'모르는 값 없음');
 // 채점도 나눠 받고, 시작했으면 30분 차례가 아니어도 이어 간다.
 u.ctl.upto='2027-01-06';u.calls.length=0;assert.equal(await u.run('2027-01-07T06:16:00'),'us-list:10');u.db.raw.exec("INSERT INTO review_pick_v1 VALUES ('US','2027-01-06','close','test-1',1,'{\"picks\":[]}')");
 assert.equal(await u.run('2027-01-07T06:21:00'),null);assert.equal(await u.run('2027-01-07T06:30:00'),'us-part:4');assert.equal(await u.run('2027-01-07T06:35:00'),'us-part:8');assert.equal(await u.run('2027-01-07T06:40:00'),'us-d1:2027-01-05');assert.equal(u.calls.length,10);
});
test('미국 차트가 끊긴 날: 30분씩 쉬며 묻고, 일부만 못 받았으면 마지막 차례에 모름으로 남긴다',async()=>{
 const times=[];for(let m=375;m<530;m+=5)times.push('2027-01-06T'+String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')+':10');
 const u=usMany(10);u.ctl.down=true;const got=[];for(const t of times)got.push(await u.run(t));
 assert.ok(u.calls.length<=24,'하루 '+u.calls.length+'번');assert.ok(got.includes('us-rest'));assert.equal((await u.read()).days.length,0,'하나도 못 받으면 남기지 않음');
 const p=usMany(10);p.ctl.bad.add('AAC');const r=[];for(const t of times)r.push(await p.run(t));assert.ok(r.includes('us-picked:9'),String(r));assert.ok(p.calls.length<=16,'하루 '+p.calls.length+'번');
 const row=JSON.parse((await p.read()).picks[0][4]).picks.find(x=>x[0]==='AAC');assert.equal(row[10],'gapDay,gap20');assert.deepEqual([row[9],row[11]],['',0]);
});
test('장 시간이 다른 날: 새해 첫 거래일과 수능일의 뜻이 달라진 기록은 건너뛴다',async()=>{
 for(const d of krxSchedule2027().days.filter(d=>d.status==='regular'&&d.openMinute!==540))assert.equal(ODD_HOURS[d.day]?.open,d.openMinute,d.day);
 const q=market();await createIntradayCollector({db:q.db,fetchImpl:q.f}).watch(['100001']);const quiet=createReview({db:q.db,fetchImpl:()=>{throw Error('조회 없음')},rule:RULE});
 assert.equal(await quiet.inMarket({day:'2027-01-04',t:'1000'}),'odd-hours');assert.equal(await quiet.inMarket({day:'2027-01-04',t:'1100'}),null);assert.equal(await quiet.inMarket({day:'2027-01-04',t:'1535'}),'no-ticks','15시 30분에 닫는 날의 마감 기록은 그대로');
 assert.equal(await quiet.inMarket({day:'2027-11-18',t:'1010'}),'odd-hours');assert.equal(await quiet.inMarket({day:'2027-11-18',t:'1535'}),'odd-hours');
 const m=market();await krSeed(m.db);const c=createIntradayCollector({db:m.db,fetchImpl:async url=>{const r=await m.f(url),t=await r.text();return new Response(t.replaceAll('2027-01-05','2027-11-18'))}});await c.watch(['100001']);m.set({'100001':[1140,14,5e11]});await c.collect(at('2027-11-18T15:35:10'));
 const n=m.calls.length;assert.equal(await createReview({db:m.db,fetchImpl:m.f,rule:RULE}).offMarket(at('2027-11-18T15:40:00')),'kr-none');assert.equal(m.calls.length,n,'아직 장중인 값을 마감으로 남기지 않음');
});
test('그날 결과: 기준이 비어 있어도 마감 뒤 하루 한 줄 남기고, 지수가 그날 값이 아니면 기다린다',async()=>{
 const m=market();await krSeed(m.db);const c=createIntradayCollector({db:m.db,fetchImpl:m.f});await c.watch(['100001','100003']);
 let traded='2027-01-04';const J=o=>new Response(JSON.stringify(o)),f=async url=>url.includes('/index/')?J({datas:[{fluctuationsRatio:'1.20',compareToPreviousPrice:{code:url.endsWith('KOSDAQ')?'5':'2'},localTradedAt:traded+'T15:30:00+09:00'}]}):m.f(url);
 const r=createReview({db:m.db,fetchImpl:f,rule:EMPTY,now:()=>at('2027-01-08T10:00:00')});assert.equal(await r.offMarket(at('2027-01-05T16:10:00')),'kr-none','휴장일·기록 없는 날');
 m.set({'100001':[1140,14,5e11],'100003':[990,-1,5e11]});await c.collect(at('2027-01-05T15:35:10'));
 assert.equal(await r.offMarket(at('2027-01-05T15:40:00')),'kr-none','앞날 지수 값은 쓰지 않음');traded='2027-01-05';
 assert.equal(await r.offMarket(at('2027-01-05T16:10:00')),'kr-day');assert.equal(await r.recordDay('2027-01-05',1),'done');
 const v=await r.read({results:true});assert.equal(v.results.length,1);assert.deepEqual(JSON.parse(v.results[0][2]),{up:50,names:2,index:{KOSPI:1.2,KOSDAQ:-1.2},themes:[['가테마',4.1],['나테마',-1]]});
 assert.throws(()=>m.db.raw.exec("UPDATE review_day_v1 SET body='x'"),/REVIEW_LOCKED/);
 // 5분 기록은 있는데 장 결과를 못 남긴 지난 날만 '못 받음'이다. 오늘과, 기록을 시작하기 전 날은 아니다.
 assert.deepEqual(v.missing,[]);for(const d of ['2027-01-04','2027-01-06','2027-01-08'])m.db.raw.prepare('INSERT INTO krx_tick_day_v1 VALUES (?,1)').run(d);
 assert.deepEqual((await r.read({results:true})).missing,['2027-01-06']);assert.deepEqual((await r.read({results:true,before:'2027-01-06'})).missing,[]);
 for(const bad of [{results:false},{results:true,market:'US'}])assert.equal((await r.read(bad)).status,'invalid');
});
test('읽기 범위 검사와 하루 단위 넘기기',async()=>{
 const db=sqliteD1(),sent=[],spy={prepare:q=>{sent.push(q);return db.prepare(q)},batch:l=>db.batch(l)},r=createReview({db:spy});for(const bad of [{market:'JP'},{days:0},{days:21},{days:'5'},{before:'1'}])assert.equal((await r.read(bad)).status,'invalid');
 assert.deepEqual((await r.read()).picks,[],'표가 아직 없으면 기록 없음');assert.deepEqual((await r.read({results:true})).results,[]);
 await createReview({db,rule:EMPTY}).gradeKr('2027-01-06',true,1);
 for(const d of ['2027-01-04','2027-01-05','2027-01-06'])db.raw.prepare("INSERT INTO review_pick_v1 VALUES ('KR',?,'10','t',1,'{}')").run(d);
 const a=await r.read({days:2});assert.deepEqual([a.days,a.more],[['2027-01-06','2027-01-05'],true]);const b=await r.read({days:2,before:'2027-01-05'});assert.deepEqual([b.days,b.more],[['2027-01-04'],false]);
 assert.ok(sent.length&&sent.every(q=>/^SELECT /.test(q)),'읽을 때는 읽기 문장만 보냄');
 const broken=createReview({db:{prepare:()=>({bind(){return this},all:async()=>{throw Error('D1_ERROR: daily limit')}}),batch:async()=>[]}});await assert.rejects(broken.read(),/daily limit/,'읽지 못한 것을 기록 없음으로 말하지 않음');
});
test('장중에 받은 미국 목록은 장이 끝나면 다시 받는다',async()=>{
 const map=new Map(),st={get:async k=>map.get(k),put:async(k,v)=>void map.set(k,v)},open=Date.parse('2027-01-05T20:58:00Z');
 map.set(US_TOP.KEY,{last:{at:open,rows:[{s:'A'}]},running:0});
 assert.equal((await usTopGateOp(st,{op:'get'},open+60000)).fresh,true);assert.equal((await usTopGateOp(st,{op:'get'},Date.parse('2027-01-05T21:05:00Z'))).fresh,false);
});
test('배포 목록이 실제로 불러오는 모듈을 하나도 빠뜨리지 않는다',()=>{
 const root=path.resolve('relay/worker/dev-relay-candidate'),names=JSON.parse(execFileSync('python3',['-c','import sys,json;sys.path.insert(0,sys.argv[1]);sys.dont_write_bytecode=True;import deploy_content as d;print(json.dumps([[n for n,_ in d.modules()],d.ENTRY]))',root],{encoding:'utf8'}));
 const seen=new Set(),walk=f=>{if(seen.has(f))return;seen.add(f);for(const m of readFileSync(f,'utf8').matchAll(/^\s*(?:import|export)\b[^;'"]*?(?:from\s*)?['"](\.[^'"]+)['"]/gm))walk(path.resolve(path.dirname(f),m[1]))};
 walk(path.join(root,names[1]));const missing=[...seen].map(f=>path.relative(root,f)).filter(f=>!names[0].includes(f));
 assert.ok(seen.size>20);assert.deepEqual(missing,[]);
});
