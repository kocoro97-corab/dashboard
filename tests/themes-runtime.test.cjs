const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function setup(){const nodes={themes:{innerHTML:'',addEventListener(){}},thS:{textContent:''}},calls=[];let fail=false;
const ctx=vm.createContext({Date,console,LS:()=> 'SYNTHETIC_TEST_SESSION',NET:{log:[]},H:[],Q:{},isKR:()=>false,openKR:()=>false,showQ(){},esc:String,nnum:v=>v==null?null:Number(String(v).replaceAll(',','')),nsgn:(o,n)=>n,$:id=>nodes[id],getJSON:async url=>{calls.push(url);if(fail)return null;return url.includes('/theme?')?{groups:[{no:12,name:'Synthetic verified theme',changeRate:'2.5'}]}:{stocks:[{itemCode:'005930',stockName:'Synthetic stock',fluctuationsRatio:'1.5',accumulatedTradingValue:'1,000',accumulatedTradingVolume:'10,000'}]}}});vm.runInContext(fs.readFileSync('js/themes.js','utf8'),ctx);return {ctx,calls,nodes,fail(){fail=true}}}
test('verified mobile groups and stocks populate existing ranking and cache',async()=>{const f=setup();await vm.runInContext('fetchTopThemes()',f.ctx);assert.equal(f.calls[0],'https://m.stock.naver.com/api/stocks/theme?page=1&pageSize=100');assert.equal(f.calls.length,2);assert.equal(vm.runInContext('THM[0].rows[0].code',f.ctx),'005930');assert.equal(vm.runInContext('THM[0].val',f.ctx),1000);await vm.runInContext('fetchTopThemes()',f.ctx);assert.equal(f.calls.length,2)});
test('failed refresh ends loading and explicitly marks preserved older data',async()=>{const f=setup();await vm.runInContext('fetchTopThemes()',f.ctx);f.fail();await vm.runInContext('THM_AT=0;fetchTopThemes()',f.ctx);assert.match(f.nodes.thS.textContent,/수신 실패.*이전 수신 자료 유지/);assert.equal(vm.runInContext('THM_BUSY',f.ctx),false);assert.equal(vm.runInContext('THM.length',f.ctx),1)});

