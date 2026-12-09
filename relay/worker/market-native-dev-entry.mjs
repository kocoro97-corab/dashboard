import savedReview from './market-saved-review-worker.mjs';
import savedBridge from './market-saved-d1-bridge.cjs';
import {composeExistingIndexCron} from '../../offline/market-runtime-link/index-cron-host.mjs';

// Use the exact release-verified KRX entry and its original DO export in the
// build entry. Route only the previously reviewed saved-market URL; /api
// including KRX, preflights for other URLs, and all other paths stay native.
export function composeNativeMarketDevEntry(krxWorker,{ordinaryPorts,enableSavedRead=false,reportUnlinkedOrdinary=false}={}){
 if(typeof krxWorker?.fetch!=='function'||typeof krxWorker?.scheduled!=='function'||
  typeof enableSavedRead!=='boolean'||typeof reportUnlinkedOrdinary!=='boolean')throw TypeError('NATIVE_DEV_ENTRY');
 const scheduledWorker=ordinaryPorts===undefined?krxWorker:
  composeExistingIndexCron(krxWorker,{...ordinaryPorts,enabled:true});
 if(!enableSavedRead&&!reportUnlinkedOrdinary)return scheduledWorker;
 const fields=Object.getOwnPropertyDescriptors(scheduledWorker);
 if(reportUnlinkedOrdinary&&ordinaryPorts===undefined)fields.scheduled={
  enumerable:fields.scheduled?.enumerable??true,async value(event,env,ctx){
   const close=await krxWorker.scheduled(event,env,ctx);
   if(event?.cron!=='*/5 * * * *'||!Number.isSafeInteger(event?.scheduledTime)||
    env?.MYINVEST_MARKET_CRON_MODE!=='bounded-existing-dev'||env.MYINVEST_SAVED_INDEX_WRITE!=='true')return close;
   // No deployed native handler in the pinned inventory supplies these ports.
   // Do not reinterpret the KRX hard cap or a display grant as general authority.
   return {close,ordinary:{status:'held',reason:'ORDINARY_HOST_NOT_LINKED'}};
  }
 };
 if(enableSavedRead)fields.fetch={enumerable:fields.fetch?.enumerable??true,value(request,env,ctx){
  if(request.url===savedBridge.ROUTE&&env?.MYINVEST_SAVED_INDEX_READ==='true')
   return savedReview.fetch(request,env,ctx);
  return krxWorker.fetch(request,env,ctx);
 }};
 return Object.freeze(Object.create(Object.getPrototypeOf(scheduledWorker),fields));
}
