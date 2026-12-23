// AI 지금 장 요약: 횟수·간격·저장본, 모델 호출(키는 헤더로만), 자료 모으기. 가짜 상대만 쓴다.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const MOD=import(path.join(__dirname,'../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/ai-market-brief.mjs'));
let aiBriefGateOp,callGemini,createAiMarketBrief,readRss,AI_BRIEF,M;
test.before(async()=>{M=await MOD;({aiBriefGateOp,callGemini,createAiMarketBrief,readRss,AI_BRIEF}=M)});
const store=()=>{const m=new Map();return {get:async k=>structuredClone(m.get(k)),put:async(k,v)=>{m.set(k,structuredClone(v))},delete:async k=>m.delete(k),m}};
const T0=Date.parse('2026-12-21T10:02:00+09:00');
const FAKE_KEY='SYNTHETIC-KEY-0123456789abcdef';

test('문지기: 같은 30분 구간은 저장본, 생성 간격·하루 횟수 제한',async()=>{
  const s=store();
  let c=await aiBriefGateOp(s,{op:'claim'},T0);assert.equal(c.ok,true);assert.equal(c.slot,'2026-12-21 10:00');
  assert.equal((await aiBriefGateOp(s,{op:'claim'},T0+1000)).reason,'RUNNING');
  await aiBriefGateOp(s,{op:'put',value:{text:'요약',slot:c.slot,model:'m',generatedAt:T0,dataAt:T0}},T0+2000);
  assert.equal((await aiBriefGateOp(s,{op:'claim'},T0+60000)).reason,'CACHED');
  assert.equal((await aiBriefGateOp(s,{op:'get'},T0+60000)).last.text,'요약');
  const t1=Date.parse('2026-12-21T10:31:00+09:00');
  c=await aiBriefGateOp(s,{op:'claim'},t1);assert.equal(c.ok,true);await aiBriefGateOp(s,{op:'release'},t1);
  const r=await aiBriefGateOp(s,{op:'claim'},t1+60000);assert.equal(r.reason,'TOO_SOON');
  // 하루 한도
  let t=Date.parse('2026-12-21T11:00:00+09:00');
  for(let i=2;i<AI_BRIEF.DAY_MAX;i++){t+=AI_BRIEF.SLOT_MS;assert.equal((await aiBriefGateOp(s,{op:'claim'},t)).ok,true,'n'+i);await aiBriefGateOp(s,{op:'release'},t)}
  assert.equal((await aiBriefGateOp(s,{op:'claim'},t+AI_BRIEF.SLOT_MS)).reason,'DAY_LIMIT');
  // 다음 날은 다시, 지난 저장본은 남는다
  const next=await aiBriefGateOp(s,{op:'get'},Date.parse('2026-12-22T09:10:00+09:00'));assert.equal(next.count,0);assert.equal(next.last.text,'요약');
  assert.equal((await aiBriefGateOp(s,{op:'put',value:{text:'x'.repeat(AI_BRIEF.TEXT_MAX+1),slot:'a'}},T0)).ok,false);
});

test('뉴스 검색 RSS: 제목·매체·시각만, 태그·제어문자 제거, 설명은 쓰지 않음',()=>{
  const xml='<rss><channel><item><title><![CDATA[코스피 <b>상승</b> &amp; 반도체]]></title><pubDate>Mon, 21 Dec 2026 01:00:00 GMT</pubDate><source url="https://a.example">합성일보</source><description>안 씀</description><link>https://news.google.com/rss/articles/AAA?oc=5</link></item><item><title>둘째 - 가짜뉴스</title><source url="x">가짜뉴스</source><link>https://evil.example/x</link></item></channel></rss>';
  assert.deepEqual(M.rssArticles(xml,{host:'news.google.com'}),[{s:'합성일보',t:'코스피 상승 & 반도체',lead:'',at:Date.parse('2026-12-21T01:00:00Z'),u:'https://news.google.com/rss/articles/AAA?oc=5',main:false},{s:'가짜뉴스',t:'둘째',lead:'',at:null,u:'',main:false}]);
});

