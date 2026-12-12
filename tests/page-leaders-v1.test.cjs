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
test('마지막 설정 저장·복원, 잘못된 값은 기본값',()=>{
 const m=new Map(),s={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};
 assert.deepEqual(L.loadPrefs(s),L.DEFAULTS);
 L.savePrefs(s,{market:'KR',metric:'rate',filter:'leader',layout:'table'});
 assert.deepEqual(L.loadPrefs(s),{market:'KR',metric:'rate',filter:'leader',layout:'table',basis:'theme'});
 m.set(L.PREF_KEY,JSON.stringify({market:'XX',metric:'bad',filter:'up',layout:'cards'}));
 assert.deepEqual(L.loadPrefs(s),{market:'KR',metric:'turnover',filter:'up',layout:'cards',basis:'theme'});
 m.set(L.PREF_KEY,'{bad');assert.deepEqual(L.loadPrefs(s),L.DEFAULTS);
});
