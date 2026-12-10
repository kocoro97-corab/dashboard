'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('js/market-saved-panel-v1.js','utf8'),endpoint='https://relay.example/api/market-saved-v1';
class Element{constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.listeners={};}append(...a){this.children.push(...a)}replaceChildren(...a){this.children=a}setAttribute(){}addEventListener(k,fn){this.listeners[k]=fn}removeEventListener(k){delete this.listeners[k]}get text(){return [this.textContent,...this.children.map(x=>x.text)].join(' ');}}
function response(q,data={items:[],partial:true}){return {ok:true,status:200,json:async()=>({success:true,canonical:false,status:'saved-reference',dataset:q.dataset,market:q.market,...(q.period?{period:q.period}:{}),data})};}
function setup(page='market',opts={}){let token='session-fixture',verified=opts.initialVerified??true,enabled=opts.enabled??true,time=Date.parse('2026-11-27T02:00Z');const calls=[],listeners=new Map(),handlers=new Map(),timers=new Map();let seq=0;const document=new EventTarget();Object.assign(document,{createElement:t=>new Element(t),hidden:false});const window={document,DevelopmentSession:{getStatus:()=>({state:verified?'VERIFIED':'EXPIRED'})},setTimeout:(f,ms)=>{timers.set(++seq,{f,ms});return seq;},clearTimeout:id=>timers.delete(id),addEventListener:(k,f)=>{if(!handlers.has(k))handlers.set(k,new Set());handlers.get(k).add(f);listeners.set(k,()=>{for(const fn of [...(handlers.get(k)??[])])fn({type:k});});},removeEventListener:(k,f)=>{handlers.get(k)?.delete(f);if(!handlers.get(k)?.size){handlers.delete(k);listeners.delete(k);}}};vm.runInNewContext(source,{window,URL,AbortController,Intl,Date,Event,LS:()=>token});const mount=p=>{const host=new Element('section');const panel=window.MYInvestMarketSavedPanelV1.mount(host,p,{config:()=>({enabled,profile:opts.profile,endpoint:opts.endpoint??endpoint,nativeHeadStart:opts.nativeHeadStart,nativeIndexReuse:opts.nativeIndexReuse,nativeMacroReuse:opts.nativeMacroReuse,nativeEquityReuse:opts.nativeEquityReuse}),relay:()=>({profile:'isolated',endpoint:'https://relay.example/api'}),session:()=>token,verified:()=>verified,now:()=>time,fetcher:async(u,o)=>{const q=JSON.parse(o.body);calls.push({u,o,q});return opts.fetcher?opts.fetcher(q):response(q);}});return {host,panel,market:host.children[2]};};return {...mount(page),mount,calls,listeners,timers,visibility(hidden){document.hidden=hidden;document.dispatchEvent(new Event('visibilitychange'));},api:window.MYInvestMarketSavedPanelV1,advance(ms){time+=ms;},verify(){verified=true;listeners.get('myinvest:development-session')?.();},logout(){token=null;verified=false;listeners.get('myinvest:development-session')?.();},switchToken(){token='new-session';},disable(){enabled=false;}};}
const flush=()=>new Promise(r=>setImmediate(r));
test('disabled, wrong origin, wrong path, and settings never call gateway',()=>{for(const [page,opts] of [['home',{enabled:false}],['home',{endpoint:'https://bad.example/api/market-saved-v1'}],['home',{endpoint:'https://relay.example/api/order'}],['settings',{}]]){const b=setup(page,opts);assert.equal(b.panel,null);assert.equal(b.calls.length,0);}});
test('all seven mapped routes use only public datasets with strict request shape',async()=>{for(const [page,expected] of Object.entries({home:['indices'],market:['indices','fxFutures'],sectors:['sectors'],stocks:['quotes'],news:['news','newsLinks'],strategy:['candidates','strategies'],accounts:['quotes']})){const b=setup(page);await flush();assert.deepEqual(b.calls.map(v=>v.q.dataset),expected);for(const {u,o,q} of b.calls){assert.equal(u,endpoint);assert.equal(o.credentials,'omit');assert.equal(o.redirect,'error');assert.equal(o.cache,'no-store');assert.deepEqual(Object.keys(q).sort(),['action','dataset','market','token',...(['candidates','strategies'].includes(q.dataset)?['period']:[])].sort());}assert.ok(!b.host.text.includes('session-fixture'));b.panel.destroy();assert.equal(b.listeners.size,0);assert.equal(b.timers.size,0);}});
test('slow dataset does not block ready dataset and refresh is coalesced',async()=>{let finish;const b=setup('market',{fetcher:q=>q.dataset==='indices'?response(q,{items:[{target:{listing:'KOSPI',venue:'KRX',currency:'KRW'},data:{price:123,fresh:true,observedAt:1795744800000,provider:'fixture'}}],partial:false}):new Promise(r=>finish=()=>r(response(q)))});await flush();assert.match(b.host.text,/KOSPI/);assert.match(b.host.text,/조회 중/);await b.panel.refresh();assert.equal(b.calls.length,2);finish();await flush();b.panel.destroy();});
test('logout and unmount discard late replies and timers',async()=>{for(const end of ['logout','destroy']){let finish;const b=setup('home',{fetcher:q=>new Promise(r=>finish=()=>r(response(q,{items:[{target:{listing:'late'} }]})))});end==='logout'?b.logout():b.panel.destroy();assert.equal(b.timers.size,0);finish();await flush();assert.ok(!b.host.text.includes('late'));b.panel.destroy();}});
test('scope denial clears previously ready sibling',async()=>{let finish;const b=setup('market',{fetcher:q=>q.dataset==='indices'?response(q,{items:[{target:{listing:'sensitive-fixture'}}]}):new Promise(r=>finish=()=>r({ok:false,status:403}))});await flush();assert.match(b.host.text,/sensitive-fixture/);finish();await flush();assert.ok(!b.host.text.includes('sensitive-fixture'));b.panel.destroy();});
test('wrong response scope and expired evidence never display',async()=>{for(const bad of ['market','expiry']){const b=setup('strategy',{fetcher:q=>({ok:true,status:200,json:async()=>({success:true,canonical:false,status:'saved-reference',dataset:q.dataset,market:bad==='market'?'US':q.market,period:q.period,data:{expiresAt:bad==='expiry'?1:Infinity,items:[{listingId:'wrong-fixture'}]}})})});await flush();assert.ok(!b.host.text.includes('wrong-fixture'));assert.match(b.host.text,/미확인/);b.panel.destroy();}});
test('market switch discards older scope and sends only selected scope',async()=>{let finish;const b=setup('home',{fetcher:q=>q.market==='KR'?new Promise(r=>finish=()=>r(response(q,{items:[{target:{listing:'old-KR'}}]}))):response(q,{items:[{target:{listing:'new-US'}}]})});b.market.value='US';b.market.listeners.change();await flush();finish();await flush();assert.match(b.host.text,/new-US/);assert.ok(!b.host.text.includes('old-KR'));assert.equal(b.calls.length,2);b.panel.destroy();});
test('display expires without another request',async()=>{const b=setup('home',{fetcher:q=>response(q,{items:[{target:{listing:'expires-fixture'}}]})});await flush();assert.match(b.host.text,/expires-fixture/);const timer=[...b.timers.values()].find(t=>t.ms===60000);assert.ok(timer);timer.f();assert.ok(!b.host.text.includes('expires-fixture'));assert.equal(b.calls.length,1);b.panel.destroy();});
const nativeNow=Date.parse('2026-11-27T02:00Z');
const nativeConfig={enabled:true,targets:{'^KS11':{venue:'KRX',listing:'KRX:KOSPI',basis:'INDEX:price'}},providers:{fixture:'N'}};
function nativeRow(){return {target:{kind:'index',market:'KR',venue:'KRX',listing:'KRX:KOSPI',basis:'INDEX:price',currency:'KRW',session:'REGULAR',sessionId:'day1',previousCloseAt:nativeNow-86400000},data:{price:100,previousClose:98,previousCloseVerified:true,previousCloseAt:nativeNow-86400000,observedAt:nativeNow-5000,receivedAt:nativeNow-4000,provider:'fixture',fresh:true,nativeUntil:nativeNow+20000}};}
test('exact native lease reuses previous close and original receipt, skips extra saved call, cleans on expiry',async()=>{const b=setup('home',{nativeIndexReuse:nativeConfig,fetcher:q=>response(q,{items:[nativeRow()]})});await flush();let installed,clears=0;assert.equal(b.api.useNativeIndex('^KS11',v=>{installed=v;return ()=>clears++;}),true);assert.equal(installed.quote.prev,98);assert.equal(installed.receivedAt,nativeNow-4000);assert.equal(installed.source,'N');assert.equal(installed.until,nativeNow+20000);await b.panel.refreshIfNeeded();assert.equal(b.calls.length,1);const timer=[...b.timers.values()].find(x=>x.ms===20000);assert.ok(timer);timer.f();assert.equal(clears,1);assert.equal(b.api.useNativeIndex('^KS11',()=>()=>{}),false);b.panel.destroy();});
test('wrong identity, stale, missing prior close, unapproved provider, duplicate mapping and future receipt are not reusable',async()=>{for(const mutate of [r=>delete r.data.previousClose,r=>r.data.previousCloseVerified=false,r=>r.target.listing='WRONG',r=>r.target.currency='USD',r=>r.target.session='AFTER',r=>r.data.nativeUntil=nativeNow,r=>r.data.receivedAt=nativeNow+1,r=>r.data.provider='NH',r=>r.data.previousCloseAt--,r=>r.data.fresh=false]){const row=nativeRow();mutate(row);const b=setup('home',{nativeIndexReuse:nativeConfig,fetcher:q=>response(q,{items:[row]})});await flush();assert.equal(b.api.useNativeIndex('^KS11',()=>{throw Error('MUST NOT INSTALL');}),false);b.panel.destroy();}for(const config of [undefined,{...nativeConfig,targets:{...nativeConfig.targets,'^KQ11':nativeConfig.targets['^KS11']}}]){const b=setup('home',{nativeIndexReuse:config,fetcher:q=>response(q,{items:[nativeRow()]})});await flush();assert.equal(b.api.useNativeIndex('^KS11',()=>()=>{}),false);b.panel.destroy();}});
test('native use never waits for pending read and logout disposes the installed lease',async()=>{let finish;const b=setup('home',{nativeIndexReuse:nativeConfig,fetcher:q=>new Promise(r=>finish=()=>r(response(q,{items:[nativeRow()]})))});assert.equal(b.api.useNativeIndex('^KS11',()=>()=>{}),false);finish();await flush();let cleared=0;assert.equal(b.api.useNativeIndex('^KS11',()=>()=>cleared++),true);b.logout();assert.equal(cleared,1);assert.equal(b.api.useNativeIndex('^KS11',()=>()=>{}),false);b.panel.destroy();});

