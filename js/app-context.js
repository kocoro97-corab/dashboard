(function(root){
  'use strict';
  const COMPLETED_JOB_LIMIT=48;
  const retainedKeys=new Set(['protected-holdings','chart','tick-widget','future-inspection:k4']);
  function create(){
    function marketLane(){return {tail:Promise.resolve(),waiters:new Set()}}
    let scope=null,revision=0,lane=marketLane(),portfolioMemo=null;const jobs=new Map(),listeners=new Set();
    function releaseMarketLane(){
      const obsolete=lane;lane=marketLane();
      for(const cancel of obsolete.waiters)cancel();
      obsolete.waiters.clear();
    }
    function queueMarket(current,run){
      const owner=lane;
      const job=new Promise((resolve,reject)=>{
        const cancel=()=>resolve();
        owner.waiters.add(cancel);
        owner.tail.then(()=>owner===lane&&current()?run(()=>owner===lane&&current()):undefined).then(
          value=>{owner.waiters.delete(cancel);resolve(value)},
          error=>{owner.waiters.delete(cancel);reject(error)});
      });
      owner.tail=job.catch(()=>{});
      return job;
    }
    const emit=()=>listeners.forEach(fn=>{try{fn()}catch{}});
    function synchronize(){const next=LS('invest_session_token');if(scope!==next){scope=next;revision++;jobs.clear();portfolioMemo=null;releaseMarketLane()}return scope}
    function pruneJobs(now=Date.now()){
      const eligible=[];
      for(const [key,job] of jobs){
        if(job.busy)continue;
        if(job.completedAt===null||now<job.completedAt||now-job.completedAt>=job.ttl){jobs.delete(key);continue}
        if(!retainedKeys.has(key))eligible.push(key);
      }
      for(let i=0;i<eligible.length-COMPLETED_JOB_LIMIT;i++)jobs.delete(eligible[i]);
    }
    async function once(key,fn,force=false,ttlMs=Infinity){
      const token=synchronize();if(!token)throw Error('AUTH_REQUIRED');
      pruneJobs();const prior=jobs.get(key);
      if(prior&&(prior.busy||!force&&prior.completedAt!==null&&Date.now()-prior.completedAt<ttlMs)){
        if(!prior.busy){jobs.delete(key);jobs.set(key,prior)}
        if(prior.busy&&prior.sharedPublic)root.DashboardTransport?.promoteShared?.(key);
        return prior.promise;
      }
      const epoch=revision,job={busy:true,completedAt:null,ttl:ttlMs,cancelled:false,sharedPublic:['sectors','news'].includes(key)};
      const current=()=>!job.cancelled&&epoch===revision&&token===LS('invest_session_token');
      job.promise=Promise.resolve().then(()=>current()?fn(current):undefined).then(value=>{
        if(job.cancelled||epoch!==revision||token!==LS('invest_session_token'))return;
        if(value?.dataState==='degraded'){
          if(jobs.get(key)===job)jobs.delete(key);
        }else{
          job.completedAt=Date.now();
          // An aggregate result must expire with its oldest input, not from render completion.
          if(value?.dataState==='ready'&&Object.hasOwn(value,'expiresAt')){
            job.ttl=Number.isSafeInteger(value.expiresAt)?Math.min(job.ttl,value.expiresAt-job.completedAt):0;
          }
        }
        return value;
      }).catch(error=>{if(jobs.get(key)===job)jobs.delete(key);throw error})
        .finally(()=>{job.busy=false;if(current()){if(jobs.get(key)===job){jobs.delete(key);jobs.set(key,job)}pruneJobs();emit()}});
      jobs.set(key,job);return job.promise;
    }
    const development=()=>window.MYINVEST_TRANSPORT_CONFIG?.devSession===true;
    const publicConnected=()=>!development()||window.MYINVEST_TRANSPORT_CONFIG.publicMarket===true;
    const accountReads=()=>!development()||window.MYINVEST_TRANSPORT_CONFIG.accountReads===true;
    const canWarmAccount=()=>{const c=root.MYINVEST_TRANSPORT_CONFIG;return !!synchronize()&&c?.devSession===true&&c?.persistentRelay===true&&c?.accountReads===true&&LS('invest_is_admin')==='true'&&LS('invest_password_change')!==true};
    // Cache only the deterministic calculation, not the time-sensitive snapshot.
    // AccountOverview still evaluates every receipt and quote expiry on each read.
    // One session-local entry; callers receive independent copies.
    function analyzePortfolio(input){
      const token=synchronize(),config=root.MYINVEST_TRANSPORT_CONFIG;
      const allowed=!!token&&accountReads()&&LS('invest_password_change')!==true&&
        root.MYINVEST_SESSION_PROVISIONAL!==true&&(typeof root.sessionLeftMs!=='function'||root.sessionLeftMs()>0);
      const analyze=WorkPortfolio.analyze;
      if(!allowed||typeof root.structuredClone!=='function'){portfolioMemo=null;return analyze(input)}
      let key;
      try{key=JSON.stringify(input)}catch{portfolioMemo=null;return analyze(input)}
      if(typeof key!=='string'||key.length>524288){portfolioMemo=null;return analyze(input)}
      const endpoint=config?.endpoint,admin=LS('invest_is_admin');
      if(portfolioMemo?.key===key&&portfolioMemo.config===config&&portfolioMemo.endpoint===endpoint&&
         portfolioMemo.admin===admin&&portfolioMemo.analyze===analyze)return root.structuredClone(portfolioMemo.result);
      portfolioMemo=null;
      const result=analyze(input);
      if(token===LS('invest_session_token')&&result?.status!=='invalid'){
        try{portfolioMemo={key,config,endpoint,admin,analyze,result:root.structuredClone(result)}}catch{}
      }
      return result;
    }
    function snapshot(){
      const token=synchronize();
      return AccountOverview.build({accounts:NH_ACCOUNT_SESSION===token?NH_ACCOUNTS:[],external:EXT_ASSETS,prices:typeof extValuationPrices==='function'?extValuationPrices():EXT_PRICES,catalog:window.ExternalAccountUI?ExternalAccountUI.list():[],
        nhLoaded:!!token&&NH_ACCOUNT_SESSION===token&&NH_ACCOUNT_FETCHED_AT>0,externalLoaded:!!EXT_SAVED_REV,
        nhPartial:document.getElementById('nhAccountStatus')?.textContent.includes('조회 실패')===true,
        nhReceivedAt:NH_ACCOUNT_UPDATED,nhFetchedAt:typeof NH_ACCOUNT_FETCHED_AT==='number'&&NH_ACCOUNT_FETCHED_AT>0?NH_ACCOUNT_FETCHED_AT:null,receivedFresh:typeof extQuoteShown==='function'?(ms,market)=>market==='overseas'&&typeof extQuoteShownOverseas==='function'?extQuoteShownOverseas(ms):extQuoteShown(ms):null,
        externalPartial:document.getElementById('externalStatus')?.textContent.includes('외부계좌 자료 조회 실패')===true,
        externalUpdatedAt:window.ExternalAccountUI?ExternalAccountUI.updatedAt():null,
        draft:JSON.stringify(extRows(EXT_ASSETS.filter(x=>x.source!=='synthetic-test')))!==JSON.stringify(EXT_SAVED_ROWS.filter(x=>x.source!=='synthetic-test')),analyze:analyzePortfolio});
    }
    return {once,emit,snapshot,development,publicConnected,accountReads,authenticated:()=>!!synchronize(),
      settings:()=>({indicators:JSON.parse(JSON.stringify(CFG)),market:sess()}),
      data:Object.freeze({publicRead:(url,options)=>publicConnected()?getTxt(url,options):Promise.resolve(null),accounts:snapshot}),
      error:()=>({status:'error',message:'모듈 처리 실패 · 연결 상태를 확인하세요.'}),
      subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn)},
      cancelPending(options={}){
        if(options.keepSharedPublic!==true)revision++;
        for(const [key,job] of jobs)if(job.busy&&(options.keepSharedPublic!==true||!job.sharedPublic)){job.cancelled=true;jobs.delete(key)}
        releaseMarketLane();
      },
      clear(){scope=null;revision++;jobs.clear();portfolioMemo=null;releaseMarketLane();listeners.clear();if(typeof clearMarketFlow==='function')clearMarketFlow()},
      market(force=false,symbols=[],{homeOnly=false,homeRegion}={}){
        if(!publicConnected())return Promise.resolve({dataState:'degraded'});
        const requested=[...new Set(Array.isArray(symbols)?symbols.filter(x=>typeof x==='string'&&/^[A-Za-z0-9^=.-]{1,32}$/.test(x)).slice(0,24):[])].sort();
        const region=homeOnly&&(homeRegion==='KR'||homeRegion==='US')?homeRegion:null;
        return once((homeOnly?'market-home:'+(region||'default')+':':'market:')+requested.join(','),current=>
          queueMarket(current,isCurrent=>refreshMarket(requested,{homeOnly,homeRegion:region,force,isCurrent})),force,homeOnly?0:60*1000);
      },
      resumeMarket(symbols){
        const token=synchronize();if(!token||!development()||!publicConnected())return Promise.resolve();
        const futureCapability=()=>({publicFutures:root.MYINVEST_TRANSPORT_CONFIG?.persistentRelay===true&&root.MYINVEST_TRANSPORT_CONFIG?.publicFutures===true});
        const received=()=>typeof QT!=='undefined'?QT:null;
        const candidates=root.MYInvestDataFreshnessPolicyV1?.resumeMarketSymbols(symbols,received(),Date.now(),futureCapability())||[];
        if(!candidates.length)return Promise.resolve();
        return once('market-resume:'+candidates.slice().sort().join(','),current=>queueMarket(current,isCurrent=>{
          const pending=root.MYInvestDataFreshnessPolicyV1.resumeMarketSymbols(candidates,received(),Date.now(),futureCapability());
          if(pending.length)return refreshMarket(pending,{resumeOnly:true,isCurrent});
        }),false,1500);
      },
      resumeAccount(){
        const token=synchronize();
        if(!canWarmAccount()||NH_ACCOUNT_SESSION!==token||
           root.MYInvestDataFreshnessPolicyV1?.balanceRefreshDue(NH_ACCOUNT_FETCHED_AT)!==true)return Promise.resolve();
        return once('account-resume',()=>loadNHAccounts({force:false,sessionRead:true}),false,60000);
      },
      chart(force=false){
        if(!publicConnected())return Promise.resolve();
        if(qInterrupted&&QX)return loadQ(qRequested,force);
        return once('chart',()=>{if(force&&QX)return loadQ(qPending?qRequested:qrg,true);if(!QX)return showQ('^KS11','코스피','',1)},force);
      },
      news(force=false){return publicConnected()?once('news',async()=>{const result=await loadNews({detail:true});if(result===false||result?.receivedFeeds===0)throw Error('PUBLIC_NEWS_UNAVAILABLE');return result},force,3*60*1000):Promise.resolve()},
      sectors(force=false,{maxAge,scopeKey}={}){return publicConnected()?once('sectors',async()=>{
        if(await fetchTopThemes({force,maxAge,scopeKey})===false)throw Error('PUBLIC_THEME_UNAVAILABLE');
        return typeof THM_STATUS!=='undefined'?THM_STATUS?.kind:undefined;
      },force||(!!scopeKey&&typeof THM_STATUS!=='undefined'&&THM_STATUS?.kind==='partial'),maxAge??10*60*1000):Promise.resolve()},
      warmAccount(){return canWarmAccount()?loadNHAccounts({force:false,sessionRead:true}):Promise.resolve(false)},
      canWarmAccount,
      accounts(force=false,onNh){
       if(!accountReads())return Promise.resolve();
       const token=synchronize();
       const owner=canWarmAccount();
       if(owner&&!force&&hasRecentNHAccountRead(token))onNh?.();
       return once('accounts',async current=>{
        const reusableExternal=!force&&typeof externalAssetsCurrent==='function'&&externalAssetsCurrent();
        const master=!reusableExternal&&typeof loadExternalMaster==='function'?loadExternalMaster():Promise.resolve();
        if(!development())await once('protected-holdings',()=>loadProtectedHoldings(),force);
        if(!current())return;
        // 업로드 계좌(ISA·연금저축 등) 보유 목록은 NH 일반계좌 조회를 기다리지 않고 함께 읽어 먼저 보여 준다.
        // 현재가 조회만 NH 응답 뒤에 한다(일반계좌 잔고에 실린 현재가를 다시 묻지 않으려고).
        const external=!reusableExternal?master.then(()=>current()?loadExternalAssets({prices:false}):false):null;
        const nh=await loadNHAccounts({force,sessionRead:owner});
        if(!current())return;
        if(nh===true)onNh?.();
        await master;
        if(!current())return;
        if(external){const loaded=await external;if(current()&&loaded===true&&typeof EXT_ASSETS!=='undefined'&&EXT_ASSETS.length)await refreshExternalPrices(true)}
        else if(typeof refreshExternalPricesIfNeeded==='function')await refreshExternalPricesIfNeeded(current);
        if(current()&&owner&&nh!==true)throw Error('NH_ACCOUNT_READ_INCOMPLETE');
      },force,0)},
      state(){pruneJobs();return {authenticated:!!LS('invest_session_token'),publicConnected:publicConnected(),privateReads:accountReads(),running:[...jobs.values()].filter(j=>j.busy).length,retainedJobs:jobs.size,subscribers:listeners.size}}
    };
  }
  root.AppContext=Object.freeze({create});
})(globalThis);
