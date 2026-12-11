// KRX equity daily (not index or intraday). Deployment must supply existing
// trusted entitlement, verified calendar, per-call budget and receipt ports.
import {createHash} from 'node:crypto';
import {createSectorMarketMoversHost,krMoversClockFromCompletedCalendar} from './sector-market-movers-host-v1.mjs';
const series=Object.freeze({KOSPI:'stk_bydd_trd',KOSDAQ:'ksq_bydd_trd'});
const venues=Object.keys(series);
const MAX_BODY=2*1024*1024,MAX_ROWS=6000,TOP=20;
const hash=s=>createHash('sha256').update(s).digest('hex');
const validTime=t=>Number.isSafeInteger(t)&&t>0&&t<8640000000000000;
const token=s=>typeof s==='string'&&/^[A-Za-z0-9:_-]{1,96}$/.test(s);
const day=(t)=>new Date(t+9*3600000).toISOString().slice(0,10);
const number=(s,dec=false)=>{
 if(typeof s!=='string'|| !(dec?/^-?\d{1,16}(?:\.\d{1,6})?$/:/^\d{1,16}$/).test(s))return null;
 const n=Number(s);
 return Number.isFinite(n)&&(dec?Math.abs(n)<=Number.MAX_SAFE_INTEGER:Number.isSafeInteger(n))?n:null;
};
async function readBody(response){
 const reader=response.body?.getReader();
 if(!reader)throw Error('KRX_BODY');
 const chunks=[];let size=0;
 try{for(;;){const r=await reader.read();if(r.done)break;
    size+=r.value.byteLength;if(size>MAX_BODY)throw Error('KRX_BODY_CAP');chunks.push(r.value);}
  return {bytes:size,data:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size)))};
 }catch(e){void reader.cancel().catch(()=>{});throw e;}
 finally{reader.releaseLock();}
}
function rowsFor(data,venue,dayNumber,observedAt,resolve){
 const input=data?.OutBlock_1;
 if(!input?.length||!Array.isArray(input)||Object.keys(data).length!==1||input.length>MAX_ROWS)return null;
 const out=[],seen=new Set();
 for(const row of input){
  const symbol=row?.ISU_CD, price=number(row?.TDD_CLSPRC),change=number(row?.FLUC_RT,true),
   volume=number(row?.ACC_TRDVOL),turnover=number(row?.ACC_TRDVAL);
  if(!row||row.BAS_DD!==dayNumber||!/^[0-9][0-9A-Z]{5}$/.test(symbol??'')||
   seen.has(symbol)||price===null||price<=0||change===null||change< -100||volume===null||turnover===null)return null;
  const listing=resolve({market:'KR',venue,symbol});
  if(listing?.verified!==true||listing.type!=='stock'||listing.market!=='KR'||listing.currency!=='KRW'||
     listing.venue!==venue||listing.symbol!==symbol)return null;
  seen.add(symbol);out.push({symbol,venue,currency:'KRW',observedAt,price,change,volume,turnover});
 }
 return out;
}
export function createKrxEquityMoversCloseReader({readKey,loadRights,loadClose,withReservedCall,verifyOfficial,sealFinal,
 resolveInstrument,fetchImpl=globalThis.fetch,now=Date.now,timeoutMs=7500,onEvidence=()=>{}}={}){
 if(![readKey,loadRights,loadClose,withReservedCall,verifyOfficial,sealFinal,resolveInstrument,fetchImpl,now,onEvidence].every(f=>typeof f==='function')||
  !Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>15000)throw TypeError('KRX_EQUITY_PORTS_REQUIRED');
 return async (x,{since=null,full=true,signal}={})=>{
  if(x?.source!=='KRX'||x.market!=='KR'||x.session!=='regular'||x.final!==true||
   !/^\d{4}-\d\d-\d\d$/.test(x.tradingDay??'')||since!==null||full!==true)return null;
  try{
   const at=now(), calendar=loadClose(x.tradingDay,at);
   if(calendar?.verified!==true||calendar.tradingDay!==x.tradingDay||!validTime(calendar.closeAt)||day(calendar.closeAt)!==x.tradingDay||
    !validTime(calendar.dueAt)||calendar.dueAt<calendar.closeAt||at<calendar.dueAt||!validTime(calendar.validUntil)||at>=calendar.validUntil)return null;
   const allowed=(r,v,t)=>!signal?.aborted&&validTime(t)&&t>=at&&t<calendar.validUntil&&r?.provider==='KRX'&&r.venue===v&&
    r.series===series[v]&&r.scope==='KRX_EQUITY_DAILY'&&r.tradingDay===x.tradingDay&&r.read===true&&r.automation===true&&
    r.store===true&&r.display===true&&token(r.ref)&&validTime(r.validUntil)&&t<r.validUntil;
   const rights=await Promise.all(venues.map(venue=>loadRights({venue,series:series[venue],tradingDay:x.tradingDay})));
   if(!rights.every((r,i)=>allowed(r,venues[i],now())))return null;
   const data=[],seen=new Set(),inputByVenue={},requestDay=x.tradingDay.replaceAll('-','');
   let validUntil=calendar.validUntil;
   for(let i=0;i<venues.length;i++){
    const venue=venues[i], ref=rights[i].ref;
    const recheck=async()=>{const current=await loadRights({venue,series:series[venue],tradingDay:x.tradingDay});
     if(!allowed(current,venue,now())||current.ref!==ref)return false;
     validUntil=Math.min(validUntil,current.validUntil);return true;};
    const key=await readKey({venue,series:series[venue],scope:'KRX_EQUITY_DAILY',rightsRef:ref});
    if(typeof key!=='string'||! /^[!-~]{1,256}$/.test(key)||!await recheck())return null;
    let invoked=false;
    const item=await withReservedCall({venue,series:series[venue],tradingDay:x.tradingDay,rightsRef:ref},async()=>{
     if(invoked)return null;invoked=true;
     if(!await recheck())return null;
     const url=new URL('/svc/apis/sto/'+series[venue],'https://data-dbg.krx.co.kr');
     url.searchParams.set('basDd',requestDay);
     const deadline=AbortSignal.timeout(timeoutMs),combined=signal?AbortSignal.any([signal,deadline]):deadline;
     const started=performance.now();
     const response=await fetchImpl(url,{method:'GET',redirect:'manual',cache:'no-store',signal:combined,
      headers:{AUTH_KEY:key,Accept:'application/json'}});
     if(response.status!==200||response.redirected||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??'')){
      if(response.body&&!response.bodyUsed)void response.body.cancel().catch(()=>{});return null;
     }
     return {...await readBody(response),durationMs:Math.round(performance.now()-started)};
    });
    if(!invoked||!item||!await recheck())return null;
    const verified=await verifyOfficial({venue,series:series[venue],tradingDay:x.tradingDay,rightsRef:ref,
     closeAt:calendar.closeAt,raw:item.data,bytes:item.bytes});
    if(verified?.complete!==true||verified?.equitiesOnly!==true||verified?.basis!=='REGULAR_CLOSE'||!validTime(verified.validUntil)||now()>=verified.validUntil)return null;
    validUntil=Math.min(validUntil,verified.validUntil);
    const rows=rowsFor(item.data,venue,requestDay,calendar.closeAt,resolveInstrument);
    const rawRows=Array.isArray(item.data?.OutBlock_1)?item.data.OutBlock_1:null;
    const missing=v=>v==null||v===''||v==='-';
    // Evidence only. Missing/zero fields are not used to infer listing age or a halt.
    if(rawRows&&rawRows.length<=MAX_ROWS){
     const counts={rows:rawRows.length,volumeZero:0,volumeMissing:0,changeMissing:0,closeZeroOrMissing:0};
     for(const r of rawRows){
      counts.volumeZero+=Number(number(r?.ACC_TRDVOL)===0);
      counts.volumeMissing+=Number(missing(r?.ACC_TRDVOL));
      counts.changeMissing+=Number(missing(r?.FLUC_RT));
      counts.closeZeroOrMissing+=Number(missing(r?.TDD_CLSPRC)||number(r?.TDD_CLSPRC)===0);
     }
     try{onEvidence(Object.freeze({venue,series:series[venue],tradingDay:x.tradingDay,bytes:item.bytes,
      durationMs:item.durationMs,validated:!!rows,fields:Object.freeze(counts)}));}catch{}
    }
    if(!rows)return null;
    inputByVenue[venue]=rows.length;
    for(const row of rows){if(seen.has(row.symbol))return null;seen.add(row.symbol);data.push(row);}
   }
   const ordered=(k,include)=>data.filter(include).sort((a,b)=>b[k]-a[k]||(a.symbol<b.symbol?-1:1)).slice(0,TOP);
   const top=[...new Map([...ordered('change',r=>r.change>0),...ordered('turnover',()=>true)].map(r=>[r.symbol,r])).values()]
    .sort((a,b)=>a.symbol<b.symbol?-1:1);
   const coverage={kind:'ranked-prefix',venues,productScope:'krx-equities-ex-etf-etn',inputCount:data.length,inputByVenue};
   const revision=hash(JSON.stringify([x.tradingDay,calendar.closeAt,data.sort((a,b)=>a.symbol<b.symbol?-1:1)]));
   const receivedAt=now();
   if(receivedAt>=validUntil||signal?.aborted)return null;
   const dto={market:'KR',source:'KRX',session:'regular',final:true,tradingDay:x.tradingDay,kind:'replace',revision,observedAt:calendar.closeAt,receivedAt,validUntil,coverage,rows:top};
   const finalReceipt=await sealFinal(dto,{sources:venues.map(v=>series[v]),rightsRefs:rights.map(r=>r.ref)});
   if(!token(finalReceipt)||signal?.aborted||now()>=validUntil)return null;
   const confirmation=await Promise.all(venues.map(venue=>loadRights({venue,series:series[venue],tradingDay:x.tradingDay})));
   if(now()>=validUntil||!confirmation.every((right,i)=>allowed(right,venues[i],now())&&
      right.ref===rights[i].ref&&right.validUntil>=dto.validUntil))return null;
   return {...dto,finalReceipt};
  }catch{return null;}
 };
}

