'use strict';
// Synthetic theme rows only.
const test=require('node:test'),assert=require('node:assert/strict');
const L=require('../js/page-leaders-v1.js'),R=require('../js/leader-radar-v1.js');
const row=(code,rate,valWon)=>({code,name:'합성'+code,rate,price:10000,vol:valWon/10000,val:valWon/1e6});
const themes=[{name:'A테마',rows:[row('000001',12,2e11),row('000002',3,5e10),row('000003',-1,1e10)]},
 {name:'B테마',rows:[row('000002',3,5e10),row('000004',30,8e10)]}];
test('거래대금 순 · 중복 종목은 테마를 합침 · 대장주 표시',()=>{
 const r=L.rank(themes,{metric:'turnover',filter:'all'},R);
 assert.equal(r.total,4);assert.deepEqual(r.rows.map(x=>x.code),['000001','000004','000002','000003']);
 const two=r.rows.find(x=>x.code==='000002');assert.deepEqual(two.themes,['A테마','B테마']);
 assert.deepEqual(r.rows[0].leaderOf,['A테마']);assert.deepEqual(r.rows[1].leaderOf,['B테마']);
 assert.equal(r.rows[0].won,2e11);
});
test('등락률 순·필터',()=>{
 assert.equal(L.rank(themes,{metric:'rate'},R).rows[0].code,'000004');
 assert.deepEqual(L.rank(themes,{filter:'leader'},R).rows.map(x=>x.code),['000001','000004']);
 assert.deepEqual(L.rank(themes,{filter:'big'},R).rows.map(x=>x.code),['000001']);
 assert.equal(L.rank(themes,{filter:'up'},R).rows.length,3);
 assert.equal(L.rank(themes,{metric:'combined'},R).rows.length,4);
});
test('최대 20개',()=>{
 const many=[{name:'C',rows:Array.from({length:30},(_,i)=>row(String(100000+i),i,1e9*(i+1)))}];
 assert.equal(L.rank(many,{},R).rows.length,20);
});
test('마지막 설정 저장·복원, 잘못된 값은 기본값, 예전 저장본은 시장 자동으로',()=>{
 const m=new Map(),s={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};
 assert.deepEqual(L.loadPrefs(s),L.DEFAULTS);
 assert.equal(L.DEFAULTS.market,'AUTO');
 L.savePrefs(s,{market:'KR',metric:'rate',filter:'leader',usFilter:'all',layout:'table'});
 assert.deepEqual(L.loadPrefs(s),{market:'KR',usFilter:'all',metric:'rate',filter:'leader',layout:'table',basis:'theme'});
 L.savePrefs(s,{...L.DEFAULTS,market:'US'});assert.equal(L.loadPrefs(s).market,'US');
 // 시장 자동이 생기기 전 저장본(mv 없음): 한국을 골라 둔 것도 자동으로 옮긴다.
 m.set(L.PREF_KEY,JSON.stringify({market:'KR',metric:'rate',filter:'up',layout:'cards'}));
 assert.deepEqual(L.loadPrefs(s),{market:'AUTO',usFilter:'all',metric:'rate',filter:'up',layout:'cards',basis:'theme'});
 m.set(L.PREF_KEY,JSON.stringify({mv:2,market:'XX',metric:'bad',filter:'up',usFilter:'zz',layout:'cards'}));
 assert.deepEqual(L.loadPrefs(s),{market:'AUTO',usFilter:'all',metric:'turnover',filter:'up',layout:'cards',basis:'theme'});
 m.set(L.PREF_KEY,'{bad');assert.deepEqual(L.loadPrefs(s),L.DEFAULTS);
});
test('시장 자동: 홈과 같은 장 시간 규칙, 직접 고르면 그대로',()=>{
 const prev=globalThis.HomeMarketPolicy;
 globalThis.HomeMarketPolicy={regionAt:d=>{const h=(d.getUTCHours()+9)%24;return h>=7&&h<21?'KR':'US'}};
 try{
  assert.equal(L.marketOf({market:'AUTO'},new Date('2026-12-22T01:00:00Z')),'KR');
  assert.equal(L.marketOf({market:'AUTO'},new Date('2026-12-22T14:00:00Z')),'US');
  assert.equal(L.marketOf({market:'KR'},new Date('2026-12-22T14:00:00Z')),'KR');
  assert.equal(L.marketOf({market:'US'},new Date('2026-12-22T01:00:00Z')),'US');
 }finally{globalThis.HomeMarketPolicy=prev}
 assert.equal(L.marketOf({market:'AUTO'}),'KR');
});
test('전 종목 일봉 지표가 있으면 20·60일 신고가 조건으로 거른다',()=>{
 const L=require('../js/page-leaders-v1.js');
 const rows=[{code:'000001',name:'가',venue:'KOSPI',close:1,rate:3,value:5e11},{code:'000002',name:'나',venue:'KOSPI',close:1,rate:5,value:4e11},{code:'000003',name:'다',venue:'KOSDAQ',close:1,rate:1,value:3e11}];
 const stats=new Map([['000001',{new20:true,new60:false}],['000002',{new20:true,new60:true}]]);
 assert.deepEqual(L.rankKrx(rows,[],{filter:'new20'},undefined,stats).rows.map(x=>x.code),['000001','000002']);
 assert.deepEqual(L.rankKrx(rows,[],{filter:'new60'},undefined,stats).rows.map(x=>x.code),['000002']);
 assert.equal(L.rankKrx(rows,[],{filter:'new20'}).rows.length,0,'지표 없으면 빈 목록');
 assert.equal(L.rankKrx(rows,[],{}).rows.length,3);
});

