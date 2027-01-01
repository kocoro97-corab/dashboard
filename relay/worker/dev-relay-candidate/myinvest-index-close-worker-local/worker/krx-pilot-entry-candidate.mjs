// Two verified KRX closes only. Existing relay fetch and named exports stay intact.
import active,{RelayGate as ActiveGate} from '../../active-worker-1fd5de3a.mjs';
export * from '../../active-worker-1fd5de3a.mjs';
import {composeKrxCloseRelay} from './krx-close-relay-entry.mjs';
import {createKrxPilotHost} from './krx-pilot-host.mjs';
import {createIntradayCollector,intradaySlot,probeNaver} from './krx-intraday-collect.mjs';
import {createKrxStockHistory} from './krx-stock-history.mjs';
import {createKrxStockDailyRead,krxLatestCandidate} from './krx-stock-daily-read.mjs';
import {createAlerts} from './krx-alerts.mjs';
import {createKrxEtfDaily} from './krx-etf-daily.mjs';
import {createPublicSnap} from './public-snap.mjs';
import {runStockNews} from './my-stock-news.mjs';
import {createReview} from './review-notes.mjs';
import {createUsTop} from './us-top.mjs';
import {runUsDaily,usDailyOp} from './us-daily.mjs';
import {krxRightsRenewedUntil} from '../krx-publication-policy.mjs';
import {krxSchedule2027} from '../krx-schedule-2027.mjs';

// 이용기간을 갱신했으면(krxRightsRenewedUntil) 설정에 적힌 2026년 12월 기한과 일정을 새 기한과 2027년 일정으로 바꿔 쓴다(배포 때 설정 값은 고치지 않아도 됨). 값이 비어 있으면 그대로 둔다.
export function renewInputs(input,until=krxRightsRenewedUntil) {
 if (!input || !Number.isSafeInteger(until) || !(until>input.rights.validUntil)) return input;
 return {...input,rights:{...input.rights,validUntil:until},calendar:{schedule:krxSchedule2027(),requiredFrom:input.calendar?.requiredFrom}};
}
// 저장된 종가를 읽는 권한 표의 기한도 새 기한으로 맞춘다. 이미 맞으면 쓰지 않는다.
export async function renewStoredRights(db,until=krxRightsRenewedUntil) {
 if (!Number.isSafeInteger(until) || typeof db?.prepare!=='function') return 'none';
 try {
  await db.prepare("UPDATE ic5_rights SET valid_until=?1 WHERE epoch=1 AND valid_until<?1 AND json_extract(scope,'$[6]')='krx-approval-20261202'").bind(until).run();
  return 'ok';
 } catch { return 'failed'; }
}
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
  const input=renewInputs(readDeploymentInputs(env));
  return input ? createKrxPilotHost(input) : null;
 },
});

