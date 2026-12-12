// 국내 종목 탄력 분산 조회: 동시 묶음 상한, 같은 종목 합치기, 늦은 묶음 넘기기. 합성 응답만.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function setup(){
  const ctx=vm.createContext({LS:()=>null,DEF:{KR:[],US:[]},FUT:{},$:()=>({innerHTML:'',textContent:''}),MYP:()=>'',
    window:{MYINVEST_TRANSPORT_CONFIG:{publicMarket:true}},AbortController,setTimeout,clearTimeout,
    DashboardTransport:{isRelay:()=>true,publicRead:async()=>({ok:false,text:async()=>''})},fetch:()=>{throw Error('UNEXPECTED_DIRECT_REQUEST')}});
  vm.runInContext(fs.readFileSync('js/market.js','utf8'),ctx);return ctx;
}
const codes=n=>Array.from({length:n},(_,i)=>String(100000+i));
const naverRow=c=>({itemCode:c,closePrice:'1000',compareToPreviousClosePrice:'10',compareToPreviousPrice:{code:'2'}});
const tick=()=>new Promise(r=>setImmediate(r));
test('네이버 국내 종목 묶음은 동시에 4건까지만',async()=>{
  const ctx=setup();let active=0,peak=0,calls=0;
  ctx.getJSON=async url=>{if(!/domestic\/stock\//.test(url))return null;calls++;active++;peak=Math.max(peak,active);await tick();await tick();active--;
    return {datas:url.split('/').pop().split(',').map(naverRow)}};
  const list=codes(200),fr=new Set(),seen=[];
  await ctx.fillNaver(list,fr,k=>seen.push(k),{includeFlow:false});
  assert.equal(calls,10);assert.equal(peak,4);assert.equal(seen.length,200);
  assert.equal(ctx.MYInvestQuoteDispatchV1?.stats?.().peak??vm.runInContext('DISPATCH.peak',ctx),4);
});
test('다른 칸이 요청 중인 같은 종목은 요청을 합친다',async()=>{
  const ctx=setup();const urls=[];
  ctx.getJSON=async url=>{if(!/domestic\/stock\//.test(url))return null;urls.push(url);await tick();return {datas:url.split('/').pop().split(',').map(naverRow)}};
  const a=[],b=[];
  await Promise.all([ctx.fillNaver(['005930','000660'],new Set(),k=>a.push(k),{includeFlow:false}),ctx.fillNaver(['005930','035420'],new Set(),k=>b.push(k),{includeFlow:false})]);
  assert.equal(urls.length,2);assert.ok(!urls[1].includes('005930'),'005930은 한 번만 요청');
  assert.deepEqual(a.sort(),['000660','005930']);assert.deepEqual(b.sort(),['005930','035420']);
  assert.equal(vm.runInContext('DISPATCH.joined',ctx),1);
});
test('네이버 묶음이 늦으면 남은 종목을 다음으로 넘기고 먼저 온 값을 쓴다',async()=>{
  const ctx=setup();let releaseNaver;const daum=[];
  ctx.getJSON=async url=>{
    if(/domestic\/stock\//.test(url)){await new Promise(r=>{releaseNaver=r});return {datas:url.split('/').pop().split(',').map(c=>({...naverRow(c),closePrice:'2000'}))}}
    const m=url.match(/finance\.daum\.net\/api\/quotes\/A(\w+)$/);if(m){daum.push(m[1]);return {symbolCode:'A'+m[1],tradePrice:1500,prevClosingPrice:1400}}
    return null};
  const seen=[];const t0=Date.now();
  const job=ctx.refreshPublicQuoteLanes(['005930','000660'],k=>seen.push(k),{includeFlow:false});
  while(seen.length<2&&Date.now()-t0<4000)await new Promise(r=>setTimeout(r,50));
  assert.deepEqual(daum.sort(),['000660','005930']);assert.ok(Date.now()-t0>=1400,'기준 시간(측정 전 1.5초) 뒤에 넘김');
  releaseNaver();await job;
  assert.equal(vm.runInContext('SRC["005930"]',ctx),'D');assert.equal(vm.runInContext('Q["005930"].p',ctx),1500,'늦게 온 네이버 값은 버림');
  assert.equal(seen.filter(k=>k==='005930').length,1);
  const s=vm.runInContext('DISPATCH',ctx);assert.equal(s.hedged,2);assert.equal(s.to.D,2);
});
test('빠른 네이버는 넘기지 않는다',async()=>{
  const ctx=setup();const other=[];
  ctx.getJSON=async url=>{if(/domestic\/stock\//.test(url))return {datas:url.split('/').pop().split(',').map(naverRow)};other.push(url);return null};
  const seen=[];await ctx.refreshPublicQuoteLanes(['005930'],k=>seen.push(k),{includeFlow:false});
  assert.deepEqual(seen,['005930']);assert.equal(other.filter(u=>/daum/.test(u)).length,0);assert.equal(vm.runInContext('DISPATCH.hedged',ctx),0);
});
test('자리 대기 중 다른 조회처가 채운 종목은 네이버에 다시 보내지 않는다',async()=>{
  const ctx=setup();const urls=[];
  ctx.getJSON=async url=>{if(/domestic\/stock\//.test(url)){urls.push(url);return {datas:url.split('/').pop().split(',').map(naverRow)}}return null};
  vm.runInContext('NAVER_KR.running=4',ctx);
  const fr=new Set(['100001']);const job=ctx.fillNaver(['100000','100001'],fr,null,{includeFlow:false});
  await tick();vm.runInContext('NAVER_KR.running=3;NAVER_KR.queue.shift()()',ctx);await job;
  assert.equal(urls.length,1);assert.ok(urls[0].endsWith('/100000'));
});
