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
 const el=tag=>{const n={tag,textContent:'',children:[],attrs:{},listeners:{},disabled:false,type:'',
  append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},setAttribute(k,v){this.attrs[k]=String(v)},
  addEventListener(e,f){(this.listeners[e]??=[]).push(f)},removeEventListener(){},click(){for(const f of this.listeners.click||[])f()}};return n};
 const doc={createElement:tag=>Object.assign(el(tag),{ownerDocument:doc}),addEventListener(){},removeEventListener(){}};
 const host=el('host');host.ownerDocument=doc;return host;
}
const flush=()=>new Promise(r=>setTimeout(r,20));
test('group keeps every briefing of a date, ordered by writing time',()=>{
 const g=groupByDate(records);
 assert.deepEqual(g.map(x=>x.date),['2026-12-11','2026-12-07']);
 assert.deepEqual(g[0].items.map(x=>x.id),['regular:2026-12-11',A,B]);
 assert.deepEqual(g[0].items.map(r=>slot(r).time+' '+slot(r).label),['06:32 정기','15:46 장중','16:30 미국장 전']);
});
test('time buttons sit next to their date and open that briefing',async()=>{
 const asked=[];const host=dom();
 const m=mount(host,{scope:()=>'s',crypto:webcrypto,TextEncoder,now,request:async q=>{asked.push(q);return response(q.id)}},{renderOriginal:(_d,t)=>({textContent:t})});
 assert.equal((await m.refresh()).ok,true);
 const panel=host.children[0],list=panel.children[2],meta=panel.children[4],article=panel.children.at(-1);
 assert.equal(list.children.length,2,'one row per date');
 const row=list.children[0];assert.equal(row.children[0].textContent,'2026-12-11');
 const times=row.children.slice(1);assert.deepEqual(times.map(b=>b.textContent),['06:32 정기','15:46 장중','16:30 미국장 전']);
 assert.equal(times[2].attrs['aria-pressed'],'true','latest is shown first');assert.equal(article.children[0].textContent,body(B));
 times[1].click();await flush();
 assert.deepEqual(asked.at(-1),{schemaVersion:2,mode:'id',id:A});
 assert.equal(article.children[0].textContent,body(A));assert.match(meta.textContent,/장중 15:46/);
 const fresh=list.children[0].children.slice(1);assert.equal(fresh[1],times[1],'same list keeps its buttons (focus stays)');assert.equal(fresh[2].attrs.title,'미국장 전 브리핑 · 작성 시각');assert.equal(fresh[0].attrs.title,'정기 브리핑 · 저장 시각 기준 (생성 시각 기록 없음)');assert.equal(fresh[1].attrs['aria-pressed'],'true');assert.equal(fresh[2].attrs['aria-pressed'],'false');
 list.children[1].children[1].click();await flush();
 assert.deepEqual(asked.at(-1),{schemaVersion:2,mode:'id',id:'regular:2026-12-07'});assert.equal(article.children[0].textContent,body('regular:2026-12-07'));
 m.destroy();
});
test('clicks during a read are ignored and buttons disabled',async()=>{
 let release;const asked=[];const host=dom();
 const m=mount(host,{scope:()=>'s',crypto:webcrypto,TextEncoder,now,request:async q=>{asked.push(q);if(asked.length===2)await new Promise(r=>release=r);return response(q.id)}},{renderOriginal:(_d,t)=>({textContent:t})});
 await m.refresh();const list=host.children[0].children[2];
 list.children[0].children[1].click();await flush();
 const during=list.children[0].children.slice(1);assert.ok(during.every(b=>b.disabled));
 during[2].click();await flush();assert.equal(asked.length,2,'no extra read while busy');
 release();await flush();assert.equal(host.children[0].children.at(-1).children[0].textContent,body('regular:2026-12-11'));
 m.destroy();
});
