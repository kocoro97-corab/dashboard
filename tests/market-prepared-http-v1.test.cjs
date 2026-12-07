'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {mkdtempSync,rmSync}=require('node:fs'),{tmpdir}=require('node:os'),{join}=require('node:path');
const {repository}=require('../server/market-close-repository-v1.cjs');
const {ledger}=require('../server/market-close-ledger-v1.cjs');
const {createArchive}=require('../server/market-close-analysis-archive-v1.cjs');
const day='2026-11-27',at=t=>Date.parse(`${day}T${t}:00+09:00`),now=()=>at('20:10');
const job=(phase='REGULAR_CLOSE')=>({market:'KR',day,phase,key:`KR:${day}:${phase}`,target:at({REGULAR_CLOSE:'15:30',AFTER_CHECKPOINT:'18:00',AFTER_CLOSE:'20:00'}[phase]),eligibleAt:at({REGULAR_CLOSE:'15:35',AFTER_CHECKPOINT:'18:05',AFTER_CLOSE:'20:05'}[phase]),historyLane:phase==='REGULAR_CLOSE'?'regular-only':'read-only'});
const scope={venue:'KRX',source:'fixture',basis:'unadjusted',methodVersion:'m1'};
const proof=async()=>true; // synthetic fixture verifier; not provider evidence
function store(file=':memory:'){const db=new DatabaseSync(file);db.exec('CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL)');let queue=Promise.resolve(),writes=0;return {db,close:()=>db.close(),writes:()=>writes,transaction(fn){const p=queue.then(async()=>{db.exec('BEGIN IMMEDIATE');try{const result=await fn({get:async k=>{const r=db.prepare('SELECT v FROM kv WHERE k=?').get(k);return r?JSON.parse(r.v):undefined;},put:async(k,v)=>{db.prepare('INSERT INTO kv VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k,JSON.stringify(v));writes++;}});db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}});queue=p.catch(()=>{});return p;}};}
function local(t){const s=store();t.after(()=>s.close());return s;}
function rows(j){const core=j.phase==='REGULAR_CLOSE';return {universeVersion:'u1',methodVersion:'m1',rows:['005930','000660'].map((symbol,i)=>({symbol,venue:'KRX',currency:'KRW',source:'fixture',revision:'r1',volumeScope:'venue',volumeBasis:core?'regular':'after-session-cumulative',volume:1000,...(core?{open:100+i,high:110+i,low:90+i,close:105+i}:{price:108+i})})),analysisRows:['005930','000660'].map((symbol,i)=>({symbol,venue:'KRX',returnPct:core?5:( (108+i)/(105+i)-1)*100}))};}
async function close(s,j=job()){const r=repository(s),l=ledger(s,{now}),c=await l.claim(j),a=await r.stage(j,rows(j));assert.equal(await r.verify(j,a,proof),true);assert.equal(await l.finish(j,c.fence,a),true);}
function input(){const times=Array.from({length:85},(_,i)=>Math.floor(job().target/1000)-(84-i)*86400);function series(symbol,end){return {market:'KR',source:'fixture',basis:'unadjusted',session:'regular',symbol,revision:'r1',currency:'KRW',lane:'REGULAR',verified:true,times:[...times],bars:times.map((_,i)=>end-84+i),volume:times.map(()=>1000)};}return {benchmark:series('^KS11',200),series:[series('005930',105),series('000660',106)],groups:[{id:'g1',members:['005930','000660']}]};}
const regular=(a,i=input(),s=scope)=>a.publish(job(),s,{input:i,authenticate:proof});
const after=(a,phase='AFTER_CLOSE')=>a.publish(job(phase),scope,{regularJob:job(),authenticate:proof});
const {createStrategyPreparation}=require('../server/market-strategy-preparation-v1.cjs');
const q={symbol:'005930',mode:'swing',strategyVersion:'s1'};
function evidence(query=q){return {checkedAt:at('20:10'),stock:{status:'descriptive',symbol:query.symbol,market:'KR',mode:query.mode,asOf:day,evidence:{symbol:query.symbol,market:'KR',asOf:day,source:'fixture'},setup:{status:'descriptive',trend:'up',candidates:[{type:query.mode==='day'?'breakout_volume':'breakout_swing',label:'fixture'}]},relative:{status:'ready',period5:{status:'ready',relativePp:2},period20:{status:'ready',relativePp:4}},references:{lastClose:query.symbol==='005930'?105:106,observedSupport:90,supportStatus:'reference-only',riskToObservedSupportPct:10,atrPct:3}},regime:{status:'descriptive',region:'KR',direction:{state:'up'},execution:{day:'context-only',swing:'context-only'},momentum:{state:'strengthening'},risk:{level:'reference-low'},evidence:[{symbol:'^KS11',referenceDay:day,source:'fixture',asOf:day},{symbol:'^KQ11',referenceDay:day,source:'fixture',asOf:day}]},sector:{id:'g1',name:'fixture',market:'KR',type:'industry',status:'descriptive',source:'fixture',asOf:day,rotation:{status:'descriptive',relative5dPp:3,relative20dPp:5}},sectorLink:{verified:true,symbol:query.symbol,market:'KR',sectorId:'g1',asOf:day,source:'fixture'},event:{status:'ready',coverageVerified:true,events:[]}};}
async function ready(s){await close(s);await regular(createArchive(s));return createStrategyPreparation(s);}
const run=(a,i=evidence(),query=q)=>a.prepareCandidate(job(),scope,query,i,{authenticate:proof});
const read=(a,query=q)=>a.readSaved(job(),scope,query);

const {createPipeline}=require('../server/market-close-pipeline-v1.cjs');
function setup(s,overrides={}){const calls={raw:0,daily:0,strategy:0};const deps={now,authenticateSchedule:proof,collectClose:async j=>{calls.raw++;return rows(j);},authenticateClose:proof,loadDaily:async()=>{calls.daily++;return input();},authenticateDaily:proof,loadStrategy:async(j,s,q)=>{calls.strategy++;return evidence(q);},authenticateStrategy:proof,...overrides};return {p:createPipeline(s,deps),calls};}
function request(){return {lookbackDays:1,schedules:[{market:'KR',zone:'Asia/Seoul',verified:true,version:'v1',observedAt:at('09:00'),validUntil:at('23:59'),from:day,through:day,days:[{day,status:'open',regularClose:at('15:30'),afterStart:at('15:40'),checkpoint:at('18:00'),afterClose:at('20:00')}]}],config:[{market:'KR',selection:scope,queries:[q,{...q,mode:'day'}]}]};}
const {createPreparedHttp}=require('../server/market-prepared-http-v1.cjs');
const endpoint='https://staging.example/api/market-prepared-v1',origin='https://pages.example';
const base={action:'marketPreparedArchiveV1',token:'test-session',market:'KR',day,phase:'REGULAR_CLOSE'};
const cand={action:'marketPreparedCandidateV1',token:'test-session',market:'KR',day,symbol:q.symbol,mode:q.mode};
function handler(s,overrides={}){const calls={auth:0,scope:0};const h=createPreparedHttp({storage:s,endpoint,origin,now,authenticate:async token=>{calls.auth++;return token==='test-session'?'subject-a':null;},resolveScope:async(subject,query)=>{calls.scope++;assert.equal(subject,'subject-a');assert.equal(query.token,undefined);if(query.symbol&&query.symbol!==q.symbol)return null;return {job:job(query.phase),selection:scope,regularJob:query.phase==='REGULAR_CLOSE'?null:job(),query:q};},...overrides});return {h,calls};}
function requestFor(p=base,overrides={}){return new Request(endpoint,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(p),...overrides});}
async function published(s){await setup(s).p.tick(request());}
test('authorized saved regular and after reads reuse actual pipeline output with zero writes',async t=>{const s=local(t);await published(s);const {h}=handler(s);const n=s.writes();const r=await h(requestFor());assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');const a=await r.json();assert.equal(a.data.status,'historical-reference');assert.equal(a.data.canonical,false);assert.equal(a.data.data.stocks.length,2);const b=await (await h(requestFor({...base,phase:'AFTER_CLOSE'}))).json();assert.equal(b.data.regular.ref,a.data.ref);assert.equal(b.data.regular.data,undefined);assert.equal(s.writes(),n);});
test('candidate read returns only saved public strategy and no account data',async t=>{const s=local(t);await published(s);const {h}=handler(s);const n=s.writes();const r=await h(requestFor(cand));assert.equal(r.status,200);const a=await r.json();assert.equal(a.data.intent,'candidate');assert.equal(a.data.symbol,q.symbol);assert.equal(a.data.mode,q.mode);assert.equal(a.data.view.action,'review-only');assert.equal(a.data.holding,undefined);assert.equal(s.writes(),n);});
test('missing saved record stays not-ready without creating or refreshing data',async t=>{const s=local(t),{h}=handler(s);const a=await (await h(requestFor())).json();assert.equal(a.status,'not-ready');assert.equal(a.data,null);assert.equal(s.writes(),0);});
test('unauthenticated request never resolves catalogue or reads storage',async t=>{const s=local(t),{h,calls}=handler(s);const r=await h(requestFor({...base,token:'bad'}));assert.equal(r.status,401);assert.equal(calls.scope,0);assert.equal(s.writes(),0);});
test('authenticated but unapproved candidate denied',async t=>{const s=local(t),{h}=handler(s);const r=await h(requestFor({...cand,symbol:'000660'}));assert.equal(r.status,403);});
test('caller cannot supply source, holding, key, cutoff, strategy version or execute action',async t=>{const s=local(t),{h,calls}=handler(s);for(const p of [{...base,source:'NH'},{...base,holding:{}},{...base,key:'x'},{...base,target:1},{...cand,strategyVersion:'x'},{...base,action:'tick'}])assert.equal((await h(requestFor(p))).status,400);assert.equal(calls.auth,0);});
test('incorrect origin, URL or method rejected before auth; exact preflight allowed',async t=>{const s=local(t),{h,calls}=handler(s);assert.equal((await h(requestFor(base,{headers:{Origin:'https://evil.example','Content-Type':'application/json'}}))).status,403);assert.equal((await h(new Request(endpoint+'?token=x',{headers:{Origin:origin}}))).status,403);assert.equal((await h(new Request(endpoint,{headers:{Origin:origin}}))).status,405);assert.equal((await h(new Request(endpoint,{method:'OPTIONS',headers:{Origin:origin}}))).status,204);assert.equal(calls.auth,0);});
test('oversized and malformed bodies rejected, including streamed oversized data',async t=>{const s=local(t),{h,calls}=handler(s);for(const body of ['{',JSON.stringify({...base,token:'x'.repeat(10000)})])assert.equal((await h(requestFor(base,{body}))).status,400);const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(8193));c.close();}});assert.equal((await h(requestFor(base,{body:stream,duplex:'half'}))).status,400);assert.equal(calls.auth,0);});
test('catalogue mismatch or future cutoff fail closed',async t=>{const s=local(t);for(const j of [{...job(),day:'2026-11-26'},{...job(),target:now()+1}]){const {h}=handler(s,{resolveScope:async()=>({job:j,selection:scope})});assert.equal((await h(requestFor())).status,503);}});
test('damaged archive fails closed without internal error or credential disclosure',async t=>{const s=local(t);await published(s);s.db.prepare("UPDATE kv SET v=? WHERE k LIKE 'market-close-derived-v1:%'").run(JSON.stringify({text:'secret internal error',digest:'invalid'}));const {h}=handler(s);const r=await h(requestFor());assert.equal(r.status,503);assert.deepEqual(await r.json(),{success:false,code:'SAVED_DATA_UNAVAILABLE'});});
test('missing auth or catalogue and insecure endpoint cannot construct route',async t=>{const s=local(t);assert.throws(()=>handler(s,{authenticate:null}),/CONFIG/);assert.throws(()=>handler(s,{resolveScope:null}),/CONFIG/);assert.throws(()=>handler(s,{endpoint:'http://staging.example/api/market-prepared-v1'}),/CONFIG/);});
test('weekend read of the existing stored close and candidate causes zero writes or new pipeline calls',async t=>{const s=local(t),{p,calls}=setup(s);await p.tick(request());const n=s.writes(),before={...calls};const {h}=handler(s,{now:()=>now()+2*86400000});const a=await (await h(requestFor())).json(),b=await (await h(requestFor(cand))).json();assert.equal(a.data.day,day);assert.equal(a.data.cutoff,job().target);assert.equal(b.data.day,day);assert.equal(b.data.checkedAt,now());assert.equal(b.data.view.action,'review-only');assert.equal(s.writes(),n);assert.deepEqual(calls,before);});

test('strategy view reuses the same verified close bundle and reloads only its publication pointer',async t=>{
 const s=local(t);await published(s);const seen=[];
 const ro={transaction:fn=>s.transaction(tx=>fn({get:async k=>{seen.push(k);return tx.get(k);}}))};
 const {h}=handler(s,{storage:ro});const before=s.writes();
 const reply=await h(requestFor(cand));assert.equal(reply.status,200);
 assert.equal((await reply.json()).data.view.action,'review-only');
 assert.equal(seen.filter(k=>k.startsWith('market-close-content-v1:')).length,3);
 assert.equal(seen.filter(k=>k==='market-close-v1:'+job().key).length,2);
 assert.equal(seen.length,7);assert.equal(s.writes(),before);
});

test('changed published close pointer suppresses the saved strategy response without rereading a new bundle',async t=>{
 const s=local(t);await published(s);let pointers=0,contents=0;
 const ro={transaction:fn=>s.transaction(tx=>fn({get:async k=>{
  const original=await tx.get(k);
  if(k.startsWith('market-close-content-v1:'))contents++;
  if(k==='market-close-v1:'+job().key&&++pointers===2)return {...original,artifact:{...original.artifact,ref:'a'.repeat(64)}};
  return original;
 }}))};
 const {h}=handler(s,{storage:ro});const r=await h(requestFor(cand));
 assert.equal(r.status,503);assert.deepEqual(await r.json(),{success:false,code:'SAVED_DATA_UNAVAILABLE'});
 assert.equal(pointers,2);assert.equal(contents,3);
});
