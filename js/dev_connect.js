/* Temporary tunnel or pinned persistent isolated relay. No credential in URL/public config. */
(function(){
  'use strict';
  const KEY='myinvest_v2_dev:connection';
  // Only local messages/codes are displayed. Never echo an upstream message,
  // HTML body, exception, entered code, or URL from a failed request.
  const errors=Object.freeze({
    RELAY_ACCESS_CLOSED:'로그인 서버가 중지되어 있습니다. 관리자에게 연결 상태를 확인하세요.',
    RELAY_RATE_LIMIT:'요청 제한입니다. 잠시 뒤 다시 확인하세요.',
    RELAY_BUSY:'로그인 서버가 처리 중입니다. 잠시 뒤 다시 확인하세요.',
    RELAY_HTTPS_REQUIRED:'HTTPS 서버 연결을 확인하세요.',
    DEV_ACCESS_REQUIRED:'개발 접속코드가 일치하지 않습니다.',
    DEV_PAGE_REQUIRED:'브라우저에서 개발 페이지 출처를 확인할 수 없습니다.',
    DEV_ACCESS_CLOSED:'개발 중계의 사용 시간이 종료되었습니다.',
    DEV_RATE_LIMIT:'요청 제한입니다. 1분 뒤 다시 확인하세요.',
    DEV_LOGIN_RATE_LIMIT:'로그인 요청 제한입니다. 1분 뒤 다시 확인하세요.',
    DEV_BUSY:'개발 중계가 처리 중입니다. 잠시 뒤 확인하세요.',
    DEV_HTTPS_REQUIRED:'HTTPS 중계 경로를 확인하세요.',
    RELAY_ORIGIN_DENIED:'허용된 개발 페이지에서 접속하세요.',
    RELAY_TARGET_MISMATCH:'격리 GAS 식별 확인에 실패했습니다.',
    RELAY_CONFIG_INVALID:'개발 중계 주소 설정을 확인하세요.',
    RELAY_UPSTREAM_NETWORK:'중계에서 GAS에 연결하지 못했습니다.',
    DEV_REJECTED:'개발 중계가 연결을 거부했습니다.',
    DEV_NETWORK:'브라우저에서 중계 응답을 읽지 못했습니다. 중계 실행 상태와 브라우저 통신을 확인하세요.',
    DEV_RESPONSE_NOT_JSON:'중계가 JSON 응답을 반환하지 않았습니다.',
    DEV_RESPONSE_INVALID:'중계 응답 형식을 확인할 수 없습니다.',
    DEV_METADATA_MISMATCH:'승인된 격리 테스트 환경을 확인할 수 없습니다.',
    DEV_STORAGE:'브라우저의 탭 저장소를 사용할 수 없습니다.',
    DEV_UI_ERROR:'개발 연결 화면 처리에 실패했습니다.'
  });
  const known=code=>typeof code==='string'&&Object.prototype.hasOwnProperty.call(errors,code);
  const privateProbeCodes=new Set(['AUTH_REQUIRED','PRIVATE_BRIEFING_FORBIDDEN','DEV_PAGE_REQUIRED','RELAY_ORIGIN_DENIED',
    'RELAY_PREFLIGHT_DENIED','RELAY_PATH_DENIED','RELAY_SCOPE_BLOCKED','RELAY_CONFIG_INVALID','RELAY_BAD_REQUEST',
    'PRIVATE_BRIEFING_UNAVAILABLE','RELAY_TARGET_MISMATCH','RELAY_UPSTREAM_NETWORK','RELAY_UPSTREAM_TIMEOUT','RELAY_BAD_RESPONSE','RELAY_RATE_LIMIT','RELAY_BUSY']);
  let privateProbe=Object.freeze({stage:'APP_VERSION',outcome:'NOT_RUN',http:null,code:null});
  function notePrivateProbe(outcome,http=null,code=null){
    privateProbe=Object.freeze({stage:'APP_VERSION',outcome,http:Number.isInteger(http)&&http>=100&&http<=599?http:null,
      code:privateProbeCodes.has(code)?code:null});
  }
  function reject(code){throw Object.assign(new Error(),{devCode:code})}
  function valid(value){
    if(fixed)return fixedValid&&value===persistent.endpoint;
    try{const u=new URL(value);return u.protocol==='https:'&&/^[a-z0-9-]+\.trycloudflare\.com$/.test(u.hostname)&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==='/api'}catch(e){return false}
  }
  const persistent=window.MYINVEST_PERSISTENT_RELAY;
  const fixed=!!persistent;
  const fixedValid=fixed&&persistent.profile==='isolated'&&/^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.[a-z0-9][a-z0-9-]{0,62}\.workers\.dev\/api$/.test(persistent.endpoint);
  let saved;try{saved=JSON.parse(sessionStorage.getItem(KEY)||'null')}catch(e){}
  if(fixed&&(saved?.kind!=='persistent'||saved?.endpoint!==persistent.endpoint)){for(let i=sessionStorage.length-1;i>=0;i--){const key=sessionStorage.key(i);if(key?.startsWith('myinvest_v2_dev:'))sessionStorage.removeItem(key)}}
  const config={mode:'relay',endpoint:fixedValid?persistent.endpoint:'',devSession:true,persistentRelay:fixed};
  let privateProbeRun=0;
  if(!fixed&&saved&&valid(saved.endpoint)&&/^[A-Za-z0-9_-]{16,128}$/.test(saved.code))Object.assign(config,{endpoint:saved.endpoint,devAccessCode:saved.code});
  config.connectionPending=!!(config.endpoint||fixed);
  Object.defineProperty(config,'privateBriefingProbeEvidence',{get:()=>privateProbe});
  window.MYINVEST_TRANSPORT_CONFIG=config;
  const panel=document.createElement('div');panel.id='devConnect';
  panel.style.cssText='position:fixed;inset:0;z-index:20000;background:#0f172a;color:#eee;display:grid;place-items:center;padding:16px';
  panel.innerHTML='<form style="width:100%;max-width:430px"><h2>V2 개발용 연결</h2><p>공개 시장 자료 연결 및 V2 화면 점검입니다. NH 계좌조회와 저장은 차단됩니다.</p><label>개발 중계 HTTPS 주소<input id="devEndpoint" type="url" required autocomplete="off" autocapitalize="none" spellcheck="false" style="display:block;width:100%"></label><label>별도 개발 접속코드<input id="devCode" type="password" required autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" style="display:block;width:100%"></label><button id="devConnectSubmit" type="submit">연결 확인</button><p id="devConnectStatus" role="status"></p></form>';
  if(fixed)panel.innerHTML='<div style="max-width:430px"><h2>서비스 연결 확인</h2><p>로그인 서버를 확인하고 있습니다.</p><button id="devConnectSubmit" type="button" hidden>다시 연결</button><p id="devConnectStatus" role="status"></p></div>';
  document.body.appendChild(panel);
  const status=panel.querySelector('#devConnectStatus');
  async function connect(event){
    if(event)event.preventDefault();
    const endpoint=fixed?persistent.endpoint:panel.querySelector('#devEndpoint').value.trim(),code=fixed?null:panel.querySelector('#devCode').value;
    const routeOK=!location.hash||(window.AppRouter&&AppRouter.validHash(location.hash));
    if(location.protocol!=='https:'||location.hostname!=='kocoro97-corab.github.io'||!/^\/dashboard-v2-dev\/(?:index.html)?$/.test(location.pathname)||location.search||!routeOK||!valid(endpoint)||!fixed&&!/^[A-Za-z0-9_-]{16,128}$/.test(code)){
      status.textContent=fixed?'서비스 연결 설정을 확인하세요.':'개발 페이지 주소·HTTPS 중계 주소·접속코드를 확인하세요.';return;
    }
    if(config.endpoint&&endpoint!==config.endpoint){
      // No old session is ever replayed to a newly selected tunnel.
      for(let i=sessionStorage.length-1;i>=0;i--){const k=sessionStorage.key(i);if(k&&k.startsWith('myinvest_v2_dev:'))sessionStorage.removeItem(k)}
    }
    config.endpoint=endpoint;if(!fixed)config.devAccessCode=code;
    config.connectionPending=true;privateProbeRun++;panel.querySelector('button').disabled=true;status.textContent='격리 환경 확인 중…';
    notePrivateProbe('NOT_RUN');
    let stage='network',http=null;
    try{
      // A busy shared gate (503 RELAY_BUSY: leases still held by reads abandoned on reload)
      // clears within seconds. Re-check at most twice after Retry-After (capped at 5s)
      // instead of leaving the connect panel over the screen. Quota (429) is not retried.
      let response;
      for(let attempt=0;;attempt++){
        response=await DashboardTransport.post({action:'appVersion'});
        if(attempt>=2||response.status!==503)break;
        let code=null;try{code=(await response.clone().json())?.code}catch{}
        if(code!=='RELAY_BUSY')break;
        const hint=Number(response.headers?.get?.('Retry-After')),wait=Math.min(Number.isFinite(hint)&&hint>0?hint*1000:2000,5000);
        status.textContent='서버 혼잡 · '+Math.round(wait/1000)+'초 뒤 자동으로 다시 확인합니다…';
        await new Promise(resolve=>setTimeout(resolve,wait));
      }
      if(Number.isInteger(response.status)&&response.status>=100&&response.status<=599)http=response.status;
      stage='response';let data;
      try{data=await response.json()}catch(e){reject('DEV_RESPONSE_NOT_JSON')}
      if(!data||typeof data!=='object'||Array.isArray(data))reject('DEV_RESPONSE_INVALID');
      if(!response.ok||data.success!==true)reject(known(data.code)?data.code:'DEV_REJECTED');
      if(data.freshTestEnvironment!==true||data.testEnvironment!=='nh-staging'||data.gatewayVersion!==2||data.storeEngine!=='account-store-v2')reject('DEV_METADATA_MISMATCH');
      config.sessionPolicyVersion=data.developmentSessionPolicyVersion===1?1:0;
      config.sessionIdleMs=config.sessionPolicyVersion===1&&[300000,3600000].includes(data.sessionIdleMs)?data.sessionIdleMs:null;
      config.publicMarket=data.developmentPublicMarket===true;
      config.publicFutures=config.publicMarket&&data.developmentPublicFutures===true;config.publicIndustries=config.publicMarket&&data.developmentIndustryMarket===true;
      // Batch only when the relay advertises the exact contract version; otherwise single publicFetch.
      config.publicBatch=config.publicMarket&&data.developmentPublicBatchVersion===1&&Number.isInteger(data.developmentPublicBatchMax)&&data.developmentPublicBatchMax>=2;config.publicBatchMax=config.publicBatch?Math.min(12,data.developmentPublicBatchMax):0;
      config.accountReads=data.developmentAccountReads===true;
      config.externalTestStore=config.accountReads&&data.developmentExternalTestStore===true;
      config.externalStore=config.accountReads&&data.developmentExternalStore===true;
      config.googleCalendarReadOnly=fixed&&data.developmentGoogleCalendarReadOnly===true;
      config.userLayout=data.developmentUserLayout===true;
      // No credential is replayed on a fallback route, and primary capabilities stay intact.
      config.privateBriefings=false;config.privateBriefingsV2=false;config.privateBriefingRevision=null;
      // The private reader probe (~3s through GAS) runs beside the public start-up: market
      // screens no longer wait for it. Only the run that started it may publish its result.
      const probeRun=++privateProbeRun;
      const probeDone=(async()=>{
       if(window.MYINVEST_PRIVATE_BRIEFING_RELAY){
        const stale=()=>probeRun!==privateProbeRun||window.MYINVEST_TRANSPORT_CONFIG!==config||config.endpoint!==endpoint;
        // Private originals are shown only after VERIFIED. On a provisional reload the
        // probe would otherwise hold the 4th shared relay lease beside sessionInfo and
        // two public reads, so leftover requests turn the next read into RELAY_BUSY.
        const sessionState=()=>window.DevelopmentSession?.getStatus?.()?.state;
        const waiting=s=>['RESTORING','VERIFYING','RETRYING'].includes(s);
        if(waiting(sessionState()))await new Promise(resolve=>{
          const done=()=>{if(stale()||!waiting(sessionState())){window.removeEventListener('myinvest:development-session',done);resolve()}};
          window.addEventListener('myinvest:development-session',done);
        });
        if(stale())return;
        const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
        let privateHttp=null;
        try{
          const privateResponse=await DashboardTransport.post({action:'appVersion'},{privateBriefingProbe:true,signal:controller.signal});
          privateHttp=privateResponse.status;
          const reader=await privateResponse.json();
          if(stale())return;
          if(!reader||typeof reader!=='object'||Array.isArray(reader)){
            notePrivateProbe('INVALID_ENVELOPE',privateHttp);
          }else if(!privateResponse.ok||reader.success!==true){
            notePrivateProbe('JSON_REJECTED',privateHttp,reader.code);
          }else{
            notePrivateProbe('CAPABILITY_MISMATCH',privateHttp);
          }
          config.privateBriefings=privateResponse.ok&&reader?.success===true&&reader.relayProfile==='persistent'&&
            reader.developmentPrivateBriefings===true&&reader.developmentPrivateBriefingAuthority==='gas-login-owner-v1'&&
            /^[a-f0-9]{32}$/.test(reader.developmentPrivateBriefingRevision||'')&&
            Array.isArray(reader.privateBriefingRelayFeatures)&&reader.privateBriefingRelayFeatures.includes('privateMorningBriefing')&&
            reader.freshTestEnvironment===true&&reader.testEnvironment==='nh-staging'&&reader.gatewayVersion===2&&reader.storeEngine==='account-store-v2'&&
            ['scriptHash','sheetHash','sourceDigest'].every(key=>/^[a-f0-9]{64}$/i.test(data[key]||'')&&reader[key]===data[key]);
          config.privateBriefingsV2=config.privateBriefings&&window.MYINVEST_PRIVATE_BRIEFING_RELAY.multiBriefingPreview===true&&reader.privateBriefingRelayFeatures.includes('privateMorningBriefingV2');
          config.privateBriefingRevision=config.privateBriefings?reader.developmentPrivateBriefingRevision:null;
          if(config.privateBriefings)notePrivateProbe('PASS',privateHttp);
        }catch(error){
          if(stale())return;
          const localConfig=privateHttp===null&&['RELAY_CONFIG_INVALID','PRIVATE_BRIEFING_UNAVAILABLE'].includes(error?.code);
          notePrivateProbe(controller.signal.aborted?'TIMED_OUT':localConfig?'CLIENT_CONFIG_REJECTED':
            privateHttp===403&&error?.name==='SyntaxError'?'HTTP_403_NON_JSON':privateHttp!==null&&error?.name==='SyntaxError'?'NON_JSON':
            privateHttp!==null?'RESPONSE_UNREADABLE':'NO_EXPOSED_RESPONSE',privateHttp,localConfig?error.code:null);
        }finally{clearTimeout(timer)}
       }
       // Mounted News views may have tried before the isolated server was verified.
       if(probeRun===privateProbeRun)window.dispatchEvent(new Event('myinvest-private-briefing-capability'));
      })();
      // Login is routed to the owner/inspector-binding server only when this probe has
      // passed; a login submitted while it runs waits for it (transport caps the wait).
      config.privateProbePending=probeDone;
      probeDone.finally(()=>{if(config.privateProbePending===probeDone)config.privateProbePending=null});
      config.externalAccountCatalogVersion=data.externalAccountCatalogVersion===1?1:0;
      stage='storage';
      sessionStorage.setItem(KEY,JSON.stringify(fixed?{endpoint,kind:'persistent'}:{endpoint,code}));
      stage='render';
      if(!fixed)panel.querySelector('#devCode').value='';panel.remove();
      const banner=document.createElement('div');banner.id='devBanner';banner.setAttribute('role','status');banner.textContent='V2 개발 화면 점검 · 실제 NH 조회 및 저장 차단';
      banner.style.cssText='position:fixed;bottom:0;left:0;right:0;z-index:9999;background:#153047;color:#fff;text-align:center;padding:6px;font-size:12px';document.body.appendChild(banner);
      DevelopmentMarket.enable();
      if(window.DevelopmentAccounts)DevelopmentAccounts.enable();
      if(window.DashboardShell&&DashboardShell.getStatus().page)DashboardShell.refresh(false);
    }catch(e){
      const fallback={network:'DEV_NETWORK',response:'DEV_RESPONSE_INVALID',storage:'DEV_STORAGE',render:'DEV_UI_ERROR'}[stage];
      const reason=known(e&&e.devCode)?e.devCode:known(e&&e.code)?e.code:fallback;
      if(fixed)panel.querySelector('button').hidden=false;
      status.textContent=errors[reason]+' ('+reason+(http?' · HTTP '+http:'')+')';
    }
    finally{config.connectionPending=false;window.dispatchEvent(new Event('myinvest:development-connection-settled'));panel.querySelector('button').disabled=false}
  }
  if(fixed)panel.querySelector('button').addEventListener('click',connect);else{panel.querySelector('form').addEventListener('submit',connect);panel.querySelector('#devEndpoint').value=config.endpoint;panel.querySelector('#devCode').value=config.devAccessCode||'';}
  // Initialize existing local screens only. Auth/transport and the server-side
  // auth-only allowlist remain unchanged; no automatic account/market requests.
  window.addEventListener('DOMContentLoaded',()=>{
    const register=document.getElementById('authToggleTxt');if(register)register.hidden=true;
    window.initDashboard=()=>window.DevelopmentInspection.init();
  },{once:true});
  // Defer until transport.js exists, and preserve session reload in this tab.
  if(config.endpoint||fixed)window.addEventListener('DOMContentLoaded',()=>connect(),{once:true});
})();