const fxBinding={kind:'fx',market:'KR',venue:'FX',listing:'USD-KRW',basis:'FX:spot:USD:KRW',session:'SPOT',currency:'KRW'};
const futureBinding={kind:'future',market:'US',venue:'CME',listing:'NQ',basis:'FUTURE:continuous:verifiedRoll',session:'REGULAR',currency:'USD'};
const macroConfig={enabled:true,targets:{'KRW=X':fxBinding,'NQ=F':futureBinding},providers:{fixture:'Y'}};
function macroRow(binding){const r=nativeRow();return {...r,target:{...binding,sessionId:'day1',previousCloseAt:r.target.previousCloseAt}};}
test('opt-in home FX lease skips only covered data, retains observed time and clears at expiry',async()=>{const b=setup('home',{nativeMacroReuse:macroConfig,fetcher:q=>response(q,{items:q.dataset==='fxFutures'?[macroRow(fxBinding)]:[]})});await flush();assert.deepEqual(b.calls.map(x=>x.q.dataset),['indices','fxFutures']);let v,clears=0;assert.equal(b.api.useNativeQuote('KRW=X',x=>{v=x;return ()=>clears++;}),true);assert.equal(v.quote.observedAt,nativeNow-5000);assert.equal(v.source,'Y');assert.equal(v.quote.prev,98);assert.equal(b.api.useNativeQuote('NQ=F',()=>()=>{}),false);assert.equal(b.api.useNativeQuote('005930',()=>()=>{}),false);assert.equal(b.api.useNativeQuote('k3',()=>()=>{}),false);await b.panel.refreshIfNeeded();assert.equal(b.calls.length,2);[...b.timers.values()].find(x=>x.ms===20000).f();assert.equal(clears,1);b.panel.destroy();});
test('future reuse requires exact continuous roll basis and approved Yahoo source; contract or inverse FX never substitutes',async()=>{for(const [binding,symbol,mutate,providers] of [[fxBinding,'KRW=X',r=>r.target.basis='FX:spot:KRW:USD'],[fxBinding,'KRW=X',r=>r.target.currency='USD'],[futureBinding,'NQ=F',r=>r.target.basis='FUTURE:contract:202612'],[futureBinding,'NQ=F',r=>r.target.basis='FUTURE:continuous:other'],[futureBinding,'NQ=F',r=>r.target.session='AFTER'],[futureBinding,'NQ=F',r=>{}, {fixture:'N'}],[futureBinding,'NQ=F',r=>r.data.previousCloseVerified=false],[futureBinding,'NQ=F',r=>r.data.nativeUntil=nativeNow]]){const r=macroRow(binding);mutate(r);const b=setup('market',{nativeMacroReuse:{...macroConfig,providers:providers??macroConfig.providers},fetcher:q=>response(q,{items:q.dataset==='fxFutures'?[r]:[]})});if(binding.market==='US'){b.market.value='US';b.market.listeners.change();}await flush();assert.equal(b.api.useNativeQuote(symbol,()=>{throw Error('MUST NOT INSTALL');}),false);b.panel.destroy();}});
test('index and future saved results coexist; market change revokes leases',async()=>{const b=setup('market',{nativeIndexReuse:{...nativeConfig,targets:{'^GSPC':{venue:'SP',listing:'SPX',basis:'INDEX:price'}}},nativeMacroReuse:macroConfig,fetcher:q=>response(q,{items:q.dataset==='fxFutures'?[macroRow(futureBinding)]:[{...nativeRow(),target:{...nativeRow().target,market:'US',venue:'SP',listing:'SPX',currency:'USD'}}]})});b.market.value='US';b.market.listeners.change();await flush();let clears=0;for(const s of ['^GSPC','NQ=F'])assert.equal(b.api.useNativeQuote(s,()=>()=>clears++),true);b.market.value='KR';b.market.listeners.change();assert.equal(clears,2);assert.equal(b.api.useNativeQuote('NQ=F',()=>()=>{}),false);b.panel.destroy();});
const equityConfig={enabled:true,targets:{'005930':{listing:'KR:KRX:005930',basis:'EQUITY:raw'}},providers:{fixture:'N'}};
function equityRow(){return {target:{symbol:'005930',market:'KR',venue:'KRX',currency:'KRW',source:'ROUTED_PUBLIC'},data:{...nativeRow().data,listing:'KR:KRX:005930',basis:'EQUITY:raw',lane:'REGULAR',sessionId:'day1',nativeUntil:nativeNow+12000}};}
test('AB41 exact KRX equity lease uses existing quote hook and revokes on logout',async()=>{const b=setup('home',{nativeEquityReuse:equityConfig,fetcher:q=>response(q,{items:q.dataset==='quotes'?[equityRow()]:[]})});await flush();assert.deepEqual(b.calls.map(x=>x.q.dataset),['indices','quotes']);let v,cleared=0;assert.equal(b.api.useNativeQuote('005930',x=>{v=x;return ()=>cleared++;}),true);assert.equal(v.quote.prev,98);assert.equal(v.receivedAt,nativeNow-4000);await b.panel.refreshIfNeeded();assert.equal(b.calls.length,2);b.logout();assert.equal(cleared,1);assert.equal(b.api.useNativeQuote('005930',()=>()=>{}),false);b.panel.destroy();});
test('AB41 KRX lease rejects mismatched identity, basis, venue, source, session, comparison, expiry and duplicates',async()=>{for(const mutate of [r=>r.target.venue='NXT',r=>r.target.symbol='000001',r=>r.data.listing='KR:KRX:000001',r=>r.data.basis='raw',r=>r.data.lane='AFTER',r=>r.data.previousCloseVerified=false,r=>r.data.nativeUntil=nativeNow,r=>r.data.nativeUntil=nativeNow+30000,r=>r.data.provider='NH',r=>r.target.source='NH',r=>r.target.currency='USD']){const row=equityRow();mutate(row);const b=setup('market',{nativeEquityReuse:equityConfig,fetcher:q=>response(q,{items:q.dataset==='quotes'?[row]:[]})});await flush();assert.equal(b.api.useNativeQuote('005930',()=>{throw Error('must not install');}),false);b.panel.destroy();}const b=setup('home',{nativeEquityReuse:equityConfig,fetcher:q=>response(q,{items:q.dataset==='quotes'?[equityRow(),equityRow()]:[]})});await flush();assert.equal(b.api.useNativeQuote('005930',()=>()=>{}),false);b.panel.destroy();});

