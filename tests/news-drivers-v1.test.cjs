'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {drivers,agenda,outline,themeKeys}=require('../js/news-drivers-v1.js');
const all=[{name:'2차전지(소재/부품)',rate:4.2},{name:'반도체',rate:2.1},{name:'조선',rate:1.0},{name:'게임',rate:0.5},{name:'바이오',rate:-0.4},{name:'은행',rate:-1.1},{name:'건설',rate:-2.5}];
const rows=[{name:'2차전지(소재/부품)',top:[{name:'에코프로',code:'086520',rate:9.1},{name:'포스코퓨처엠',code:'003670',rate:6},{name:'엘앤에프',code:'066970',rate:1}]}];

test('theme keys drop the parenthetical and short keys',()=>{assert.deepEqual(themeKeys('2차전지(소재/부품)'),['2차전지(소재/부품)','2차전지']);assert.deepEqual(themeKeys('A'),[])});

test('strongest and weakest themes with leading stocks and title-matched headlines',()=>{
 const d=drivers({themeList:{all},themeRows:rows,articles:[{title:'에코프로 급등, 2차전지 강세',href:'https://x'},{title:'건설주 약세 지속',href:''},{title:'반도체 업황 개선 기대'}]});
 assert.deepEqual(d.up.map(t=>t.name),['2차전지(소재/부품)','반도체','조선']);
 assert.deepEqual(d.down.map(t=>t.name),['건설','은행','바이오']);
 assert.deepEqual(d.up[0].stocks.map(s=>s.name),['에코프로','포스코퓨처엠']);
 assert.equal(d.up[0].article.title,'에코프로 급등, 2차전지 강세');
 assert.equal(d.up[1].article.title,'반도체 업황 개선 기대');
 assert.equal(d.up[2].article,null);
 assert.equal(d.down[0].article.title,'건설주 약세 지속');
 assert.deepEqual(d.breadth,{up:4,down:3});
});

test('one headline is not reused for two themes',()=>{
 const d=drivers({themeList:{all:[{name:'반도체',rate:3},{name:'반도체 장비',rate:2}]},articles:[{title:'반도체 장비 수출 증가'}]});
 assert.equal(d.up[0].article.title,'반도체 장비 수출 증가');assert.equal(d.up[1].article,null);
});

test('no theme data yields empty lists without breadth',()=>{const d=drivers({});assert.equal(d.up.length+d.down.length,0);assert.equal(d.breadth,null)});

test('agenda puts critical events first and caps the list',()=>{
 const a=agenda({events:[{date:'2026-12-13',title:'B'},{date:'2026-12-12',title:'A'},{date:'2026-12-13',title:'FOMC',priority:'critical'},{date:'2026-12-12'}],incomplete:true});
 assert.deepEqual(a.items.map(e=>e.title),['FOMC','A','B']);assert.equal(a.incomplete,true);assert.equal(a.known,true);
 assert.equal(agenda(null).known,false);
});

test('briefing outline trims and limits headings',()=>{assert.deepEqual(outline(['  시장 요약 ',' ','전략\n시나리오','a','b','c','d']).map(o=>o.text),['시장 요약','전략 시나리오','a','b','c'])});
