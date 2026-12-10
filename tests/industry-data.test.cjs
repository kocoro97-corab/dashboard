const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function fixture(){const c=vm.createContext({window:{},Date});vm.runInContext(fs.readFileSync('js/industry-data.js','utf8'),c);return c.window.IndustryData}
const groups={groups:[{no:285,name:'방송과엔터테인먼트',changeRate:'2.3',totalCount:10,riseCount:6,fallCount:3,steadyCount:1}]};
test('source counts produce breadth without invented scores or money flows',()=>{const api=fixture(),row=api.groups(groups)[0];assert.equal(row.breadth,60);assert.equal(row.rate,2.3);assert.equal(api.groups({groups:[{...groups.groups[0],riseCount:30}]})[0].breadth,null)});
test('industry identity and Raw currency amounts are validated independently',()=>{const api=fixture(),doc={groupInfo:{no:285},stocks:[{itemCode:'041510',stockName:'에스엠',stockExchangeType:{nameEng:'KOSDAQ'},closePrice:'1,000',localTradedAt:new Date().toISOString(),accumulatedTradingValue:'15,505',accumulatedTradingValueRaw:'15505000000',fluctuationsRatio:'2'}]};assert.equal(api.members(doc,285)[0].val,15505000000);assert.throws(()=>api.members(doc,332),/IDENTITY/);assert.equal(api.members({...doc,stocks:[{...doc.stocks[0],itemCode:'bad'}]},285).length,0)});
test('duplicate pending reads share one authenticated public read, rejected IDs never request',async()=>{const api=fixture();let calls=0,release;const ctx={data:{publicRead:async()=>{calls++;return new Promise(r=>release=r)}}},a=api.read(ctx),b=api.read(ctx);release(JSON.stringify(groups));await a;await b;assert.equal(calls,1);await api.read(ctx);assert.equal(calls,1);await assert.rejects(api.read(ctx,'../private'));assert.equal(calls,1)});

test('industry constituents de-duplicate listing IDs and never use negative raw turnover or volume',()=>{
 const api=fixture(),today=new Date().toISOString();
 const member={itemCode:'005930',stockName:'삼성전자',stockExchangeType:{nameEng:'KOSPI'},closePriceRaw:'100,000',localTradedAt:today,fluctuationsRatio:'-2.15',accumulatedTradingValueRaw:'-500000',accumulatedTradingVolumeRaw:'-400'};
 const rows=api.members({groupInfo:{no:285},stocks:[member,{...member,stockName:'삼성전자 중복'}, {...member,itemCode:'000660',closePriceRaw:'-1',accumulatedTradingValueRaw:'1200',accumulatedTradingVolumeRaw:'300'}]},285);
 assert.equal(rows.length,2);
 assert.equal(rows[0].code,'005930');assert.equal(rows[0].rate,-2.15);
 assert.equal(rows[0].val,null);assert.equal(rows[0].vol,null);assert.equal(rows[0].price,100000);
 assert.equal(rows[1].price,null);assert.equal(rows[1].val,1200);assert.equal(rows[1].vol,300);
});

test('completed constituent retention is bounded and does not evict active shared requests',async()=>{
 const api=fixture(),calls=[];let done;
 const ctx={data:{publicRead:async url=>{
  const id=/industry\/(\d+)\?/.exec(url)?.[1];
  calls.push(id||'groups');
  if(id==='500')return new Promise(resolve=>{done=()=>resolve(JSON.stringify({groupInfo:{no:id},stocks:[]}))});
  return JSON.stringify(id?{groupInfo:{no:id},stocks:[]}:groups);
 }}};
 const a=api.read(ctx,'500');
 await api.read(ctx);
 for(let i=1;i<=90;i++)await api.read(ctx,String(i));
 const b=api.read(ctx,'500');
 assert.equal(calls.filter(x=>x==='500').length,1);done();await Promise.all([a,b]);
 await api.read(ctx,'90');await api.read(ctx);assert.equal(calls.filter(x=>x==='90').length,1);
 assert.equal(calls.filter(x=>x==='groups').length,1);
 await api.read(ctx,'1');assert.equal(calls.filter(x=>x==='1').length,2);
});

test('same source and scope joins, while force, login or market-window changes do not use the old result',async()=>{
 let window='KR:day:1',token='fixture-session-A';
 const root={MYInvestDataFreshnessPolicyV1:{observationScope:()=>window}};
 const c=vm.createContext({window:root,Date,LS:()=>token});
 vm.runInContext(fs.readFileSync('js/industry-data.js','utf8'),c);
 const {read}=root.IndustryData;
 const releases=[],ctx={data:{publicRead:async()=>new Promise(resolve=>releases.push(()=>resolve(JSON.stringify(groups))))}};
 let reused=0;
 const a=read(ctx),same=read(ctx,null,false,{onReuse:()=>reused++}),forced=read(ctx,null,true);
 assert.equal(releases.length,2);
 releases[0]();releases[1]();await Promise.all([a,same,forced]);assert.equal(reused,1);
 await read(ctx,null,false,{onReuse:()=>reused++});assert.equal(releases.length,2);assert.equal(reused,2);
 window='KR:day:2';const next=read(ctx);assert.equal(releases.length,3);
 token='fixture-session-B';const newLogin=read(ctx);assert.equal(releases.length,4);
 releases[2]();releases[3]();await assert.rejects(next,/READ_CANCELLED/);await newLogin;
});
test('alphanumeric new-listing codes are members; other markets and duplicates are reported as exclusions',async()=>{
 const row=(code,ex='KOSDAQ')=>({itemCode:code,stockName:'Synthetic '+code,stockExchangeType:{nameEng:ex},localTradedAt:'2026-12-10T15:30:00+09:00',closePriceRaw:'1000',accumulatedTradingValueRaw:'1',accumulatedTradingVolumeRaw:'1',fluctuationsRatio:'1'});
 const doc={groupInfo:{no:'277'},totalCount:6,stocks:[row('100790'),row('0130D0'),row('0165X0'),row('100790'),row('200000','KONEX'),row('300000','KOSPI')]};
 const api=fixture(),ex=api.exclusions(doc);assert.deepEqual({...ex},{alphanumeric:2,otherMarket:1,duplicate:1});
 assert.deepEqual(api.members(doc,'277').map(r=>r.code),['100790','0130D0','0165X0','300000']);
 assert.equal(api.exclusions({stocks:[row('01-3D0'),row('abcdef')]}).otherMarket,2,'malformed codes stay excluded');
 const result=await api.read({data:{publicRead:async()=>JSON.stringify(doc)}},'277');assert.deepEqual({...result.excluded},{alphanumeric:2,otherMarket:1,duplicate:1});
});