function leased(q,row=nativeRow(),until=nativeNow+10000){const r=response(q,{items:[row],partial:false});const json=r.json;return {...r,json:async()=>({...await json(),reuseUntil:until})};}
test('AB42 home to market reuses leased index synchronously, only requests missing FX, lease never extends',async()=>{const b=setup('home',{nativeIndexReuse:nativeConfig,fetcher:q=>q.dataset==='indices'?leased(q):response(q)});await flush();b.panel.destroy();b.advance(4000);const m=b.mount('market');assert.match(m.host.text,/KRX:KOSPI/);let result;assert.equal(b.api.useNativeQuote('^KS11',v=>{result=v;return ()=>{};}),true);assert.equal(result.until,nativeNow+10000);await flush();assert.deepEqual(b.calls.map(x=>x.q.dataset),['indices','fxFutures']);m.panel.destroy();b.advance(6000);const h=b.mount('home');await flush();assert.equal(b.calls.length,3);h.panel.destroy();b.api.clearSessionCache();assert.equal(b.timers.size,0);assert.equal(b.listeners.size,0);});
test('AB42 explicit refresh bypasses lease and denial purges sibling and unmounted cache',async()=>{let denied=false;const b=setup('home',{fetcher:q=>denied?{ok:false,status:403}:leased(q)});await flush();b.panel.destroy();const m=b.mount('home');await flush();assert.equal(b.calls.length,1);denied=true;await m.panel.refresh();assert.equal(b.calls.length,2);assert.ok(!m.host.text.includes('KRX:KOSPI'));m.panel.destroy();denied=false;const h=b.mount('home');await flush();assert.equal(b.calls.length,3);h.panel.destroy();b.api.clearSessionCache();});
test('AB42 unmounted logout and changed token invalidate cache; same market required',async()=>{for(const mode of ['logout','switchToken','market','pagehide']){const b=setup('home',{fetcher:q=>leased(q)});await flush();b.panel.destroy();if(mode==='logout'){b.logout();assert.equal(b.listeners.size,0);assert.equal(b.timers.size,0);continue;}if(mode==='switchToken')b.switchToken();if(mode==='pagehide')b.listeners.get('pagehide')();const h=b.mount('home');if(mode==='market'){h.market.value='US';h.market.listeners.change();}await flush();assert.equal(b.calls.length,2,mode);h.panel.destroy();b.api.clearSessionCache();}});
test('AB42 incomplete, absent, invalid and overlong lease are never shared across routes',async()=>{for(const mode of ['none','partial','stale','long','invalid']){const b=setup('home',{fetcher:q=>{const r=nativeRow();if(mode==='none')return response(q,{items:[r],partial:false});if(mode==='partial')return {...response(q,{items:[r],partial:true}),json:async()=>({...await response(q,{items:[r],partial:true}).json(),reuseUntil:nativeNow+10000})};if(mode==='stale')r.data.fresh=false;return leased(q,r,mode==='long'?nativeNow+31000:mode==='invalid'?nativeNow-1:nativeNow+10000);}});await flush();b.panel.destroy();const h=b.mount('home');await flush();assert.equal(b.calls.length,2,mode);h.panel.destroy();b.api.clearSessionCache();}});
test('AB42 cancelled late result never seeds another route cache',async()=>{let finish;const b=setup('home',{fetcher:q=>new Promise(r=>finish=()=>r(leased(q)))});b.panel.destroy();finish();await flush();const h=b.mount('home');assert.equal(b.calls.length,2);h.panel.destroy();finish();await flush();assert.equal(b.timers.size,0);});

 test('AB45 bounded head start is opt-in, dataset-specific and releases on ready',async()=>{let finish;const b=setup('market',{nativeHeadStart:true,nativeIndexReuse:nativeConfig,fetcher:q=>q.dataset==='indices'?new Promise(r=>finish=()=>r(leased(q))):new Promise(()=>{})});assert.equal(b.api.waitForNativeQuotes(['^GSPC','UNKNOWN']),null);let done=false;const waiting=b.api.waitForNativeQuotes(['^KS11']).then(()=>done=true);await flush();assert.equal(done,false);finish();await waiting;assert.equal(b.api.useNativeQuote('^KS11',()=>()=>{}),true);assert.equal(b.api.waitForNativeQuotes(['^KS11']),null);b.panel.destroy();b.api.clearSessionCache();assert.equal(b.timers.size,0);});
 test('AB45 deadline fixed to initial read; timeout, late caller and logout release waiters',async()=>{let finish;const b=setup('home',{nativeHeadStart:true,nativeIndexReuse:nativeConfig,fetcher:q=>new Promise(r=>finish=()=>r(leased(q)))});const first=b.api.waitForNativeQuotes(['^KS11']);b.advance(100);const second=b.api.waitForNativeQuotes(['^KS11']);assert.ok([...b.timers.values()].some(t=>t.ms===50));b.advance(50);assert.equal(b.api.waitForNativeQuotes(['^KS11']),null);for(const t of [...b.timers.values()].filter(t=>t.ms<=150))t.f();await Promise.all([first,second]);b.logout();finish();await flush();assert.equal(b.api.useNativeQuote('^KS11',()=>()=>{}),false);b.panel.destroy();assert.equal(b.timers.size,0);});
 test('AB45 cancellation wakes pending wait; disabled mode adds no wait',async()=>{for(const enabled of [false,true]){const b=setup('home',{nativeHeadStart:enabled,nativeIndexReuse:nativeConfig,fetcher:()=>new Promise(()=>{})});const wait=b.api.waitForNativeQuotes(['^KS11']);if(enabled){assert.ok(wait);b.panel.destroy();await wait;}else{assert.equal(wait,null);b.panel.destroy();}assert.equal(b.timers.size,0);}});