test('Gemini 호출: 키는 헤더로만, 한도 초과면 다른 무료 모델로 한 번 더, 3.x는 thinkingLevel',async()=>{
  const calls=[];
  const f=async(url,o)=>{calls.push({url,o});const body=JSON.parse(o.body);assert.ok(!JSON.stringify(body).includes(FAKE_KEY));assert.equal(o.headers['x-goog-api-key'],FAKE_KEY);assert.ok(!url.includes(FAKE_KEY));
    assert.equal(o.redirect,'manual');assert.equal('temperature' in body.generationConfig,false);
    if(url.includes('gemini-3.5-flash-lite:')){assert.deepEqual(body.generationConfig.thinkingConfig,{thinkingLevel:'minimal'});return new Response('{}',{status:429})}
    assert.deepEqual(body.generationConfig.thinkingConfig,{thinkingLevel:'low'});
    return new Response(JSON.stringify({candidates:[{content:{parts:[{text:'생각',thought:true},{text:'지금 장 한 줄\n- **좋음**'}]}}]}),{status:200})};
  const r=await callGemini({key:FAKE_KEY,input:'자료',fetchImpl:f});
  assert.equal(r.status,'ok');assert.equal(r.model,'gemini-3.6-flash');assert.equal(r.text,'지금 장 한 줄\n- 좋음');assert.equal(calls.length,2);
  assert.ok(calls[0].url.includes('/models/gemini-3.5-flash-lite:generateContent'));
  // 2.5를 직접 고르면 thinkingBudget 0, 실패 시 기본 무료 모델로.
  const old=[];await callGemini({key:FAKE_KEY,model:'gemini-2.5-flash',input:'a',fetchImpl:async(url,o)=>{old.push([url,JSON.parse(o.body).generationConfig.thinkingConfig]);return new Response('{}',{status:404})}});
  assert.deepEqual(old.map(x=>x[1]),[{thinkingBudget:0},{thinkingLevel:'minimal'}]);assert.ok(old[1][0].includes('gemini-3.5-flash-lite:'));
  const bad=await callGemini({key:FAKE_KEY,input:'자료',fetchImpl:async()=>new Response('{"error":{"code":403,"status":"PERMISSION_DENIED"}}',{status:403})});
  assert.deepEqual(bad,{status:'failed',reason:'KEY',http:403,model:'gemini-3.5-flash-lite',gstatus:'PERMISSION_DENIED'});
  assert.equal((await callGemini({key:FAKE_KEY,model:'../x',input:'a',fetchImpl:f})).reason,'MODEL_NAME');
});

test('Gemini 오류 구분: 지역 제한·키 오류·요청 형식, 넘겨주기(3xx)는 따르지 않음',async()=>{
  const g=(status,body)=>callGemini({key:FAKE_KEY,input:'a',fetchImpl:async()=>new Response(body,{status})});
  const loc=await g(400,'{"error":{"code":400,"message":"User location is not supported for the API use.","status":"FAILED_PRECONDITION"}}');
  assert.equal(loc.reason,'LOCATION');assert.equal(loc.gstatus,'FAILED_PRECONDITION');assert.ok(!JSON.stringify(loc).includes('location is'));
  assert.equal((await g(400,'{"error":{"code":400,"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}')).reason,'KEY');
  let n=0;const req=await callGemini({key:FAKE_KEY,input:'a',fetchImpl:async()=>{n++;return new Response('{"error":{"status":"INVALID_ARGUMENT","message":"bad field"}}',{status:400})}});
  assert.equal(req.reason,'REQUEST');assert.equal(n,2,'요청 형식 거부면 다른 모델로 한 번 더');
  let hops=0;const red=await callGemini({key:FAKE_KEY,input:'a',fetchImpl:async(url,o)=>{hops++;assert.equal(o.redirect,'manual');return new Response(null,{status:302,headers:{Location:'https://elsewhere.example/'}})}});
  assert.equal(red.reason,'REDIRECT');assert.equal(red.http,302);assert.equal(hops,1,'넘겨주기면 키를 다시 보내지 않는다');
});

