'use strict';
// Server-owned schedule planning only. The verified flag is a caller contract,
// not exchange authentication. No provider, timer, or persistent binding here.
const DAY=86400000, MIN=60000;
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const instant=x=>Number.isSafeInteger(x)&&x>0&&x<8640000000000000;
const date=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,10)===x;
const epoch=x=>Date.parse(x+'T00:00:00Z');
const zones={KR:'Asia/Seoul',US:'America/New_York'};
function localDay(t,market){const p=new Intl.DateTimeFormat('en-CA',{timeZone:zones[market],year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(t);return ['year','month','day'].map(k=>p.find(x=>x.type===k).value).join('-');}
function plan({now,schedules,lookbackDays=7,delayMinutes=5}={}){
 const hold=reason=>({status:'hold',reason,jobs:[]});
 if(!instant(now)||!Array.isArray(schedules)||!schedules.length||schedules.length>2||!Number.isInteger(lookbackDays)||lookbackDays<1||lookbackDays>14||!Number.isInteger(delayMinutes)||delayMinutes<0||delayMinutes>60)return hold('INVALID_INPUT');
 const jobs=[],seen=new Set(),held=[];
 for(const s of schedules){
  const market=s?.market;
  if(!Object.hasOwn(zones,market)||seen.has(market))return hold('INVALID_MARKET');seen.add(market);
  const today=localDay(now,market),from=epoch(today)-(lookbackDays-1)*DAY;
  if(s.verified!==true||s.zone!==zones[market]||!token(s.version)||!instant(s.observedAt)||!instant(s.validUntil)||s.observedAt>now||s.validUntil<=now||!date(s.from)||!date(s.through)||epoch(s.from)>from||epoch(s.through)<epoch(today)||!Array.isArray(s.days)||s.days.length>370||s.days.length!==(epoch(s.through)-epoch(s.from))/DAY+1){held.push({market,reason:'SCHEDULE_UNVERIFIED'});continue;}
  const marketJobs=[];let valid=true;
  for(let i=0;i<s.days.length;i++){
   const d=s.days[i],day=new Date(epoch(s.from)+i*DAY).toISOString().slice(0,10);
   if(d?.day!==day||!['closed','open'].includes(d.status)){valid=false;break;}
   const fields=['regularClose','afterStart','afterClose','checkpoint'];
   if(d.status==='closed'){if(fields.some(k=>d[k]!=null)){valid=false;break;}continue;}
   if(!fields.every(k=>Object.hasOwn(d,k))||!instant(d.regularClose)||localDay(d.regularClose,market)!==day){valid=false;break;}
   const after=d.afterClose!=null||d.afterStart!=null;
   if(after&&(!instant(d.afterStart)||!instant(d.afterClose)||d.afterStart<d.regularClose||d.afterClose<=d.afterStart||localDay(d.afterClose,market)!==day)){valid=false;break;}
   if(d.checkpoint!=null&&(market!=='KR'||!after||!instant(d.checkpoint)||d.checkpoint<=d.afterStart||d.checkpoint>=d.afterClose)){valid=false;break;}
   // KR checkpoint is explicit in the authenticated schedule, not inferred on
   // special days. No extended session is assumed for a venue/provider.
   if(day<new Date(from).toISOString().slice(0,10)||day>today)continue;
   for(const [phase,target] of [['REGULAR_CLOSE',d.regularClose],['AFTER_CHECKPOINT',d.checkpoint],['AFTER_CLOSE',d.afterClose]]){
    if(target==null||now<target+delayMinutes*MIN)continue;
    marketJobs.push(Object.freeze({key:`${market}:${day}:${phase}`,market,day,phase,target,eligibleAt:target+delayMinutes*MIN,scheduleVersion:s.version,historyLane:phase==='REGULAR_CLOSE'?'regular-only':'read-only',exactCutoff:true}));
   }
  }
  if(!valid){held.push({market,reason:'INVALID_SCHEDULE_DAY'});continue;}jobs.push(...marketJobs);
 }
 jobs.sort((a,b)=>a.target-b.target||a.key.localeCompare(b.key));
 return {status:held.length?(jobs.length?'partial':'hold'):'ready',reason:held.length?'MARKET_SCHEDULE_HOLD':null,jobs,held};
}
module.exports=Object.freeze({plan});