test('52주 신고가 조건: 판정된 종목만, 20·60일 조건에는 52주 신고가도 든다',()=>{
 const rows=['000001','000002','000003'].map((code,i)=>({code,name:'합성'+code,venue:'KOSPI',close:1,rate:3,value:5e11-i*1e11}));
 const stats=new Map([['000001',{new20:true,new60:true,new52:false}],['000002',{new20:true,new60:true,new52:true}],['000003',{new20:true,new60:true,new52:null}]]);
 assert.deepEqual(L.rankKrx(rows,[],{filter:'new52'},undefined,stats).rows.map(x=>x.code),['000002']);
 assert.equal(L.rankKrx(rows,[],{filter:'new60'},undefined,stats).rows.length,3);assert.equal(L.rankKrx(rows,[],{filter:'new52'}).rows.length,0);
 assert.equal(L.FILTERS.new52,'52주 신고가');assert.match(L.KR_METHOD.common.join(' '),/새로 상장해 일봉이 모자란 종목은 판정하지 않습니다/);
 const m=new Map(),s={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};L.savePrefs(s,{...L.DEFAULTS,filter:'new52'});assert.equal(L.loadPrefs(s).filter,'new52');
});
test('장중 신고가: 오늘 현재가가 저장된 최고가를 넘으면 바로 표시하고, 확정치·판정 못 한 종목·주가 기준이 바뀐 종목은 표시하지 않는다',()=>{
 const stat=(h250,new52=false)=>({new20:false,new60:false,new52,h250}),live=(code,price,rate=3)=>({code,price,rate,value:5e11});
 const stats=new Map([['000001',stat(10000)],['000002',stat(10000)],['000003',stat(10000,null)],['000004',stat(null)],['000005',stat(10000,true)],['000006',stat(2000)]]);
 const rows=[live('000001',10010),live('000002',10000),live('000003',10010),live('000004',10010),live('000005',10500,6),live('000006',10000,1)];
 const pick=(filter,o={today:true})=>L.rankLive(rows,[],[],{filter},R,stats,o).rows.map(x=>x.code).sort();
 const all=Object.fromEntries(L.rankLive(rows,[],[],{},R,stats,{today:true}).rows.map(x=>[x.code,[x.up52,x.new52]]));
 assert.deepEqual(all,{'000001':[true,false],'000002':[false,false],'000003':[false,false],'000004':[false,false],'000005':[true,true],'000006':[false,false]});
 for(const f of ['new52','new60','new20'])assert.deepEqual(pick(f),['000001','000005'],f);
 assert.deepEqual(pick('new52',{}),['000005'],'지표 기준일과 같은 날 값이면 확정된 것만');
 // KRX 확정치 목록은 언제나 확정된 것만. 테마 목록은 오늘 장이 열린 뒤 받은 값일 때만.
 assert.deepEqual(L.rankKrx(rows.map(r=>({...r,name:r.code,venue:'KOSPI',close:r.price})),[],{filter:'new52'},R,stats).rows.map(x=>x.code),['000005']);
 const theme=[{name:'A테마',rows:[{...row('000001',3,2e11),price:10010}]}];
 assert.equal(L.rank(theme,{filter:'new52'},R,stats).rows.length,0);assert.equal(L.rank(theme,{filter:'new52'},R,stats,true).rows[0].up52,true);
 assert.equal(L.rankLive([],[],theme,{filter:'new52'},R,stats,{today:true}).rows.length,0);assert.equal(L.rankLive([],[],theme,{filter:'new52'},R,stats,{themeToday:true}).rows.length,1);
});