test('isolated Worker pilot calls KR indices only and logs actual native use without private values',async()=>{
 const profile='krx-saved-index-only';
 for(const page of ['sectors','stocks','news','strategy','accounts'])assert.equal(setup(page,{profile}).panel,null);
 const b=setup('market',{profile,nativeIndexReuse:nativeConfig,fetcher:q=>leased(q)});
 await flush();assert.deepEqual(b.calls.map(v=>[v.q.dataset,v.q.market]),[['indices','KR']]);
 assert.match(b.host.text,/기준일\(KST\)/);
 assert.equal(b.api.diagnosticSnapshot().responses,1);
 assert.equal(b.api.diagnosticSnapshot().nativeQuoteInstalls,0);
 assert.equal(b.api.useNativeIndex('^KS11',()=>()=>{}),true);
 assert.equal(b.api.diagnosticSnapshot().nativeQuoteInstalls,1);
 assert.doesNotMatch(JSON.stringify(b.api.diagnosticSnapshot()),/session|KOSPI|fixture/);
 b.logout();assert.equal(b.api.diagnosticSnapshot(),null);b.panel.destroy();
});
test('KR profile mounted during session verification reads once after the same session verifies',async()=>{
 const b=setup('home',{profile:'krx-saved-index-only',initialVerified:false});
 assert.equal(b.calls.length,0);b.verify();b.verify();await flush();
 assert.equal(b.calls.length,1);b.logout();b.verify();assert.equal(b.calls.length,1);b.panel.destroy();
});

