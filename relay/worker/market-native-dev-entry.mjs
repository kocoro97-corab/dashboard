import savedReview from './market-saved-review-worker.mjs';
import savedBridge from './market-saved-d1-bridge.cjs';
import {composeExistingIndexCron} from '../../offline/market-runtime-link/index-cron-host.mjs';

// Use the exact release-verified KRX entry and its original DO export in the
// build entry. Route only the previously reviewed saved-market URL; /api
// including KRX, preflights for other URLs, and all other paths stay native.
export function composeNativeMarketDevEntry(krxWorker,{ordinaryPorts,enableSavedRead=false}={}){
 if(typeof krxWorker?.fetch!=='function'||typeof krxWorker?.scheduled!=='function'||
  typeof enableSavedRead!=='boolean')throw TypeError('NATIVE_DEV_ENTRY');
 const scheduledWorker=ordinaryPorts===undefined?krxWorker:
  composeExistingIndexCron(krxWorker,{...ordinaryPorts,enabled:true});
 if(!enableSavedRead)return scheduledWorker;
 const fields=Object.getOwnPropertyDescriptors(scheduledWorker);
 fields.fetch={enumerable:fields.fetch?.enumerable??true,value(request,env,ctx){
  if(request.url===savedBridge.ROUTE&&env?.MYINVEST_SAVED_INDEX_READ==='true')
   return savedReview.fetch(request,env,ctx);
  return krxWorker.fetch(request,env,ctx);
 }};
 return Object.freeze(Object.create(Object.getPrototypeOf(scheduledWorker),fields));
}
