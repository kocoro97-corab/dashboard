'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {webcrypto,createHash}=require('node:crypto');
function setup(){
 const content='SYNTHETIC ONLY';const listeners={},requests=[],timers=new Map();let serial=0,token='a'.repeat(64),remaining=600000;
 const doc={createElement:()=>new Element()};
 class Element{constructor(){this.children=[];this.textContent='';this.ownerDocument=doc}append(...n){this.children.push(...n)}replaceChildren(...n){this.textContent='';this.children=n}setAttribute(){}addEventListener(){}}
 const root={Date,Intl,TextEncoder,Uint8Array,AbortController,crypto:webcrypto,document:doc,LS:()=>token,sessionLeftMs:()=>remaining,
 setTimeout:(f,ms)=>{timers.set(++serial,{f,ms});return serial},clearTimeout:id=>timers.delete(id),addEventListener:(name,f)=>{listeners[name]=f},
 MYINVEST_TRANSPORT_CONFIG:{mode:'relay',devSession:true,privateBriefings:true,endpoint:'synthetic-1'},MYInvestPrivateBriefingViewer:{render:(_d,text)=>{const n=new Element();n.textContent=text;return n}},
 DashboardTransport:{isRelay:()=>true,post:(_input,options)=>new Promise(resolve=>requests.push({resolve,options}))}};
 vm.runInNewContext(fs.readFileSync('js/private-original-briefing.js','utf8'),root);
 const api=root.MYInvestPrivateOriginalBriefing,host=new Element(),p=api.mount(host);
 const flatten=n=>n.textContent+n.children.map(flatten).join('');
 const reply=(i)=>requests[i].resolve({ok:true,json:async()=>({success:true,schemaVersion:1,private:true,cacheable:false,dates:['2026-12-01'],report:{date:'2026-12-01',content,contentSha256:createHash('sha256').update(content).digest('hex'),savedAt:Date.parse('2026-12-01T01:00:00Z'),origin:'scheduled-task-archive-unverified',format:'verbatim-text'}})});
 return {root,api,p,requests,reply,fire:(name,e={})=>listeners[name]?.(e),hasText:()=>flatten(host).includes(content),token:v=>{token=v},expire:()=>{remaining=0},timers};
}
test('pagehide erases the mounted private text and readiness immediately',async()=>{const f=setup(),r=f.p.refresh();f.reply(0);await r;assert.equal(f.hasText(),true);f.fire('pagehide');assert.equal(f.hasText(),false);assert.equal(f.p.status().ready,false);assert.equal(f.requests.length,1)});
test('pagehide cancels a pending request and its late response cannot restore text',async()=>{const f=setup(),r=f.p.refresh();f.fire('pagehide');const cancelled=f.requests[0].options.signal.aborted;f.reply(0);await r;assert.equal(cancelled,true);assert.equal(f.hasText(),false);assert.equal(f.p.status().ready,false);assert.equal(f.timers.size,0)});
test('namespaced session storage event immediately removes private report',async()=>{const f=setup(),r=f.p.refresh();f.reply(0);await r;f.token('b'.repeat(64));f.fire('storage',{key:'myinvest_v2_dev:invest_session_token'});assert.equal(f.hasText(),false);assert.equal(f.p.status().ready,false)});
test('endpoint change while pending must not cache or render the prior endpoint response',async()=>{const f=setup(),r=f.p.refresh();f.root.MYINVEST_TRANSPORT_CONFIG.endpoint='synthetic-2';f.reply(0);await r;assert.equal(f.hasText(),false);assert.equal(f.p.status().ready,false);const next=f.p.refreshIfNeeded();assert.equal(f.requests.length,2);f.reply(1);assert.equal((await next).ok,true)});
test('expired session must not fetch or render even if the token remains present',async()=>{const f=setup();f.expire();const r=f.p.refresh();if(f.requests.length)f.reply(0);await r;assert.equal(f.requests.length,0);assert.equal(f.hasText(),false);assert.equal(f.p.status().ready,false)});
