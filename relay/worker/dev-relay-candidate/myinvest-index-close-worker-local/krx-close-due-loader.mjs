// Host loadDue hook for the existing Worker scheduler; no live bindings,
// migrations, credentials or fetch. Final D1 lease/rights gate still runs.
import {krxPublicationPlan} from './krx-publication-policy.mjs';
const MAX=6, WINDOW=24*3600000;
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
  const jobs=plan.eligible.filter(x=>now<x.dueAt+WINDOW).slice(-MAX).map(x=>{
   const {dueAt,...target}=x;
   return {target:{...target,basis:basis[target.indexId],originalSource:'KRX'},mode:'missing',checkId:'initial',dueAt,expiresAt:Math.min(dueAt+WINDOW,rights.validUntil,schedule.validUntil)};
  }).filter(j=>now<j.expiresAt);
  if(!jobs.length)return [];
  const keys=jobs.map(({target:t})=>JSON.stringify([t.market,t.indexId,t.tradingDay,t.session]));
  const params=keys.map(()=>'?').join(',');
  const response=await db.prepare(`SELECT k FROM ic5_heads WHERE k IN (${params})
     UNION SELECT k FROM ic5_jobs WHERE k IN (${params})
     AND ((state='running' AND lease>?) OR (mode='missing' AND state='failed' AND (next_at>? OR attempt>=6)))`).bind(...keys,...keys,now,now).all();
  if(response?.success!==true||!Array.isArray(response.results)||response.results.some(r=>!keys.includes(r?.k)))return [];
  const skip=new Set(response.results.map(r=>r.k));
  return jobs.filter((_,i)=>!skip.has(keys[i])).slice(0,limit);
 };
}
