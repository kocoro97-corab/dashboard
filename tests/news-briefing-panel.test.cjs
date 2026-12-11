'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','js','page-news.js'),'utf8');

test('AI morning briefing panel is scrollable on desktop and mobile',()=>{
 assert.match(src,/nev5-brief-scroll\{height:clamp\(350px,39vh,450px\)/);
 assert.match(src,/@media\(max-width:900px\)\{\.nev5-brief-scroll\{height:clamp\(220px,34vh,320px\)/);
});
test('briefing is labeled user-provided and does not falsely claim automation',()=>{
 assert.match(src,/공개 가능한 수동 등록 자료 · 비공개 원문과 별도/);
 assert.match(src,/비공개 원문은 상단 AI 브리핑의 연결·저장 상태에 따라 확인하세요/);
 assert.match(src,/직접 등록/);
});
test('pasted briefing content is rendered as text, not HTML',()=>{
 assert.match(src,/viewer\.textContent=selected\.text/);
 assert.ok(!src.includes('viewer.innerHTML=selected.text'));
});
test('briefing supports date selector and explicit user action to store',()=>{
 assert.match(src,/date\.type='date'/);
 assert.match(src,/picker|select\.addEventListener\('change'/);
 assert.match(src,/localStorage\.setItem\(BRIEF_KEY/);
});
test('invalid and oversized persisted reports are excluded',()=>{
 const vm=require('node:vm'),context=vm.createContext({DashboardPages:{register(){}},window:{}});vm.runInContext(src,context);const normalize=context.window.MYInvestBriefingData.normalize;
 const list=[{date:'2026-11-18',text:'valid',at:1},{date:'bad',text:'bad',at:2},{date:'2026-11-17',text:'x'.repeat(20001),at:3}].map(normalize).filter(Boolean);
 assert.equal(list.length,1);assert.equal(list[0].date,'2026-11-18');
});
