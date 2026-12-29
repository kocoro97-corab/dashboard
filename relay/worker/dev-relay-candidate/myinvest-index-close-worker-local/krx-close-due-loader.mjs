// Host loadDue hook for the existing Worker scheduler; no live bindings,
// migrations, credentials or fetch. Final D1 lease/rights gate still runs.
import {krxPublicationPlan,krxCollectUntil} from './krx-publication-policy.mjs';
// 하루 2건, 밀린 45일치까지. 최근 것부터 한 번에 2건씩 받는다.
const MAX=80;
const basis={'^KS11':'INDEX:KOSPI','^KQ11':'INDEX:KOSDAQ'};
export function createKrxCloseDueLoader({readCalendar,readRights}={}){
 if(typeof readCalendar!=='function'||typeof readRights!=='function')throw Error('KRX_DUE_CONFIG');
 return async function loadDue(market,{now,db,limit=2}={}){
  if(market!=='KR'||typeof db?.prepare!=='function'||!Number.isSafeInteger(now)||!Number.isSafeInteger(limit)||limit<1||limit>2)return [];
  const rights=await readRights(now);
  if(rights?.collect!==true||!Number.isSafeInteger(rights.validUntil)||rights.validUntil<=now)return [];
  const {schedule,requiredFrom}=await readCalendar(now)??{};
  const plan=krxPublicationPlan({now,schedule,requiredFrom,rightsUntil:rights.validUntil});
  if(plan.status!=='ready')return [];
  const jobs=plan.eligible.filter(x=>now<krxCollectUntil(x)).slice(-MAX).sort((a,b)=>b.dueAt-a.dueAt).map(x=>{
   const {dueAt,...target}=x;
   return {target:{...target,basis:basis[target.indexId],originalSource:'KRX'},mode:'missing',checkId:'initial',dueAt,expiresAt:Math.min(krxCollectUntil(x),rights.validUntil,schedule.validUntil)};
  }).filter(j=>now<j.expiresAt);
  if(!jobs.length)return [];
  const keys=jobs.map(({target:t})=>JSON.stringify([t.market,t.indexId,t.tradingDay,t.session]));
  const response=await db.prepare(`SELECT k FROM ic5_heads WHERE k IN (SELECT value FROM json_each(?1))
     UNION SELECT k FROM ic5_jobs WHERE k IN (SELECT value FROM json_each(?1))
     AND ((state='running' AND lease>?2) OR (mode='missing' AND state='failed' AND (next_at>?2 OR attempt>=6)))`).bind(JSON.stringify(keys),now).all();
  if(response?.success!==true||!Array.isArray(response.results)||response.results.some(r=>!keys.includes(r?.k)))return [];
  const skip=new Set(response.results.map(r=>r.k));
  return jobs.filter((_,i)=>!skip.has(keys[i])).slice(0,limit);
 };
}
