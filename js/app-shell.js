(function(root){
  'use strict';
  const titles={home:'홈',market:'글로벌 시장',leaders:'시장주도 TOP20',sectors:'산업·테마',stocks:'종목 분석',strategy:'투자 전략',performance:'전략 성과',coach:'MY AI 투자코치',news:'뉴스·이벤트',accounts:'내 계좌관리',settings:'설정·진단'};
  const privateReport=page=>page==='performance'||page==='coach';
  const reportStatus=page=>page==='coach'?'투자코치 화면 표시 · 연결 상태는 본문에서 확인하세요.':'전략 성과 화면 표시 · 검증 기록은 페이지에서 확인하세요.';
  if(AppRouter.routes.includes('diagnostics')){titles.settings='설정';titles.diagnostics='검증·진단'}
  let prepared=false,started=false,current=null,revision=0,navMeasure=null,statusVersion=0,manualJob=null;const instances=new Map(),scrolls=new Map();
  const ctx=AppContext.create();let viewport,title,status,nav,router,savedPanel=null;
  let deferredTimer=null,deferredPublic=false,deferredRetryUsed=false;
  function clearDeferredRetry(){if(deferredTimer!==null)root.clearTimeout(deferredTimer);deferredTimer=null;deferredPublic=false;deferredRetryUsed=false}
  function resumeDeferredPublic(){
    if(!deferredPublic||deferredRetryUsed||deferredTimer!==null||!started||!current||document.hidden||!ctx.authenticated()||
       !ctx.publicConnected()||!['home','market','leaders','sectors','stocks','strategy','news'].includes(current.page)||
       typeof sessionLeftMs==='function'&&sessionLeftMs()<=0)return;
    const epoch=revision,token=LS('invest_session_token'),remaining=root.DashboardTransport?.readState?.().pausedMs||0;
    deferredTimer=root.setTimeout(()=>{
      deferredTimer=null;if(epoch!==revision||!started||!ctx.authenticated()||document.hidden)return;
      if(token!==LS('invest_session_token')||!ctx.publicConnected()||typeof sessionLeftMs==='function'&&sessionLeftMs()<=0){clearDeferredRetry();return}
      if((root.DashboardTransport?.readState?.().pausedMs||0)>0){resumeDeferredPublic();return}
      deferredPublic=false;deferredRetryUsed=true;void refreshPage(false);
    },Math.min(2147483647,Math.max(0,remaining)+25));
  }
  const publicReadDeferred=()=>{if(!deferredRetryUsed){deferredPublic=true;resumeDeferredPublic()}};
  // Shared public dataset loaders. Each reuses the existing shared job or cache, so a later
  // menu (or the background queue) reuses the result instead of reading again.
  // Account data is never defined here.
  const hub=root.MYInvestDataHub;
  hub?.define('themes.day',async({signal,count})=>{
    if(signal?.aborted||!ctx.publicConnected())return 'skipped';
    const fresh=typeof THM_STATUS!=='undefined'&&THM_STATUS?.kind==='ready'&&typeof THM!=='undefined'&&THM.length>0&&Date.now()-THM_AT<hub.datasets['themes.day'].ttl;
    if(fresh){count('reused');return true}
    // Today's verified record in the existing IndexedDB day cache is reused by the sectors menu.
    if(ctx.development()){
      const at=Date.now(),session=root.MYInvestDataFreshnessPolicyV1?.observationScope?.('KR',at);
      const stored=session?await root.MYInvestFinalPublicSeriesIdbV1?.readKrDay?.('theme',session)?.catch?.(()=>null):null;
      if(signal?.aborted)return 'skipped';
      if(stored&&root.MYInvestSectorPublicPreviewV1?.krDayFresh?.(stored,session,at)===true){count('reused');return true}
    }
    count('requests');
    const kind=await ctx.sectors(false);
    return kind==='ready'?true:kind==='partial'?'partial':false;
  });
  hub?.define('news.feed',async({signal,count})=>{
    if(signal?.aborted||!ctx.publicConnected())return 'skipped';
    count('requests');const result=await ctx.news(false);return result===undefined||result===false?false:true;
  });
  hub?.define('calendar.near',async({signal,count})=>{
    const events=root.MYInvestEventContext;if(signal?.aborted||!events)return 'skipped';
    count('requests');await events.refreshAll(false);return true;
  });
  // TOP20 KRX 전 종목 목록: 마지막 보기 설정(순위 기준)에 맞는 정렬로 받아 두면 메뉴가 같은 캐시를 바로 쓴다.
  const relayReady=()=>ctx.development()&&started&&ctx.authenticated();
  hub?.define('krx.top',async({signal,count})=>{
    const svc=root.MYInvestKrxStockDailyV1?.shared;if(signal?.aborted||!svc||!relayReady())return 'skipped';
    let metric='turnover';try{metric=JSON.parse(root.localStorage?.getItem('myinvest_leaders_top20_v1')||'{}')?.metric||metric}catch{/* default order */}
    count('requests');const v=await svc.load({top:300,sort:metric==='rate'?'rate':'value'});return v?.ok===true;
  });
  hub?.define('krx.leaders',async({signal,count})=>{
    const svc=root.MYInvestStockStoreV1?.shared;if(signal?.aborted||!svc||!relayReady())return 'skipped';
    count('requests');const v=await svc.leaders();return v?.ok===true;
  });
  hub?.define('trend.market',async({signal,count})=>{
    const api=root.MYInvestMarketTrendV1;if(signal?.aborted||!api||!ctx.publicConnected())return 'skipped';
    const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',hourCycle:'h23'}).format(Date.now()));
    const set=api.SETS[hour>=7&&hour<21?'KR':'US']||[];count('requests');
    const out=[];for(const [id] of set){if(signal?.aborted)return 'skipped';out.push(await api.load(id))}
    return out.some(e=>e?.bars)?true:false;
  });
  hub?.define('flow.kr',async({signal,count})=>{
    // Investor flow is only read while the KR market is open, through the market page's shared state.
    if(signal?.aborted||!ctx.publicConnected()||typeof openKR!=='function'||!openKR()||typeof readMarketFlow!=='function')return 'skipped';
    const state=typeof marketFlowState==='function'?marketFlowState():null;
    if(state?.status==='ready'){count('reused');return true}
    count('requests');await readMarketFlow(url=>getJSON(url),()=>started&&ctx.authenticated());
    return typeof marketFlowState==='function'&&marketFlowState().status==='ready'?true:false;
  });
  const warmDataset=(id,signal)=>hub?hub.need(id,{signal}):Promise.resolve('skipped');
  // Only development builds load the idle policy. Production has no prefetch.
  const idlePrefetch=root.MYInvestIdlePrefetch?.create({
    state:()=>{
      const config=root.MYINVEST_TRANSPORT_CONFIG;
      let visibleMarket;
      try{visibleMarket=instances.get(current?.page)?.getStatus?.()?.market;}catch{/* Optional page status cannot block shell recovery. */}
      const selection=root.InvestWorkflow?.current?.();
      const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',hourCycle:'h23'}).format(Date.now()));
      const preferred=hour>=7&&hour<21?'KR':'US';
      const market=['KR','US'].includes(visibleMarket)?visibleMarket:
        ['stocks','strategy'].includes(current?.page)?selection?.market||preferred:preferred;
      return {page:current?.page,revision,freshness:root.MYInvestDataFreshnessPolicyV1?.observationScope?.(market,Date.now()),scope:LS('invest_session_token'),market,selection,
       accountAllowed:ctx.canWarmAccount?.()===true,enabled:!privateReport(current?.page)&&config?.devSession===true&&config?.persistentRelay===true,
       authenticated:started&&ctx.authenticated(),publicConnected:ctx.publicConnected(),visible:!document.hidden};
    },
    readState:()=>root.DashboardTransport?.readState?.(),
    loadAccount:()=>ctx.warmAccount(),
    load:async(item,signal,onReuse)=>{
      if(item.kind==='benchmark'||item.kind==='market-inputs'){
        // The warm helpers live with the sector menu; development builds fetch that menu's scripts first.
        const assets=root.MYInvestRouteAssetsV1?.pending?.('sectors');
        if(assets&&!await Promise.resolve(assets).catch(()=>false))return false;
        if(signal?.aborted)return;
        return item.kind==='benchmark'?root.MYInvestSectorWarm?.benchmark(ctx,item.market,signal,onReuse):root.MYInvestSectorWarm?.inputs(ctx,item.market,signal,onReuse);
      }
      if(item.kind==='dataset')return warmDataset(item.id,signal);
      const value=await root.InvestWorkflow?.ensure({symbol:item.symbol},false,{signal,background:true,onReuse});
      return value?.symbol===item.symbol&&Array.isArray(value.bars)&&value.bars.length>=21;
    }
  });
  // Development diagnostics export fixed numeric counters only, never the scope.
  root.MYInvestPublicWarmupStats=()=>idlePrefetch?.publicStats?.()??null;
  const releaseCapacity=()=>idlePrefetch?.capacity();
  root.MYInvestForegroundRead=()=>idlePrefetch?.hold()||(()=>{});
  const resumeWarmups=()=>{if(document.hidden)idlePrefetch?.suspend();else{idlePrefetch?.resume();resumeDeferredPublic()}};
  let resumed=null;
  function resumeCurrent(event){
    if(!started||!current||privateReport(current.page)||!ctx.development()||!ctx.authenticated()||document.hidden||
       event.type==='pageshow'&&!event.persisted||(typeof sessionLeftMs==='function'&&sessionLeftMs()<=0))return;
    const instance=instances.get(current.page);
    if(typeof instance?.resume!=='function')return;
    const now=Date.now(),last=resumed;
    if(last?.revision===revision&&(last.busy||now>=last.at&&now-last.at<1000))return;
    const attempt={revision,at:now,busy:true};resumed=attempt;
    root.MYInvestPublicSectorEvidenceV1?.repaint();
    Promise.resolve().then(()=>{
      if(current&&attempt.revision===revision&&ctx.authenticated()&&!document.hidden)return instance.resume(ctx);
    }).catch(()=>{}).finally(()=>{attempt.busy=false});
  }
  const resumeAccountPolling=()=>{if(started&&current?.page==='accounts'&&!document.hidden&&ctx.authenticated()&&(typeof sessionLeftMs!=='function'||sessionLeftMs()>0))root.applyExternalAutoRefresh?.()};
  const updateAccountPolling=()=>{if(document.hidden)root.stopExternalAutoRefresh?.();else resumeAccountPolling()};
  const stopAccountPolling=()=>root.stopExternalAutoRefresh?.();
  function sessionListeners(add){
    const method=add?'addEventListener':'removeEventListener';
    root[method]?.('myinvest:read-capacity',releaseCapacity);
    root[method]?.('myinvest:public-read-deferred',publicReadDeferred);
    document[method]('visibilitychange',resumeWarmups);
    document[method]('visibilitychange',updateAccountPolling);
    document[method]('visibilitychange',resumeCurrent);
    root[method]?.('pagehide',stopAccountPolling);
    root[method]?.('pageshow',resumeAccountPolling);
    root[method]?.('pageshow',resumeCurrent);
    if(!add)resumed=null;
  }
  function prepare(){
    if(prepared)return;prepared=true;
    const app=$('appContainer'),main=app.querySelector('main'),parking=document.createElement('div');parking.id='legacyParking';parking.hidden=true;parking.setAttribute('aria-hidden','true');
    for(const id of ['chartsec','marketSection','tickSection','strategySection','themesSection','nhAccountSection','externalAssetSection','newsSection','workMacroLivePreview']){const el=$(id);if(el)parking.append(el)}
    app.append(parking);main.replaceChildren();nav=document.createElement('nav');nav.className='dashboard-nav';nav.id='dashboardNav';nav.setAttribute('aria-label','주요 메뉴');
    for(const [key,text] of Object.entries(titles)){if(privateReport(key))continue;
      // 개발판: 설정 화면 기능(지수 설정·진단)은 상단 '지수 설정' 버튼과 검증·진단 메뉴에 이미 있어 메뉴에서 뺀다(주소 #/settings는 유지).
      if(key==='settings'&&titles.diagnostics)continue;const a=document.createElement('a');a.href='#/'+key;a.textContent=text;a.dataset.page=key;nav.append(a)}
    const heading=document.createElement('div');heading.className='shell-heading';title=document.createElement('h1');title.id='pageTitle';title.tabIndex=-1;
    const refresh=DashboardPages.button('현재 페이지 갱신',()=>void refreshPage(true));const controls=document.createElement('div');controls.dataset.shellControl='true';const calendar=DashboardPages.button('▦ 일정',()=>{if(current?.page==='news'){root.MYInvestCalendar?.open();return}root.MYInvestCalendarPending=true;router.go('/news');});calendar.title='투자 캘린더 열기';calendar.setAttribute('aria-label','투자 캘린더');heading.append(title);const pick=q=>typeof app.querySelector==='function'?app.querySelector(q):null,headerRefresh=pick('header button[onclick="manualRefresh()"]'),diag=pick('header button[onclick="openDg()"]');if(headerRefresh?.tagName==='BUTTON'&&typeof diag?.before==='function'){headerRefresh.setAttribute('aria-label','현재 페이지 갱신');headerRefresh.title='현재 화면 자료 갱신';calendar.dataset.shellHeader='true';heading.classList.add('shell-heading-hidden');const header=app.querySelector('header'),quick=document.createElement('div');quick.className='shell-quick';quick.append(headerRefresh,calendar);const anchor=header?.querySelector(':scope>.dense-header-tools')||diag.parentElement;if(header&&anchor?.parentElement===header)header.insertBefore(quick,anchor);else diag.before(headerRefresh,calendar)}else{controls.append(calendar,refresh);heading.append(controls)}
    const meta=document.createElement('div');meta.className='shell-meta';status=DashboardPages.node('span','페이지 준비');status.id='pageStatus';status.setAttribute('role','status');meta.append(status);
    viewport=document.createElement('div');viewport.id='pageViewport';viewport.setAttribute('role','region');viewport.setAttribute('aria-labelledby','pageTitle');main.append(nav,heading,meta,viewport);
    if(root.DevelopmentDiagnostics){const layout=document.createElement('style');layout.textContent='#dashboardNav a.has-diagnostic-errors{color:#ffd37a;border-color:#b88935}@media(min-width:320px) and (max-width:600px){#dashboardNav{grid-template-columns:repeat(5,minmax(0,1fr))}#dashboardNav a[data-page=diagnostics]{grid-column:span 2}}';app.append(layout);const update=()=>{const a=nav.querySelector('[data-page=diagnostics]');if(!a)return;const snapshot=root.DevelopmentDiagnostics.snapshot(),n=snapshot.issues.filter(r=>r.active).length+snapshot.checks.filter(r=>r.status==='FAIL').length;a.textContent='검증·진단'+(n?' · '+n:'');a.classList.toggle('has-diagnostic-errors',n>0);a.setAttribute('aria-label','검증·진단 · 확인할 오류 '+n+'건')};root.addEventListener('myinvest:development-diagnostics',update)}
    router=AppRouter.create({location,history,target:window,onChange:change});
    // Original renderers retain their IDs/contracts. Only their page adapter
    // subscribes; no timer or API is created by rendering or switching menus.
    for(const key of ['renderNHAccounts','renderExternalAssets','renderCards','renderThemes']){
      const original=root[key];root[key]=function(...args){const result=original(...args);ctx.emit();return result};
    }
    const originalChart=root.showQ;root.showQ=function(...args){const result=originalChart(...args);if(started&&current?.page!=='stocks')router.go('/stocks');return result};
    const auto=root.applyExternalAutoRefresh;root.applyExternalAutoRefresh=function(){if(current?.page==='accounts')return auto();root.stopExternalAutoRefresh?.()};
    const observer=new MutationObserver(()=>{if(started&&app.style.display!=='block')stop()});observer.observe(app,{attributes:true,attributeFilter:['style']});
  }
  function setStatus(phase,text){
    DashboardPages.setText(status,text);
    DashboardPages.setAttr(status,'data-phase',phase);
    DashboardPages.setAttr(viewport,'aria-busy',String(phase==='loading'));
    status.classList.toggle('shell-error',phase==='error');
  }
  function error(){setStatus('error','이 페이지 처리 실패 · 다른 메뉴는 계속 사용할 수 있습니다.');root.DevelopmentDiagnostics?.pageResult(current?.page,'error')}
  function unmount(name){try{savedPanel?.destroy();savedPanel=null;}catch{}try{instances.get(name)?.unmount()}catch{}}
  let assetsFailed=null;// route whose menu files could not be fetched (getStatus reports error)
  function change(route){
    if(!started||!ctx.authenticated())return;
    clearDeferredRetry();
    idlePrefetch?.cancel();
    if(current){const keepSharedPublic=ctx.development()&&ctx.publicConnected();root.DashboardTransport?.cancelReads?.({keepSharedPublic,destinationPage:route.page,keepAccountRead:ctx.canWarmAccount?.()===true});ctx.cancelPending?.({keepSharedPublic});scrolls.set(current.path,viewport.scrollTop);unmount(current.page)}
    if(navMeasure!==null)root.MYInvestWebPerformance?.finish(navMeasure,'cancelled');
    navMeasure=root.MYInvestWebPerformance?.begin(route.page,'navigation')??null;
    root.MYInvestDataHub?.recordVisit(route.page);
    current=route;manualJob=null;const epoch=++revision,presentation=++statusVersion;title.textContent=titles[route.page];title.focus({preventScroll:true});
    for(const a of nav.querySelectorAll('a')){if(a.dataset.page===route.page)a.setAttribute('aria-current','page');else if(privateReport(route.page)&&a.dataset.page==='strategy')a.setAttribute('aria-current','location');else a.removeAttribute('aria-current')}
    setStatus('loading','페이지 연결 중');root.DevelopmentDiagnostics?.pageResult(route.page,'mounted');
    // Development builds fetch menu-only scripts when the menu first opens (route-assets-v1).
    // Every other build, and every later visit, opens synchronously as before.
    const assets=root.MYInvestRouteAssetsV1?.pending?.(route.page)??null;
    if(assets){
      assetsFailed=null;
      viewport.replaceChildren(DashboardPages.note('이 메뉴 화면을 불러오는 중입니다.'));setStatus('loading','메뉴 화면 파일 받는 중');
      const releaseAssets=idlePrefetch?.hold?.()??(()=>{});
      Promise.resolve(assets).catch(()=>false).then(ok=>{
        if(epoch!==revision||presentation!==statusVersion||current!==route||!started||!ctx.authenticated())return;
        if(ok){open(route,epoch,presentation);return}
        root.MYInvestWebPerformance?.finish(navMeasure,'failed');navMeasure=null;assetsFailed=route;
        const retry=DashboardPages.button('다시 시도',()=>{if(current===route)change(route)});
        const reload=DashboardPages.button('새로고침',()=>root.location.reload());
        const box=document.createElement('div');box.className='hr';box.append(retry,reload);
        viewport.replaceChildren(DashboardPages.note('이 메뉴 화면 파일을 받지 못했습니다. 연결을 확인하거나, 새 게시본이 올라왔다면 새로고침해 주세요. 다른 메뉴는 계속 사용할 수 있습니다.'),box);
        error();
      }).finally(releaseAssets);
      return;
    }
    open(route,epoch,presentation);
  }
  function open(route,epoch,presentation){
    const releaseForeground=idlePrefetch?.hold?.()??(()=>{});
    try{
      if(!instances.has(route.page))instances.set(route.page,DashboardPages.create(route.page));
      const page=instances.get(route.page);page.setRoute?.(route);
      const mountToken=root.MYInvestWebPerformance?.begin(route.page,'mount')??null;
      try{page.mount(viewport,ctx);const host=document.createElement('section');try{if(route.page!=='performance')savedPanel=route.page==='coach'?null:root.MYInvestMarketSavedPanelV1?.mount(host,route.page)||null;if(savedPanel)viewport.prepend(host);}catch{savedPanel?.destroy();savedPanel=null;}root.MYInvestWebPerformance?.finish(mountToken,'ready')}
      catch(e){root.MYInvestWebPerformance?.finish(mountToken,'failed');throw e}
      viewport.scrollTop=scrolls.get(route.path)||0;
      setStatus('loading','화면 구성 완료 · 최신 데이터 조회 중');
      const refreshing=Promise.resolve(page.refresh(ctx));
      if(!privateReport(route.page))idlePrefetch?.armAccount();
      refreshing.then(result=>{
        if(epoch!==revision)return;
        // A newer refresh owns the same route. Its predecessor cannot publish
        // readiness, diagnostics or a new background prefetch cycle.
        if(presentation!==statusVersion){root.MYInvestWebPerformance?.finish(navMeasure,'cancelled');navMeasure=null;return;}
        const degraded=result?.dataState==='degraded';
        const unavailable=privateReport(route.page)&&result?.dataState==='unavailable';
        announce(route.page,!degraded&&!unavailable);
        root.MYInvestWebPerformance?.finish(navMeasure,unavailable?'unavailable':degraded?'partial':'ready');navMeasure=null;
        if(presentation===statusVersion){
          if(unavailable)setStatus('unavailable',reportStatus(route.page));
          else setStatus(degraded?'degraded':'ready',degraded?'화면 표시됨 · 일부 최신 자료 미수신 · 이전 자료는 수신 시각 확인':'연결됨 · 미확인 항목은 페이지에서 확인하세요.');
          if(!degraded&&!unavailable)root.DevelopmentDiagnostics?.pageResult(route.page,'ready');
        }
        if(!degraded&&!privateReport(route.page))idlePrefetch?.schedule(route.page);
        else if(degraded&&['home','market'].includes(route.page))idlePrefetch?.schedule(route.page,{partial:true});
      }).catch(()=>{
        if(epoch!==revision)return;
        root.MYInvestWebPerformance?.finish(navMeasure,presentation===statusVersion?'failed':'cancelled');navMeasure=null;
        if(presentation===statusVersion)error();
      }).finally(releaseForeground);
    }catch{
      root.MYInvestWebPerformance?.finish(navMeasure,'failed');navMeasure=null;
      viewport.replaceChildren(DashboardPages.note('해당 페이지를 열지 못했습니다. 다른 메뉴를 이용할 수 있습니다.'));
      try{error();}finally{releaseForeground();}
    }
  }
  // Live refresh and the '마지막 갱신' badge listen to this. No data in the event.
  function announce(page,ok,failed=false){try{root.dispatchEvent?.(new CustomEvent('myinvest:page-refreshed',{detail:{page,at:Date.now(),ok,failed}}))}catch{}}
  function refreshPage(force=true,{quiet=false}={}){
    if(!started||!current)return Promise.resolve();
    const epoch=revision,name=current.page,page=instances.get(name);
    // The menu's scripts are still arriving (route-assets-v1); the page opens and refreshes itself once they land.
    if(!page)return Promise.resolve();
    if(manualJob?.epoch===epoch&&manualJob.force===force)return manualJob.promise;
    if(force)clearDeferredRetry();
    const job={epoch,force,promise:null},presentation=++statusVersion;
    const ownsStatus=()=>epoch===revision&&presentation===statusVersion;
    const release=root.MYInvestForegroundRead(),measure=root.MYInvestWebPerformance?.begin(name,'refresh');
    manualJob=job;
    if(!quiet)setStatus('loading','현재 페이지 갱신 중');
    job.promise=Promise.resolve().then(()=>{
      if(ownsStatus()){void savedPanel?.refreshIfNeeded();return page.refresh(ctx,force); }
    }).then(result=>{
      const degraded=result?.dataState==='degraded',owns=ownsStatus();
      const unavailable=privateReport(name)&&result?.dataState==='unavailable';
      root.MYInvestWebPerformance?.finish(measure,!owns?'cancelled':unavailable?'unavailable':degraded?'partial':'ready');
      if(!owns)return;
      announce(name,!degraded&&!unavailable);
      if(unavailable)setStatus('unavailable',reportStatus(name));
      else setStatus(degraded?'degraded':'ready',degraded?'화면 표시됨 · 일부 최신 자료 미수신 · 이전 자료는 수신 시각 확인':'갱신 요청 완료 · 각 영역의 수신 상태 확인');
      if(!degraded&&!unavailable)root.DevelopmentDiagnostics?.pageResult(name,'ready');
      // The foreground hold is still active. Reuse the same cycle so a manual
      // refresh or cooldown recovery cannot reset the background retry budget.
      // 장중 자동 갱신(quiet)은 미리 조회를 다시 걸지 않는다(중계 2칸을 화면 전환에 남겨 둠).
      if(!quiet&&!privateReport(name)&&(!degraded||['home','market'].includes(name)))
        idlePrefetch?.schedule(name,{partial:degraded,preserve:true});
    }).catch(()=>{
      const owns=ownsStatus();
      root.MYInvestWebPerformance?.finish(measure,owns?'failed':'cancelled');
      if(owns){announce(name,false,true);error();}
    }).finally(()=>{
      if(manualJob===job)manualJob=null;
      release();
    });
    return job.promise;
  }
  function start(){
    prepare();if(!LS('invest_session_token')||$('appContainer').style.display!=='block')return;
    if(started)return;if(root.DevelopmentDiagnostics){root.DevelopmentDiagnostics.synchronize();$('errBar')?.remove()}started=true;sessionListeners(true);root.MYInvestGoogleCalendarTransport?.initialize();clock();startTimers();manualRefresh=()=>refreshPage(true);router.start();
  }
  function stop(){root.MYInvestPrivateBriefingHost?.clearSessionCache?.();root.MYInvestPrivateOriginalBriefing?.clearSessionCache?.();if(!started)return;clearDeferredRetry();root.MYInvestMarketSavedPanelV1?.clearSessionCache?.();sessionListeners(false);idlePrefetch?.clear();root.MYInvestDataHub?.clear();root.MYInvestSectorWarm?.clear();root.MYInvestWebPerformance?.clear();navMeasure=null;manualJob=null;started=false;revision++;root.DashboardTransport?.cancelReads?.();root.MYInvestCalendar?.close();root.MYInvestIcsCalendar?.clear();root.MYInvestGoogleCalendarSync?.disconnect();root.MYInvestGoogleCalendarAuth?.disconnect();root.MYInvestGoogleCalendarTransport?.clear();root.MYInvestCalendarPending=false;root.InvestWorkflow?.clear();root.ReadStatus?.clear();root.DevelopmentDiagnostics?.clear();router?.stop();unmount(current?.page);try{root.MYInvestCoachSourceV1?.clear?.()}catch{}try{root.MYInvestStrategyPerformanceSourceV1?.clear?.()}catch{}instances.clear();scrolls.clear();current=null;ctx.clear();viewport?.replaceChildren();

    // Detached page views are discarded on logout; original account clear logic
    // remains the authority for holdings, OCR, drafts and server session cleanup.
    for(const id of ['nhAccountSection','externalAssetSection'])if($(id))$(id).hidden=false;
  }
  function connect(name,factory){
    DashboardPages.register(name,factory,{replace:true});const active=current?.page===name,route=current;
    unmount(name);instances.delete(name);
    if(active){current=null;change(route)}
  }
  root.DashboardShell=Object.freeze({start,refresh:(force,options)=>refreshPage(force!==false,options),navigate:path=>router?.go(path),getStatus:()=>({page:current?.page||null,path:current?.path||null,pages:[...[...instances].map(([name,page])=>{try{return {name,...page.getStatus()}}catch{return {name,status:'error'}}}),...(current&&!instances.has(current.page)?[{name:current.page,status:assetsFailed===current?'error':'loading'}]:[])],...ctx.state()}),connect});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',prepare,{once:true});else prepare();
})(window);
