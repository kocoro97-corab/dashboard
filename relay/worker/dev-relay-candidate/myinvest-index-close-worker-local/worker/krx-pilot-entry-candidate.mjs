// Two verified KRX closes only. Existing relay fetch and named exports stay intact.
import active from '../../active-worker-1fd5de3a.mjs';
export * from '../../active-worker-1fd5de3a.mjs';
import {composeKrxCloseRelay} from './krx-close-relay-entry.mjs';
import {createKrxPilotHost} from './krx-pilot-host.mjs';
import {createIntradayCollector,intradaySlot} from './krx-intraday-collect.mjs';
import {createKrxStockHistory} from './krx-stock-history.mjs';
import {createKrxStockDailyRead,krxLatestCandidate} from './krx-stock-daily-read.mjs';
import {createAlerts} from './krx-alerts.mjs';
import {createKrxEtfDaily} from './krx-etf-daily.mjs';
import {createPublicSnap} from './public-snap.mjs';

export function readDeploymentInputs(env) {
 try {
  if (env?.MYINVEST_KRX_PERIODIC_MODE !== 'verified-krx-free-v1' ||
      env.MYINVEST_KRX_ONE_SHOT_JSON != null ||
      typeof env.MYINVEST_KRX_PILOT_POLICY_JSON !== 'string' ||
      env.MYINVEST_KRX_PILOT_POLICY_JSON.length > 12000) return null;
  const p=JSON.parse(env.MYINVEST_KRX_PILOT_POLICY_JSON);
  if (p?.rights?.ref!=='krx-approval-20261202' || p.rights.epoch!==1 ||
      p?.budget?.platform?.mode!=='cloudflare-free-hard-cap') return null;
  return {calendar:p.calendar,rights:p.rights,budget:p.budget};
 } catch { return null; }
}
const closeRelay=composeKrxCloseRelay(active,{
 buildHost:(_,env)=> {
  const input=readDeploymentInputs(env);
  return input ? createKrxPilotHost(input) : null;
 },
});

// 같은 */5 예약 실행에 덧붙이는 종목 저장 작업(지수 종가 수집과 서로 기다리지 않음).
// 장중(평일 09:00~15:35 KST): 주도주 후보 5분 흐름 기록. 그 밖: 과거 일봉 하루치 채우기(하루 10일 한도).
export async function runStockStore(event,env,{now=Date.now,fetchImpl=globalThis.fetch}={}){
 if(env?.MYINVEST_KRX_DISPLAY_ENABLED!=='true'||event?.cron!=='*/5 * * * *'||!Number.isSafeInteger(event?.scheduledTime)||typeof env.MARKET_D1?.prepare!=='function')return {status:'held'};
 const at=event.scheduledTime;
 const slot=intradaySlot(at);
 if(slot){
  const got=await createIntradayCollector({db:env.MARKET_D1,fetchImpl,now}).collect(at);
  // 수집이 끝난 슬롯에서만 알림을 판단한다(비밀값이 없으면 건너뜀).
  if(got?.status==='ok')try{got.alerts=(await createAlerts({db:env.MARKET_D1,fetchImpl,now}).evaluate(env,slot)).status}catch{got.alerts='failed'}
  return got;
 }
 if(typeof env.KRX_API_KEY!=='string'||!/^[!-~]{1,256}$/.test(env.KRX_API_KEY))return {status:'held'};
 // ETF 일별(순자산·NAV)은 하루 1행이라 주식 채우기와 따로 한 번에 하루치씩 받는다.
 let etf='held';try{etf=(await createKrxEtfDaily({db:env.MARKET_D1,fetchImpl,now}).backfillOne(env.KRX_API_KEY,krxLatestCandidate(at))).status}catch{etf='failed'}
 // 한 실행에서 큰 응답 둘을 풀지 않는다(무료 CPU 한도 보호): ETF를 받았으면 주식 채우기는 다음 실행으로.
 if(etf==='backfill')return {status:'etf-backfill'};
 const history=createKrxStockHistory({db:env.MARKET_D1,now});
 const [day]=await history.missing(krxLatestCandidate(at),{limit:1});
 if(!day){
  // 다 채웠으면 기간 지표를 전체 일수로 한 번 다시 계산한다.
  const meta=await history.stat2Meta(),all=(await history.days()).length;
  if(all&&(!meta||meta.days<all))await history.recompute2();
  return {status:'complete',etf};
 }
 if(!await history.takeBackfill())return {status:'budget',etf};
 const got=await createKrxStockDailyRead({db:env.MARKET_D1,readKey:()=>env.KRX_API_KEY,authorizeSession:async()=>true,fetchImpl,now}).loadDay(day);
 if(got.status!=='ok')return {status:'backfill-'+got.status,day};
 const r=await history.ingest(day);
 if(r.status==='ok'){await history.chargeBackfill(r.count);
  // 채우는 중에는 20일 늘 때마다 기간 지표를 다시 계산한다(하루 1~2회, 읽기 한도 보호).
  const n=(await history.days()).length;if(n%20===0)await history.recompute2();}
 return {...r,status:r.status==='ok'?'backfill':'backfill-'+r.status,day};
}

// 서버 우선 공개 시세: 5분마다 기본 지수·환율·선물 저장본을 갱신한다(외부 조회 최대 18건, 본문은 풀지 않음).
export async function runPublicWarm(event,env,{now=Date.now,fetchImpl=globalThis.fetch}={}){
 if(env?.MYINVEST_KRX_DISPLAY_ENABLED!=='true'||event?.cron!=='*/5 * * * *'||!Number.isSafeInteger(event?.scheduledTime)||typeof env.MARKET_D1?.prepare!=='function')return {status:'held'};
 return createPublicSnap({db:env.MARKET_D1,now}).warm(fetchImpl,event.scheduledTime);
}

export default Object.freeze(Object.create(Object.getPrototypeOf(closeRelay),{
 ...Object.getOwnPropertyDescriptors(closeRelay),
 scheduled:{enumerable:true,value:async(event,env,ctx)=>{
  const [close,store,warm]=await Promise.allSettled([closeRelay.scheduled(event,env,ctx),runStockStore(event,env),runPublicWarm(event,env)]);
  return {...(close.status==='fulfilled'&&close.value&&typeof close.value==='object'?close.value:{status:'failed'}),stockStore:store.status==='fulfilled'?store.value?.status:'failed',publicWarm:warm.status==='fulfilled'?warm.value?.status:'failed'};
 }},
}));
