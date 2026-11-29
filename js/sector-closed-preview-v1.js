/* Defers an automatic full-history poll only for a validated, dated prior display.
   Does not certify any price, revision, trading instruction or Korean holiday. */
(function(root){
'use strict';
const schedule=typeof module==='object'&&module.exports?require('./calendar-market-holidays.js'):null;
const dayFmt=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',year:'numeric',month:'2-digit',
 day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const ym=ms=>new Date(ms).toISOString().slice(0,10);
const step=86400000;
function session(market,now=Date.now(),calendar=schedule||root.MYInvestMarketHolidays){
 if(market!=='US'||!Number.isSafeInteger(now)||now<=0||now>=8640000000000000||!calendar?.list)return null;
 const p=Object.fromEntries(dayFmt.formatToParts(now).map(x=>[x.type,x.value]));
 const date=p.year+'-'+p.month+'-'+p.day,local=Date.parse(date+'T00:00:00Z');
 const covered=y=>calendar.coverage?.includes(y)===true;
 const snapshots=new Map();
 function yearSnapshot(year){
  if(snapshots.has(year))return snapshots.get(year);
  let events;
  try{events=calendar.list(year)}catch{}
  if(!Array.isArray(events)){snapshots.set(year,null);return null}
  const dates=new Map();
  for(const event of events){
   if(event?.verified!==true||typeof event.date!=='string')continue;
   const kind=event.category==='holidayUS'?'closed':event.category==='earlyUS'?'early':null;
   // A conflicting verified record must not suppress a real data poll.
   if(!dates.has(event.date))dates.set(event.date,kind);
   else if(dates.get(event.date)!==kind)dates.set(event.date,null);
  }
  snapshots.set(year,dates);return dates;
 }
 const state=ms=>{
  const d=ym(ms),y=Number(d.slice(0,4));
  if(!covered(y))return null;
  const dates=yearSnapshot(y);
  if(!dates)return null;
  const weekday=new Date(ms).getUTCDay();
  if(weekday===0||weekday===6)return dates.has(d)&&dates.get(d)!=='closed'?null:'closed';
  return dates.has(d)?dates.get(d):'regular';
 };
 const kind=state(local),minute=Number(p.hour)*60+Number(p.minute);
 if(!kind)return null;
 const close=kind==='early'?780:960;
 if(kind!=='closed'&&minute>=570&&minute<close+5)return null;
 for(let offset=kind==='closed'||minute<570?1:0;offset<8;offset++){
  const ms=local-offset*step,t=state(ms);
  if(!t)return null;
  if(t!=='closed')return {date:ym(ms),clock:t==='early'?'13:00':'16:00',
    reason:kind==='closed'?'scheduled-closed':'outside-core'};
 }
 return null;
}
function local(ms){
 if(!Number.isSafeInteger(ms)||ms<=0||ms>=8640000000000000)return null;
 const q=Object.fromEntries(dayFmt.formatToParts(ms).map(x=>[x.type,x.value]));
 return {date:q.year+'-'+q.month+'-'+q.day,minute:Number(q.hour)*60+Number(q.minute)};
}
function matches(record,expected){
 if(record?.kind!=='prior-public-only'||record.observation?.day!==expected?.date||
    record.observation?.clock!==expected?.clock||
    !['13:00','16:00'].includes(expected?.clock)||record.received<record.observed)return false;
 const observed=local(record.observed),received=local(record.received),close=expected.clock==='13:00'?780:960;
 if(!observed||!received||observed.date!==expected.date||observed.minute<570||observed.minute>close)return false;
 // These are New York local minutes, not UTC offsets guessed from the
 // month. A receipt written before close settlement is not reusable.
 return received.date>expected.date||
  received.date===expected.date&&received.minute>=close+5;
}
const api=Object.freeze({session,matches});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestSectorClosedPreviewV1=api;
})(globalThis);