// Workers는 호환 날짜 2026-12-22 전(플래그 없음)에는 redirect:'error'를 보내기 전에 TypeError로 거절한다.
// 가짜 fetch가 같은 규칙을 지키게 해서, 이 옵션이 다시 들어오면 시험이 실패한다.
const workersFetch=(handler)=>async(url,init={})=>{
  if(!['follow','manual',undefined].includes(init.redirect))throw new TypeError('Invalid redirect value, must be one of "follow" or "manual" ("error" won\'t be implemented since it does not make sense at the edge; use "manual" instead).');
  return handler(url,init);
};
test('Workers 규칙(redirect:error 미지원)에서도 뉴스·Gemini 호출이 실제로 나간다',async()=>{
  const st=new Map(),gateOp=async x=>aiBriefGateOp({get:async k=>structuredClone(st.get(k)),put:async(k,v)=>{st.set(k,structuredClone(v))}},x,T0);
  const hit={news:0,feeds:0,gemini:0};
  const fetchImpl=workersFetch(async url=>{if(String(url).startsWith('https://news.google.com/')){hit.news++;return new Response('<rss><item><title>합성 뉴스 제목</title></item></rss>',{status:200})}
    if(!String(url).startsWith('https://generativelanguage.googleapis.com/')){hit.feeds++;return new Response('',{status:404})}
    hit.gemini++;return new Response(JSON.stringify({candidates:[{content:{parts:[{text:'요약'}]}}]}),{status:200})});
  const r=await createAiMarketBrief({db:null,env:{GEMINI_API_KEY:FAKE_KEY},gateOp,fetchImpl,now:()=>T0}).generate();
  assert.equal(r.status,'ok',JSON.stringify(r));assert.equal(hit.news,2);assert.equal(hit.gemini,1);assert.equal(hit.feeds,3);assert.equal(r.brief.model,'gemini-3.5-flash-lite');
});

