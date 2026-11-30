'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {subscription,seed}=require('../server/bls-google-subscription.cjs');
const {parse,SOURCE}=require('../js/economic-bls-parser.js');
const {googleApi}=require('../server/google-calendar-google-api.cjs');
const at='2026-11-30T08:00:00.000Z';
function row(id='cpi',date='2026-12-10T08:30:00-05:00'){
 return {id,iCalUID:id,summary:'Consumer Price Index',status:'confirmed',updated:'2026-11-30T07:00:00Z',start:{dateTime:date}};
}
function baseline(){const parsed=parse('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:cpi\nDTSTART:20261210T133000Z\nSUMMARY:Consumer Price Index\nEND:VEVENT\nEND:VCALENDAR',{retrievedAt:'2026-11-30T00:00:00Z'});return {schemaVersion:1,source:'BLS',sourceUrl:SOURCE,retrievedAt:parsed.retrievedAt,events:parsed.events}}
function fixture(pages){
 let state=seed(baseline()),clock=Date.parse(at);const calls=[],writes=[];
 const binding={calendarId:'synthetic-calendar',sourceUrl:SOURCE,confirmedUrl:SOURCE,method:'google-url-subscription'};
 const store={read:async()=>structuredClone(state),compareAndSwap:async(revision,next,changes)=>{if(state.revision!==revision)return false;state=structuredClone(next);writes.push(changes);return true}};
 const google={subscriptionPage:async(token,args)=>{calls.push(args);const value=pages.shift();if(value instanceof Error)throw value;return value;}};
 const sync=subscription({binding,google,store,now:()=>clock});
 return {sync,calls,writes,state:()=>structuredClone(state),tick:()=>clock+=300001,store,binding,google};
}
const page=(items,nextSyncToken='cursor')=>({items,nextSyncToken});
test('baseline rejects private fields and avoids changing the official file',()=>{const b=baseline();b.accountNumber='CANARY';assert.throws(()=>seed(b),/SCHEMA/)});
test('full sync reuses unchanged content; insert/update/cancel are incremental',async()=>{
 const f=fixture([page([row()]),page([row(),row('new')],'two'),page([{...row('new','2026-12-11T08:30:00-05:00'),updated:'2026-11-30T07:30:00Z'}],'three'),page([{id:'new',status:'cancelled'}],'four')]);
 const before=f.state();assert.deepEqual((await f.sync.sync('private')).changes,[]);
 assert.deepEqual(Object.values(f.state().entries)[0].event,Object.values(before.entries)[0].event);
 f.tick();assert.equal((await f.sync.sync('private')).changes[0].operation,'insert');
 f.tick();assert.equal((await f.sync.sync('private')).changes[0].operation,'update');
 f.tick();assert.equal((await f.sync.sync('private')).changes[0].operation,'cancel');
 assert.equal(f.calls[1].syncToken,'cursor');
 assert.equal(Object.values(f.state().entries).filter(x=>x.cancelled).length,1);
});
test('winter and summer offsets use exact KST instant via existing parser',async()=>{
 const f=fixture([page([row(),row('summer','2026-07-10T08:30:00-04:00')])]);await f.sync.sync('private');
 const events=Object.values(f.state().entries).map(x=>x.event);
 assert.equal(events.find(e=>e.uid==='cpi').localTime,'22:30');assert.equal(events.find(e=>e.uid==='summer').localTime,'21:30');
});
test('floating, all-day, recurring and same-version conflicts fail closed',async()=>{
 for(const bad of [{...row(),start:{dateTime:'2026-11-01T01:30:00'}},{...row(),start:{date:'2026-12-10'}},{...row(),recurrence:['RRULE:FREQ=DAILY']}]){
 const f=fixture([page([bad])]),prior=f.state().entries;assert.equal((await f.sync.sync('private')).status,'failed');assert.deepEqual(f.state().entries,prior);
 }
});
test('identical duplicate rows deduplicate; conflicting duplicates preserve prior',async()=>{
 const f=fixture([page([row(),row()])]);assert.equal((await f.sync.sync('private')).status,'ready');
 const bad=fixture([page([row(),{...row(),summary:'Employment Situation'}])]),prior=bad.state().entries;
 assert.equal((await bad.sync.sync('private')).status,'failed');assert.deepEqual(bad.state().entries,prior);
});
test('partial page failure never applies updates or advances cursor',async()=>{
 const f=fixture([{items:[row('new')],nextPageToken:'p2'},Error('PRIVATE_CANARY')]);const before=f.state();const r=await f.sync.sync('private');
 assert.equal(r.status,'failed');assert.deepEqual(f.state().entries,before.entries);assert.equal(f.state().syncToken,null);assert.equal(f.state().lastSuccessfulReadAt,null);assert.ok(!JSON.stringify(r).includes('CANARY'));
});
test('expired token retries one full read and missing events are not invented cancellations',async()=>{
 const gone=Object.assign(Error('gone'),{code:'GOOGLE_HTTP_410'});const f=fixture([page([row()]),gone,page([],'recovered')]);await f.sync.sync('private');f.tick();const r=await f.sync.sync('private');
 assert.equal(r.tokenReset,true);assert.equal(r.status,'reconciliation_required');assert.equal(f.calls[2].syncToken,null);assert.equal(f.state().missingUnconfirmed,1);assert.equal(Object.values(f.state().entries)[0].cancelled,false);
});
test('read success cannot claim fresh upstream; last change survives no-op',async()=>{
 const f=fixture([page([row(),row('new')]),page([],'same')]);await f.sync.sync('private');const changed=f.state().lastChangedAt;f.tick();const r=await f.sync.sync('private');assert.equal(r.upstreamRefreshedAt,null);assert.equal(r.reliability,'GOOGLE_SUBSCRIPTION_DELAY_UNVERIFIED');assert.equal(f.state().lastChangedAt,changed);
});
test('rate limit, in-flight dedup and auth prevent excess or unauthorized calls',async()=>{
 const f=fixture([page([row()])]);const a=f.sync.sync('private'),b=f.sync.sync('private');assert.equal(a,b);await assert.rejects(()=>f.sync.sync('other'),/SESSION_CHANGED/);await a;assert.equal((await f.sync.sync('private')).status,'throttled');assert.equal(f.calls.length,1);await assert.rejects(()=>f.sync.sync(''),/AUTH_REQUIRED/);
});
test('unverified binding and cross-calendar cursor reuse fail before Google access',async()=>{
 const f=fixture([]);assert.throws(()=>subscription({...f,binding:{...f.binding,confirmedUrl:'https://unrelated.invalid'}}),/BINDING_UNVERIFIED/);
 const old=f.state();old.bindingHash='wrong';await f.store.compareAndSwap(0,old,[]);await assert.rejects(()=>f.sync.sync('private'),/BINDING_CHANGED/);assert.equal(f.calls.length,0);
});
test('Google adapter uses GET/read-only delta parameters and retains tombstones',async()=>{
 const calls=[];const api=googleApi({clientId:'synthetic',clientSecret:'synthetic',fetchImpl:async(url,options)=>{calls.push({url:new URL(url),options});return {ok:true,text:async()=>JSON.stringify(page([{id:'cpi',status:'cancelled'}]))}}});
 const data=await api.subscriptionPage('private',{calendarId:'synthetic',syncToken:'private-cursor',pageToken:'next'});
 assert.equal(data.items[0].status,'cancelled');const c=calls[0];assert.equal(c.url.origin,'https://www.googleapis.com');assert.equal(c.url.searchParams.get('showDeleted'),'true');assert.equal(c.url.searchParams.get('syncToken'),'private-cursor');assert.equal(c.url.searchParams.get('timeMin'),null);assert.equal(c.url.searchParams.get('orderBy'),null);assert.ok(!c.options.method||c.options.method==='GET');
});
test('missing sync token, looping pages and concurrent commits never overwrite good entries',async()=>{
 for(const pages of [[{items:[row('new')]}],[{items:[],nextPageToken:'loop'},{items:[],nextPageToken:'loop'}]]){
  const f=fixture(pages),before=f.state().entries;assert.equal((await f.sync.sync('private')).status,'failed');assert.deepEqual(f.state().entries,before);
 }
 const f=fixture([page([row('new')])]);f.store.compareAndSwap=async()=>false;const before=f.state();const r=await f.sync.sync('private');assert.equal(r.code,'BLS_SUBSCRIPTION_CONCURRENT_CHANGE');assert.equal(r.previousPreserved,false);assert.deepEqual(f.state(),before);
});
test('same-version modifications and impossible dates never replace prior data',async()=>{
 const f=fixture([page([row()]),page([{...row('cpi','2026-12-11T08:30:00-05:00')}])]);await f.sync.sync('private');f.tick();const old=f.state().entries;assert.equal((await f.sync.sync('private')).status,'failed');assert.deepEqual(f.state().entries,old);
 const bad=fixture([page([row('cpi','2026-02-30T08:30:00-05:00')])]);assert.equal((await bad.sync.sync('private')).status,'failed');
});
test('status DTO contains prior good read, failure and expiry without private IDs or cursors',async()=>{
 const {statusView}=require('../server/bls-google-subscription.cjs');const f=fixture([page([row()]),Error('private')]);await f.sync.sync('private');f.tick();await f.sync.sync('private');const result=statusView(f.state(),Date.parse(at)+49*3600000);assert.equal(result.status,'failed');assert.equal(result.lastSuccessfulReadAt,at);assert.equal(result.stale,true);assert.equal(result.upstreamRefreshedAt,null);assert.ok(!JSON.stringify(result).includes('cursor'));assert.ok(!JSON.stringify(result).includes('synthetic-calendar'));
});
test('later explicit row resolves missing-event uncertainty after full recovery',async()=>{
 const gone=Object.assign(Error('gone'),{code:'GOOGLE_HTTP_410'});const f=fixture([page([row()]),gone,page([],'new'),page([row()],'latest')]);await f.sync.sync('private');f.tick();assert.equal((await f.sync.sync('private')).status,'reconciliation_required');f.tick();assert.equal((await f.sync.sync('private')).status,'ready');assert.equal(f.state().missingUnconfirmed,0);
});
test('empty Google delta can omit items without losing sync cursor',async()=>{
 const api=googleApi({clientId:'synthetic',clientSecret:'synthetic',fetchImpl:async()=>({ok:true,text:async()=>JSON.stringify({nextSyncToken:'next'})})});const r=await api.subscriptionPage('synthetic',{calendarId:'synthetic'});assert.deepEqual(r.items,[]);assert.equal(r.nextSyncToken,'next');
});
test('complete pages commit only at end; unrelated or reclassified events never become macro data',async()=>{
 const f=fixture([{items:[row()],nextPageToken:'second'},page([row('new')])]);const r=await f.sync.sync('private');assert.equal(r.status,'ready');assert.equal(f.writes.length,1);assert.equal(f.calls[1].pageToken,'second');assert.equal(r.changes.length,1);
 f.tick();f.google.subscriptionPage=async()=>page([{...row(),summary:'Unrelated report'}]);const before=f.state().entries;assert.equal((await f.sync.sync('private')).status,'failed');assert.deepEqual(f.state().entries,before);
});
