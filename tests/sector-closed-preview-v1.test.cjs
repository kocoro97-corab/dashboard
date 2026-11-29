const {test}=require('node:test'),assert=require('node:assert/strict'),p=require('../js/sector-closed-preview-v1');
const t=x=>Date.parse(x);
test('only covered US calendar and verified observed date/time can defer ordinary history polling',()=>{
 assert.equal(p.session('KR',t('2026-11-26T23:00Z')),null);
 assert.equal(p.session('US',t('2029-11-26T23:00Z')),null);
 assert.equal(p.session('US',t('2026-11-27T18:04:59Z')),null);
 const prior=p.session('US',t('2026-11-26T23:00Z'));
 assert.deepEqual(prior,{date:'2026-11-25',clock:'16:00',reason:'scheduled-closed'});
 assert.equal(p.matches({kind:'prior-public-only',observed:t('2026-11-25T14:30Z'),received:t('2026-11-25T21:06Z'),observation:{day:'2026-11-25',clock:'16:00'}},prior),true);
 assert.equal(p.matches({kind:'prior-public-only',observed:t('2026-11-25T14:30Z'),received:t('2026-11-25T21:06Z'),observation:{day:'2026-11-26',clock:'16:00'}},prior),false);
 assert.equal(p.matches({kind:'prior-public-only',observed:t('2026-11-25T20:59Z')},prior),false);
 assert.deepEqual(p.session('US',t('2026-11-27T18:05Z')),{date:'2026-11-27',clock:'13:00',reason:'outside-core'});
});
test('published date advances only after next session close; holiday has no new bar requirement',()=>{
 const wed=p.session('US',t('2026-11-25T22:00Z'));
 const thu=p.session('US',t('2026-11-26T16:00Z'));
 assert.equal(wed.date,thu.date);
 assert.equal(p.session('US',t('2026-11-27T14:29Z')).date,wed.date);
 assert.equal(p.session('US',t('2026-11-27T14:30Z')),null);
 assert.equal(p.session('US',t('2026-11-27T18:05Z')).date,'2026-11-27');
});
test('one verified calendar read per covered year per decision; no reuse across decisions',()=>{
 let reads=0,events=[{date:'2026-11-27',category:'holidayUS',verified:true}];
 const calendar={coverage:[2026],list:()=>{reads++;return events}};
 const sunday=t('2026-11-29T16:00Z');
 assert.equal(p.session('US',sunday,calendar).date,'2026-11-26');
 assert.equal(reads,1);
 events=[{date:'2026-11-27',category:'earlyUS',verified:true}];
 assert.deepEqual(p.session('US',sunday,calendar),{date:'2026-11-27',clock:'13:00',reason:'scheduled-closed'});
 assert.equal(reads,2);
 assert.equal(p.session('KR',sunday,calendar),null);
 assert.equal(p.session('MIX',sunday,calendar),null);
 assert.equal(reads,2);
});
test('ambiguous/unavailable verified calendars fail closed instead of treating a day as normal',()=>{
 const date='2026-11-27',now=t(date+'T23:00Z');
 const holiday={date,category:'holidayUS',verified:true};
 const early={date,category:'earlyUS',verified:true};
 const calendar=list=>({coverage:[2026],list});
 for(const events of [[holiday,early],[early,holiday],[{...early,category:'unknown'}]]){
  assert.equal(p.session('US',now,calendar(()=>events)),null);
  assert.equal(p.session('US',t('2026-11-29T16:00Z'),calendar(()=>events)),null);
 }
 assert.equal(p.session('US',now,calendar(()=>null)),null);
 assert.equal(p.session('US',now,calendar(()=>{throw Error('not available')})),null);
 assert.equal(p.session('US',now,calendar(()=>[holiday,{...early,verified:false}])).date,'2026-11-26');
});
test('same local clock on NYSE close maps correctly across DST, never accepts a before-settlement receipt',()=>{
 for(const [day,open,close,clock] of [
  ['2026-03-06','14:30','21:00','16:00'],['2026-03-09','13:30','20:00','16:00'],
  ['2026-10-30','13:30','20:00','16:00'],['2026-11-02','14:30','21:00','16:00'],
  ['2026-11-27','14:30','18:00','13:00'],['2028-07-03','13:30','17:00','13:00']]){
  const cl=t(day+'T'+close+'Z'),expected=p.session('US',cl+300000);
  assert.deepEqual(expected,{date:day,clock,reason:'outside-core'});
  assert.equal(p.session('US',cl+299999),null);
  const data={kind:'prior-public-only',observed:t(day+'T'+open+'Z'),received:cl+300000,
   observation:{day,clock}};
  assert.equal(p.matches(data,expected),true);
  assert.equal(p.matches({...data,received:cl+299999},expected),false);
  assert.equal(p.matches({...data,received:undefined},expected),false);
  assert.equal(p.matches({...data,observed:data.observed-60000},expected),false);
  assert.equal(p.matches({...data,observed:cl+60000},expected),false);
  assert.equal(p.matches({...data,observation:{day,clock:clock==='13:00'?'16:00':'13:00'}},expected),false);
 }
});