// 같은 */5 예약 실행에 덧붙이는 종목 저장 작업(지수 종가 수집과 서로 기다리지 않음).
// 장중(평일 09:00~15:35 KST): 주도주 후보 5분 흐름 기록. 그 밖: 과거 일봉 하루치 채우기(하루 쓰기 한도 안에서).
// 아직 안 나온 날(빈 응답·공개 전)은 2시간마다만 다시 묻고, 그 사이에는 더 앞 날을 채운다(주말·휴일 멈춤 방지).
const PENDING_MS=2*3600000;
const OK_STATUS=new Set(['ok','backfill','etf-backfill','complete']);
export async function runStockStore(event,env,opts={}){
 // 실행 기록과 채우기가 같은 인스턴스를 써서 표 준비(스키마 확인)를 한 번만 한다.
 const history=typeof env?.MARKET_D1?.prepare==='function'?createKrxStockHistory({db:env.MARKET_D1,now:opts.now}):null;
 const res=await stockStoreOnce(event,env,{...opts,history});
 if(history&&res?.status!=='held'&&!intradaySlot(event.scheduledTime))try{const r=await reviewFor(env,{now:opts.now,fetchImpl:opts.fetchImpl}).offMarket(event.scheduledTime);if(r)res.review=r}catch{res.review='failed'}
 // 진단 화면용 실행 기록: 실패해도 수집 결과에는 영향 없음.
 if(res?.status!=='held'&&history)try{
  const v=JSON.stringify({status:String(res.status),day:res.day||null,etf:res.etf||null,alerts:res.alerts||null,...(res.review?{review:res.review}:{}),...(res.http!=null?{http:res.http}:{}),...(opts.after?{object:opts.after}:{}),...(res.stat?{stat:res.stat}:{})});
  await history.runSet('store',v,event.scheduledTime,OK_STATUS.has(res.status));
 }catch{}
 return res;
}
// 휴장으로 확정된 날(빈 응답이 다음 영업일 10시 뒤)은 미룰 필요가 없다.
async function confirmedHoliday(db,day){try{return !!await db.prepare("SELECT 1 AS ok FROM krx_stock_daily_v1 WHERE day=? AND venue='NONE'").bind(day).first()}catch{return false}}
// 복기(선정 기록·채점). 5분 기록과 가격 알림, 일봉 채우기가 끝난 뒤에만 돌고, 실패해도 그 결과에는 영향이 없다.
export function reviewFor(env,{now=Date.now,fetchImpl=globalThis.fetch,rule}={}){
 return createReview({db:env.MARKET_D1,fetchImpl,now,...(rule?{rule}:{}),usRead:usTopReader(env,{now,fetchImpl})});
}
// 미국 공개 목록 읽기(저장본이 있으면 그것, 지났으면 한 번 받음). 객체가 없으면 null.
function usTopReader(env,{now,fetchImpl}){
 if(typeof env?.GATE?.idFromName!=='function')return null;
 const gate=env.GATE.get(env.GATE.idFromName('isolated-relay-gate-v1'));
 const gateOp=async op=>{const r=await gate.fetch('https://gate/us-top',{method:'POST',body:JSON.stringify(op)});if(!r.ok)throw Error('US_TOP_GATE');return r.json()};
 return ()=>createUsTop({gateOp,fetchImpl,now,deadline:now()+20000}).read();
}
// 지표 다시 계산은 실패해도 예약 실행의 다른 결과에 영향이 없다. 할 일이 없었으면 아무것도 덧붙이지 않는다.
async function statsAgain(history,opt){try{const r=await history.refreshStats(opt);return r.status==='ok'||r.status==='resting'?{stat:r.status}:{}}catch{return {stat:'failed'}}}
async function stockStoreOnce(event,env,{now=Date.now,fetchImpl=globalThis.fetch,history:given=null}={}){
 if(env?.MYINVEST_KRX_DISPLAY_ENABLED!=='true'||event?.cron!=='*/5 * * * *'||!Number.isSafeInteger(event?.scheduledTime)||typeof env.MARKET_D1?.prepare!=='function')return {status:'held'};
 const at=event.scheduledTime;
 const slot=intradaySlot(at);
 if(slot){
  const got=await createIntradayCollector({db:env.MARKET_D1,fetchImpl,now}).collect(at);
  // 수집이 끝난 슬롯에서만 알림을 판단한다(비밀값이 없으면 건너뜀).
  if(got?.status==='ok')try{got.alerts=(await createAlerts({db:env.MARKET_D1,fetchImpl,now}).evaluate(env,slot)).status}catch{got.alerts='failed'}
  if(got?.status==='ok')try{const r=await reviewFor(env,{now,fetchImpl}).inMarket(slot,at);if(r)got.review=r}catch{got.review='failed'}
  // 아침에 새 거래일 일봉은 들어왔는데 지표 계산이 한도에 막혔으면, 한도가 다시 열린 뒤(09:00 KST) 장중에 한 번 더 한다.
  Object.assign(got||{},await statsAgain(given||createKrxStockHistory({db:env.MARKET_D1,now}),{newDayOnly:true}));
  return got;
 }
 if(typeof env.KRX_API_KEY!=='string'||!/^[!-~]{1,256}$/.test(env.KRX_API_KEY))return {status:'held'};
 const latest=krxLatestCandidate(at);
 // ETF 일별(순자산·NAV)은 하루 1행이라 주식 채우기와 따로 한 번에 하루치씩 받는다.
 let etf='held';try{etf=(await createKrxEtfDaily({db:env.MARKET_D1,fetchImpl,now}).backfillOne(env.KRX_API_KEY,latest)).status}catch{etf='failed'}
 // 한 실행에서 큰 응답 둘을 풀지 않는다(무료 CPU 한도 보호): ETF를 받았으면 주식 채우기는 다음 실행으로.
 if(etf==='backfill')return {status:'etf-backfill',etf};
 const history=given||createKrxStockHistory({db:env.MARKET_D1,now});
 const cand=await history.missing(latest,{limit:3});
 if(!cand.length){
  // 다 채웠으면 뒤처진 기간 지표를 전체 일수로 다시 계산한다(실패하면 쉬었다가, refreshStats 참고).
  const stat=await statsAgain(history);
  return {status:'complete',etf,...stat};
 }
 const pend=await history.runGet('pending');
 const list=cand.filter(d=>!(pend?.v===d&&at-pend.at<PENDING_MS));
 if(!list.length)return {status:'waiting',day:cand[0],etf,...await statsAgain(history,{newDayOnly:true})};
 if(!await history.takeBackfill())return {status:'budget',etf};
 const reader=createKrxStockDailyRead({db:env.MARKET_D1,readKey:()=>env.KRX_API_KEY,authorizeSession:async()=>true,fetchImpl,now});
 let day=list[0],got=await reader.loadDay(day);
 if(got.status==='empty'||got.status==='not-published'){
  // 이 날은 2시간 뒤에 다시 묻고(휴장 확정이면 미루지 않음), 이번 실행은 바로 앞 빈 날로 넘어간다.
  if(!await confirmedHoliday(env.MARKET_D1,day))await history.runSet('pending',day,at);
  if(!list[1])return {status:'backfill-'+got.status,day,etf};
  day=list[1];got=await reader.loadDay(day);
  if((got.status==='empty'||got.status==='not-published')&&!await confirmedHoliday(env.MARKET_D1,day))await history.runSet('pending',day,at);
 }
 if(got.status!=='ok')return {status:'backfill-'+got.status,day,etf};
 const r=await history.ingest(day);
 // 기간 지표는 최신일이 들어올 때(ingest 안 recompute) 전체 저장일로 다시 계산되므로, 채우는 중 20일마다 하던 재계산은 뺐다(쓰기 약 8천 행 절약).
 if(r.status==='ok')await history.chargeBackfill(r.count);
 return {...r,status:r.status==='ok'?'backfill':'backfill-'+r.status,day,etf};
}