// Authorized private hosts can mount this host on the existing movers port.
// This module does not register a route, schedule a job, or bind credentials.
export function createKrxEquityMoversCloseHost({calendar,readOtherBatch,...ports}={}){
 const clockKR=krMoversClockFromCompletedCalendar(calendar);
 const {loadSchedule,closeDelayMinutes=5}=calendar;
 const clock=(market,at)=>market==='KR'?clockKR(market,at):ports.clock?.(market,at)??null;
 const loadClose=(tradingDay,at)=>{
  const schedule=loadSchedule();
  const current=krMoversClockFromCompletedCalendar({...calendar,loadSchedule:()=>schedule})('KR',at);
  if(current?.latestCompletedDay!==tradingDay)return null;
  const row=schedule?.days?.find(d=>d.day===tradingDay);
  if(row?.status!=='regular'||!Number.isInteger(row.closeMinute))return null;
  const closeAt=Date.parse(tradingDay+'T00:00:00+09:00')+row.closeMinute*60000;
  return {verified:true,tradingDay,closeAt,dueAt:closeAt+closeDelayMinutes*60000,
   validUntil:schedule.validUntil};
 };
 const readKrx=createKrxEquityMoversCloseReader({...ports,loadClose});
 return createSectorMarketMoversHost({...ports,clock,
  readBatch:(x,o)=>x.source==='KRX'?readKrx(x,o):readOtherBatch?.(x,o)});
}
