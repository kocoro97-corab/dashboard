'use strict';
// 개발 중계 후보: aiMarketBrief는 공개 시세 허용·KRX 표시 허용이 켜졌을 때만, generate:true 말고 다른 키는 거부, 키 값은 응답에 없다. 가짜 상대만 쓴다.
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const MOD=path.join(__dirname,'../relay/worker/dev-relay-candidate/active-worker-1fd5de3a.mjs');
const GAS='https://script.google.com/macros/s/SYNTHETIC_TEST_DEPLOYMENT/exec',HOST='relay-test.synthetic.workers.dev',KEY='SYNTHETIC-GEMINI-KEY-0123456789';
const expected={freshTestEnvironment:true,testEnvironment:'nh-staging',gatewayVersion:2,storeEngine:'account-store-v2',scriptHash:'1'.repeat(64),sheetHash:'2'.repeat(64),sourceDigest:'3'.repeat(64)};
const notGemini=u=>!/generativelanguage|cdn-cgi/.test(String(u));
async function harness(extra={}){
  const mod=await import(MOD);
  const rows=new Map(),storage={get:async k=>structuredClone(rows.get(k)),put:async(k,v)=>rows.set(k,structuredClone(v)),delete:async k=>rows.delete(k),transaction:async fn=>fn(storage)};
  // 이름별로 다른 객체. Gemini를 부르는 객체는 키를 자기 env에서 읽는다.
  const gets=[],sent=[],actors=new Map();
  const GATE={idFromName:n=>n,get:(n,o)=>{gets.push([n,o]);if(!actors.has(n))actors.set(n,new mod.RelayGate({storage},extra));return {fetch:async(u,i)=>{sent.push([n,u,i?.body]);return actors.get(n).fetch(new Request(u,{method:i.method,body:i.body}))}}}};
  const fetcher=async(url,opts)=>{const b=JSON.parse(opts.body);const v=b.action==='appVersion'?{success:true,...expected}:{success:true,mustChangePassword:false,isAdmin:true,...send.who};if(b.action==='sessionInfo')send.asked++;return new Response(JSON.stringify(v),{status:200,headers:{'Content-Type':'application/json'}})};
  const handler=mod.createHandler({fetcher});
  const env={MYINVEST_ENABLED:'true',MYINVEST_EXPECTED_METADATA:JSON.stringify(expected),MYINVEST_GAS_URL:GAS,MYINVEST_PUBLIC_HOST:HOST,MYINVEST_PUBLIC_MARKET:'true',MYINVEST_PUBLIC_FUTURES:'true',MYINVEST_ACCOUNT_READS:'false',MYINVEST_EXTERNAL_STORE:'false',MYINVEST_KRX_DISPLAY_ENABLED:'true',GATE,...extra};
  const send=async(body,who='c')=>{const r=await handler(new Request('https://'+HOST+'/api',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',Authorization:'Bearer '+who.repeat(64)},body:JSON.stringify(body)}),env);return {...(await r.clone().json()),http:r.status,text:await r.text()}};
  return Object.assign(send,{gets,sent,handler,env,rows,who:{},asked:0});
}
test('키가 없으면 저장본 읽기·생성 모두 꺼짐으로 알린다',async()=>{
  const send=await harness();
  const a=await send({action:'aiMarketBrief'});assert.equal(a.http,200,a.text);assert.equal(a.ai,false);assert.equal(a.brief,null);
  const b=await send({action:'aiMarketBrief',generate:true});assert.equal(b.status,'off');assert.equal(b.reason,'KEY_MISSING');
});
test('키가 있으면 만들고 저장본으로 다시 준다(키 값은 응답에 없음)',async()=>{
  const orig=globalThis.fetch;
  globalThis.fetch=async(url,o)=>notGemini(url)?new Response('<rss><item><title>증시 소식</title></item></rss>',{status:200})
    :new Response(JSON.stringify({candidates:[{content:{parts:[{text:'지금 장 한 줄\n- 합성 요약'}]}}]}),{status:200});
  try{
    const send=await harness({GEMINI_API_KEY:KEY});
    const g=await send({action:'aiMarketBrief',generate:true});assert.equal(g.status,'ok',g.text);assert.equal(g.brief.text,'지금 장 한 줄\n- 합성 요약');assert.ok(!g.text.includes(KEY));
    const r=await send({action:'aiMarketBrief'});assert.equal(r.ai,true);assert.equal(r.brief.text,'지금 장 한 줄\n- 합성 요약');
  }finally{globalThis.fetch=orig}
});
test('다른 키·잘못된 값·허용 꺼짐은 막는다',async()=>{
  const send=await harness();
  for(const body of [{action:'aiMarketBrief',generate:false},{action:'aiMarketBrief',generate:'1'},{action:'aiMarketBrief',prompt:'x'}]){const r=await send(body);assert.ok(r.http>=400,JSON.stringify(body))}
  const off=await harness({MYINVEST_KRX_DISPLAY_ENABLED:'false'});const r=await off({action:'aiMarketBrief'});assert.equal(r.http,403);assert.equal(r.code,'RELAY_SCOPE_BLOCKED');
});

const news=()=>new Response('<rss><item><title>증시 소식</title></item></rss>',{status:200});
const blocked=()=>new Response('{"error":{"code":400,"message":"User location is not supported for the API use.","status":"FAILED_PRECONDITION"}}',{status:400});
const good=()=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:'지금 장 한 줄\n- 합성 요약'}]}}]}),{status:200});
async function withFetch(f,run){const orig=globalThis.fetch;globalThis.fetch=f;try{return await run()}finally{globalThis.fetch=orig}}
test('Gemini는 미국 쪽 별도 이름 객체에서만 부르고, 키는 객체 사이 요청에 없다',async()=>{
  const urls=[];
  await withFetch(async(url,o)=>{urls.push(String(url));if(notGemini(url))return news();assert.equal(o.headers['x-goog-api-key'],KEY);return good()},async()=>{
    const send=await harness({GEMINI_API_KEY:KEY}),g=await send({action:'aiMarketBrief',generate:true});assert.equal(g.status,'ok',g.text);
    const way=send.sent.filter(x=>x[1]==='https://gate/gemini');assert.equal(way.length,1);assert.equal(way[0][0],'gemini-egress-wnam-v1');
    assert.deepEqual(Object.keys(JSON.parse(way[0][2])).sort(),['input','leftMs','mode','model']);assert.ok(!JSON.stringify(send.sent).includes(KEY));
    assert.deepEqual(send.gets.filter(x=>x[0].startsWith('gemini')),[['gemini-egress-wnam-v1',{locationHint:'wnam'}]]);
    assert.ok(send.sent.filter(x=>x[1]==='https://gate/ai-brief').every(x=>x[0]==='isolated-relay-gate-v1'),'횟수·간격·저장본은 기존 문지기 그대로');
    assert.equal(urls.filter(u=>u.includes('generativelanguage')).length,1);assert.ok(!urls.some(u=>u.includes('cdn-cgi')),'성공하면 지역을 묻지 않는다');
  });
});
test('위치가 막히면 다른 위치로 한 번 더, 둘 다 막히면 나간 지역을 알리고 하루 횟수는 되돌리되 3분 간격은 지킨다',async()=>{
  let n=0;
  await withFetch(async url=>notGemini(url)?news():String(url).includes('cdn-cgi/trace')?new Response('ip=192.0.2.9\ncolo=HKG\nloc=HK\n'):n++?good():blocked(),async()=>{
    const send=await harness({GEMINI_API_KEY:KEY}),g=await send({action:'aiMarketBrief',generate:true});assert.equal(g.status,'ok',g.text);assert.equal(g.count,1);
    assert.deepEqual(send.sent.filter(x=>x[1]==='https://gate/gemini').map(x=>x[0]),['gemini-egress-wnam-v1','gemini-egress-enam-v1']);
  });
  await withFetch(async url=>notGemini(url)?news():String(url).includes('cdn-cgi/trace')?new Response('ip=192.0.2.9\ncolo=HKG\nloc=HK\n'):blocked(),async()=>{
    const send=await harness({GEMINI_API_KEY:KEY}),g=await send({action:'aiMarketBrief',generate:true});
    assert.deepEqual([g.status,g.reason,JSON.parse(g.text).http,g.gstatus,g.egress,g.count],['failed','LOCATION',400,'FAILED_PRECONDITION','HK-HKG,HK-HKG',0]);assert.ok(!g.text.includes('192.0.2.9'),'IP는 응답에 넣지 않는다');
    const again=await send({action:'aiMarketBrief',generate:true});assert.equal(again.reason,'TOO_SOON');
  });
});
test('다른 실패는 길을 바꾸지 않고 이유를 그대로 돌려주며 횟수를 쓴다',async()=>{
  await withFetch(async url=>notGemini(url)?news():new Response('{"error":{"status":"PERMISSION_DENIED"}}',{status:403}),async()=>{
    const send=await harness({GEMINI_API_KEY:KEY}),g=await send({action:'aiMarketBrief',generate:true});
    assert.deepEqual([g.reason,JSON.parse(g.text).http,g.count,g.egress],['KEY',403,1,undefined]);assert.equal(send.sent.filter(x=>x[1]==='https://gate/gemini').length,1);
  });
});
test('뉴스 읽기는 별도 이름 객체에서만 하고(보유·키는 실리지 않음), 그 객체가 막히면 시세만으로 간다',async()=>{
  const urls=[];
  await withFetch(async url=>{urls.push(String(url));return notGemini(url)?news():good()},async()=>{
    const send=await harness({GEMINI_API_KEY:KEY}),g=await send({action:'aiMarketBrief',generate:true});assert.equal(g.status,'ok',g.text);assert.equal(g.brief.counts.events,1);
    const way=send.sent.filter(x=>x[1]==='https://gate/news');assert.equal(way.length,1);assert.equal(way[0][0],'ai-news-reader-v1');assert.deepEqual(Object.keys(JSON.parse(way[0][2])).sort(),['mode','names']);
    assert.deepEqual(send.gets.filter(x=>x[0]==='ai-news-reader-v1'),[['ai-news-reader-v1',undefined]],'위치를 정하지 않는다');
    const n=urls.length,out=await send.handler(new Request('https://'+HOST+'/news',{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'},body:'{"mode":"open","names":[]}'}),send.env);
    assert.ok(out.status>=400);assert.equal(urls.length,n,'밖에서는 부를 수 없다');
  });
  await withFetch(async url=>notGemini(url)?news():good(),async()=>{
    const send=await harness({GEMINI_API_KEY:KEY}),get=send.env.GATE.get;send.env.GATE.get=(n,o)=>n==='ai-news-reader-v1'?{fetch:async()=>{throw Error('끊김')}}:get(n,o);
    const g=await send({action:'aiMarketBrief',generate:true});assert.equal(g.http,200,g.text);assert.equal(g.reason,'NO_DATA','시세도 뉴스도 없으면 만들지 않는다');
  });
});
test('AI 뉴스는 주인 계정만: 다른 계정에는 최근 글·목록·지난 글·생성·횟수를 모두 주지 않는다',async()=>{
  let models=0;
  await withFetch(async url=>{if(notGemini(url))return news();models++;return good()},async()=>{
    const send=await harness({GEMINI_API_KEY:KEY}),call=(b={},token='c')=>send({action:'aiMarketBrief',...b},token);
    const g=await call({generate:true});assert.equal(g.status,'ok',g.text);const at=g.brief.generatedAt;assert.equal(models,1);
    // 주인 확인이 60초 재사용되는 동안에도 다른 계정(다른 세션)은 따로 확인한다.
    for(const who of [{isAdmin:false},{isAdmin:undefined},{isAdmin:'true'},{isAdmin:true,canReadPrivateBriefing:false}]){send.who=who;const n=send.sent.filter(x=>/ai-brief|news|gemini/.test(x[1])).length;
      for(const b of [{},{read:at},{generate:true}]){const r=await call(b,'d');assert.equal(r.http,200);assert.deepEqual(JSON.parse(r.text),{success:true,status:'failed',reason:'OWNER_ONLY'},r.text)}
      assert.equal(send.sent.filter(x=>/ai-brief|news|gemini/.test(x[1])).length,n,'저장소·뉴스·모델에 닿지 않는다')}
    assert.equal(models,1);
    // 공개 읽기로 확인된 세션이라도 주인 확인을 건너뛰지 못한다.
    send.who={isAdmin:false};await send({action:'usTop'},'e');const pub=send.asked;assert.equal((await call({},'e')).reason,'OWNER_ONLY');assert.equal(send.asked,pub+1);
    send.who={isAdmin:true,canReadPrivateBriefing:true};assert.equal((await call({read:at},'f')).status,'ok');
    // 로그아웃하면 재사용하던 주인 확인도 바로 끊긴다.
    const before=send.asked;assert.equal((await call({},'f')).status,'ok');assert.equal(send.asked,before,'60초 안에는 다시 묻지 않는다');
    // 취소 표시가 따로 막아 주더라도, 재사용하던 확인(공개 읽기·주인) 두 개를 모두 지운다.
    const memo=n=>send.sent.slice(n).filter(x=>x[1]==='https://gate/memo-put').map(x=>JSON.parse(x[2])),n=send.sent.length;await send({action:'usTop'},'f');
    const kept=[...new Set(memo(0).filter(x=>x.value===true&&!x.revoke).map(x=>x.key))];
    await send({action:'logout'},'f');const gone=memo(n).filter(x=>x.forget).map(x=>x.key);assert.equal(new Set(gone).size,2);for(const k of gone)assert.ok(kept.includes(k),'실제로 쓰던 열쇠를 지운다');
    const late=await call({},'f');assert.equal(late.http,401,late.text);
    send.who={success:false};assert.equal((await call({},'a')).http,401);send.who={mustChangePassword:true,isAdmin:true};assert.equal((await call({},'b')).http,401);
  });
});
test('새 길은 밖에서 부를 수 없고, 고정 형식 말고는 받지 않는다',async()=>{
  const send=await harness({GEMINI_API_KEY:KEY});let called=0;
  await withFetch(async()=>{called++;return good()},async()=>{
    for(const p of ['/gemini','/api/gemini']){const r=await send.handler(new Request('https://'+HOST+p,{method:'POST',headers:{Origin:'https://kocoro97-corab.github.io','X-MyInvest-Dev-Client':'dashboard-v2-dev','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify({model:'gemini-3.5-flash-lite',input:'x',leftMs:9000})}),send.env);assert.ok(r.status>=400,p)}
    assert.equal(send.sent.filter(x=>x[1]==='https://gate/gemini').length,0);
    const {geminiEgressOp,INPUT_MAX}=await import(path.join(path.dirname(MOD),'myinvest-index-close-worker-local/worker/ai-market-brief.mjs')),env={GEMINI_API_KEY:KEY},ok={model:'gemini-3.5-flash-lite',input:'x',mode:'open',leftMs:9000};
    for(const bad of [null,{},{...ok,url:'https://x.test'},{...ok,model:'../x'},{...ok,input:''},{...ok,input:'x'.repeat(INPUT_MAX+1)},{...ok,mode:'free'},{...ok,mode:undefined},{model:ok.model,input:'x',leftMs:9000},{...ok,leftMs:60000},{...ok,leftMs:'9000'}])assert.equal((await geminiEgressOp(env,bad)).reason,'ERROR');
    assert.equal((await geminiEgressOp({},ok)).reason,'KEY_MISSING');assert.equal(called,0);
    assert.equal((await geminiEgressOp(env,ok)).status,'ok');
  });
});
test('전망·지난 글 읽기: 모양이 다르면 막고, 보유 표지가 있으면 모델에 보내지 않으며, 목록에서 고른 글을 다시 준다',async()=>{
  const {outlookDay}=await import(path.join(path.dirname(MOD),'myinvest-index-close-worker-local/worker/ai-market-brief.mjs')),date=outlookDay(Date.now()),outlook={date,points:['합성 업종 강세 가능성'],themes:[],scenarios:[]};
  const bodies=[];
  await withFetch(async(url,o)=>{if(notGemini(url))return news();bodies.push(o.body);return good()},async()=>{
    const send=await harness({GEMINI_API_KEY:KEY}),bad=b=>send({action:'aiMarketBrief',...b});
    for(const b of [{outlook},{generate:true,outlook:{...outlook,memo:'x'}},{generate:true,outlook:'글'},{generate:true,outlook,noOutlook:'NONE'},{generate:true,noOutlook:'OTHER'},{read:'1'},{read:1},{read:1798000000000,generate:true},{noOutlook:'NONE'}]){const r=await bad(b);assert.ok(r.http>=400,JSON.stringify(b))}
    assert.equal(bodies.length,0);
    const g=await bad({generate:true,outlook:{...outlook,points:['합성 종목 평단 1,234원']}});assert.equal(g.status,'ok',g.text);assert.deepEqual(g.brief.outlook,{state:'PRIVATE'});
    assert.equal(bodies.length,1);assert.ok(!bodies[0].includes('평단')&&!bodies[0].includes('1,234'));
    const l=await bad({});assert.equal(l.archive.length,1);const at=l.archive[0][0];assert.equal(at,g.brief.generatedAt);
    const r=await bad({read:at});assert.equal(r.status,'ok');assert.equal(r.brief.text,g.brief.text);
    const none=await bad({read:at+1});assert.deepEqual([none.http,none.status,none.reason],[200,'failed','NOT_FOUND']);
  });
  await withFetch(async(url,o)=>{if(notGemini(url))return news();bodies.push(o.body);return good()},async()=>{const send=await harness({GEMINI_API_KEY:KEY}),g=await send({action:'aiMarketBrief',generate:true,outlook});assert.deepEqual(g.brief.outlook,{state:'USED',date});assert.ok(bodies[1].includes('합성 업종 강세 가능성'))});
});