test('a verified prior index is reused across home and market only as dated display',async()=>{
 const r=nativeRow();delete r.data.nativeUntil;
 Object.assign(r.data,{historicalReference:true,fresh:false,tradingDay:'2026-11-26',displayUntil:nativeNow+10000});
 const b=setup('home',{nativeIndexReuse:nativeConfig,fetcher:q=>q.dataset==='indices'?{...response(q),json:async()=>({...await response(q,{items:[r],partial:true}).json(),referenceReuseUntil:nativeNow+10000})}:response(q)});
 await flush();
 assert.equal(b.api.priorIndexForDisplay('^KS11').price,100);
 assert.equal(b.api.priorIndexForDisplay('^KS11').delta,null);
 assert.equal(b.api.useNativeQuote('^KS11',()=>{throw Error('DISPLAY ONLY')}),false);
 b.panel.destroy();b.advance(4000);const m=b.mount('market');
 await flush();assert.equal(b.calls.filter(x=>x.q.dataset==='indices').length,1);
 assert.equal(b.api.priorIndexForDisplay('^KS11').tradingDay,'2026-11-26');
 b.advance(6000);assert.equal(b.api.priorIndexForDisplay('^KS11'),null);
 b.logout();assert.equal(b.api.priorIndexForDisplay('^KS11'),null);m.panel.destroy();
});