// 서버 우선 공개 시세: 5분마다 기본 지수·환율·선물 저장본을 갱신한다(외부 조회 최대 18건, 본문은 풀지 않음).
export async function runPublicWarm(event,env,{now=Date.now,fetchImpl=globalThis.fetch}={}){
 if(env?.MYINVEST_KRX_DISPLAY_ENABLED!=='true'||event?.cron!=='*/5 * * * *'||!Number.isSafeInteger(event?.scheduledTime)||typeof env.MARKET_D1?.prepare!=='function')return {status:'held'};
 return createPublicSnap({db:env.MARKET_D1,now}).warm(fetchImpl,event.scheduledTime);
}

// 5분 예약 실행의 본일(지수 종가, 종목 저장, 공개 시세 저장)은 계산이 많아 무료 실행의 처리 시간 기준(10ms)을 넘는다.
// 그래서 처리 시간 기준이 넉넉한(요청당 30초) 별도 이름 객체 안에서 돌리고, 예약 실행은 부르기만 한다.
const CRON_OBJECT='cron-v1',CRON_KEY='cron-v1',CRON_WAIT_MS=270000;
const settled=r=>r.status==='fulfilled'?{ok:true,value:r.value??null}:{ok:false,error:String(r.reason?.message||r.reason).slice(0,200)};
// 장이 쉬는 동안에는 수집이 네이버를 부르지 않아 막혀 있어도 알 수 없다. 객체가 6시간에 한 번 작은 조회로 확인해 실행 기록 'naver'에 남긴다.
const NAVER_KEY='naver-v1',NAVER_GAP=6*3600000;
async function naverCheck(storage,env,at,store){
 try{
  if(['ok','empty','blocked'].includes(store?.value?.status)||at-(await storage.get(NAVER_KEY)||0)<NAVER_GAP)return null;
  await storage.put(NAVER_KEY,at);const r=await probeNaver();
  await createKrxStockHistory({db:env.MARKET_D1}).runSet('naver',JSON.stringify(r),at,r.status==='ok');return r.status;
 }catch{return 'failed'}
}
async function cronWork(event,env){
 const [close,store,warm]=await Promise.allSettled([renewStoredRights(env?.MARKET_D1).then(()=>closeRelay.scheduled(event,env)),runStockStore(event,env),runPublicWarm(event,env)]);
 return {close:settled(close),store:settled(store),warm:settled(warm)};
}
// 객체가 못 맡으면(옛 버전, 객체 없음, 두 번 불러도 연결 실패) 예전처럼 여기서 직접 돌린다.
// 객체가 이미 시작한 실행('dup')과 시간 초과는 다시 돌리지 않는다(알림이 두 번 가지 않게).
async function cronRun(event,env){
 const skipped=why=>({close:{ok:true,value:{status:why}},store:{ok:true,value:{status:why}},warm:{ok:true,value:{status:why}}});
 if(env?.MYINVEST_KRX_DISPLAY_ENABLED==='true'&&event?.cron==='*/5 * * * *'&&Number.isSafeInteger(event?.scheduledTime)&&typeof env.GATE?.idFromName==='function'&&typeof env.MARKET_D1?.prepare==='function'){
  const body=JSON.stringify({cron:event.cron,scheduledTime:event.scheduledTime});
  for(let i=0;i<2;i++)try{
   const r=await env.GATE.get(env.GATE.idFromName(CRON_OBJECT),{locationHint:'apac'}).fetch('https://gate/cron',{method:'POST',body,signal:AbortSignal.timeout(CRON_WAIT_MS)});
   const v=r.ok?await r.json():null;if(v?.kind!==CRON_OBJECT)break;
   if(v.status==='dup')return skipped('dup');
   // 객체가 있는 곳에서만 네이버가 막혔을 수 있다. 막혔으면 기록도 알림도 아직 없으므로(둘 다 시세를 받은 뒤에만 한다) 종목 저장만 여기서 한 번 더 한다.
   if(v.store?.value?.status==='blocked'){const [again]=await Promise.allSettled([runStockStore(event,env,{after:'blocked'})]);return {...v,store:settled(again),object:'blocked'}}
   return v;
  }catch(e){if(e?.name==='TimeoutError')return skipped('timeout')}
 }
 return cronWork(event,env);
}
export class RelayGate extends ActiveGate{
 constructor(state,env){super(state,env);this.jobStorage=state.storage;this.jobEnv=env}
 async fetch(request){
  const u=new URL(request.url);if(u.origin!=='https://gate'||u.pathname!=='/cron'&&u.pathname!=='/us-daily')return super.fetch(request);
  let input;try{input=await request.json()}catch{return new Response(null,{status:400})}
  if(u.pathname==='/us-daily'){
   if(input?.op!=='run')return new Response(null,{status:400});
   return Response.json(await usDailyOp({storage:this.jobStorage,env:this.jobEnv,usTop:usTopReader(this.jobEnv,{now:Date.now,fetchImpl:globalThis.fetch})??(async()=>null)}));
  }
  const at=input?.scheduledTime;if(input?.cron!=='*/5 * * * *'||!Number.isSafeInteger(at))return new Response(null,{status:400});
  // 같은 시각은 한 번만: 일을 시작하기 전에 적는다.
  if(!(at>(await this.jobStorage.get(CRON_KEY)||0)))return Response.json({kind:CRON_OBJECT,status:'dup'});
  await this.jobStorage.put(CRON_KEY,at);
  const done=await cronWork({cron:input.cron,scheduledTime:at},this.jobEnv),naver=await naverCheck(this.jobStorage,this.jobEnv,at,done.store);
  return Response.json({kind:CRON_OBJECT,...done,...(naver?{naver}:{})});
 }
}

