// Private display adapter over the existing sealed NH daily reader. Not an HTTP
// route, not a collector, and not part of the public quote/reference cache.
const iso=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
const denied=()=>({status:'unavailable'});
export function bindNhPrivateSavedDisplay({existingPilot,authorizeViewer,lastCompletedKrSession,now=Date.now}={}){
 if(typeof existingPilot?.readHistoricalReference!=='function'||![authorizeViewer,lastCompletedKrSession,now].every(f=>typeof f==='function'))throw Error('NH_PRIVATE_DISPLAY_CONFIG');
 return async (viewer,{symbol,market,venue,currency,signal}={})=>{
  if(symbol!=='005930'||market!=='KR'||venue!=='KRX'||currency!=='KRW'||signal?.aborted)return denied();
  try{
   if(await authorizeViewer(viewer)!==true||signal?.aborted)return denied();
   const s=await lastCompletedKrSession({now:now(),signal});
   if(s?.verified!==true||s.market!=='KR'||s.venue!=='KRX'||!iso(s.tradingDay)||!Number.isSafeInteger(s.closeAt)||s.closeAt<=0||s.closeAt>now()||signal?.aborted)return denied();
   const r=await existingPilot.readHistoricalReference(viewer,{tradingDay:s.tradingDay,purpose:'display'});
   if(r?.status!=='historical-reference'||r.source!=='NH'||r.market!==market||r.venue!==venue||r.basis!=='REGULAR_DAILY_BAR'||r.tradingDay!==s.tradingDay||
      r.liveQuote!==false||r.officialMarketClose!==false||r.allowedPurpose!=='dated-display-only'||r.observedAt!==null||r.bar?.symbol!==symbol||!positive(r.bar.close)||
      ![r.receivedAt,r.storedAt,r.revision].every(x=>Number.isSafeInteger(x)&&x>0)||r.receivedAt<s.closeAt||
      r.storedAt<r.receivedAt||r.storedAt>now()||signal?.aborted||await authorizeViewer(viewer)!==true||signal?.aborted)return denied();
   return {status:'historical-reference',fresh:false,liveQuote:false,officialMarketClose:false,source:'NH',tradingDay:s.tradingDay,
    market,venue,currency,symbol,close:r.bar.close,observedAt:null,receivedAt:r.receivedAt,storedAt:r.storedAt,revision:r.revision};
  }catch{return denied();}
 };
}