function priorRow(symbol,price,until){
 const r=nativeRow();delete r.data.nativeUntil;r.target.listing='KRX:'+symbol;
 Object.assign(r.data,{price,historicalReference:true,fresh:false,tradingDay:'2026-11-26',displayUntil:until});
 return r;
}
const twoIndexConfig={...nativeConfig,targets:{...nativeConfig.targets,'^KQ11':{venue:'KRX',listing:'KRX:KOSDAQ',basis:'INDEX:price'}}};

test('refresh holds verified values, applies a correction, keeps missing symbol, and ignores an older receipt',async()=>{
 let mode=0,resolveUpdate;
 const b=setup('home',{nativeIndexReuse:twoIndexConfig,fetcher:q=>{
  const a=priorRow('KOSPI',1101,nativeNow+20000),z=priorRow('KOSDAQ',2201,nativeNow+29000);
  if(mode===0)return response(q,{items:[a,z]});
  if(mode===1)return new Promise(r=>{resolveUpdate=()=>r(response(q,{items:[priorRow('KOSPI',1102,nativeNow+20000),{target:z.target,data:null}],partial:true}));});
  a.data.price=999;a.data.observedAt--;
  return response(q,{items:[a],partial:true});
 }});
 await flush();mode=1;const pending=b.panel.refresh();
 assert.equal(b.api.priorIndexForDisplay('^KS11').price,1101);
 assert.equal(b.api.priorIndexForDisplay('^KQ11').price,2201);
 resolveUpdate();await pending;
 assert.equal(b.api.priorIndexForDisplay('^KS11').price,1102);
 assert.equal(b.api.priorIndexForDisplay('^KQ11').price,2201);
 assert.equal((b.host.text.match(/KRX:KOSDAQ/g)||[]).length,1);
 mode=2;await b.panel.refresh();assert.equal(b.api.priorIndexForDisplay('^KS11').price,1102);b.panel.destroy();
});

