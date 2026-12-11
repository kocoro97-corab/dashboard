// Separate, disabled-by-default scheduled entrypoint candidate; not attached to live Worker.
// Trusted host must supply a D1-backed globally shared quota/lease gate, current rights,
// a due-work query and real lane runner; no network/DB credentials in this module.
export function createScheduledClose({loadDue,runLane,authorize,now=Date.now,maxPerMarket=2}={}){
 if(typeof loadDue!=='function'||typeof runLane!=='function'||typeof authorize!=='function'||typeof now!=='function'||!Number.isInteger(maxPerMarket)||maxPerMarket<1||maxPerMarket>4)throw Error('SCHEDULE_CONFIG');
 return async function scheduled(event,env){if(env?.MYINVEST_INDEX_CLOSE_ENABLED!=='true')return {status:'disabled',markets:[]};if(!env.MARKET_D1||event?.cron!=='*/5 * * * *'||!Number.isSafeInteger(event.scheduledTime)||event.scheduledTime>now()||now()-event.scheduledTime>=300000)return {status:'held',markets:[]};
 const results=await Promise.allSettled(['KR','US'].map(async market=>{if(await authorize(market,env)!==true)return {market,status:'denied'};const jobs=await loadDue(market,{limit:maxPerMarket,now:now(),db:env.MARKET_D1});if(!Array.isArray(jobs)||jobs.length>maxPerMarket||jobs.some(j=>j?.target?.market!==market||!Number.isSafeInteger(j.dueAt)||!Number.isSafeInteger(j.expiresAt)||j.dueAt>now()||j.expiresAt<=now()))return {market,status:'held'};if(!jobs.length)return {market,status:'idle'};if(await authorize(market,env)!==true)return {market,status:'denied'};return {market,status:'processed',result:await runLane(market,jobs,{db:env.MARKET_D1})};}));
 return {status:'finished',markets:results.map((r,i)=>r.status==='fulfilled'?r.value:{market:['KR','US'][i],status:'failed'})};};
}
