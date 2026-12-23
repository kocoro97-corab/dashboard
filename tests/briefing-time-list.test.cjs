'use strict';
// Date rows with writing-time buttons: several briefings on one date stay listed and openable.
const test=require('node:test'),assert=require('node:assert/strict'),{webcrypto,createHash}=require('node:crypto');
const {mount,groupByDate,slot}=require('../js/briefing-browser-v2.js');
const now=()=>Date.parse('2026-12-11T08:00:00Z');
const body=t=>`${t} 원문 😀`,hash=t=>createHash('sha256').update(body(t)).digest('hex');
const rec=(id,date,kind,generatedAt,savedAt)=>({id,date,kind,generatedAt,status:'VERIFIED',savedAt,utf8Bytes:Buffer.byteLength(body(id)),sha256:hash(id),partCount:1});
const A='a6f1b502-4690-462b-9af2-f1ad9064df89',B='b6f1b502-4690-462b-9af2-f1ad9064df89';
// Server order: newest first (date desc, then generation time desc; regular counts as 07:00 KST).
const records=[rec(B,'2026-12-11','pre_us','2026-12-11T07:30:00Z','2026-12-11T07:31:00Z'),rec(A,'2026-12-11','intraday','2026-12-11T06:46:13Z','2026-12-11T06:47:13Z'),
 rec('regular:2026-12-11','2026-12-11','regular',null,'2026-12-10T21:32:29.000Z'),rec('regular:2026-12-07','2026-12-07','regular',null,'2026-12-07T09:02:01.183Z')];
const response=id=>{const r=records.find(x=>x.id===(id||records[0].id));return {success:true,schemaVersion:2,private:true,cacheable:false,records,latestId:records[0].id,report:{...r,content:body(r.id),format:'verbatim-text',origin:'scheduled-task-archive-unverified'}}};
function dom(){
 const el=tag=>{const n={tag,textContent:'',children:[],attrs:{},listeners:{},disabled:false,type:'',hidden:false,
  append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},setAttribute(k,v){this.attrs[k]=String(v)},
  addEventListener(e,f){(this.listeners[e]??=[]).push(f)},removeEventListener(){},click(){for(const f of this.listeners.click||[])f()}};return n};
 const doc={createElement:tag=>Object.assign(el(tag),{ownerDocument:doc}),addEventListener(){},removeEventListener(){}};
 const host=el('host');host.ownerDocument=doc;return host;
}
const flush=()=>new Promise(r=>setTimeout(r,20));
// 해시 계산이 끝나는 때는 컴퓨터가 바쁘면 늦어진다. 정한 시간이 아니라 화면이 바뀔 때까지 기다린다(못 바뀌면 아래 비교가 실패).
const until=async ok=>{for(let i=0;i<500&&!ok();i++)await new Promise(r=>setTimeout(r,10))};
test('group keeps every briefing of a date, ordered by writing time',()=>{
 const g=groupByDate(records);
 assert.deepEqual(g.map(x=>x.date),['2026-12-11','2026-12-07']);
 assert.deepEqual(g[0].items.map(x=>x.id),['regular:2026-12-11',A,B]);
 assert.deepEqual(g[0].items.map(r=>slot(r).time+' '+slot(r).label),['06:32 정기','15:46 장중','16:30 미국장 전']);
});
// panel: title, refresh, picker, status, meta, article; picker > bar > [dateWrap, timeWrap] > [button, popup]
const parts=host=>{const panel=host.children[0],bar=panel.children[1].children[1].children[0],[dw,tw]=bar.children;
 return {panel,meta:panel.children[4],article:panel.children.at(-1),dateBtn:dw.children[0],datePop:dw.children[1],timeBtn:tw.children[0],timePop:tw.children[1]};};
const setupMount=(request)=>{const host=dom();const asked=[];
 const m=mount(host,{scope:()=>'s',crypto:webcrypto,TextEncoder,now,request:async q=>{asked.push(q);return request?request(q,asked):response(q.id)}},{renderOriginal:(_d,t)=>({textContent:t})});return {host,m,asked};};