test('a row lease expires independently with no extra request; later rows stay in panel and native display',async()=>{
 const b=setup('home',{nativeIndexReuse:twoIndexConfig,fetcher:q=>response(q,{items:[
  priorRow('KOSPI',1101,nativeNow+10000),priorRow('KOSDAQ',2201,nativeNow+20000)]})});
 await flush();const expire=[...b.timers.values()].find(t=>t.ms===10000);assert.ok(expire);
 b.advance(10000);expire.f();
 assert.equal(b.api.priorIndexForDisplay('^KS11'),null);
 assert.doesNotMatch(b.host.text,/1101/);assert.match(b.host.text,/2201/);
 assert.equal(b.api.priorIndexForDisplay('^KQ11').price,2201);assert.equal(b.calls.length,1);b.panel.destroy();
});

test('transient and timeout hold original leases, 403 purges both the data and matching in-flight work',async()=>{
 let mode=0,late;
 const b=setup('home',{nativeIndexReuse:nativeConfig,fetcher:q=>mode===0?response(q,{items:[priorRow('KOSPI',1101,nativeNow+20000)]}):
  mode===1?{ok:false,status:503}:mode===2?new Promise(r=>{late=()=>r(response(q,{items:[priorRow('KOSPI',9900,nativeNow+20000)]}));}):{ok:false,status:403}});
 await flush();mode=1;await b.panel.refresh();assert.match(b.host.text,/갱신 실패/);assert.equal(b.api.priorIndexForDisplay('^KS11').price,1101);
 mode=2;const pending=b.panel.refresh();[...b.timers.values()].find(t=>t.ms===10000).f();
 assert.equal(b.api.priorIndexForDisplay('^KS11').price,1101);
 late();await pending;assert.doesNotMatch(b.host.text,/9900/);
 mode=3;await b.panel.refresh();assert.equal(b.api.priorIndexForDisplay('^KS11'),null);assert.doesNotMatch(b.host.text,/1101/);b.panel.destroy();
});