test('verified theme list becomes visible before slow constituent detail is complete',async()=>{
  let finishDetails;const previewEvents=[];
  const nodes={themes:{innerHTML:'',addEventListener(){}},thS:{textContent:''}};
  const ctx=vm.createContext({Date,console,LS:()=> 'SYNTHETIC_TEST_SESSION',NET:{log:[]},
    H:[],Q:{},isKR:()=>false,openKR:()=>false,showQ(){},esc:String,
    nnum:v=>v==null?null:Number(v),nsgn:(o,n)=>n,$:id=>nodes[id],
    window:{Event,dispatchEvent:e=>previewEvents.push(e.type)},
    getJSON:async url=>url.includes('/theme?')
      ?{groups:[{no:12,name:'Verified theme early',changeRate:'2.5'}]}
      :await new Promise(resolve=>{finishDetails=resolve})
  });
  vm.runInContext(fs.readFileSync('js/themes.js','utf8'),ctx);
  const inFlight=vm.runInContext('fetchTopThemes()',ctx);
  for(let i=0;i<5&&!finishDetails;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(typeof finishDetails,'function');
  assert.equal(vm.runInContext('THM_PREVIEW[0].name',ctx),'Verified theme early');
  assert.deepEqual(previewEvents,['myinvest:theme-preview'],'the visible route must be notified before detail responses');
  assert.equal(vm.runInContext('THM.length',ctx),0,'unverified composite score must not be faked');
  assert.equal(vm.runInContext('THM_BUSY',ctx),true);
  finishDetails({stocks:[{itemCode:'005930',stockName:'Synthetic stock',fluctuationsRatio:'1.5',accumulatedTradingValue:1000,accumulatedTradingVolume:100}]});
  await inFlight;
  assert.equal(vm.runInContext('THM_PREVIEW.length',ctx),0);
  assert.equal(vm.runInContext('THM[0].rows[0].code',ctx),'005930');
});
test('theme list beyond 100 entries is read across pages and verified (Naver 263 themes, 2026-12-10)',async()=>{
 const make=(start,n)=>Array.from({length:n},(_,i)=>({no:start+i,name:'Synthetic theme '+(start+i),changeRate:String(start+i===225?9.5:(i%7)/10)}));
 const pages={1:make(1,100),2:make(101,100),3:make(201,30)},calls=[];
 const run=async({total=230,brokenPage=null}={})=>{
  const nodes={themes:{innerHTML:'',addEventListener(){}},thS:{textContent:''}};calls.length=0;
  const ctx=vm.createContext({Date,console,LS:()=> 'SYNTHETIC_TEST_SESSION',NET:{log:[]},H:[],Q:{},isKR:()=>false,openKR:()=>false,showQ(){},esc:String,nnum:v=>v==null?null:Number(String(v).replaceAll(',','')),nsgn:(o,n)=>n,$:id=>nodes[id],
   getJSON:async url=>{calls.push(url);const m=/\/theme\?page=(\d)&pageSize=100$/.exec(url);
    if(m){const n=Number(m[1]);if(n===brokenPage)return {groups:[],totalCount:total};return {groups:pages[n],totalCount:total}}
    const no=Number(/theme\/(\d+)\?/.exec(url)?.[1]);return {stocks:[{itemCode:'005930',stockName:'Synthetic stock',fluctuationsRatio:'1.5',accumulatedTradingValue:'1,000',accumulatedTradingVolume:'10,000'}],totalCount:1,groupInfo:{no}}}});
  vm.runInContext(fs.readFileSync('js/themes.js','utf8'),ctx);
  const result=await vm.runInContext('fetchTopThemes()',ctx);
  return {result,status:vm.runInContext('THM_STATUS?.kind',ctx),top:vm.runInContext('THM[0]?.name',ctx)};
 };
 let r=await run();
 assert.equal(r.status,'ready',r);assert.equal(r.top,'Synthetic theme 225','a page-3 theme can lead the ranking');
 assert.deepEqual(calls.filter(u=>u.includes('/theme?')).map(u=>/page=(\d)/.exec(u)[1]),['1','2','3']);
 r=await run({brokenPage:3});assert.equal(r.status,'partial','a missing page never verifies the list');
 r=await run({total:900});assert.equal(r.status,'partial','more than five pages stays unverified');
 assert.equal(calls.filter(u=>u.includes('/theme?')).length,1);
});
test('theme members with KRX alphanumeric short codes are kept; malformed codes are not',async()=>{
 const nodes={themes:{innerHTML:'',addEventListener(){}},thS:{textContent:''}};
 const stock=(code)=>({itemCode:code,stockName:'Synthetic '+code,fluctuationsRatio:'1.5',accumulatedTradingValue:'1,000',accumulatedTradingVolume:'10,000'});
 const ctx=vm.createContext({Date,console,LS:()=> 'SYNTHETIC_TEST_SESSION',NET:{log:[]},H:[],Q:{},isKR:()=>false,openKR:()=>false,showQ(){},esc:String,nnum:v=>v==null?null:Number(String(v).replaceAll(',','')),nsgn:(o,n)=>n,$:id=>nodes[id],
  getJSON:async url=>url.includes('/theme?')?{groups:[{no:12,name:'Synthetic theme',changeRate:'2.5'}],totalCount:1}:{stocks:[stock('005930'),stock('0130D0'),stock('A130D0')],totalCount:3,groupInfo:{no:12}}});
 vm.runInContext(fs.readFileSync('js/themes.js','utf8'),ctx);
 const r=await vm.runInContext('themeStocks(12)',ctx);
 assert.deepEqual(r.rows.map(x=>x.code),['005930','0130D0']);assert.equal(r.complete,false,'a dropped malformed row keeps the theme unverified');
});
test('a theme that moves across a page boundary between reads is recovered by one re-read and a merge',async()=>{
 const make=(start,n)=>Array.from({length:n},(_,i)=>({no:start+i,name:'Synthetic theme '+(start+i),changeRate:String((i%7)/10)}));
 // First read: theme 100 slid onto page 2 as well (duplicate) and theme 150 was missed.
 const drift={1:make(1,100),2:[make(100,1)[0],...make(101,49),...make(151,50)],3:make(201,30)};
 const stable={1:make(1,100),2:make(101,100),3:make(201,30)};
 const run=async({second})=>{
  const nodes={themes:{innerHTML:'',addEventListener(){}},thS:{textContent:''}},calls=[];let round=0;
  const ctx=vm.createContext({Date,console,LS:()=> 'SYNTHETIC_TEST_SESSION',NET:{log:[]},H:[],Q:{},isKR:()=>false,openKR:()=>false,showQ(){},esc:String,nnum:v=>v==null?null:Number(String(v).replaceAll(',','')),nsgn:(o,n)=>n,$:id=>nodes[id],
   getJSON:async url=>{calls.push(url);const m=/\/theme\?page=(\d)&pageSize=100$/.exec(url);
    if(m){const n=Number(m[1]);if(n===1)round++;return {groups:(round===1?drift:second)[n],totalCount:230}}
    const no=Number(/theme\/(\d+)\?/.exec(url)?.[1]);return {stocks:[{itemCode:'005930',stockName:'Synthetic stock',fluctuationsRatio:'1.5',accumulatedTradingValue:'1,000',accumulatedTradingVolume:'10,000'}],totalCount:1,groupInfo:{no}}}});
  vm.runInContext(fs.readFileSync('js/themes.js','utf8'),ctx);
  await vm.runInContext('fetchTopThemes()',ctx);
  return {status:vm.runInContext('THM_STATUS?.kind',ctx),listReads:calls.filter(u=>u.includes('/theme?')).length};
 };
 let r=await run({second:stable});
 assert.equal(r.status,'ready','the merged list covers every theme exactly once');assert.equal(r.listReads,6,'one extra pass only');
 r=await run({second:drift});
 assert.equal(r.status,'partial','a theme missing from both reads keeps the list unverified');assert.equal(r.listReads,6);
});
test('테마 요약 저장에는 받기 시작한 시각을 함께 넘긴다(개장 전에 받은 것을 개장 뒤에 저장하지 않도록)',async()=>{
 const f=setup(),saved=[];let later=null,clock=Date.parse('2027-01-04T09:59:00+09:00');
 f.ctx.Date=class extends Date{static now(){return clock}};f.ctx.setTimeout=fn=>{later=fn;return 1};f.ctx.clearTimeout=()=>{};
 f.ctx.MYInvestStockStoreV1={shared:{saveThemes:async(top,o)=>{saved.push([top.length,o.at])}}};
 const get=f.ctx.getJSON;f.ctx.getJSON=async u=>{clock+=30000;return get(u)};const began=clock;
 await vm.runInContext('fetchTopThemes()',f.ctx);assert.ok(clock>began);clock+=60000;later();assert.equal(saved.length,1);assert.ok(saved[0][0]>0);assert.equal(saved[0][1],began);
});
