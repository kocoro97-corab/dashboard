'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const V=require('../js/version-check-v1.js');
function doc(src){
 const body={children:[],append(...n){this.children.push(...n)}};
 const make=tag=>({tagName:tag,style:{},dataset:{},children:[],listeners:{},textContent:'',setAttribute(){},append(...n){this.children.push(...n)},addEventListener(t,f){this.listeners[t]=f},remove(){body.children=body.children.filter(x=>x!==this)}});
 return {body,createElement:make,querySelectorAll:()=>src?[{getAttribute:()=>src}]:[]};
}
const reply=commit=>async()=>({ok:true,json:async()=>({sourceCommit:commit})});
test('same published commit shows nothing; a newer one shows a refresh button',async()=>{
 const d=doc('js/app.js?v=1&dev=2b9c8ce623ea');let reloads=0,t=0;
 const s=V.create({doc:d,fetcher:reply('2b9c8ce623eae2e3959ae0dafd6a81d19b9b2125'),now:()=>t,reload:()=>reloads++});
 assert.equal((await s.check(true)).status,'current');assert.equal(d.body.children.length,0);
 const s2=V.create({doc:d,fetcher:reply('e2f258d06b777372e37b24c9c37ada3bdf6fa48b'),now:()=>t,reload:()=>reloads++});
 const r=await s2.check(true);assert.equal(r.status,'outdated');assert.equal(d.body.children.length,1);
 const bar=d.body.children[0];assert.equal(bar.children[0].textContent,'새 버전이 게시되었습니다');
 bar.children[1].listeners.click();assert.equal(reloads,1);
 assert.equal((await s2.check(true)).status,'shown');assert.equal(d.body.children.length,1);
});
test('no dev marker, bad reply or a recent check skips quietly',async()=>{
 assert.equal((await V.create({doc:doc(null),fetcher:reply('abcdef1')}).check(true)).status,'skip');
 let t=0;const s=V.create({doc:doc('x.js?dev=abcdef1234'),fetcher:async()=>({ok:false}),now:()=>t});
 assert.equal((await s.check(true)).status,'unknown');t=1000;assert.equal((await s.check()).status,'recent');
 const thrown=V.create({doc:doc('x.js?dev=abcdef1234'),fetcher:async()=>{throw Error('net')}});assert.equal((await thrown.check(true)).status,'unknown');
});