test('revalidation can begin while display grants remain valid; no call before the bounded recheck',async()=>{
 const b=setup('home',{nativeIndexReuse:nativeConfig,fetcher:q=>response(q,{items:[priorRow('KOSPI',1101,nativeNow+20000)]})});
 await flush();b.advance(14999);await b.panel.refreshIfNeeded();assert.equal(b.calls.length,1);
 b.advance(1);const next=b.panel.refreshIfNeeded();assert.equal(b.calls.length,2);
 assert.equal(b.api.priorIndexForDisplay('^KS11').price,1101);await next;
 b.advance(5000);assert.equal(b.api.priorIndexForDisplay('^KS11'),null);b.panel.destroy();
});

test('configuration disable during refresh blocks retained values and rejects a late matching response',async()=>{
 let delaying=false,finish;
 const result=q=>response(q,{items:[priorRow('KOSPI',1101,nativeNow+20000)]});
 const b=setup('home',{nativeIndexReuse:nativeConfig,fetcher:q=>delaying?
  new Promise(r=>{finish=()=>r(result(q));}):result(q)});
 await flush();assert.equal(b.api.priorIndexForDisplay('^KS11').price,1101);
 delaying=true;const old=b.panel.refresh();b.disable();await b.panel.refreshIfNeeded();
 assert.equal(b.api.priorIndexForDisplay('^KS11'),null);assert.doesNotMatch(b.host.text,/1101/);
 finish();await old;assert.doesNotMatch(b.host.text,/1101/);
 assert.equal(b.calls.length,2);b.panel.destroy();
});

test('late saved index/future values reach cards through display read without installing a live quote',async()=>{
 let resolveFx;
 const b=setup('market',{nativeIndexReuse:{...nativeConfig,targets:{'^GSPC':{venue:'SP',listing:'SPX',basis:'INDEX:price'}}},
  nativeMacroReuse:macroConfig,fetcher:q=>q.dataset==='fxFutures'?new Promise(r=>{resolveFx=()=>r(response(q,{items:[macroRow(futureBinding)]}));}):
   response(q,{items:[{...nativeRow(),target:{...nativeRow().target,market:'US',venue:'SP',listing:'SPX',currency:'USD'}}]})});
 b.market.value='US';b.market.listeners.change();await flush();
 assert.equal(b.api.savedQuoteForDisplay('^GSPC').price,100);
 assert.equal(b.api.savedQuoteForDisplay('NQ=F'),null);
 resolveFx();await flush();
 const quote=b.api.savedQuoteForDisplay('NQ=F');
 assert.equal(quote.price,100);assert.equal(quote.delta,null);assert.equal(quote.stale,true);assert.match(quote.source,/실시간 아님/);
 assert.equal(b.api.diagnosticSnapshot().nativeQuoteInstalls,0);
 assert.equal(b.api.savedQuoteForDisplay('k4'),null,'continuous future is never a domestic month contract');
 const count=b.calls.length;b.advance(60001);
 assert.equal(b.api.savedQuoteForDisplay('NQ=F'),null);assert.equal(b.calls.length,count);
 b.panel.destroy();
});

test('the same authorized home tab restores once after hiding, but a denied read never self-retries',async()=>{
 let denied=false;
 const b=setup('home',{nativeIndexReuse:nativeConfig,fetcher:q=>denied?{status:403,ok:false}:leased(q)});
 await flush();assert.equal(b.calls.length,1);
 b.visibility(true);assert.equal(b.api.savedQuoteForDisplay('^KS11'),null);
 b.visibility(false);b.visibility(false);await flush();
 assert.equal(b.calls.length,2);assert.equal(b.api.savedQuoteForDisplay('^KS11').price,100);
 denied=true;await b.panel.refresh();
 b.visibility(true);b.visibility(false);await flush();
 assert.equal(b.calls.length,3);assert.equal(b.api.savedQuoteForDisplay('^KS11'),null);b.panel.destroy();
});

test('enabled broader saved view waits for verification, with no repeated calls on session notifications',async()=>{
 const b=setup('market',{initialVerified:false,nativeIndexReuse:nativeConfig});
 assert.equal(b.calls.length,0);
 b.visibility(true);b.verify();await flush();assert.equal(b.calls.length,0);
 b.visibility(false);b.verify();await flush();assert.equal(b.calls.length,2);
 b.verify();await flush();assert.equal(b.calls.length,2);
 b.panel.destroy();
});
