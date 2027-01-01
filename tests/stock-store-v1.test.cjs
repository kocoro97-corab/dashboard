// 종목 저장 화면 연결: 합성 응답만.
const test=require('node:test');const assert=require('node:assert/strict');
const {create}=require('../js/stock-store-v1.js');
function mem(){const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v))}}
test('신고가 지표는 10분 보관, 형식이 맞는 행만',async()=>{
 const calls=[];let t=0;const s=create({now:()=>t,post:async(a,b)=>{calls.push([a,b]);return {success:true,tradingDay:'2026-12-11',storedDays:61,fields:['code','name','venue','close','rate','value','high20','high60','value20','days','new20','new60','big'],rows:[['005930','예시','KOSPI',1,1,1,1,1,2e11,61,true,false,false],['bad']]}}});
 const v=await s.leaders();assert.equal(v.ok,true);assert.equal(v.map.size,1);assert.deepEqual([v.map.get('005930').new20,v.map.get('005930').value20],[true,2e11]);
 await s.leaders();t=11*60000;await s.leaders();assert.equal(calls.length,2);assert.deepEqual(calls[0],['krxLeaders',{minValue:0,top:300}]);
});
test('관심 종목은 국내 종목만, 바뀐 경우에만 보냄',async()=>{
 const st=mem();st.setItem('myinvest_sector_watch_v2',JSON.stringify(['005930','AAPL','000660','005930']));const calls=[];
 const s=create({storage:()=>st,post:async(a,b)=>{calls.push([a,b]);return {success:true,codes:b.codes}}});
 await s.syncWatch();await s.syncWatch();const kr=calls.filter(c=>c[0]==='krxWatch');assert.equal(kr.length,1);assert.deepEqual(kr[0][1].codes,['000660','005930']);
});
test('테마 요약: 평일 30분에 한 번, 대장주는 거래대금 1위',async()=>{
 let t=Date.parse('2026-12-14T10:00:00+09:00');const calls=[];const s=create({now:()=>t,post:async(a,b)=>{calls.push([a,b]);return {success:true,saved:b.themes.length}}});
 const top=[{no:'77',name:'예시테마',rate:3.2,val:5000,rows:[{code:'005930',name:'가',val:1000},{code:'000660',name:'나',val:4000}]},{no:'x y',name:'잘못',rows:[]}];
 assert.equal((await s.saveThemes(top)).saved,1);const th=calls[0][1];assert.equal(th.day,'2026-12-14');assert.deepEqual([th.themes[0].leader,th.themes[0].value,th.themes[0].members],['000660',5000,2]);
 t+=10*60000;assert.equal((await s.saveThemes(top)).skipped,true);
 t=Date.parse('2026-12-13T10:00:00+09:00')+86400000*7;// 일요일
 assert.equal((await s.saveThemes(top)).skipped,true);
});
test('테마 요약: 평일 휴장일 날짜로는 저장하지 않고, 10시 개장인 1월 4일에는 저장한다',async()=>{
 const keep={};for(const k of ['MYInvestMarketRestV1','MYInvestMarketHolidays','MYInvestUsTopV1','__MYINVEST_TEST_NO_AUTOSTART'])keep[k]=globalThis[k];
 globalThis.__MYINVEST_TEST_NO_AUTOSTART=true;globalThis.MYInvestMarketHolidays=require('../js/calendar-market-holidays.js');require('../js/kr-completed-session-calendar-v1.js');require('../js/krx-saved-close-panel.js');globalThis.MYInvestUsTopV1=require('../js/us-top-v1.js');
 const top=[{no:'77',name:'예시테마',rate:1,val:10,rows:[{code:'005930',name:'가',val:10}]}],days=[];let t=0;const s=create({now:()=>t,post:async(a,b)=>{days.push(b.day);return {success:true,saved:1}}});
 const go=when=>{t=Date.parse(when+':00+09:00');return s.saveThemes(top)};
 try{
  globalThis.MYInvestMarketRestV1=require('../js/market-rest-v1.js');
  for(const d of ['2026-12-31T10:00','2027-01-01T10:00','2027-02-08T10:00'])assert.equal((await go(d)).skipped,true,d);
  // 장이 열리기 전에 받은 것은 직전 거래일 값이다. 저장은 1분 뒤에 하므로 저장하는 때가 아니라 받기 시작한 때로 본다.
  for(const d of ['2027-01-04T00:30','2027-01-04T07:30','2027-01-04T09:30','2027-01-04T10:04'])assert.equal((await go(d)).skipped,true,d);
  const at=w=>({at:Date.parse(w+':00+09:00')});t=Date.parse('2027-01-04T10:05:30+09:00');assert.equal((await s.saveThemes(top,at('2027-01-04T10:04'))).skipped,true);
  assert.equal((await s.saveThemes(top,at('2026-12-30T15:00'))).skipped,true,'지난 거래일에 받은 것');assert.deepEqual(days,[]);
  assert.equal((await go('2027-01-04T10:05')).ok,true);
  assert.equal((await go('2027-01-05T08:59')).skipped,true);assert.equal((await go('2027-01-05T09:05')).ok,true,'평소에는 9시 개장');assert.equal((await go('2027-01-05T20:00')).ok,true,'마감 뒤에도 저장');assert.equal((await go('2029-05-01T10:00')).ok,true,'달력에 없는 해는 평소처럼');
  delete globalThis.MYInvestMarketRestV1;assert.equal((await go('2030-01-01T10:00')).ok,true,'휴장일 모듈이 없어도 평소처럼');
  assert.deepEqual(days,['2027-01-04','2027-01-05','2027-01-05','2029-05-01','2030-01-01']);
 }finally{for(const k in keep)if(keep[k]===undefined)delete globalThis[k];else globalThis[k]=keep[k]}
});
test('매매일 고정: 최근 국내 매매만, 날짜별 묶음',async()=>{
 const now=Date.parse('2026-12-14T12:00:00+09:00'),calls=[];const s=create({now:()=>now,post:async(a,b)=>{calls.push(b);return {success:true}}});
 const r=await s.pinTrades([{listingId:'KR:005930',at:now-3600000},{listingId:'US:AAPL',at:now},{listingId:'KR:000660',at:now-40*86400000},{listingId:'KR:000660',at:Date.parse('2026-12-11T10:00:00+09:00')}]);
 assert.equal(r.pinned,2);assert.deepEqual(calls.map(c=>[c.day,c.codes]),[['2026-12-14',['005930']],['2026-12-11',['000660']]]);
});

