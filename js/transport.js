/* One explicit transport; never retry credentials or writes on another backend.
 * 유일한 자동 재전송: 중계 문지기가 자리를 주기 전에 거절한 503 RELAY_BUSY(실행된 적 없음)를 같은 주소·같은 로그인으로 최대 2번. */
(function(root){
  'use strict';
  function failure(code){const e=new Error(code);e.code=code;e.diagnostic={layer:'relay',code};return e}
  function config(){
    const c=root.MYINVEST_TRANSPORT_CONFIG||{mode:'direct'};
    if(c.mode==='direct')return c;
    if(c.mode!=='relay'||typeof c.endpoint!=='string')throw failure('RELAY_CONFIG_INVALID');
    let url;try{url=new URL(c.endpoint)}catch(e){throw failure('RELAY_CONFIG_INVALID')}
    const local=host=>['localhost','127.0.0.1'].includes(host);
    const development=c.development===true&&root.location&&root.location.protocol==='http:'&&local(root.location.hostname)&&local(url.hostname);
    if(c.persistentRelay===true&&c.endpoint!==root.MYINVEST_PERSISTENT_RELAY?.endpoint)throw failure('RELAY_CONFIG_INVALID');
    if(url.username||url.password||url.search||url.hash||url.pathname!=='/api'||!(url.protocol==='https:'||development&&url.protocol==='http:'))throw failure('RELAY_CONFIG_INVALID');
    return c;
  }
  const marketTag='market-core', dailyTag='public-daily-chart';
  const dailyPages=new Set(['home','market','sectors','stocks','strategy']);
  const pageName=()=>root.location?.hash?.replace(/^#\//,'').split('/')[0]||'home';
  const dailyVisible=()=>dailyPages.has(pageName())&&root.document?.hidden!==true;
  const dailyConsumerKey=Symbol('daily-owner'), marketConsumerKey=Symbol('market-owner');

  const marketPages=['home','market'];
  const marketPage=()=>{const hash=root.location?.hash;return !hash?'home':hash==='#/home'?'home':hash==='#/market'?'market':null;};
  const marketUrls=new Set([
    'https://polling.finance.naver.com/api/realtime/domestic/index/KOSPI',
    'https://polling.finance.naver.com/api/realtime/domestic/index/KOSDAQ',
    'https://stock.naver.com/api/securityService/marketindex/majors/rpc',
    'https://stock.naver.com/api/securityService/marketindex/majors/bond'
  ]);
  const headlineIndexUrls=new Set(['https://polling.finance.naver.com/api/realtime/domestic/index/KOSPI','https://polling.finance.naver.com/api/realtime/domestic/index/KOSDAQ']);
  function sharedDestination(tag,destination){if(tag===dailyTag)return dailyPages.has(destination);return tag===savedTag||tag===marketTag?marketPages.includes(destination):tag===destination;}
  // Exact one-day display reads already routed by the existing relay.
  // No arbitrary ticker, long history, account route or change of host.
  const marketChartSymbols=['^KS11','^KQ11','^GSPC','^IXIC','^DJI','^SOX','^VIX','KRW=X','^TNX','^IRX','ES=F','NQ=F','YM=F','GC=F','CL=F','BZ=F'];
  for(const symbol of marketChartSymbols)
    marketUrls.add('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol)+'?interval=1d&range=1d');
  function isSharedPublicUrl(url,tag){
    if(tag===marketTag)return marketUrls.has(url);
    if(tag===dailyTag){
      const match=typeof url==='string'&&/^https:\/\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/([^/?#]+)\?interval=1d&range=1y$/.exec(url);
      if(!match)return false;
      try{const symbol=decodeURIComponent(match[1]);return /^[A-Z0-9^][A-Z0-9.=-]{0,31}$/.test(symbol)&&encodeURIComponent(symbol)===match[1];}catch{return false;}
    }
    try{
      const u=new URL(url);
      if(u.protocol!=='https:'||u.username||u.password||u.hash)return false;
      const matches=expected=>[...u.searchParams.keys()].sort().join(',')===Object.keys(expected).sort().join(',')&&
        Object.entries(expected).every(([key,value])=>value===null?!!u.searchParams.get(key):u.searchParams.get(key)===value);
      if(tag==='news')return u.hostname==='news.google.com'&&u.pathname==='/rss/search'&&
        matches({q:null,hl:'ko',gl:'KR',ceid:'KR:ko'});
      if(tag==='sectors'){
        if(u.hostname==='m.stock.naver.com'&&u.pathname==='/api/stocks/theme')
          return ['1','2','3','4','5'].includes(u.searchParams.get('page'))&&matches({page:null,pageSize:'100'});
        if(u.hostname==='m.stock.naver.com'&&/^\/api\/stocks\/theme\/\d+$/.test(u.pathname))
          return matches({page:'1',pageSize:'100'});
        if(u.hostname==='stock.naver.com'&&/^\/api\/domestic\/market\/theme\/\d+\/stocklist$/.test(u.pathname))
          return matches({marketType:'ALL',orderType:'priceTop',startIdx:'0',pageSize:'100'});
      }
    }catch{}
    return false;
  }
  function managesDailyPublicRead(url,c=config(),token=typeof LS==='function'?LS('invest_session_token'):null){
    return c.mode==='relay'&&c.persistentRelay===true&&c.devSession===true&&c.publicMarket===true&&
      dailyVisible()&&isSharedPublicUrl(url,dailyTag)&&/^[a-fA-F0-9]{64}$/.test(token||'');
  }
  const publicFutureTargets=['ES=F','NQ=F','YM=F','GC=F','CL=F','BZ=F'];
  const daumFutureUrl='https://finance.daum.net/api/home/sec?path='+encodeURIComponent('/api/futures/KR4A016C0004');
  function futureMeta({action,items,url}){
    if(action==='nhQuotes'&&Array.isArray(items)&&items.length<=2){
      const ids=['k3','k4'].filter((k,i)=>items.some(x=>x?.k===k&&x.t==='fut'&&x.c===['A01','A06'][i]));
      return ids.length===items.length&&ids.length?{source:'nh',targets:ids}:null;
    }
    if(action!=='publicFetch')return null;
    if(url===daumFutureUrl)return {source:'daum',targets:['k3']};
    const target=publicFutureTargets.find(id=>url==='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(id)+'?interval=1d&range=1d');
    return target?{source:'yahoo',targets:[target]}:null;
  }
  function isRelay(){return config().mode==='relay'}
  // Shared physical read budget. Auth and reviewed writes are never replayed.
  const reads=new Set(['publicFetch','krxSavedClose','marketSavedV1','nhQuotes','nhExternalQuotes','nhAccounts','externalHoldings','externalHistory','externalAccounts','googleCalendarStatus','googleCalendarList','googleCalendarEvents','privateMorningBriefing','strategyPerformanceV1','personalCoachV1','tradeLedgerState','tradeLedgerRead','tradeLedgerAll','krxStockDaily','krxLeaders','krxStockSeries','krxIntraday','krxThemes','leaderReview']);
  const waiting=[],running=new Set(),publicPending=new Map();
  const sharedSavedKey=Symbol('shared-saved-indices'),savedTag='saved-indices';
  // Public relay bodies that physically completed after their consumer left the
  // route. Memory only, same login/config/scope, and never older than SALVAGE_MS;
  // callers receive the original receipt time so no freshness window is extended.
  const salvaged=new Map(),SALVAGE_MS=15000,SALVAGE_MAX=24,SALVAGE_BYTES=2097152;let scopeEpoch=0,salvageStores=0,salvageReuses=0;
  const salvageSession=()=>root.document?.hidden!==true&&(config().devSession!==true||root.DevelopmentSession?.getStatus?.()?.state==='VERIFIED');
  function clearSalvage(){salvaged.clear();}
  root.addEventListener?.('pagehide',()=>{scopeEpoch++;clearSalvage();});
  root.document?.addEventListener?.('visibilitychange',()=>{if(root.document.hidden)clearSalvage();});
  root.addEventListener?.('myinvest:development-session',()=>{if(root.DevelopmentSession?.getStatus?.()?.state!=='VERIFIED'){scopeEpoch++;clearSalvage();}});
  function storeSalvage(url,text,status,c,token,scope){
    if(scope!==scopeEpoch||c!==root.MYINVEST_TRANSPORT_CONFIG||typeof token!=='string'||token!==(typeof LS==='function'?LS('invest_session_token'):null)||
       !salvageSession()||typeof url!=='string'||typeof text!=='string'||!text.trim()||text.length*2>SALVAGE_BYTES)return;
    salvaged.delete(url);salvaged.set(url,{text,status,c,token,scope,at:readClock(),receivedAt:Date.now()});salvageStores++;
    while(salvaged.size>SALVAGE_MAX)salvaged.delete(salvaged.keys().next().value);
  }
  // 서버 저장본(publicSnapshot)으로 미리 채운 공개 시세. 같은 로그인·범위 안에서만, 관측 뒤 ttl 안에서만 쓴다.
  const seeded=new Map();let seedHits=0;
  // 휴장일(주말 포함)에는 직전 마감 자료만 쓴다(market-rest-v1.js). 그 모듈이 없으면 평소와 같다.
  const marketRest=()=>root.MYInvestMarketRestV1?.shared||null;
  function takeRest(url){
    const e=marketRest()?.url.take(url);
    return e?{ok:true,status:200,rested:true,receivedAt:e.at,text:async()=>e.text}:null;
  }
  function seedPublic(url,text,at,ttl=60000){
    const token=typeof LS==='function'?LS('invest_session_token'):null;
    if(typeof url!=='string'||!/^https:\/\//.test(url)||typeof text!=='string'||!text||text.length>65536||!Number.isSafeInteger(at)||at>Date.now()+60000||!token)return false;
    marketRest()?.url.put(url,text,at);// 쉬는 날이면 마감 자료로도 남긴다(거래일에는 아무 일도 하지 않는다).
    const life=Math.max(1000,Math.min(600000,Number(ttl)||60000));if(Date.now()-at>=life)return false;
    const old=seeded.get(url);if(old&&old.at>at&&old.token===token)return false;
    seeded.delete(url);seeded.set(url,{text,at,token,scope:scopeEpoch,until:at+life});while(seeded.size>64)seeded.delete(seeded.keys().next().value);
    return true;
  }
  function takeSeed(url,token){
    const e=seeded.get(url);if(!e)return null;
    if(e.token!==token||e.scope!==scopeEpoch||Date.now()>=e.until){seeded.delete(url);return null}
    seedHits++;const text=e.text;
    return {ok:true,status:200,seeded:true,receivedAt:e.at,text:async()=>text};
  }
  function takeSalvage(url,c,token){
    const e=salvaged.get(url);if(!e)return null;
    if(e.scope!==scopeEpoch||e.c!==c||c!==root.MYINVEST_TRANSPORT_CONFIG||e.token!==token||token!==(typeof LS==='function'?LS('invest_session_token'):null)||
       !salvageSession()||readClock()-e.at>=SALVAGE_MS||readClock()<e.at){salvaged.delete(url);return null;}
    salvageReuses++;const text=e.text;
    return {ok:true,status:e.status,salvaged:true,receivedAt:e.receivedAt,text:async()=>text};
  }
  const pendingSaved=new Map();let epoch=0,sharedEpoch=0,accountEpoch=0,completed=0,cancelled=0,pauseUntil=0,pauseTimer=null,throttleUntil=0,sharedPromotions=0,sharedJoins=0,maxQueueWaitMs=0,maxPhysicalReadMs=0;
  const readClock=()=>root.performance?.now?.()??Date.now();
  // Anonymous in-memory latency only: no URLs, tokens, account data, or payloads.
  const elapsed=since=>Number.isFinite(since)?Math.max(0,Math.min(86400000,Math.round(readClock()-since))):0;
  const abortError=()=>Object.assign(new Error('READ_CANCELLED'),{name:'AbortError',code:'READ_CANCELLED'});
  const cooldownError=()=>{
    const error=Object.assign(new Error('READ_COOLDOWN'),{code:'READ_COOLDOWN',retryAfterMs:Math.max(0,Math.ceil(pauseUntil-readClock())),diagnostic:{layer:'browser',code:'READ_COOLDOWN'}});
    root.dispatchEvent?.(new Event('myinvest:public-read-deferred'));return error;
  };
  function cancelReads(options={}){
    const keepShared=options?.keepSharedPublic===true;
    const keepAccount=options?.keepAccountRead===true;
    // A route transition keeps only reads the destination can consume.
    // Cancelled in-flight jobs still occupy their physical slot until settled.
    const destination=options?.destinationPage;
    const needed=j=>keepShared&&j.sharedPublic&&(destination===undefined||
      sharedDestination(j.sharedTag,destination));
    epoch++;if(!keepShared)sharedEpoch++;if(!keepAccount)accountEpoch++;
    if(destination===undefined){scopeEpoch++;clearSalvage();seeded.clear();marketRest()?.clear();}
    for(const job of [...waiting,...running])
      if(!needed(job)&&!(keepAccount&&job.accountRead))job.cancel(failure('SESSION_CHANGED'),destination===undefined?'scope_invalidated':'route_change');
    if(destination!==undefined&&(!keepShared||!['home','market'].includes(destination)))pendingSaved.clear();
    if(destination!==undefined)for(const [url,read] of publicPending){if(read.shared&&(!keepShared||!sharedDestination(read.tag,destination))){read.invalidate?.();publicPending.delete(url);}}
    root.dispatchEvent?.(new Event('myinvest:cancel-reads'));pump();
  }
  function promoteShared(tag){
    if(!['sectors','news'].includes(tag))return 0;
    const target=waiting.filter(job=>job.sharedTag===tag&&!job.cancelled&&job.current());
    if(!target.length)return 0;
    for(const job of target){const index=waiting.indexOf(job);if(index>=0)waiting.splice(index,1)}
    waiting.unshift(...target);sharedPromotions+=target.length;pump();return target.length;
  }
  function deferReads(ms){if(!Number.isFinite(ms)||ms<0)return;pauseUntil=Math.max(pauseUntil,readClock()+Math.min(ms,30000));pump()}
  // Back off only after a verified 429/503 busy response from the isolated relay.
  // Never retry mutations or authenticate against a second endpoint.
  function noteBusyResponse(response,body){
    if(!((response.status===503&&body?.code==='RELAY_BUSY')||
         (response.status===429&&body?.code==='RELAY_RATE_LIMIT')))return;
    const hint=response.headers?.get?.('Retry-After')?.trim()??'';
    const date=/^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(hint);
    const ms=/^\d+$/.test(hint)?Number(hint)*1000:date?Date.parse(hint)-Date.now():NaN;
    const now=readClock();
    const delay=Number.isSafeInteger(Math.ceil(ms))&&ms<=Number.MAX_SAFE_INTEGER-now?
      Math.max(1000,ms):response.status===429?60000:5000;
    throttleUntil=Math.max(throttleUntil,now+30000);
    // Unlike the public local deferral helper, a relay quota signal must not
    // be clipped to 30 seconds. Navigation clears jobs, not the relay deadline.
    pauseUntil=Math.max(pauseUntil,now+delay);
    root.dispatchEvent?.(Object.assign(new Event('myinvest:read-cooldown'),{http:response.status}));
    pump();
  }
  function pump(){
    for(let i=0;i<waiting.length;){const job=waiting[i];if(job.cancelled||!job.current()){waiting.splice(i,1);job.cancel(failure('SESSION_CHANGED'));continue}i++}
    // UI public reads may decline waiting for a known relay deadline. Preserve
    // that deadline and all physical leases; do not pretend an API was called.
    if(readClock()<pauseUntil)for(let i=0;i<waiting.length;){const job=waiting[i];if(job.waitForCooldown===false){waiting.splice(i,1);job.cancel(cooldownError())}else i++}
    if(!waiting.length&&pauseTimer!==null){root.clearTimeout(pauseTimer);pauseTimer=null}
    if(waiting.length&&readClock()<pauseUntil){if(pauseTimer===null&&root.setTimeout)pauseTimer=root.setTimeout(()=>{pauseTimer=null;pump()},Math.min(2147483647,Math.max(1,Math.ceil(pauseUntil-readClock()))));return}
    while(waiting.length){
      const visibleTag=(root.location?.hash||'').replace(/^#\//,'');
      // The visible route wins before any spare physical relay slot is leased.
      const background=j=>j.accountRead?visibleTag.split('/')[0]!=='accounts':j.sharedPublic&&(!sharedDestination(j.sharedTag,j.sharedTag===marketTag?marketPage():j.sharedTag===savedTag?visibleTag.split('/')[0]:visibleTag));
      // Private archive uses a distinct pinned endpoint, but shares the physical
      // budget. Give the visible archive priority without bypassing cooldown or
      // leasing a second private slot while a cancelled physical read drains.
      const privateRunning=[...running].some(j=>j.privateRead);
      const eligible=j=>!j.cancelled&&j.current()&&(!j.privateRead||!privateRunning);
      const privateCandidate=visibleTag==='news'?waiting.findIndex(j=>j.privateRead&&eligible(j)):-1;
      let candidate=privateCandidate>=0?privateCandidate:waiting.findIndex(j=>eligible(j)&&!background(j));
      if(candidate<0)candidate=waiting.findIndex(eligible);
      if(candidate<0)return;
      if(candidate>0)waiting.unshift(waiting.splice(candidate,1)[0]);
      const head=waiting[0];
      const headBackground=background(head);
      // Idle warming may use only one physical lease; leave another for the visible screen.
      // A promoted/shared request becomes foreground when its page is visible.
      // Batch riders share their leader's single physical request and lease.
      if(headBackground&&[...running].some(j=>!j.rider&&background(j)))return;
      if(leases()>=Math.min(head.limit,readClock()<throttleUntil?1:Infinity))return;
      const job=waiting.shift();if(job.cancelled||!job.current()){job.cancel(failure('SESSION_CHANGED'));continue}
      if(job.batch){
        // Same endpoint/auth/access only; every rider keeps its own scope check.
        const urls=new Set([job.batch.url]),max=batchMax(config()),riders=[];
        for(let i=0;i<waiting.length;){
          const j=waiting[i];
          if(j.batch?.key===job.batch.key&&!j.cancelled&&j.current()&&(urls.has(j.batch.url)||urls.size<max)){waiting.splice(i,1);urls.add(j.batch.url);j.rider=true;riders.push(j)}else i++;
        }
        start(job);riders.forEach(start);continue;
      }
      start(job);
    }
  }
  function leases(){let n=0;for(const j of running)if(!j.rider)n++;return n}
  function start(job){
      running.add(job);job.started=true;job.metric?.dispatch();job.startedAt=readClock();maxQueueWaitMs=Math.max(maxQueueWaitMs,elapsed(job.enqueuedAt));
      // Do not abort a physical request on navigation: Worker lease release may
      // lag a browser abort. Keep its slot until the server response settles.
      Promise.resolve().then(job.run).then(value=>{if(job.current()&&!job.cancelled){job.metric?.finish(value?.ok===true?'response':'http_error');job.resolve(value)}else{job.cancel(failure('SESSION_CHANGED'));job.metric?.finish('cancelled',job.cancelReason)}},error=>{const abandoned=job.cancelled||!job.current()||error?.code==='READ_CANCELLED';job.metric?.finish(abandoned?'cancelled':'transport_error',job.cancelReason??(abandoned?'scope_invalidated':undefined));job.reject(error)})
        .finally(()=>{maxPhysicalReadMs=Math.max(maxPhysicalReadMs,elapsed(job.startedAt));job.detach();running.delete(job);completed++;pump();root.dispatchEvent?.(new Event('myinvest:read-capacity'))});
  }
  function enqueueRead(run,current,signal,limit,sharedTag=null,accountRead=false,waitForCooldown=true,privateRead=false,metric=null,priority=false,batch=null){
    if(waiting.length>=128)return Promise.reject(failure('READ_QUEUE_FULL'));
    return new Promise((resolve,reject)=>{
      const job={run,current,resolve,reject,limit,priority,batch,rider:false,sharedPublic:sharedTag!==null,sharedTag,accountRead,waitForCooldown,privateRead,metric,cancelled:false,started:false,enqueuedAt:readClock(),startedAt:null,detach(){signal?.removeEventListener('abort',onAbort)},cancel(error,reason='scope_invalidated'){if(this.cancelled)return;this.cancelled=true;this.cancelReason=reason;this.metric?.consumeCancel?.();if(!this.started)this.metric?.finish(error.code==='READ_COOLDOWN'?'deferred':'cancelled',reason);cancelled++;this.detach();reject(error)}};
      const onAbort=()=>{job.cancel(abortError(),'consumer_abort');pump()};
      if(signal?.aborted){job.cancel(abortError(),'consumer_abort');return}
      signal?.addEventListener('abort',onAbort,{once:true});
      // KR headline indices (KOSPI/KOSDAQ realtime) are enqueued after an async saved-close
      // decision; let them pass queued, not-yet-started reads instead of trailing every lane.
      if(priority){const position=waiting.findIndex(x=>!x.priority);if(position>=0)waiting.splice(position,0,job);else waiting.push(job)}
      else if(sharedTag===null&&!accountRead){const position=waiting.findIndex(x=>x.sharedPublic||x.accountRead);if(position>=0)waiting.splice(position,0,job);else waiting.push(job)}
      else waiting.push(job);
      // Let reads issued in the same synchronous turn join one batch before a lease starts.
      if(batch){if(!batchPumpQueued){batchPumpQueued=true;Promise.resolve().then(()=>{batchPumpQueued=false;pump()})}}
      else pump();
    });
  }
  // publicFetchBatch v1: requests started in the same microtask turn for one
  // endpoint/session become one physical POST. Each caller still receives a
  // Response shaped exactly like a single publicFetch, so cooldown, salvage,
  // de-duplication and late-response scope checks run per item unchanged.
  const batchQueues=new Map();let batches=0,batchedItems=0,batchPumpQueued=false;
  function batchMax(c){return c?.publicBatch===true&&Number.isInteger(c.publicBatchMax)?Math.max(1,Math.min(12,c.publicBatchMax)):1}
  function batchFetch(key,endpoint,headers,url,c){
    return new Promise((resolve,reject)=>{
      let group=batchQueues.get(key);
      if(!group){group={endpoint,headers:{...headers},c,callers:[],flushed:false};batchQueues.set(key,group);Promise.resolve().then(()=>flushBatch(key,group))}
      group.callers.push({url,resolve,reject});
      if(new Set(group.callers.map(x=>x.url)).size>=batchMax(c))flushBatch(key,group);
    });
  }
  function jsonResponse(status,body,extra){
    return new root.Response(typeof body==='string'?body:JSON.stringify(body),{status,headers:{'Content-Type':'application/json',...extra}});
  }
  function itemResponse(item){
    if(item?.ok===true&&typeof item.text==='string')
      return jsonResponse(200,{success:true,text:item.text,...(['gas','direct'].includes(item.source)?{source:item.source}:{}),...(Number.isFinite(item.receivedAt)?{receivedAt:item.receivedAt}:{}),...(item.stale===true?{stale:true}:{})});
    const code=typeof item?.code==='string'&&/^[A-Z][A-Z0-9_]{2,63}$/.test(item.code)?item.code:'RELAY_PUBLIC_FAILED';
    const upstream=code==='RELAY_PUBLIC_FAILED'&&Number.isInteger(item?.upstreamHttp)&&item.upstreamHttp>=100&&item.upstreamHttp<=599?{upstreamHttp:item.upstreamHttp}:{};
    return jsonResponse(code==='AUTH_REQUIRED'?401:code==='RELAY_PUBLIC_URL_DENIED'?403:502,{success:false,code,layer:'relay',...upstream});
  }
  function flushBatch(key,group){
    if(batchQueues.get(key)===group)batchQueues.delete(key);
    if(group.flushed)return;group.flushed=true;
    const urls=[...new Set(group.callers.map(x=>x.url))];
    const controller=typeof root.AbortController==='function'?new root.AbortController():null;
    const timer=controller&&root.setTimeout?root.setTimeout(()=>controller.abort(),35000):null;
    const single=urls.length===1;
    const body=single?{action:'publicFetch',url:urls[0]}:{action:'publicFetchBatch',urls};
    if(!single){batches++;batchedItems+=urls.length}
    root.fetch(group.endpoint,{method:'POST',headers:group.headers,body:JSON.stringify(body),credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'strict-origin-when-cross-origin',signal:controller?.signal}).then(async response=>{
      if(single){for(const x of group.callers)x.resolve(response.clone());return}
      const text=await response.text();
      let data=null;try{data=JSON.parse(text)}catch{}
      const valid=response.status===200&&data?.success===true&&Array.isArray(data.items)&&data.items.length===urls.length&&data.items.every((x,i)=>x&&x.url===urls[i]);
      if(!valid){
        // Batch-level outcome (auth, quota, busy, malformed) reaches every caller as-is.
        const hint=response.headers?.get?.('Retry-After');
        for(const x of group.callers)x.resolve(response.status===200?jsonResponse(502,{success:false,code:'RELAY_RESPONSE_INVALID',layer:'relay'}):jsonResponse(response.status,text,hint!=null?{'Retry-After':hint}:{}));
        return;
      }
      for(const x of group.callers)x.resolve(itemResponse(data.items[urls.indexOf(x.url)]));
    }).catch(error=>{for(const x of group.callers)x.reject(error)}).finally(()=>{if(timer!==null)root.clearTimeout(timer)});
  }
  function readState(){
    const queue=waiting.filter(j=>!j.cancelled);
    // In-flight requests continue occupying a physical relay slot after route cancellation.
    const active=[...running];
    return {generation:epoch,active:running.size,leases:leases(),batchRiders:active.filter(j=>j.rider).length,batches,batchedItems,queued:queue.length,completed,cancelled,
      limit:config().persistentRelay===true&&readClock()>=throttleUntil?2:1,
      backpressureMs:Math.max(0,Math.ceil(Math.max(pauseUntil,throttleUntil)-readClock())),
      pausedMs:Math.max(0,Math.ceil(pauseUntil-readClock())),
      sharedQueued:queue.filter(j=>j.sharedPublic).length,
      sharedActive:active.filter(j=>j.sharedPublic).length,sharedPromotions,sharedJoins,
      oldestQueuedMs:queue.length?Math.max(...queue.map(j=>elapsed(j.enqueuedAt))):0,
      oldestActiveMs:active.length?Math.max(...active.map(j=>elapsed(j.startedAt))):0,
      maxQueueWaitMs,maxPhysicalReadMs,busyRetries,busyRecovered,busyGaveUp,directActive:directBusy(),directQueued:directWaiting.length,directQueuedTotal,salvageStores,salvageReuses,salvageHeld:salvaged.size};
  }
  const accountSession=c=>c?.devSession===true&&c?.persistentRelay===true&&c?.accountReads===true&&typeof LS==='function'&&LS('invest_is_admin')==='true'&&LS('invest_password_change')!==true;
  const PRIVATE_ENDPOINT='https://myinvest-v2-private-original-preview.kocoro97.workers.dev/api';
  const investmentAction=action=>action==='strategyPerformanceV1'||action==='personalCoachV1';
  const investmentPrimary='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api';
  function investmentReadAllowed(c){
    return c.mode==='relay'&&c.devSession===true&&c.persistentRelay===true&&c.endpoint===investmentPrimary&&root.MYINVEST_PERSISTENT_RELAY?.profile==='isolated'&&root.MYINVEST_PERSISTENT_RELAY?.endpoint===investmentPrimary&&c.investmentReads===true&&/^[a-f0-9]{32}$/.test(c.investmentReadRevision||'')&&c.connectionPending!==true&&accountSession(c);
  }
  const savedEndpoint=investmentPrimary+'/market-saved-v1';
  const savedDatasets=new Set(['indices','fxFutures','quotes','sectors','news','newsLinks','candidates','strategies']);
  function savedReadAllowed(c){
    const pin=root.MYINVEST_MARKET_SAVED_CONFIG,relay=root.MYINVEST_PERSISTENT_RELAY;
    return c.mode==='relay'&&c.devSession===true&&c.persistentRelay===true&&c.endpoint===investmentPrimary&&
      relay?.profile==='isolated'&&relay.endpoint===investmentPrimary&&pin?.enabled===true&&pin.endpoint===savedEndpoint&&
      c.connectionPending!==true&&root.DevelopmentSession?.getStatus()?.state==='VERIFIED';
  }
  function savedPayloadOK(data){
    if(root.MYINVEST_MARKET_SAVED_CONFIG?.profile==='krx-saved-index-only'&&
       (data.dataset!=='indices'||data.market!=='KR'))return false;
    const periodic=['candidates','strategies'].includes(data.dataset);
    return Object.keys(data).sort().join(',')===(periodic?'action,dataset,market,period,token':'action,dataset,market,token')&&
      savedDatasets.has(data.dataset)&&['KR','US'].includes(data.market)&&(!periodic||[1,5,20,60].includes(data.period))&&
      typeof data.token==='string'&&/^[a-fA-F0-9]{64}$/.test(data.token)&&typeof LS==='function'&&data.token===LS('invest_session_token');
  }
  function requestEndpoint(c,data,options){
    if(data.action==='marketSavedV1')return savedEndpoint;
    if(investmentAction(data.action)){
      if(!investmentReadAllowed(c))throw failure('INVESTMENT_READ_UNAVAILABLE');
      return investmentPrimary+'/investment-read-v1';
    }
    const probe=options.privateBriefingProbe===true;
    const privateRead=data.action==='privateMorningBriefing';
    const ownerAuth=c.privateBriefings===true&&['login','logout'].includes(data.action);
    if(!probe&&!privateRead&&!ownerAuth)return c.endpoint;
    const pinned=root.MYINVEST_PRIVATE_BRIEFING_RELAY;
    if(c.devSession!==true||c.persistentRelay!==true||c.endpoint!=='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api'||pinned?.profile!=='isolated-private-original'||pinned.endpoint!==PRIVATE_ENDPOINT)throw failure('RELAY_CONFIG_INVALID');
    if(probe&&(data.action!=='appVersion'||Object.keys(data).length!==1)||!probe&&c.privateBriefings!==true)throw failure('PRIVATE_BRIEFING_UNAVAILABLE');
    return PRIVATE_ENDPOINT;
  }
  // ---- 중계 혼잡(503 RELAY_BUSY) 다시 보내기 --------------------------------
  // 문지기(4자리)가 자리를 주지 않고 돌려보낸 요청은 실행되지 않았으므로 저장도 겹치지 않는다.
  // 결과를 모르는 저장(RELAY_WRITE_OUTCOME_UNKNOWN)·연결 끊김·시간 초과·429·502는 절대 다시 보내지 않는다.
  // 로그인류, 자체 재시도나 다른 조회처가 있는 조회, 배경 조회는 뺀다.
  const BUSY_RETRIES=2;
  const busyExcluded=new Set(['login','logout','register','changePassword','sessionInfo','appVersion','publicFetch','publicFetchBatch','nhQuotes','nhExternalQuotes','krxSavedClose','marketSavedV1','privateMorningBriefing','strategyPerformanceV1','personalCoachV1','aiMarketBrief','publicSnapshot']);
  let busyRetries=0,busyRecovered=0,busyGaveUp=0,directQueuedTotal=0;
  // 화면 안내용 신호. 작업 이름·계좌·주소는 넣지 않는다.
  function announceBusy(phase,attempt){root.dispatchEvent?.(Object.assign(new Event('myinvest:relay-busy'),{phase,attempt}));}
  async function relayBusy(response){
    if(response?.status!==503||typeof response.clone!=='function')return false;
    try{const body=await response.clone().json();return body?.code==='RELAY_BUSY'&&(body.layer==null||body.layer==='relay')}catch{return false}
  }
  function pause(ms,signal){
    return new Promise((resolve,reject)=>{
      let timer=null;const stop=()=>{root.clearTimeout?.(timer);signal?.removeEventListener('abort',stop);reject(abortError())};
      if(signal?.aborted){reject(abortError());return}
      signal?.addEventListener('abort',stop,{once:true});
      timer=root.setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve()},ms);
    });
  }
  function post(payload,options){
    options=options||{};
    const c=config(),action=payload?.action;
    if(c.mode!=='relay'||c.persistentRelay!==true||busyExcluded.has(action)||options.waitForCooldown===false||options.privateBriefingProbe===true||typeof root.setTimeout!=='function')return postOnce(payload,options);
    const token=payload?.token,endpoint=c.endpoint,access=c.devAccessCode,queued=reads.has(action),at=epoch,account=accountEpoch,route=root.location?.hash;
    // 같은 연결·같은 로그인일 때만 이어서 보낸다. 줄 서는 조회는 화면을 떠났으면 그만둔다(저장은 떠나도 끝까지).
    const same=()=>c===root.MYINVEST_TRANSPORT_CONFIG&&c.mode==='relay'&&c.endpoint===endpoint&&c.devAccessCode===access&&!options.signal?.aborted&&
      (token==null||token===(typeof LS==='function'?LS('invest_session_token'):null))&&(!queued||(options.sessionAccountRead===true?account===accountEpoch:at===epoch&&route===root.location?.hash));
    const first=postOnce(payload,{...options,busyRetryLeft:BUSY_RETRIES});
    return (async()=>{
      let response=await first;
      for(let attempt=1;attempt<=BUSY_RETRIES&&await relayBusy(response);attempt++){
        if(!same())return response;
        busyRetries++;announceBusy('retry',attempt);
        // 줄 서는 조회는 다시 줄을 서면 대기 시각(pauseUntil)까지 저절로 기다린다. 바로 보내는 요청은 여기서 기다린다.
        if(!queued){try{await pause(busyDelay(response)+Math.floor(Math.random()*1000)*attempt,options.signal)}catch(error){announceBusy('end',attempt);throw error}}
        if(!same()){announceBusy('end',attempt);return response}
        try{response=await postOnce(payload,{...options,busyRetryLeft:BUSY_RETRIES-attempt})}catch(error){announceBusy('end',attempt);throw error}
        if(!await relayBusy(response)){busyRecovered++;announceBusy('recovered',attempt);return response}
        if(attempt===BUSY_RETRIES){busyGaveUp++;announceBusy('failed',attempt)}
      }
      return response;
    })();
  }
  // Retry-After(초)만 믿는다. 없거나 이상하면 5초, 최대 15초.
  function busyDelay(response){const hint=response.headers?.get?.('Retry-After')?.trim()??'';return /^\d{1,3}$/.test(hint)?Math.max(1000,Math.min(15000,Number(hint)*1000)):5000}
  // ---- 줄 서지 않는 조회의 동시 제한 ----------------------------------------
  // 대기열(2자리) 밖에서 바로 나가던 조회가 한꺼번에 몰리면 문지기 4자리를 넘는다. 바로 나가는 요청이 2개 진행 중이면
  // 아래 조회만 차례를 기다린다. 저장·로그인·AI 생성은 기다리지 않고, 진행 수에만 들어간다.
  const DIRECT_LIMIT=2,DIRECT_HOLD_MS=35000;
  const laneReads=new Set(['userLayoutRead','userLayoutState','assetDailyRead','cashLedgerAll','cashLedgerRead','cashLedgerState','importPatternsRead','nhStockDaily','nhUsDaily','nhUsQuotes','nhStockQuotes','nhTradeExecutions','tossTradeExecutions','krxPeriodTop','krxDayTop','krxIntradayTop','krxBackfillStatus','krxEtfTop','krxLeaderChange','sectorPreviewRead','usTop','moveReasons','publicSnapshot','protectedHoldings','getPendingUsers','resourceMonitorV1','externalDriveImages']);
  const directRunning=new Set(),directWaiting=[];let directTimer=null;
  // 답이 오지 않는 요청 하나가 줄을 계속 막지 않게, 35초가 지난 것은 세지 않는다.
  const directBusy=()=>{let n=0;const at=readClock();for(const x of directRunning)if(at-x.at<DIRECT_HOLD_MS)n++;return n};
  function runDirect(fn){
    const slot={at:readClock()};directRunning.add(slot);
    const done=()=>{directRunning.delete(slot);pumpDirect()};
    let work;try{work=fn()}catch(error){done();throw error}
    work.then(done,done);return work;
  }
  function pumpDirect(){
    while(directWaiting.length&&directBusy()<DIRECT_LIMIT)directWaiting.shift().go();
    if(directTimer!==null){root.clearTimeout?.(directTimer);directTimer=null}
    if(directWaiting.length&&root.setTimeout){
      const oldest=Math.min(...[...directRunning].map(x=>x.at+DIRECT_HOLD_MS).filter(x=>x>readClock()));
      if(Number.isFinite(oldest))directTimer=root.setTimeout(()=>{directTimer=null;pumpDirect()},Math.max(1,Math.ceil(oldest-readClock())));
    }
  }
  function sendDirect(fn,lane,signal,valid){
    if(!lane||!directWaiting.length&&directBusy()<DIRECT_LIMIT)return runDirect(fn);
    directQueuedTotal++;
    return new Promise((resolve,reject)=>{
      const entry={go(){signal?.removeEventListener('abort',stop);if(!valid()){reject(failure('SESSION_CHANGED'));return}try{runDirect(fn).then(resolve,reject)}catch(error){reject(error)}}};
      const stop=()=>{const i=directWaiting.indexOf(entry);if(i>=0)directWaiting.splice(i,1);reject(abortError());pumpDirect()};
      if(signal?.aborted){reject(abortError());return}
      signal?.addEventListener('abort',stop,{once:true});directWaiting.push(entry);pumpDirect();
    });
  }
  function postOnce(payload,options){
    const c=config();options=options||{};
    // A login submitted before the private reader probe settles would skip the
    // owner/inspector binding server and leave private originals FORBIDDEN all session.
    if(payload?.action==='login'&&options.privateProbeSettled!==true&&typeof c?.privateProbePending?.then==='function'){
      const pending=c.privateProbePending;
      return Promise.race([pending.catch(()=>{}),...(typeof root.setTimeout==='function'?[new Promise(resolve=>root.setTimeout(resolve,15000))]:[])]).then(()=>postOnce(payload,{...options,privateProbeSettled:true}));
    }
    if(options.sessionAccountRead===true&&!(c.mode==='relay'&&payload.action==='nhAccounts'&&accountSession(c)&&typeof payload.token==='string'&&payload.token===LS('invest_session_token')))throw failure('AUTH_REQUIRED');
    if((payload?.action==='privateMorningBriefing'||options.privateBriefingProbe===true)&&(c.mode!=='relay'||options.privateBriefingProbe===true&&payload.token!=null))throw failure('RELAY_CONFIG_INVALID');
    if(investmentAction(payload?.action)&&(!investmentReadAllowed(c)||Object.keys(payload).sort().join(',')!=='action,token'||typeof payload.token!=='string'||payload.token!==LS('invest_session_token')))throw failure('INVESTMENT_READ_UNAVAILABLE');
    const savedRead=payload?.action==='marketSavedV1';
    if(savedRead&&(!savedReadAllowed(c)||!savedPayloadOK(payload)))throw failure('SAVED_READ_UNAVAILABLE');
    if(c.mode==='direct')return root.fetch(MYP(),{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(payload),signal:options.signal});
    const data={...payload},headers={'Content-Type':'application/json'};
    if(!savedRead&&c.devAccessCode!=null){
      if(!/^[A-Za-z0-9_-]{16,128}$/.test(c.devAccessCode))throw failure('DEV_ACCESS_REQUIRED');
      headers['X-MyInvest-Dev-Key']=c.devAccessCode;
    }
    if(c.devSession===true){
      const loc=root.location;
      const routeOK=!loc?.hash||root.AppRouter?.validHash(loc.hash)===true;
      if(!loc||loc.origin!=='https://kocoro97-corab.github.io'||!['/dashboard-v2-dev/','/dashboard-v2-dev/index.html'].includes(loc.pathname)||loc.search||!routeOK)throw failure('RELAY_CONFIG_INVALID');
      if(!savedRead)headers['X-MyInvest-Dev-Client']='dashboard-v2-dev';
    }
    // This existing gateway accepts the session only in its strict JSON shape.
    if(!savedRead&&data.token!=null){
      if(typeof data.token!=='string'||!/^[a-fA-F0-9]{64}$/.test(data.token))throw failure('AUTH_REQUIRED');
      headers.Authorization='Bearer '+data.token;delete data.token;
    }
    const queued=reads.has(data.action),primaryEndpoint=c.endpoint,endpoint=requestEndpoint(c,data,options),generation=epoch,sharedGeneration=sharedEpoch,token=payload.token,route=root.location?.hash,access=c.devAccessCode,scopeAt=scopeEpoch;
    const sharedPublic=queued&&data.action==='publicFetch'&&options.sharedPublic===true&&c.devSession===true&&c.publicMarket===true&&['sectors','news',marketTag,dailyTag].includes(options.sharedTag)&& (options.sharedTag!==dailyTag||typeof options[dailyConsumerKey]==='function')&&(options.sharedTag!==marketTag||typeof options[marketConsumerKey]==='function')&&isSharedPublicUrl(data.url,options.sharedTag)&&!options.signal;
    const sharedSaved=options[sharedSavedKey]===true&&c.publicMarket===true&&(savedRead&&data.dataset==='indices'&&data.market==='KR'||data.action==='krxSavedClose');
    if(options.sharedPublic===true&&!sharedPublic||options[sharedSavedKey]===true&&!sharedSaved)throw failure('RELAY_CONFIG_INVALID');
    const batch=queued&&data.action==='publicFetch'&&batchMax(c)>1&&c.mode==='relay'&&c.persistentRelay===true&&c.devSession===true&&endpoint===c.endpoint&&
      typeof root.Response==='function'&&typeof data.url==='string'&&typeof headers.Authorization==='string'&&Object.keys(data).sort().join(',')==='action,url'?
      // 중계는 허용하지 않는 주소가 하나라도 있으면 묶음 전체를 거절한다. 새 주소(네이버 미국 종목)는 따로 묶어,
      // 중계가 이전 버전이거나 되돌려져도 다른 시세까지 거절되지 않게 한다.
      {key:endpoint+'\n'+headers.Authorization+'\n'+(headers['X-MyInvest-Dev-Key']||'')+(String(data.url).startsWith('https://api.stock.naver.com/')?'\nus-spare':''),url:data.url}:null;
    const accountRead=options.sessionAccountRead===true,accountGeneration=accountEpoch,investmentRevision=c.investmentReadRevision;
    const current=()=>(options.sharedTag!==marketTag||marketPage()!==null&&root.document?.hidden!==true)&&(options.sharedTag!==dailyTag||dailyVisible())&&(accountRead?accountGeneration===accountEpoch&&accountSession(c):sharedPublic||sharedSaved?sharedGeneration===sharedEpoch:generation===epoch&&route===root.location?.hash)&&c===root.MYINVEST_TRANSPORT_CONFIG&&c.endpoint===primaryEndpoint&&c.mode==='relay'&&c.devAccessCode===access&&(!investmentAction(data.action)||investmentReadAllowed(c)&&c.investmentReadRevision===investmentRevision)&&(!savedRead||savedReadAllowed(c))&&(!sharedSaved||root.document?.hidden!==true)&&!options.signal?.aborted&&(token==null||token===(typeof LS==='function'?LS('invest_session_token'):null));
    const diagnosticFamily=({publicFetch:'public',nhQuotes:'nh',krxSavedClose:'krx',privateMorningBriefing:'briefing'})[data.action];
    const observeBriefing=c.devSession===true&&data.action==='privateMorningBriefing'&&typeof token==='string';
    const reportBriefing=input=>{
      if(!observeBriefing||!current())return;
      try{root.DevelopmentDiagnostics?.briefingRead?.({mode:data.mode,...input});}catch{}
    };

    const send=()=>{
      if(options.sharedTag===dailyTag&&(!current()||!options[dailyConsumerKey]?.()))throw abortError();
      if(options.sharedTag===marketTag&&(!current()||!options[marketConsumerKey]?.()))throw abortError();
      let observedHttp=null, readingBody=false, observedBody=null;
      const controller=queued&&typeof root.AbortController==='function'?new root.AbortController():null;
      const timer=controller&&root.setTimeout?root.setTimeout(()=>controller.abort(),35000):null;
      return (batch?batchFetch(batch.key,endpoint,headers,batch.url,c):root.fetch(endpoint,{method:'POST',headers,body:JSON.stringify(data),credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:savedRead?'no-referrer':'strict-origin-when-cross-origin',signal:queued?controller?.signal:options.signal})).then(async response=>{
      observedHttp=response.status;metric?.headers?.(observedHttp);
      if(queued&&typeof response.arrayBuffer==='function'&&typeof response.clone==='function'){
        readingBody=true;const bytes=await response.clone().arrayBuffer();readingBody=false;if(observeBriefing)observedBody=bytes;
      }
      let retryingBusy=false;
      if((queued?[429,503].includes(response.status):c.persistentRelay===true&&response.status===503&&!busyExcluded.has(data.action))&&typeof response.clone==='function'){
        // 바로 보낸 요청이 혼잡을 만나도 줄 서는 조회를 함께 늦춘다(같은 문지기를 쓴다).
        try{const body=await response.clone().json();noteBusyResponse(response,body);retryingBusy=options.busyRetryLeft>0&&response.status===503&&body?.code==='RELAY_BUSY'}catch{}
      }
      if(queued&&!current()){
        // Route departure only: keep a successful public body for a returning consumer.
        if(data.action==='publicFetch'&&response.ok&&typeof response.clone==='function'&&scopeAt===scopeEpoch)try{
          const body=await response.clone().json();
          if(body?.success===true&&body.stale!==true&&typeof body.text==='string')storeSalvage(data.url,body.text,response.status,c,token,scopeAt);
        }catch{}
        throw failure('SESSION_CHANGED');
      }
      if(observeBriefing&&current())try{
        const media=response.headers?.get?.('content-type')?.split(';')[0].trim().toLowerCase();
        if(media&&media!=='application/json')reportBriefing({http:observedHttp,response:'NON_JSON'});
        else if(media==='application/json'&&observedBody&&observedBody.byteLength<=2097152&&typeof root.TextDecoder==='function'){
          let evidence;try{evidence=JSON.parse(new root.TextDecoder('utf-8',{fatal:true}).decode(observedBody));}catch{}
          if(!evidence||Array.isArray(evidence)||typeof evidence.success!=='boolean')reportBriefing({http:observedHttp,response:'UNOBSERVED'});
          else reportBriefing({http:observedHttp,response:'JSON',success:evidence.success,code:evidence.code,layer:evidence.layer,
            archiveStage:evidence.archiveDiagnostic?.stage,archiveHttp:evidence.archiveDiagnostic?.http});
        }else reportBriefing({http:observedHttp,response:'UNOBSERVED'});
      }catch{}

      // 곧 다시 보낼 혼잡 응답은 실패로 적지 않는다(마지막 결과만 적는다).
      if(retryingBusy)return response;
      if(root.ReadStatus&&['nhAccounts','nhQuotes','nhExternalQuotes','externalHoldings','externalHistory','externalAccounts'].includes(data.action))root.ReadStatus.observeResponse(response,data.action,()=>!queued||current());
      if(c.persistentRelay===true&&['saveExternalHoldings','restoreExternalHoldings','saveExternalAccounts'].includes(data.action)){let result;try{result=await response.clone().json()}catch{throw failure('RELAY_WRITE_OUTCOME_UNKNOWN')}if(!result||typeof result.success!=='boolean')throw failure('RELAY_WRITE_OUTCOME_UNKNOWN')}
      return response;
    }).catch(error=>{
      // Observe the browser's boundary only; no inference about the upstream.
      if(observedHttp===null||readingBody)reportBriefing({http:observedHttp,transport:observedHttp===null?
        'NO_EXPOSED_RESPONSE':'BODY_INTERRUPTED'});

      if(c.devSession===true&&queued&&diagnosticFamily&&current()&&
         (observedHttp===null||readingBody)&&!['SESSION_CHANGED','READ_CANCELLED'].includes(error?.code)){
        try{root.DevelopmentDiagnostics?.note?.({source:'transport',layer:'browser',
          code:error?.name==='AbortError'?'READ_TIMEOUT':'FRONTEND_NETWORK',http:observedHttp,
          context:diagnosticFamily+(observedHttp===null?'/relay-no-response':'/relay-body-interrupted')});}catch{}
      }
      if(root.ReadStatus&&(!queued||current())&&payload.token===(typeof LS==='function'?LS('invest_session_token'):null)&&['nhAccounts','nhQuotes','nhExternalQuotes','externalHoldings','externalHistory','externalAccounts'].includes(data.action))root.ReadStatus.note(error,{scope:data.action==='nhQuotes'?'public':'account',key:'account:'+data.action});
      if(['register','changePassword','approveUser','saveExternalHoldings','restoreExternalHoldings','saveExternalAccounts'].includes(data.action))throw failure('RELAY_WRITE_OUTCOME_UNKNOWN');
      throw error;
    })
      .finally(()=>{if(timer!==null)root.clearTimeout(timer)});
    };
    const metricRoute=!route||route==='#/home'?'home':route==='#/market'?'market':null;
    const metricKind=data.action==='publicFetch'?'public_read':data.action==='nhQuotes'?'nh_quote':data.action==='krxSavedClose'?'krx_saved_close':null;
    const metric=c.devSession===true&&queued&&metricRoute&&metricKind&&(!sharedPublic||options.sharedTag===marketTag)&&!accountRead
      ?root.MYInvestWebPerformance?.marketRead?.(metricRoute,metricKind,options.savedSampleId,futureMeta(data)):null;
    return queued?enqueueRead(send,current,options.signal,c.persistentRelay===true?2:1,sharedSaved?savedTag:sharedPublic?options.sharedTag:null,accountRead,investmentAction(data.action)?false:['publicFetch','privateMorningBriefing','krxSavedClose','marketSavedV1'].includes(data.action)?options.waitForCooldown!==false:true,data.action==='privateMorningBriefing',metric,data.action==='publicFetch'&&headlineIndexUrls.has(data.url),batch):
      c.persistentRelay===true?sendDirect(send,laneReads.has(data.action),options.signal,()=>c===root.MYINVEST_TRANSPORT_CONFIG&&c.endpoint===primaryEndpoint&&(token==null||token===(typeof LS==='function'?LS('invest_session_token'):null))):send();
  }

  // Reuse a physical read only for compatible Home/Market subscribers.
  // Public KR snapshots and exact official dates have separate keys.
  function savedIndicesRead(payload,options){return sharedSavedRead(payload,options,false)}
  function krxCloseRead(payload,options){return sharedSavedRead(payload,options,true)}
  function sharedSavedRead(payload,{signal,savedSampleId}={},official){
    const c=config(),route=(root.location?.hash||'#/home').replace(/^#\//,'').split('/')[0];
    const compatible=()=>official?c.devSession===true&&c.persistentRelay===true&&c.mode==='relay'&&c.endpoint===investmentPrimary&&
       root.DevelopmentSession?.getStatus()?.state==='VERIFIED':savedReadAllowed(c);
    const exact=official?payload?.action==='krxSavedClose'&&Object.keys(payload).sort().join(',')==='action,indexIds,token,tradingDay'&&
      typeof payload.tradingDay==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(payload.tradingDay)&&Array.isArray(payload.indexIds)&&
      payload.indexIds.length===2&&payload.indexIds[0]==='^KS11'&&payload.indexIds[1]==='^KQ11'&&typeof payload.token==='string'&&/^[a-fA-F0-9]{64}$/.test(payload.token)&&payload.token===LS('invest_session_token'):
      savedPayloadOK(payload)&&payload.action==='marketSavedV1'&&payload.dataset==='indices'&&payload.market==='KR';
    if(!compatible()||!exact||c.publicMarket!==true||!['home','market'].includes(route)||root.document?.hidden===true)throw failure('SAVED_READ_UNAVAILABLE');
    if(signal?.aborted)return Promise.reject(abortError());
    const token=payload.token,t=sharedEpoch,appRoute=root.location?.hash;
    const scope=()=>t===sharedEpoch&&c===root.MYINVEST_TRANSPORT_CONFIG&&compatible()&&root.document?.hidden!==true&&token===LS('invest_session_token');
    const key=official?'close:'+payload.tradingDay:'indices';
    if(official&&[...pendingSaved.keys()].some(k=>k.startsWith('close:')&&k!==key))
     return post(payload,{signal,waitForCooldown:false,savedSampleId});
    let entry=pendingSaved.get(key);
    if(!entry?.current()||entry.token!==token||entry.config!==c){
      const controller=new root.AbortController();
      const timer=root.setTimeout(()=>controller.abort(),official?25000:10000);
      const stop=event=>{if(event.type==='pagehide'||!scope())controller.abort();};
      const cleanup=()=>{
        root.clearTimeout(timer);
        root.document?.removeEventListener?.('visibilitychange',stop);
        root.removeEventListener?.('pagehide',stop);
        root.removeEventListener?.('myinvest:development-session',stop);
        if(pendingSaved.get(key)===entry)pendingSaved.delete(key);
      };
      root.document?.addEventListener?.('visibilitychange',stop);
      root.addEventListener?.('pagehide',stop);
      root.addEventListener?.('myinvest:development-session',stop);
      entry={token,config:c,current:()=>scope()&&!controller.signal.aborted,promise:null};
      try{entry.promise=post(payload,{signal:controller.signal,waitForCooldown:false,[sharedSavedKey]:true,savedSampleId}).finally(cleanup);}
      catch(error){cleanup();throw error;}
      pendingSaved.set(key,entry);
    }else sharedJoins++;
    return new Promise((resolve,reject)=>{
      const abort=()=>{signal?.removeEventListener('abort',abort);reject(abortError());};
      signal?.addEventListener('abort',abort,{once:true});
      entry.promise.then(value=>{
        signal?.removeEventListener('abort',abort);
        if(signal?.aborted||!scope()||appRoute!==root.location?.hash){reject(abortError());return;}
        try{resolve(value.clone());}catch(error){reject(error);}
      },error=>{signal?.removeEventListener('abort',abort);reject(error);});
    });
  }
  async function publicRead(url,options){
    options=options||{};
    {const rest=isRelay()?marketRest():null;if(rest?.waiting(rest.url.market(url)))await rest.ready;}
    const started=config(),access=started.devAccessCode,mode=started.mode,token=typeof LS==='function'?LS('invest_session_token'):null,endpoint=started.endpoint,generation=epoch,sharedGeneration=sharedEpoch,route=root.location?.hash;
    const marketShared=options.sharedPublic===true&&options.sharedTag===marketTag&&mode==='relay'&&started.persistentRelay===true&&
      started.devSession===true&&started.publicMarket===true&&!!marketPage()&&root.document?.hidden!==true&&
      isSharedPublicUrl(url,marketTag)&&/^[a-fA-F0-9]{64}$/.test(token||'');
    const dailyShared=options.sharedPublic!==true&&managesDailyPublicRead(url,started,token);
    const consumerShared=marketShared||dailyShared, tag=dailyShared?dailyTag:options.sharedTag;
    const shared=consumerShared||options.sharedPublic===true&&started.devSession===true&&started.publicMarket===true&&!options.signal&&['sectors','news'].includes(options.sharedTag)&&isSharedPublicUrl(url,options.sharedTag)&&typeof token==='string';
    if(options.sharedPublic===true&&started.devSession===true&&started.publicMarket===true&&!shared)throw failure('RELAY_CONFIG_INVALID');
    let invalidated=false;
    const current=()=>!invalidated&&(!marketShared||marketPage()!==null&&root.document?.hidden!==true)&&(!dailyShared||dailyVisible())&&(shared?sharedGeneration===sharedEpoch:generation===epoch&&route===root.location?.hash)&&
      (mode!=='relay'||started===root.MYINVEST_TRANSPORT_CONFIG)&&mode===config().mode&&access===config().devAccessCode&&endpoint===config().endpoint&&(consumerShared||!options.signal?.aborted)&&token===(typeof LS==='function'?LS('invest_session_token'):null);
    const waitForCooldown=options.waitForCooldown!==false;
    if(options.signal?.aborted)throw abortError();
    // 쉬는 날의 마감 자료는 바뀌지 않으므로 '다시 조회'여도 묻지 않는다.
    if(mode==='relay'&&token){const closed=takeRest(url);if(closed)return closed;}
    if(mode==='relay'&&options.dailyForce!==true&&options.force!==true){const reused=takeSalvage(url,started,token)||takeSeed(url,token);if(reused)return reused;}
    if(mode==='relay'&&!waitForCooldown&&readClock()<pauseUntil){
      const error=cooldownError();
      if(started.devSession===true&&current()){
        root.ReadStatus?.note?.(error,{key:url,scope:'public'});
        root.MYInvestWebPerformance?.marketRead?.(marketPage(),'public_read',undefined,futureMeta({action:'publicFetch',url}))?.finish('deferred');
      }
      throw error;
    }
    const key=consumerShared?tag+':'+(dailyShared&&options.dailyForce===true?'refresh:':'')+url:url;
    const consumer=job=>consumerShared?new Promise((resolve,reject)=>{
      const signal=options.signal;
      const interested=()=>!signal?.aborted&&generation===epoch&&route===root.location?.hash;
      job.consumers.add(interested);
      const detach=()=>{signal?.removeEventListener('abort',onAbort);job.consumers.delete(interested);};
      const onAbort=()=>{detach();reject(abortError());};
      signal?.addEventListener('abort',onAbort,{once:true});
      job.promise.then(value=>{
        detach();
        if(signal?.aborted||!current()||generation!==epoch||route!==root.location?.hash)reject(abortError());
        else resolve(value);
      },error=>{detach();reject(error);});
    }):job.promise;
    const prior=publicPending.get(key);if(prior&&prior.current()&&(consumerShared||prior.signal===options.signal)&&prior.waitForCooldown===waitForCooldown&&prior.shared===shared&&prior.tag===tag){if(shared)sharedJoins++;return consumer(prior);}
    const consumers=new Set();
    let attempts=0;
    const perform=async()=>{
      if(consumerShared&&attempts++>0&&![...consumers].some(check=>check()))throw abortError();
      if(!isRelay()){const r=await root.fetch(MYP()+(MYP().includes('?')?'&':'?')+'url='+encodeURIComponent(url),options);if(!r.ok){const e=failure('GAS_HTTP');e.http=r.status;throw e}const text=await r.text();return {ok:true,status:r.status,text:async()=>text}}
      const response=await post({action:'publicFetch',url,token},
        shared?{sharedPublic:true,sharedTag:tag,waitForCooldown,...(consumerShared?{[dailyShared?dailyConsumerKey:marketConsumerKey]:()=>[...consumers].some(check=>check())}:{})}:options.sharedPublic===true?{signal:options.signal,waitForCooldown}:options);let data;try{data=await response.json()}catch{const e=failure('RELAY_RESPONSE_INVALID');e.http=response.status;throw e}
      if(!response.ok||!data||data.success!==true||typeof data.text!=='string'){
        const safe=new Set(['AUTH_REQUIRED','RELAY_PUBLIC_URL_DENIED','RELAY_PUBLIC_FAILED','RELAY_RATE_LIMIT','RELAY_BUSY','RELAY_UPSTREAM_NETWORK','RELAY_REDIRECT_DENIED','RELAY_GAS_ACCESS_REQUIRED','RELAY_TARGET_MISMATCH','RELAY_ACCESS_CLOSED','RELAY_RESPONSE_TOO_LARGE']);const e=failure(safe.has(data?.code)?data.code:'RELAY_PUBLIC_FAILED');e.http=response.status;const hint=response.headers?.get?.('Retry-After');if(hint!=null)e.retryAfter=String(hint).slice(0,128);if(['relay','gas','nh'].includes(data?.layer))e.verifiedLayer=data.layer;if(e.code==='RELAY_PUBLIC_FAILED'&&Number.isInteger(data?.upstreamHttp)&&data.upstreamHttp>=100&&data.upstreamHttp<=599)e.upstreamHttp=data.upstreamHttp;throw e;
      }
      if(data.stale!==true&&token===(typeof LS==='function'?LS('invest_session_token'):null))marketRest()?.url.put(url,data.text);
      return {ok:true,status:response.status,...(data.stale===true?{stale:true}:{}),text:async()=>data.text};
    };
    // Shared public reads are single-attempt: navigation must not abort the retry
    // timer, and transient relay errors still reach the existing visible diagnostics.
    const promise=shared&&!consumerShared?perform().then(value=>{if(current())root.ReadStatus?.clear?.(url);return value},error=>{
      if(current()&&!['SESSION_CHANGED','READ_CANCELLED'].includes(error?.code))
        root.ReadStatus?.note?.(error,{key:url,scope:'public'});
      throw error;
    }):root.ReadStatus?root.ReadStatus.execute(url,perform,{current,signal:consumerShared?undefined:options.signal}):perform();
    const job={promise:null,current,signal:options.signal,waitForCooldown,shared,tag,consumers,invalidate:consumerShared?()=>{invalidated=true;}:null};
    job.promise=promise.finally(()=>{if(publicPending.get(key)===job)publicPending.delete(key)});
    publicPending.set(key,job);return consumer(job);
  }
  function marketPublicRead(url,options={}){
    const c=config();
    if(!marketUrls.has(url)||c.mode!=='relay'||!c.persistentRelay||!c.devSession||!c.publicMarket||
       !marketPage()||root.document?.hidden===true||typeof LS!=='function'||!/^[a-fA-F0-9]{64}$/.test(LS('invest_session_token')||''))
      return publicRead(url,options);
    return publicRead(url,{...options,sharedPublic:true,sharedTag:marketTag});
  }
  root.DashboardTransport=Object.freeze({post,seedPublic,seedState:()=>({size:seeded.size,hits:seedHits}),publicRead,marketPublicRead,savedIndicesRead,krxCloseRead,isRelay,managesDailyPublicRead:url=>managesDailyPublicRead(url),cancelReads,readState,deferReads,promoteShared});
  if(typeof module==='object'&&module.exports)module.exports=root.DashboardTransport;
})(typeof globalThis!=='undefined'?globalThis:this);