export default Object.freeze(Object.create(Object.getPrototypeOf(closeRelay),{
 ...Object.getOwnPropertyDescriptors(closeRelay),
 scheduled:{enumerable:true,value:async(event,env)=>{
  const [main,news,us]=await Promise.allSettled([cronRun(event,env),runStockNews(event,env),runUsDaily(event,env)]);
  const none={ok:false,error:null},{close=none,store=none,warm=none,object=null,naver=null}=main.status==='fulfilled'?main.value:{};
  // Workers Logs(무료, 켜져 있을 때만 저장)에 실행당 한 줄: 상태 이름만, 값·비밀값 없음.
  try{console.log(JSON.stringify({kind:'scheduled',close:close.ok?close.value?.status??null:'failed',store:store.ok?store.value?.status??null:'failed',day:store.value?.day??null,etf:store.value?.etf??null,warm:warm.ok?warm.value?.status??null:'failed',news:news.status==='fulfilled'?[news.value?.status,news.value?.disc,news.value?.alert,news.value?.news].filter(Boolean).join('/')||null:'failed',us:us.status==='fulfilled'?[us.value?.status,us.value?.saved].filter(x=>x!=null).join('/')||null:'failed',error:store.ok?null:store.error,...(object?{object}:{}),...(naver?{naver}:{})}))}catch{}
  return {...(close.ok&&close.value&&typeof close.value==='object'?close.value:{status:'failed'}),stockStore:store.ok?store.value?.status:'failed',publicWarm:warm.ok?warm.value?.status:'failed',stockNews:news.status==='fulfilled'?news.value?.status:'failed',usDaily:us.status==='fulfilled'?us.value?.status:'failed'};
 }},
}));
