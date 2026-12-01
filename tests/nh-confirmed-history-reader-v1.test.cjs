const {test}=require('node:test'),assert=require('node:assert/strict');
const {execute}=require('../js/nh-confirmed-history-reader-v1');
const dates=['2026-11-23','2026-11-24','2026-11-25','2026-11-27'];
const input={market:'US',symbol:'SPY',asOf:'2026-11-29',knownDays:[dates[0],dates[2]],expectedDays:dates,marketConfirmed:true,historyBound:true,revisionStatus:'same',providerCanRange:true};
const contract={profile:'NH-US-CORE',verifiedEndInclusive:true,regularSessionVerified:true,volumeUnitVerified:true,newestFirstVerified:true,maxavgVerified:true,maxCount:10};
const binding={market:'US',symbol:'SPY',code:'SPY',currency:'USD',kind:'equity',identityVerified:true,usListingVerified:true};
const kr={...input,market:'KR',symbol:'005930.KS'};
const kc={...contract,profile:'NH-KRX-CORE'};
const kb={market:'KR',symbol:kr.symbol,code:'005930',currency:'KRW',kind:'equity',identityVerified:true,marketClass:'1'};
function usRow(d){return {trade_date:d,bsop_date:d,open_prc:100,high:105,low:98,close_prc:103,movolume:1500};}
function krRow(d){return {bsop_date:d,stck_oprc:'100',stck_hgpr:'105',stck_lwpr:'98',stck_prpr:'103',vol:'1500'};}
function response(i,market='US',rows){return {http:200,body:{rsp_cd:'00000',Output_0:market==='US'?[{iem_cd:i.iem_cd}]:{iem_cd:i.iem_cd},Output_1:rows??[market==='US'?usRow(i.end_dt):krRow(i.edate)]}};}
function never(){throw Error('unexpected transport');}
test('US exact missing dates read through only documented equity path; observations never canonical',async()=>{
 const requests=[];const result=await execute(input,contract,binding,async(p,i)=>{requests.push([p,i]);return response(i)});
 assert.equal(result.status,'observation-only');assert.equal(result.canonical,false);assert.equal(result.calls,2);assert.deepEqual(result.rows.map(x=>x.day),[dates[1],dates[3]]);
 assert.deepEqual(requests.map(([p,i])=>[p,i.end_dt,i.count,i.gubun,i.xtick,i.market_cls,i.today_cls]),[['/gbstock/quote/v1/period','20261124','0001','3','0001','1','0'],['/gbstock/quote/v1/period','20261127','0001','3','0001','1','0']]);
 assert.ok(Object.isFrozen(result.rows[0]));assert.ok(Object.isFrozen(result.rows));
});
test('KR uses KRX core, preserves zero volume, explicit volume unit and exact market classification',async()=>{
 const requests=[];const result=await execute(kr,kc,kb,async(p,i)=>{requests.push([p,i]);return response(i,'KR',[{...krRow(i.edate),vol:'0'}])});
 assert.equal(result.status,'observation-only');assert.equal(result.rows[0].volume,0);assert.equal(result.rows[0].close,103);
 assert.deepEqual(requests.map(([p,i])=>[p,i.market_cd,i.mrkt_div_cls_code,i.array_cnt,i.edate,i.view_main_yn,i.out1_scale_change,i.fake_tick]),[['/krstock/quote/v1/period','KRX','1','0001','20261124','Y','2','0'],['/krstock/quote/v1/period','KRX','1','0001','20261127','Y','2','0']]);
});
test('unchanged verified history uses zero transport calls',async()=>{
 const r=await execute({...input,knownDays:dates},contract,binding,never);assert.equal(r.status,'reuse');assert.equal(r.calls,0);assert.equal(r.canonical,false);
});
test('unverified contract, wrong identity, unsupported index, aliases, wrong currency/market or calendar cause zero I/O',async()=>{
 let calls=0;const read=()=>{calls++;throw Error('unexpected');};
 for(const [i,c,b] of [[input,{...contract,volumeUnitVerified:false},binding],[input,{...contract,profile:'NH-KRX-CORE'},binding],[input,contract,{...binding,code:'OTHER'}],[input,contract,{...binding,usListingVerified:false}],[input,contract,{...binding,currency:'KRW'}],[{...input,marketConfirmed:false},contract,binding],[{...input,symbol:'^GSPC'},contract,{...binding,symbol:'^GSPC',code:'^GSPC'}],[kr,kc,{...kb,marketClass:'4'}],[kr,kc,{...kb,kind:'index'}],[input,{...contract,maxCount:401},binding]]){
  assert.equal((await execute(i,c,b,read)).calls,0);
 }assert.equal(calls,0);
});
test('contiguous window uses one bounded count, validates newest-first exact dates',async()=>{
 const i={...input,knownDays:[dates[0]],expectedDays:dates.slice(0,3)};
 const r=await execute(i,contract,binding,async(p,q)=>{assert.equal(q.count,'0002');return response(q,'US',[usRow('20261125'),usRow('20261124')]);});
 assert.equal(r.calls,1);assert.deepEqual(r.rows.map(x=>x.day),dates.slice(1,3));
 const bad=await execute(i,contract,binding,async(p,q)=>response(q,'US',[usRow('20261124'),usRow('20261125')]));assert.equal(bad.status,'hold');assert.equal(bad.rows.length,0);
});
test('wrong date, missing row, bad prices, wrong identity, error codes and partial response never return usable rows',async()=>{
 for(const modify of [r=>{r.body.Output_1=[];},r=>{r.body.Output_1.push(usRow('20261123'));},r=>{r.body.Output_1[0].trade_date='20261126';},r=>{r.body.Output_1[0].bsop_date='20261126';},r=>{r.body.Output_1[0].low=106;},r=>{r.body.Output_1[0].movolume=1.5;},r=>{r.body.Output_1[0].movolume='9007199254740990.9';},r=>{r.body.Output_1[0].open_prc='';},r=>{r.body.Output_1[0].close_prc=null;},r=>{r.body.Output_0[0].iem_cd='OTHER';},r=>{r.body.rsp_cd='00218';},r=>{r.body.rsp_cd='';},r=>{r.http=429;},r=>{r.body.Output_0.push({iem_cd:'OTHER'});},r=>{r.body.Output_1=Array(1);},r=>{r.body.Output_1[0].movolume=Number.MAX_SAFE_INTEGER+1;}]){
  const result=await execute(input,contract,binding,async(p,i)=>{const r=response(i);modify(r);return r});assert.equal(result.status,'hold');assert.equal(result.calls,1);assert.equal(result.rows.length,0);
 }
});
test('second request failure withholds the entire observation and does not leak raw provider error',async()=>{
 let calls=0;const r=await execute(input,contract,binding,async(p,i)=>{if(++calls===2)throw Error('SYNTHETIC_SECRET');return response(i);});
 assert.equal(r.status,'hold');assert.equal(r.calls,2);assert.equal(r.rows.length,0);assert.ok(!JSON.stringify(r).includes('SYNTHETIC_SECRET'));
});
test('abort before read and between requests; no fallback or further calls',async()=>{
 const a=new AbortController();a.abort();assert.equal((await execute(input,contract,binding,never,{signal:a.signal})).calls,0);
 const b=new AbortController();let n=0;const r=await execute(input,contract,binding,async(p,i)=>{n++;b.abort();return response(i);},{signal:b.signal});assert.equal(r.status,'cancelled');assert.equal(n,1);assert.equal(r.rows.length,0);
});
test('bounded plan exceeding four chunks is refused before transport',async()=>{
 const ds=Array.from({length:10},(_,i)=>`2026-11-${String(i+10).padStart(2,'0')}`);
 const r=await execute({...input,expectedDays:ds,knownDays:ds.filter((_,i)=>i%2===0)},contract,binding,never);assert.equal(r.calls,0);assert.equal(r.status,'review');
});
test('no input mutation; all calls carry no account or caller path, no unverified promotion',async()=>{
 const i=structuredClone({...input,path:'/order',account:'SYNTHETIC_PRIVATE'});const before=structuredClone(i);
 const r=await execute(i,contract,binding,async(p,q)=>{assert.ok(!JSON.stringify(q).includes('SYNTHETIC_PRIVATE'));assert.ok(!p.includes('order'));assert.ok(Object.isFrozen(q));return response(q)});
 assert.deepEqual(i,before);assert.equal(r.canonical,false);assert.ok(!('attestation' in r));
});