test('주도주 지표: 52주 신고가는 참·거짓·모름을 가르고, 예전 중계면 값이 없다고 알린다',async()=>{
 const f=['code','new20','new60','big','value20','days','high20','high60'],ask=(fields,rows)=>create({now:()=>0,storage:()=>null,post:async()=>({success:true,tradingDay:'2026-12-30',storedDays:236,fields,rows})}).leaders();
 let v=await ask([...f,'h250','n250','new52'],[['000010',true,true,false,1,60,1,1,9,236,true],['000020',true,true,false,1,60,1,1,9,236,false],['000030',true,true,false,1,60,1,1,9,30,null]]);
 assert.equal(v.has52,true);assert.deepEqual(['000010','000020','000030'].map(c=>v.map.get(c).new52),[true,false,null]);assert.equal(v.map.get('000010').h250,9);
 v=await ask(f,[['000010',true,true,false,1,60,1,1]]);assert.equal(v.ok,true);assert.equal(v.has52,false);assert.equal(v.map.get('000010').new52,null);assert.equal(v.map.get('000010').new60,true);assert.equal(v.map.get('000010').h250,null,'예전 중계면 모름');
});
test('미국 종목: 코드만, 겹침 없이 최대 60개, 일주일에 한 번, 새 코드만 보내고 실패하면 10분 쉰다',async()=>{
 const st=mem(),calls=[],keep=globalThis.MYInvestHoldingQuotesV1,keepWire=globalThis.DashboardTransport;let t=1e12,held=['TST.B','TSTA'],mode='ok';
 const watch=a=>st.setItem('myinvest_sector_watch_v2',JSON.stringify(a)),only=()=>calls.filter(c=>c[0]==='usWatch');
 globalThis.MYInvestHoldingQuotesV1={shared:{codes:async()=>[],usCodes:()=>held}};
 const s=create({now:()=>t,storage:()=>st,post:async(a,b)=>{calls.push([a,b]);if(mode==='throw')throw Error('거절');return mode==='ok'?{success:true,count:b.codes?.length}:mode==='full'?{success:true,count:b.codes.length-1}:mode==='other'?{success:true,status:'failed',reason:'OWNER_ONLY'}:mode==='old'?{success:true}:{success:false}}});
 try{
  watch(['TSTA','TSTC','005930','tst','TOOLONG','<x>',null,5]);
  for(const wire of [undefined,{isRelay:()=>false}]){globalThis.DashboardTransport=wire;await s.syncUs();await s.syncWatch();assert.equal(only().length,0,'중계가 아닌 연결에는 보내지 않음')}
  globalThis.DashboardTransport={isRelay:()=>true};calls.length=0;
  await Promise.all([s.syncUs(),s.syncUs()]);assert.equal(only().length,1,'겹치지 않음');assert.deepEqual(only()[0],['usWatch',{codes:['TST-B','TSTA','TSTC']}],'보유 먼저, 코드만');
  assert.equal((await s.syncUs()).skipped,true);t+=6*86400000;await s.syncUs();assert.equal(only().length,1);
  watch(['TSTC','TSTD']);await s.syncUs();assert.deepEqual(only()[1][1].codes,['TSTD']);
  t+=1.5*86400000;await s.syncUs();assert.deepEqual(only()[2][1].codes,['TST-B','TSTA','TSTC'],'일주일이 지난 것만 다시');
  for(const m of ['bad','throw','full','old']){mode=m;watch(['TSTE','TSTE'+{bad:'B',throw:'X',full:'F',old:'O'}[m]]);const n=only().length;assert.equal((await s.syncUs()).ok,false);await s.syncUs();assert.equal(only().length,n+1);t+=10*60000;assert.ok(!Object.keys(JSON.parse(st.getItem('myinvest_stock_store_us_v1'))).some(c=>c.startsWith('TSTE')),m+': 다 들어가지 않았으면 보낸 것으로 적지 않는다')}
  mode='other';{const n=only().length;await s.syncUs();t+=59*60000;await s.syncUs();assert.equal(only().length,n+1,'주인이 아닌 계정은 한 시간 쉰다');t+=60000;await s.syncUs();assert.equal(only().length,n+2);t+=60*60000}
  mode='ok';held=[];watch(Array.from({length:90},(_,i)=>'Q'+String.fromCharCode(65+i%26)+String.fromCharCode(65+(i/26|0))));await s.syncUs();assert.equal(only().at(-1)[1].codes.length,60);
  watch(['TSTZ']);await s.syncWatch();await new Promise(r=>setTimeout(r,2));assert.deepEqual(only().at(-1)[1].codes,['TSTZ'],'관심 종목을 맞출 때 함께');
  const saved=st.getItem('myinvest_stock_store_us_v1');assert.ok(Object.entries(JSON.parse(saved)).every(([k,v])=>/^[A-Z]{1,5}(-[A-Z])?$/.test(k)&&Number.isFinite(v)));
  for(const broken of ['{','[1]','{"TSTZ":"x"}','{"TSTZ":9e99}']){st.setItem('myinvest_stock_store_us_v1',broken);const n=only().length;await s.syncUs();assert.equal(only().length,n+1,broken)}
 }finally{if(keep===undefined)delete globalThis.MYInvestHoldingQuotesV1;else globalThis.MYInvestHoldingQuotesV1=keep;if(keepWire===undefined)delete globalThis.DashboardTransport;else globalThis.DashboardTransport=keepWire}
});
