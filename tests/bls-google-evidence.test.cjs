'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {evidence}=require('../server/bls-google-evidence.cjs');
const {service,SCOPE}=require('../server/google-calendar-oauth-service.cjs');
const id='fim7c9qc56q875in52o5ha04sg1re175@import.calendar.google.com';
const row={id:'synthetic-id',iCalUID:'synthetic-uid',summary:'Consumer Price Index',status:'confirmed',updated:'2026-11-30T07:00:00Z',start:{dateTime:'2026-12-10T08:30:00-05:00'}};
function fixture(pages){const calls=[];return {calls,google:{subscriptionPage:async(token,p)=>{calls.push(p);const r=pages.shift();if(r instanceof Error)throw r;return r}},calendarIds:[id],accessToken:'SYNTHETIC_PRIVATE_ACCESS',now:()=>Date.UTC(2026,10,30,8)}}
const page=(items,nextSyncToken='SYNTHETIC_PRIVATE_CURSOR')=>({items,nextSyncToken});
test('full then incremental evidence hides tokens, calendar IDs and raw UIDs',async()=>{
 const f=fixture([page([row]),page([],'SYNTHETIC_PRIVATE_CURSOR_TWO')]);const r=await evidence(f);
 assert.equal(r.incrementalReadVerified,true);assert.equal(r.fullReadCount,1);assert.equal(r.events[0].event.localTime,'22:30');assert.equal(r.events[0].providerUpdatedAt,row.updated);
 assert.equal(f.calls[1].syncToken,'SYNTHETIC_PRIVATE_CURSOR');assert.equal(r.persistentEventWrites,0);assert.equal(r.upstreamRefreshedAt,null);
 for(const secret of ['SYNTHETIC_PRIVATE',id,row.id,row.iCalUID])assert.ok(!JSON.stringify(r).includes(secret));
});
test('arbitrary personal calendar rejected before network',async()=>{const f=fixture([]);f.calendarIds=['primary'];await assert.rejects(()=>evidence(f),/ACCESS_DENIED/);assert.equal(f.calls.length,0)});
test('partial page and incomplete cursor never return successful partial data',async()=>{
 for(const pages of [[{items:[row],nextPageToken:'page-two'},Error('PRIVATE_CANARY')],[{items:[row]}]])await assert.rejects(()=>evidence(fixture(pages)),/EVIDENCE_FAILED/);
});
test('unknown raw versions fail; empty subscription does not falsely pass',async()=>{
 await assert.rejects(()=>evidence(fixture([page([{...row,updated:null}])])),/EVIDENCE_FAILED/);
 await assert.rejects(()=>evidence(fixture([page([])])),/EVIDENCE_EMPTY/);
});
test('cursor reset is explicitly distinguished from successful incremental use',async()=>{
 const gone=Object.assign(Error('gone'),{code:'GOOGLE_HTTP_410'});
 const r=await evidence(fixture([page([row]),gone,page([row],'recovered')]));
 assert.equal(r.incrementalReadVerified,false);assert.equal(r.cursorReset,true);
});
test('explicit cancellation in delta is counted, removed and does not write Google',async()=>{
 const r=await evidence(fixture([page([row]),page([{id:row.id,status:'cancelled'}])])) ;
 assert.equal(r.incrementalChanges,1);assert.equal(r.events.length,0);assert.equal(r.googleWrites,0);
});
test('authenticated route preserves user isolation and existing encrypted linkage',async()=>{
 const f=fixture([page([row]),page([])]),pending=new Map(),accounts=new Map();
 const store={putPending:async(k,v)=>pending.set(k,v),takePending:async k=>{const v=pending.get(k);pending.delete(k);return v},getAccount:async k=>accounts.get(k),putAccount:async(k,v)=>accounts.set(k,v),deleteAccount:async k=>accounts.delete(k),compareAccount:async()=>false};
 const backend=service({verifySession:async t=>t==='session-a'?'a':t==='session-b'?'b':null,store,secretKey:crypto.randomBytes(32),clientId:'synthetic',redirectUri:'https://example.test/callback',now:f.now,google:{...f.google,exchange:async()=>({scope:SCOPE,accessToken:f.accessToken,refreshToken:'SYNTHETIC_REFRESH',expiresIn:3600}),refresh:async()=>{},revoke:async()=>{},calendars:async()=>[],events:async()=>[]}});
 await assert.rejects(()=>backend.handle('googleCalendarBlsEvidence','invalid',{calendarIds:[id]}),/AUTH_REQUIRED/);
 await assert.rejects(()=>backend.handle('googleCalendarBlsEvidence','session-a',{calendarIds:['primary']}),/ACCESS_DENIED/);
 const begin=await backend.handle('googleCalendarBegin','session-a');await backend.callback({state:new URL(begin.authorizationUrl).searchParams.get('state'),code:'synthetic'},'session-a');
 const blob=[...accounts.values()][0];await assert.rejects(()=>backend.handle('googleCalendarBlsEvidence','session-b',{calendarIds:[id]}),/GOOGLE_NOT_CONNECTED/);
 const r=await backend.handle('googleCalendarBlsEvidence','session-a',{calendarIds:[id]});assert.equal(r.success,true);assert.equal([...accounts.values()][0],blob);assert.equal(f.calls.length,2);
});
