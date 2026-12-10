'use strict';
// KRX close collection retry policy on the deployed dev Worker snapshot, checked
// against real SQLite (D1 dialect) with the module's own SQL.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=path.join(__dirname,'../relay/worker/krx-deployed-snapshot/myinvest-index-close-worker-local');
let sqlite;try{sqlite=require('node:sqlite')}catch{}

function d1(){
 const db=new sqlite.DatabaseSync(':memory:');
 db.exec(`CREATE TABLE ic5_jobs(k TEXT PRIMARY KEY, scope TEXT NOT NULL, route TEXT NOT NULL, epoch INTEGER NOT NULL, fence INTEGER NOT NULL CHECK(fence>0), lease INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN('running','failed','complete')), attempt INTEGER NOT NULL, next_at INTEGER NOT NULL, mode TEXT NOT NULL CHECK(mode IN('missing','correction')), base INTEGER NOT NULL)`);
 return {raw:db,prepare:q=>({bind:(...a)=>{const s=db.prepare(q);return {first:async()=>s.get(...a)??null,all:async()=>({success:true,results:s.all(...a)}),run:async()=>s.run(...a)}}})};
}
const policy={market:'KR',indexId:'^KS11',tradingDay:'2026-12-09',session:'REGULAR_CLOSE',basis:'INDEX:KOSPI',closeAt:1796797800000,
 scheduleVersion:'v1',originalSource:'KRX',provider:'krx',sourceSeriesId:'kospi_dd_trd',rightsRef:'krx-approval-20261202',rightsEpoch:1};

