'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {createResourceHttp}=require('../server/resource-monitor-http-v1.cjs');
const {project}=require('../js/resource-monitor-view-v1.js');
const endpoint='https://relay.example/api/resource-monitor-v1',origin='https://pages.example',at=1795734000000;
const view=()=>({at,secret:'do-not-emit',system:{sampledAt:at,rssBytes:1048576,heapUsedBytes:1024,cpuUserUs:2000000,cpuSystemUs:1000000,uptimeSeconds:5,stale:false},providers:[{provider:'A',status:'ready',sampledAt:at,load:{active:1,queued:2,limit:3,secret:'do-not-emit'},physical:{today:5,failed:1,average7:2,sampleDays7:3,forecast7:{remainingPhysicalStarts:4,sampleDays:3}},quotas:[{label:'daily',unit:'credits',basis:'LOCAL_RESERVED_UNITS',start:at-1,end:at+1000,limit:100,used:20,remaining:80,closeReserve:30,ordinaryRemaining:50,requiredRemaining:90,headroom:-10,last7:{averageUsed:12,sampleDays:3},last30:{averageUsed:null,sampleDays:0}}]}]});
const request=(body={action:'resourceMonitorV1',token:'fixture'},options={})=>new Request(endpoint,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body),...options});
function handler(extra={}){let reads=0,auth=0;return {h:createResourceHttp({endpoint,origin,authenticate:async t=>{auth++;return t==='fixture'?'admin':null;},authorize:async s=>s==='admin',monitor:{view(){reads++;return view()},refresh(){throw Error('must not refresh')}},...extra}),counts:()=>[reads,auth]};}
test('authorized read only projects bounded local resource values',async()=>{const {h,counts}=handler();const r=await h(request());assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');const b=await r.json();assert.equal(b.data.providers[0].quotas[0].headroom,-10);assert.equal(b.data.providers[0].physical.forecast30.remainingPhysicalStarts,null);assert.ok(!JSON.stringify(b).includes('do-not-emit'));assert.deepEqual(counts(),[1,1]);});
test('invalid token and separate entitlement fail closed before monitor access',async()=>{let a=handler();assert.equal((await a.h(request({action:'resourceMonitorV1',token:'bad'}))).status,401);assert.deepEqual(a.counts(),[0,1]);a=handler({authorize:async()=>false});assert.equal((await a.h(request())).status,403);assert.deepEqual(a.counts(),[0,1]);});
test('incorrect origin, action, fields, oversized body never authenticate',async()=>{const {h,counts}=handler();for(const r of [request(undefined,{headers:{Origin:'https://evil.example','Content-Type':'application/json'}}),request({action:'refresh',token:'fixture'}),request({action:'resourceMonitorV1',token:'fixture',provider:'A'}),request({action:'resourceMonitorV1',token:'x'.repeat(5000)})])assert.ok([400,403].includes((await h(r)).status));assert.deepEqual(counts(),[0,0]);});
test('expired and inconsistent quotas never displayed as current',()=>{const v=view();v.providers[0].quotas[0].end=at;assert.equal(project(v).providers[0].quotas[0].status,'expired');v.providers[0].quotas[0].end=at+1000;v.providers[0].quotas[0].remaining=900;assert.equal(project(v).providers[0].quotas[0].status,'unknown');});
class Element{constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.listeners={};}append(...a){this.children.push(...a)}replaceChildren(...a){this.children=a}setAttribute(){}addEventListener(k,fn){this.listeners[k]=fn}removeEventListener(k){delete this.listeners[k]}get text(){return [this.textContent,...this.children.map(x=>x.text)].join(' ')}}
function browser({enabled=true,fetcher,relayEndpoint='https://relay.example/api'}={}){let token='fixture',verified=true,calls=0;const listeners=new Map(),window={document:{createElement:t=>new Element(t)},setTimeout,clearTimeout,addEventListener:(k,f)=>listeners.set(k,f),removeEventListener:k=>listeners.delete(k),MYInvestResourceMonitorViewV1:{project}};vm.runInNewContext(fs.readFileSync('js/resource-monitor-panel-v1.js','utf8'),{window,URL,AbortController});const host=new Element('div'),panel=window.MYInvestResourceMonitorPanelV1.mount(host,{config:()=>({enabled,endpoint}),relay:()=>({profile:'isolated',endpoint:relayEndpoint}),session:()=>token,verified:()=>verified,fetcher:async(...a)=>{calls++;return fetcher?fetcher(...a):{ok:true,json:async()=>({success:true,data:view()})}}});return {host,panel,button:host.children[1],calls:()=>calls,listeners,logout(){verified=false;token=null;listeners.get('myinvest:development-session')?.();}};}
test('mount and disconnected endpoint never trigger requests',async()=>{for(const b of [browser({enabled:false}),browser({relayEndpoint:'https://wrong.example/api'})]){assert.equal(b.button.disabled,true);await b.button.listeners.click();assert.equal(b.calls(),0);b.panel.destroy();assert.equal(b.listeners.size,0);}});
test('manual read renders actual data and does not leak token or sum quotas',async()=>{const b=browser();assert.equal(b.calls(),0);await b.button.listeners.click();assert.equal(b.calls(),1);assert.match(b.host.text,/오늘 실제 요청/);assert.match(b.host.text,/크레딧/);assert.match(b.host.text,/-10/);assert.ok(!b.host.text.includes('fixture'));b.panel.destroy();assert.equal(b.listeners.size,0);});
test('duplicate requests and delayed response after logout do not overwrite panel',async()=>{let release;const b=browser({fetcher:()=>new Promise(r=>release=r)});const p=b.button.listeners.click();await b.button.listeners.click();assert.equal(b.calls(),1);b.logout();release({ok:true,json:async()=>({success:true,data:view()})});await p;assert.ok(!b.host.text.includes('오늘 실제 요청'));assert.equal(b.button.disabled,true);b.panel.destroy();});
test('late reply after unmount leaves no DOM or listeners',async()=>{let release;const b=browser({fetcher:()=>new Promise(r=>release=r)});const p=b.button.listeners.click();b.panel.destroy();release({ok:true,json:async()=>({success:true,data:view()})});await p;assert.equal(b.host.children.length,0);assert.equal(b.listeners.size,0);});
test('manual request rejects redirects and does not send cookie credentials',async()=>{const b=browser({fetcher:async(url,o)=>{assert.equal(url,endpoint);assert.equal(o.redirect,'error');assert.equal(o.credentials,'omit');return {ok:false};}});await b.button.listeners.click();assert.match(b.host.text,/실패/);b.panel.destroy();});
const {createCollectionEvidenceReader}=require('../server/collection-evidence-connect-v1.cjs');
const planned={market:'KR',day:'2026-12-07',phase:'REGULAR_CLOSE',key:'KR:2026-12-07:REGULAR_CLOSE',target:at-200,eligibleAt:at-100,historyLane:'regular-only'};
test('existing authorized resource response carries only projected host and close evidence without new execution',async()=>{
 let views=0;
 const readCollectionEvidence=createCollectionEvidenceReader({now:()=>at,
   host:{view(){views++;return {running:true,lanes:{closeKR:{running:true},coachKR:{running:true}}}},inspect(){throw Error('no repeated reads')},runOnce(){throw Error('no rerun')}},
   existingSnapshot:()=>({closeJobs:[planned],closeRecords:[{target:planned.target,phase:planned.phase,status:'complete',attempt:1,completedAt:at-50,artifact:{cutoff:planned.target,historyLane:planned.historyLane,ref:'a'.repeat(64)}}]})});
 const h=handler({readCollectionEvidence});
 assert.equal((await h.h(request({action:'resourceMonitorV1',token:'bad'}))).status,401);
 assert.equal(views,0);
 const r=await h.h(request()),b=(await r.json()).data.collectionEvidence;
 assert.equal(views,1);assert.equal(b.close[0].status,'LEDGER_COMPLETE');assert.equal(b.close[0].d1Persisted,null);
 assert.equal(b.cron.trigger,null);assert.equal(b.cloudflare.d1Usage,null);
 assert.deepEqual(b.lanes.map(l=>l.name),['closeKR']);
 assert.doesNotMatch(JSON.stringify(b),/aaaaaa|coachKR/);
});
test('changed entitlement while passive evidence is pending withholds the entire result',async()=>{
 let allowed=true;const h=handler({authorize:async()=>allowed,readCollectionEvidence:async()=>{allowed=false;return {at};}});
 assert.equal((await h.h(request())).status,403);assert.deepEqual(h.counts(),[0,2]);
});
test('no observed evidence or malformed snapshot stays unknown without taking down resources',async()=>{
 for(const readCollectionEvidence of [undefined,()=>({at:0}),()=>{throw Error('source detail');}]){
  const {h}=handler({readCollectionEvidence});const r=await h(request());assert.equal(r.status,200);
  const b=(await r.json()).data;assert.equal(b.collectionEvidence,null);assert.equal(b.providers[0].provider,'A');
 }
});
test('browser keeps a restricted session-local evidence copy and never promotes untrusted success flags',async()=>{
 const e={schemaVersion:1,scope:'TRUSTED_HOST_EXISTING_EVIDENCE',observedAt:at,hostRunning:true,token:'private-marker',cron:{trigger:'success'},cloudflare:{d1Usage:12},
  close:[{market:'KR',day:'2026-12-07',phase:'REGULAR_CLOSE',status:'LEDGER_COMPLETE',completedAt:at,d1Persisted:true,private:'private-marker'}],
  analysis:{basis:'PIPELINE_RETURN_VALUE',sampledAt:at,archiveReused:2,strategyReused:0}};
 const b=browser({fetcher:async()=>({ok:true,json:async()=>({success:true,data:{...view(),collectionEvidence:e}})})});
 assert.equal(b.panel.collectionSnapshot(),null);
 await b.button.listeners.click();assert.equal(b.calls(),1);
 const out=b.panel.collectionSnapshot();assert.equal(out.analysis.archiveReused,2);assert.equal(out.analysis.strategyReused,0);assert.equal(out.cron,null);assert.equal(out.d1Persistence,null);
 assert.doesNotMatch(JSON.stringify(out),/private-marker/);assert.match(b.host.text,/원장 완료/);assert.match(b.host.text,/미확인 \/ 미확인/);
 b.logout();assert.equal(b.panel.collectionSnapshot(),null);assert.doesNotMatch(b.host.text,/원장 완료/);b.panel.destroy();
});