test('중계 모듈 전체에 redirect:\'error\'가 없다(호환 날짜 2026-11-01에서 보내기 전에 실패)',()=>{
  const fs=require('node:fs'),dir=path.join(__dirname,'../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker');
  for(const f of fs.readdirSync(dir).filter(x=>x.endsWith('.mjs')))assert.ok(!/redirect\s*:\s*['"]error['"]/.test(fs.readFileSync(path.join(dir,f),'utf8')),f);
});

test('생성: 키가 없으면 끄고, 있으면 공개 자료로 만들어 저장, 실패하면 저장본 유지',async()=>{
  const s=store();let t=T0;const now=()=>t;const gateOp=op=>aiBriefGateOp(s,op,now());
  const news='<rss><item><title>반도체 강세</title></item></rss>';
  let model=200;const f=async url=>!url.includes('generativelanguage')?new Response(url.startsWith('https://news.google.com/')?news:'',{status:200}):model===200?new Response(JSON.stringify({candidates:[{content:{parts:[{text:'요약 본문'}]}}]}),{status:200}):new Response('{}',{status:model});
  const off=await createAiMarketBrief({db:null,env:{},gateOp,fetchImpl:f,now}).generate();assert.equal(off.status,'off');assert.equal(off.reason,'KEY_MISSING');
  const ai=createAiMarketBrief({db:null,env:{GEMINI_API_KEY:FAKE_KEY},gateOp,fetchImpl:f,now});
  const ok=await ai.generate();assert.equal(ok.status,'ok');assert.equal(ok.brief.text,'요약 본문');assert.equal(ok.brief.counts.news,1);assert.equal(ok.count,1);
  assert.ok(!JSON.stringify(ok).includes(FAKE_KEY));
  const again=await ai.generate();assert.equal(again.status,'skipped');assert.equal(again.reason,'CACHED');assert.equal(again.brief.text,'요약 본문');
  t=Date.parse('2026-12-21T10:40:00+09:00');model=500;
  const fail=await ai.generate();assert.equal(fail.status,'failed');assert.equal(fail.brief.text,'요약 본문');
  assert.equal((await ai.latest()).brief.text,'요약 본문');
});

test('중계 시간 예산: 남은 시간이 4초 안이면 Gemini를 부르지 않고 TIMEOUT으로 돌려준다',async()=>{
  const st=new Map(),gateOp=async x=>aiBriefGateOp({get:async k=>structuredClone(st.get(k)),put:async(k,v)=>{st.set(k,structuredClone(v))}},x,T0);
  let called=0;const fetchImpl=async url=>{if(String(url).includes('generativelanguage'))called++;return new Response('<rss><item><title>합성 뉴스 제목</title></item></rss>',{status:200})};
  const db={prepare:()=>({bind(){return this},all:async()=>({results:[]}),first:async()=>null})};
  const ai=createAiMarketBrief({db,env:{GEMINI_API_KEY:FAKE_KEY},gateOp,fetchImpl,now:()=>T0,deadline:T0+3000});
  const r=await ai.generate();
  assert.equal(called,0);assert.equal(r.reason,'TIMEOUT',JSON.stringify(r));
});

test('출력 한도(MAX_TOKENS)로 잘린 글은 완성본으로 내지 않고 다른 모델로, 둘 다 잘리면 TRUNCATED',async()=>{
  const ok=t=>({ok:true,status:200,json:async()=>({candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:t}]}}]})});
  const seen=[];let r=await callGemini({key:FAKE_KEY,input:'x',fetchImpl:async u=>{seen.push(u);return ok('지금 장 한 줄\n- 반도체가')}});
  assert.equal(seen.length,2);assert.deepEqual({status:r.status,reason:r.reason,http:r.http},{status:'failed',reason:'TRUNCATED',http:200});
  let n=0;r=await callGemini({key:FAKE_KEY,input:'x',fetchImpl:async()=>n++?{ok:true,status:200,json:async()=>({candidates:[{finishReason:'STOP',content:{parts:[{text:'완성'}]}}]})}:ok('잘린')});
  assert.equal(r.status,'ok');assert.equal(r.text,'완성');assert.equal(r.model,'gemini-3.6-flash');
});
test('응답 본문을 받다가 시간이 끝나면 FORMAT이 아니라 TIMEOUT, 깨진 JSON은 FORMAT',async()=>{
  const te=()=>Object.assign(new Error('t'),{name:'TimeoutError'});
  let r=await callGemini({key:FAKE_KEY,input:'x',fetchImpl:async()=>({ok:true,status:200,json:async()=>{throw te()}})});
  assert.equal(r.reason,'TIMEOUT');
  r=await callGemini({key:FAKE_KEY,input:'x',fetchImpl:async()=>({ok:true,status:200,json:async()=>{throw new SyntaxError('bad')}})});
  assert.equal(r.reason,'FORMAT');
});
test('RSS는 정한 건수가 모이면 그만 읽고 나머지를 버린다(처리시간 절약), 제목 결과는 전과 같다',async()=>{
  const item=i=>'<item><title>제목 '+i+'</title><pubDate>Mon, 21 Dec 2026 01:00:00 GMT</pubDate><description>'+'x'.repeat(2000)+'</description></item>';
  const xml='<rss><channel>'+Array.from({length:200},(_,i)=>item(i)).join('')+'</channel></rss>',enc=new TextEncoder().encode(xml);
  let pulled=0,cancelled=false;
  const res=new Response(new ReadableStream({pull(c){if(pulled*4096>=enc.length){c.close();return}c.enqueue(enc.slice(pulled*4096,++pulled*4096))},cancel(){cancelled=true}},{highWaterMark:0}));
  const text=await readRss(res);
  assert.ok(cancelled,'나머지는 취소');assert.ok(pulled*4096<enc.length/4,'본문 일부만 읽음: '+pulled);
  assert.deepEqual(M.rssArticles(text,{max:12}).map(x=>x.t),M.rssArticles(xml,{max:12}).map(x=>x.t));
  // 스트림이 없는 상대(text만)도 그대로
  assert.equal(await readRss({text:async()=>'a'.repeat(500000)}).then(t=>t.length),400000);
});
