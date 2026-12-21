'use strict';
// 가짜 값만 쓴다.
const {test}=require('node:test'),assert=require('node:assert/strict');
const AD=require('../js/asset-daily-v1.js');
const at=(d,hm)=>Date.parse('2026-12-'+d+'T'+hm+':00+09:00');
const snap=(extra={})=>({complete:true,nhLoaded:true,externalLoaded:true,draft:false,result:{summary:{valueKrw:1234567.4,costKrw:1000000,profitKrw:234567.4}},
  byMarket:[{key:'국내',valueKrw:1000000},{key:'해외',valueKrw:234567.4}],combined:[{},{},{}],...extra});

test('완성된 날만 저장할 값을 만든다(합계·시장별·종목 수만)',()=>{
  const s=AD.toSnapshot(snap(),at(21,'15:00'));
  assert.deepEqual(s,{day:'2026-12-21',valueKrw:'1234567',costKrw:'1000000',profitKrw:'234567',domesticKrw:'1000000',overseasKrw:'234567',holdings:3,complete:true});
  for(const bad of [{complete:false},{nhLoaded:false},{externalLoaded:false},{draft:true},{result:{summary:{valueKrw:null}}},{result:{summary:{valueKrw:0}}}])
    assert.equal(AD.toSnapshot(snap(bad),at(21,'15:00')),null,JSON.stringify(bad));
  assert.equal(AD.toSnapshot(snap({result:{summary:{valueKrw:5,costKrw:null,profitKrw:-3.6}}}),at(21,'10:00')).profitKrw,'-4');
});

test('저장 주기: 평일 첫 값, 장 마감 뒤 첫 값, 1시간·0.2% 넘는 변화만',()=>{
  const next=v=>({day:'2026-12-21',valueKrw:String(v)});
  assert.equal(AD.shouldSave(null,next(1000),at(21,'10:00')),true);
  assert.equal(AD.shouldSave(null,{day:'2026-12-19',valueKrw:'1'},at(19,'10:00')),false,'토요일');
  const saved={day:'2026-12-21',valueKrw:'1000',savedAt:new Date(at(21,'10:00')).toISOString()};
  assert.equal(AD.shouldSave(saved,next(1100),at(21,'10:30')),false,'1시간 전');
  assert.equal(AD.shouldSave(saved,next(1001),at(21,'11:30')),false,'변화 작음');
  assert.equal(AD.shouldSave(saved,next(1003),at(21,'11:30')),true);
  assert.equal(AD.shouldSave(saved,next(1000),at(21,'15:45')),true,'장 마감 뒤 첫 값');
  const closed={...saved,savedAt:new Date(at(21,'15:45')).toISOString()};
  assert.equal(AD.shouldSave(closed,next(1000),at(21,'16:10')),false);
  assert.equal(AD.shouldSave(saved,{day:'2026-12-18',valueKrw:'1'},at(21,'10:00')),false,'다른 날 값');
});

test('기간·지표별 점과 변화',()=>{
  const days=[{day:'2026-09-01',valueKrw:'900',costKrw:'800',profitKrw:'100'},{day:'2026-12-01',valueKrw:'1000',costKrw:'1000',profitKrw:'0'},{day:'2026-12-21',valueKrw:'1200',costKrw:'1000',profitKrw:'200'}];
  const now=at(21,'12:00');
  assert.deepEqual(AD.points(days,'1m','value',now).map(p=>p.y),[1000,1200]);
  assert.deepEqual(AD.points(days,'all','rate',now).map(p=>p.y),[12.5,0,20]);
  assert.deepEqual(AD.change(AD.points(days,'all','value',now)),{from:'2026-09-01',to:'2026-12-21',value:300,profit:100});
  assert.equal(AD.change(AD.points(days,'1m','profit',now).slice(0,1)),null);
});

test('서버 연결이 없으면 저장하지 않는다',async()=>{
  assert.equal(await AD.record(snap()),'off');
});