test('failed KRX reads back off 5,10,20,40,80 minutes and stop after six attempts',{skip:!sqlite&&'node:sqlite unavailable'},async()=>{
 const {createD1CloseLedger,route,scope}=await import(path.join(base,'index-close-d1-candidate.mjs'));
 const T=1796858450000,db=d1(),k=JSON.stringify(['KR','^KS11','2026-12-09','REGULAR_CLOSE']);
 const ledger=createD1CloseLedger(db,{authorize:()=>true,attest:()=>false,now:()=>T});
 const delays=[];
 for(let attempt=1;attempt<=6;attempt++){
  db.raw.prepare('INSERT OR REPLACE INTO ic5_jobs VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(k,scope(policy),route(policy),1,attempt,Date.now()+600000,'running',attempt,0,'missing',0);
  assert.equal(await ledger.fail({k,fence:attempt,base:0,mode:'missing',attempt},policy),true);
  delays.push((db.raw.prepare('SELECT next_at FROM ic5_jobs WHERE k=?').get(k).next_at-T)/60000);
 }
 assert.deepEqual(delays,[5,10,20,40,80,80]);
 // Five retries finish ~2.6 h after the first failure, inside the 24 h due window.
 assert.ok(delays.slice(0,5).reduce((a,b)=>a+b)<24*60);
});
test('due loader, ledger cap and KRX header deadline agree on the new limits',()=>{
 const loader=fs.readFileSync(path.join(base,'krx-close-due-loader.mjs'),'utf8');
 const ledger=fs.readFileSync(path.join(base,'index-close-d1-candidate.mjs'),'utf8');
 const entry=fs.readFileSync(path.join(base,'worker/krx-close-relay-entry.mjs'),'utf8');
 const reader=fs.readFileSync(path.join(base,'krx-close-read.mjs'),'utf8');
 assert.match(loader,/state='failed' AND \(next_at>\? OR attempt>=6\)/);assert.doesNotMatch(loader,/attempt>=3/);
 assert.match(ledger,/retryMs=300000,maxAttempts=6,/);
 assert.match(entry,/createKrxCloseReader\(\{readKey:\(\)=>env\.KRX_API_KEY,now,fetchImpl,timeoutMs:12000\}\)/);
 assert.match(reader,/timeoutMs > 15000/); // 12 s stays inside the reader's own bound
});
test('only the reviewed modules differ from the deployed bytes',()=>{
 const {createHash}=require('node:crypto'),root=path.join(base,'..');
 const changed=fs.readFileSync(path.join(root,'DEPLOYED_SHA256SUMS'),'utf8').trim().split('\n').map(l=>l.split(/\s+/)).filter(([h,n])=>
  createHash('sha256').update(fs.readFileSync(path.join(root,n))).digest('hex')!==h).map(([,n])=>n).sort();
 assert.deepEqual(changed,['active-worker-1fd5de3a.mjs','myinvest-index-close-worker-local/index-close-d1-candidate.mjs','myinvest-index-close-worker-local/krx-close-due-loader.mjs','myinvest-index-close-worker-local/worker/krx-close-relay-entry.mjs']);
});

test('public-read session reuse is bounded, positive-only and limited to public/KRX reads',()=>{
 const src=fs.readFileSync(path.join(__dirname,'../relay/worker/krx-deployed-snapshot/active-worker-1fd5de3a.mjs'),'utf8');
 const fn=src.slice(src.indexOf('async function publicSessionOk'),src.indexOf('\n}',src.indexOf('async function publicSessionOk')));
 assert.ok(fn.includes('now + 6e4')&&fn.includes('KRX_SESSION_OK.size >= 256')&&fn.includes('else KRX_SESSION_OK.delete(key)')&&fn.includes('ok = r?.success === true && !r.mustChangePassword'));
 assert.equal(src.split('publicSessionOk(').length-1,3,'definition + krxSavedClose + gateway.public only');
 const pub=src.slice(src.indexOf('async public(url, token)'),src.indexOf('function validatePayload'));
 assert.ok(pub.includes('publicSessionOk(token, post, marks, shared)')&&!pub.includes('action: "sessionInfo"'));
 assert.ok(src.includes('upstreamHttp: r.status')&&src.includes('code === "RELAY_PUBLIC_FAILED" && Number.isInteger(error.upstreamHttp)'));
});
test('gateway.public: one GAS session check per token per 60s, upstream status surfaced',async()=>{
 const {createGateway}=await import(path.join(__dirname,'../relay/worker/krx-deployed-snapshot/active-worker-1fd5de3a.mjs'));
 const calls=[];let news=503,session=true;
 const fetcher=async(url,opts)=>{
  if(url==='https://script.google.com/macros/s/SYNTH/exec'){const b=JSON.parse(opts.body);calls.push(b.action);
   return new Response(JSON.stringify({success:b.action==='sessionInfo'?session:true,mustChangePassword:false}),{status:200,headers:{'Content-Type':'application/json'}})}
  calls.push('public');return new Response('<rss/>',{status:url.includes('news.google.com')?news:200});
 };
 const g=createGateway({upstream:'https://script.google.com/macros/s/SYNTH/exec',expected:{sheetHash:'2'.repeat(64)}},fetcher);
 const tok='e'.repeat(64),u='https://news.google.com/rss/search?q='+encodeURIComponent('코스피 OR 증시 OR 나스닥 when:2d')+'&hl=ko&gl=KR&ceid=KR:ko';
 await assert.rejects(g.public(u,tok),e=>e.code==='RELAY_PUBLIC_FAILED'&&e.upstreamHttp===503);
 news=200;assert.equal(await g.public(u,tok),'<rss/>');
 assert.deepEqual(calls,['sessionInfo','public','public'],'second read reuses the positive check');
 const other='f'.repeat(64);session=false;
 await assert.rejects(g.public(u,other),e=>e.code==='AUTH_REQUIRED');
 await assert.rejects(g.public(u,other),e=>e.code==='AUTH_REQUIRED');
 assert.equal(calls.filter(x=>x==='sessionInfo').length,3,'negative results are never cached');
});
test('gate memo shares GAS proof and positive sessions across isolates; never caches failures',async()=>{
 const mod=await import(path.join(__dirname,'../relay/worker/krx-deployed-snapshot/active-worker-1fd5de3a.mjs'));
 const rows=new Map(),storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),transaction:async fn=>fn(storage)};
 const actor=new mod.RelayGate({storage},{}),gate={fetch:(u,o)=>actor.fetch(new Request(u,o))};
 const calls=[];let ok=true;const expected={sheetHash:'2'.repeat(64),scriptHash:'1'.repeat(64)};
 const fetcher=async(url,opts)=>{if(url.startsWith('https://script.google.com/')){const b=JSON.parse(opts.body);calls.push(b.action);
   return new Response(JSON.stringify(b.action==='appVersion'?{success:true,...expected}:{success:ok,mustChangePassword:false}),{status:200,headers:{'Content-Type':'application/json'}})}
  calls.push('public');return new Response('{}',{status:200})};
 const cfg={upstream:'https://script.google.com/macros/s/SYNTH/exec',expected};
 const u='https://polling.finance.naver.com/api/realtime/domestic/index/KOSPI',tok='a'.repeat(64);
 const iso1=mod.createGateway(cfg,fetcher,{},null,[],gate);await iso1.verify();await iso1.public(u,tok);
 const iso2=mod.createGateway(cfg,fetcher,{},null,[],gate);await iso2.verify();
 assert.deepEqual(calls,['appVersion','sessionInfo','public'],'second isolate reuses the shared proof');
 // A fresh module-level cache cannot be simulated per isolate here, so check the gate memo directly.
 const keys=await (await gate.fetch('https://gate/memo-get',{method:'POST',body:JSON.stringify({keys:['b'.repeat(64)]})})).json();assert.deepEqual(keys,{values:{}});
 ok=false;const iso3=mod.createGateway(cfg,fetcher,{},null,[],gate);
 await assert.rejects(iso3.public(u,'c'.repeat(64)),e=>e.code==='AUTH_REQUIRED');await assert.rejects(iso3.public(u,'c'.repeat(64)),e=>e.code==='AUTH_REQUIRED');
 assert.equal(calls.filter(x=>x==='sessionInfo').length,3,'failed checks always go to GAS');
 assert.equal((await gate.fetch('https://gate/memo-put',{method:'POST',body:JSON.stringify({key:'x',ttl:1,value:1})})).status,400);
 assert.equal((await gate.fetch('https://gate/memo-put',{method:'POST',body:JSON.stringify({key:'d'.repeat(64),ttl:4e5,value:1})})).status,400);
});
test('gateway.public: Google News goes through a TEST GAS that advertises developmentNewsRss, falls back once',async()=>{
 const {createGateway}=await import(path.join(__dirname,'../relay/worker/krx-deployed-snapshot/active-worker-1fd5de3a.mjs'));
 const Q='코스피 OR 증시 OR 나스닥 when:2d',u='https://news.google.com/rss/search?q='+encodeURIComponent(Q)+'&hl=ko&gl=KR&ceid=KR:ko',tok='e'.repeat(64);
 const run=async(advertise,gasReply)=>{
  const calls=[],marks=[];
  const fetcher=async(url,opts)=>{
   if(url.startsWith('https://script.google.com/')){const b=JSON.parse(opts.body);calls.push(b.action);
    if(b.action==='devNewsRss'){assert.deepEqual(Object.keys(b).sort(),['action','q','stagingBinding','token']);assert.equal(b.q,Q);assert.equal(b.token,tok)}
    const v=b.action==='appVersion'?{success:true,sheetHash:'2'.repeat(64),...(advertise?{developmentNewsRss:1}:{})}:b.action==='devNewsRss'?gasReply:{success:true,mustChangePassword:false};
    return new Response(JSON.stringify(v),{status:200,headers:{'Content-Type':'application/json'}})}
   calls.push('direct');return new Response('<rss>direct</rss>',{status:200});
  };
  const g=createGateway({upstream:'https://script.google.com/macros/s/SYNTH/exec',expected:{sheetHash:'2'.repeat(64)}},fetcher,{},null,marks);
  await g.verify();const text=await g.public(u,tok);return {text,calls,marks};
 };
 let r=await run(false,null);assert.equal(r.text,'<rss>direct</rss>');assert.ok(!r.calls.includes('devNewsRss'),'not advertised: direct only');
 r=await run(true,{success:true,body:'<rss>gas</rss>'});assert.equal(r.text,'<rss>gas</rss>');assert.ok(!r.calls.includes('direct'));assert.ok(r.marks.some(m=>m.startsWith('src;desc=gas;dur=')));
 r=await run(true,{success:false,code:'DEV_NEWS_UPSTREAM_HTTP',upstreamHttp:429});assert.equal(r.text,'<rss>direct</rss>');assert.ok(r.marks.includes('gasnews;desc=http429'));
 r=await run(true,{success:false,code:'DEV_NEWS_DISABLED'});assert.equal(r.text,'<rss>direct</rss>');
 // other hosts never use the GAS route
 const calls=[];const g=createGateway({upstream:'https://script.google.com/macros/s/SYNTH/exec',expected:{sheetHash:'2'.repeat(64)}},async(url,opts)=>{
  if(url.startsWith('https://script.google.com/')){const b=JSON.parse(opts.body);calls.push(b.action);return new Response(JSON.stringify(b.action==='appVersion'?{success:true,sheetHash:'2'.repeat(64),developmentNewsRss:1}:{success:true}),{status:200,headers:{'Content-Type':'application/json'}})}
  calls.push('direct');return new Response('{}',{status:200})});
 await g.verify();await g.public('https://polling.finance.naver.com/api/realtime/domestic/index/KOSPI',tok);assert.ok(!calls.includes('devNewsRss'));
});
test('relay allows theme list pages 1..5 only; industry list and details stay page 1',async()=>{
 const {createGateway}=await import(path.join(__dirname,'../relay/worker/krx-deployed-snapshot/active-worker-1fd5de3a.mjs'));
 const g=createGateway({upstream:'https://script.google.com/macros/s/SYNTH/exec',expected:{sheetHash:'2'.repeat(64)}},async(url,opts)=>url.startsWith('https://script.google.com/')?
  new Response(JSON.stringify({success:true,mustChangePassword:false}),{status:200,headers:{'Content-Type':'application/json'}}):new Response('{}',{status:200}));
 const tok='e'.repeat(64),base='https://m.stock.naver.com/api/stocks/';
 for(const n of [1,2,3,4,5])assert.equal(await g.public(base+'theme?page='+n+'&pageSize=100',tok),'{}');
 for(const u of ['theme?page=6&pageSize=100','theme?page=0&pageSize=100','theme?page=2&pageSize=50','theme?page=2','industry?page=2&pageSize=100','theme/45?page=2&pageSize=100'])
  await assert.rejects(g.public(base+u,tok),e=>e.code==='RELAY_PUBLIC_URL_DENIED',u);
});
test('relay accepts KRX alphanumeric short codes (e.g. 0130D0) for per-stock Naver reads, rejects malformed ones',async()=>{
 const {createGateway}=await import(path.join(__dirname,'../relay/worker/krx-deployed-snapshot/active-worker-1fd5de3a.mjs'));
 const g=createGateway({upstream:'https://script.google.com/macros/s/SYNTH/exec',expected:{sheetHash:'2'.repeat(64)}},async(url)=>url.startsWith('https://script.google.com/')?
  new Response(JSON.stringify({success:true,mustChangePassword:false}),{status:200,headers:{'Content-Type':'application/json'}}):new Response('{}',{status:200}));
 const tok='e'.repeat(64);
 for(const u of ['https://polling.finance.naver.com/api/realtime/domestic/stock/0130D0','https://polling.finance.naver.com/api/realtime/domestic/stock/005930,0130D0','https://m.stock.naver.com/api/stock/0205H0/price?pageSize=60&page=1'])assert.equal(await g.public(u,tok),'{}');
 for(const u of ['https://polling.finance.naver.com/api/realtime/domestic/stock/A130D0','https://polling.finance.naver.com/api/realtime/domestic/stock/0130d0','https://m.stock.naver.com/api/stock/0130D/price?pageSize=60&page=1'])
  await assert.rejects(g.public(u,tok),e=>e.code==='RELAY_PUBLIC_URL_DENIED',u);
});
