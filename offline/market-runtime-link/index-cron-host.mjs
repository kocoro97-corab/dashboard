// Development review link only. The deployed Worker must explicitly import this
// factory with its existing trusted ports; merely adding this file enables nothing.
import planModule from '../../relay/worker/market-index-ordinary-plan.cjs';
import {attachMarketResourceCron} from '../market-cron-review/market-cron-resource-overlay.mjs';
const {createIndexOrdinaryPlan}=planModule;
const MODE='bounded-existing-dev';

export function composeExistingIndexCron(worker,{enabled=false,loadExistingAccountUsage,
 selectExistingApprovedInput,openExistingWriterPorts,now=Date.now}={}){
 if(enabled===false)return worker;
 if(enabled!==true||typeof worker?.scheduled!=='function'||typeof worker?.fetch!=='function'||
  ![loadExistingAccountUsage,selectExistingApprovedInput,openExistingWriterPorts,now].every(f=>typeof f==='function'))
  throw TypeError('EXISTING_INDEX_CRON_HOST_PORTS');

 // Capture original without replacing fetch or other existing handlers. The
 // native invocation's ports are local to the tick, never held across ticks.
 const descriptors=Object.getOwnPropertyDescriptors(worker);
 descriptors.scheduled={enumerable:descriptors.scheduled?.enumerable??true,value:async function(event,env,ctx){
  if(env?.MYINVEST_MARKET_CRON_MODE!==MODE||env?.MYINVEST_SAVED_INDEX_WRITE!=='true'||
   event?.cron!=='*/5 * * * *'||typeof env?.MARKET_D1?.prepare!=='function'||ctx?.signal?.aborted)
   return worker.scheduled(event,env,ctx);
  const plan=createIndexOrdinaryPlan({mode:MODE,now,
   selectApprovedInput:input=>selectExistingApprovedInput({...input,signal:ctx?.signal}),
   makePorts:input=>{
    // The overlay must inject its exact metered view into Writer/provider ports;
    // never silently substitute env.MARKET_D1 or permit a pilot quota.
    if(input.db===env.MARKET_D1||input.signal?.aborted||ctx?.signal?.aborted)return null;
    return openExistingWriterPorts(input);
   }});
  return attachMarketResourceCron(worker,{
   loadUsage:input=>ctx?.signal?.aborted?null:loadExistingAccountUsage({...input,signal:ctx?.signal}),
   planOrdinary:input=>ctx?.signal?.aborted?[]:plan(input),now,allowMeteredWrites:true,
   allowUnmeasuredPilot:false
  }).scheduled(event,env,ctx);
 }};
 return Object.freeze(Object.create(Object.getPrototypeOf(worker),descriptors));
}