test('compact picker: one date button and one time button, lists live in popups',async()=>{
 const {host,m,asked}=setupMount();assert.equal((await m.refresh()).ok,true);
 const x=parts(host);
 assert.equal(x.dateBtn.textContent,'날짜 2026-12-11 ▾');assert.equal(x.timeBtn.textContent,'시간 16:30 미국장 전 ▾');
 assert.equal(x.datePop.hidden,true);assert.equal(x.timePop.hidden,true);assert.equal(x.article.children[0].textContent,body(B));
 x.dateBtn.click();assert.equal(x.datePop.hidden,false);assert.equal(x.timePop.hidden,true);
 assert.deepEqual(x.datePop.children.map(o=>o.textContent),['2026-12-11 · 3건','2026-12-07 · 1건']);
 x.timeBtn.click();assert.equal(x.datePop.hidden,true,'one popup at a time');assert.equal(x.timePop.hidden,false);
 assert.deepEqual(x.timePop.children.map(o=>o.textContent),['06:32 정기','15:46 장중','16:30 미국장 전']);
 assert.equal(x.timePop.children[2].attrs['aria-selected'],'true');
 assert.equal(x.timePop.children[0].attrs.title,'정기 브리핑 · 저장 시각 기준 (생성 시각 기록 없음)');assert.equal(x.timePop.children[2].attrs.title,'미국장 전 브리핑 · 작성 시각');
 x.timePop.children[1].click();await until(()=>x.article.children[0]?.textContent===body(A));
 assert.equal(x.timePop.hidden,true);assert.deepEqual(asked.at(-1),{schemaVersion:2,mode:'id',id:A});
 assert.equal(x.article.children[0].textContent,body(A));assert.match(x.meta.textContent,/장중 15:46/);assert.equal(x.timeBtn.textContent,'시간 15:46 장중 ▾');
 m.destroy();
});
test('picking a date with one briefing opens it; with several, opens the time popup',async()=>{
 const {host,m,asked}=setupMount();await m.refresh();const x=parts(host);
 x.dateBtn.click();x.datePop.children[1].click();await until(()=>x.article.children[0]?.textContent===body('regular:2026-12-07'));
 assert.deepEqual(asked.at(-1),{schemaVersion:2,mode:'id',id:'regular:2026-12-07'});
 assert.equal(x.article.children[0].textContent,body('regular:2026-12-07'));assert.equal(x.dateBtn.textContent,'날짜 2026-12-07 ▾');assert.equal(x.timeBtn.textContent,'시간 18:02 정기 ▾');
 const n=asked.length;x.dateBtn.click();x.datePop.children[0].click();await flush();
 assert.equal(asked.length,n,'several briefings: no read until a time is chosen');
 assert.equal(x.timePop.hidden,false);assert.equal(x.dateBtn.textContent,'날짜 2026-12-11 ▾');assert.equal(x.timeBtn.textContent,'시간 3건 중 선택 ▾');
 assert.equal(x.article.children[0].textContent,body('regular:2026-12-07'),'previous briefing stays until a time is picked');
 x.timePop.children[0].click();await until(()=>x.article.children[0]?.textContent===body('regular:2026-12-11'));assert.equal(x.article.children[0].textContent,body('regular:2026-12-11'));assert.equal(x.dateBtn.textContent,'날짜 2026-12-11 ▾');
 m.destroy();
});
test('clicks during a read are ignored and pickers disabled',async()=>{
 let release;const {host,m,asked}=setupMount(async(q,asked)=>{if(asked.length===2)await new Promise(r=>release=r);return response(q.id)});
 await m.refresh();const x=parts(host);
 x.timeBtn.click();x.timePop.children[1].click();await flush();
 assert.equal(x.dateBtn.disabled,true);assert.equal(x.timeBtn.disabled,true);
 x.timeBtn.click();assert.equal(x.timePop.hidden,true,'no popup while busy');
 x.timePop.children[2]?.click();await flush();assert.equal(asked.length,2,'no extra read while busy');
 release();await until(()=>x.article.children[0]?.textContent===body(A)&&!x.timeBtn.disabled);assert.equal(x.article.children[0].textContent,body(A));assert.equal(x.timeBtn.disabled,false);
 m.destroy();
});
