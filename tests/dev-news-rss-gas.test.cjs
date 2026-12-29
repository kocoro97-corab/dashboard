'use strict';
// Synthetic: the TEST GAS Google News reader. No Google, GAS or network access.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),zlib=require('node:zlib');
const code=fs.readFileSync('gas/DevNewsRss.gs','utf8');
const Q='코스피 OR 증시 OR 나스닥 when:2d',RSS='<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>t</title></channel></rss>';
const signed=buf=>[...buf].map(n=>n>127?n-256:n),unsigned=bytes=>Buffer.from(bytes.map(n=>n&255));
// Byte-faithful stand-ins for the Apps Script Blob/Utilities calls used by the reader.
const blob=buf=>({getBytes:()=>signed(buf),getDataAsString:cs=>{assert.equal(cs,'UTF-8');return buf.toString('utf8')}});
function fixture({enabled='true',status=200,body=RSS,throws=false,now=1765400000000,gzip=true}={}){
 const state={fetches:[],puts:0,store:new Map(),now,gzipCalls:0};
 const Utilities={DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},
  computeDigest:(_,text)=>signed(crypto.createHash('sha256').update(Buffer.from(text,'utf8')).digest()),
  newBlob:(data,type)=>{assert.ok(['application/rss+xml','application/x-gzip'].includes(type));return blob(typeof data==='string'?Buffer.from(data,'utf8'):unsigned(data))},
  gzip:b=>{state.gzipCalls++;if(!gzip)throw new Error('gzip');return blob(zlib.gzipSync(unsigned(b.getBytes())))},
  ungzip:b=>blob(zlib.gunzipSync(unsigned(b.getBytes()))),
  base64Encode:bytes=>unsigned(bytes).toString('base64'),base64Decode:text=>signed(Buffer.from(text,'base64'))};
 const cache={get:k=>state.store.get(k)??null,put:(k,v,s)=>{assert.equal(s,300);assert.ok(v.length<=100000,'CacheService value limit');state.puts++;state.store.set(k,v)}};
 const UrlFetchApp={fetch:(url,opt)=>{state.fetches.push({url,opt});if(throws)throw new Error('net');return {getResponseCode:()=>status,getContentText:()=>body}}};
 const ctx=vm.createContext({});vm.runInContext(code,ctx,{filename:'gas/DevNewsRss.gs'});
 const reader=ctx.createDevNewsRssReader_({properties:()=>({getProperty:k=>k==='MYINVEST_DEV_NEWS_RSS'?enabled:null}),cache:()=>cache,UrlFetchApp,Utilities,now:()=>state.now});
 return {reader,state};
}
const ask=(extra={})=>({action:'devNewsRss',q:Q,token:'a'.repeat(64),...extra});

test('off unless the TEST GAS property is exactly true',()=>{
 for(const value of [null,'TRUE','1','']){const {reader,state}=fixture({enabled:value});assert.equal(reader.read(ask()).code,'DEV_NEWS_DISABLED');assert.equal(state.fetches.length,0)}
});
test('only the fixed public queries and exact keys are fetched',()=>{
 const {reader,state}=fixture();
 assert.equal(reader.read(ask({q:'anything else'})).code,'DEV_NEWS_QUERY_DENIED');
 assert.equal(reader.read(ask({url:'https://evil.example/'})).code,'DEV_NEWS_BAD_REQUEST');
 assert.equal(reader.read({action:'other',q:Q}).code,'DEV_NEWS_BAD_REQUEST');
 assert.equal(state.fetches.length,0);
 assert.equal(reader.read(ask({stagingBinding:'b'.repeat(64)})).success,true);
 const {url,opt}=state.fetches[0];
 assert.equal(url,'https://news.google.com/rss/search?q='+encodeURIComponent(Q)+'&hl=ko&gl=KR&ceid=KR:ko');
 assert.equal(opt.followRedirects,false);assert.equal(opt.muteHttpExceptions,true);
});
test('success is cached for five minutes and served without a second fetch',()=>{
 const {reader,state}=fixture();
 const first=reader.read(ask());assert.deepEqual({...first},{success:true,body:RSS,fetchedAt:1765400000000,cached:false});
 const second=reader.read(ask());assert.equal(second.cached,true);assert.equal(second.body,RSS);
 assert.equal(state.fetches.length,1);assert.equal(state.puts,1);
});
test('upstream refusals keep the status and never cache',()=>{
 for(const status of [429,503,302]){const {reader,state}=fixture({status});const r=reader.read(ask());
  assert.equal(r.code,'DEV_NEWS_UPSTREAM_HTTP');assert.equal(r.upstreamHttp,status);assert.equal(state.puts,0);assert.equal('body' in r,false)}
 assert.equal(fixture({throws:true}).reader.read(ask()).code,'DEV_NEWS_NETWORK');
});
test('non-RSS or oversized bodies are refused',()=>{
 assert.equal(fixture({body:'<html>consent</html>'}).reader.read(ask()).code,'DEV_NEWS_NOT_RSS');
 assert.equal(fixture({body:''}).reader.read(ask()).code,'DEV_NEWS_SIZE');
 assert.equal(fixture({body:'<rss>'+'x'.repeat(1500001)}).reader.read(ask()).code,'DEV_NEWS_SIZE');
 const big=fixture({body:'<rss version="2.0">'+crypto.randomBytes(90000).toString('base64')+'</rss>'});assert.equal(big.reader.read(ask()).success,true);assert.equal(big.state.puts,0,'still too large after compression: not cached');
 assert.equal(big.reader.read(ask()).cached,false);assert.equal(big.state.fetches.length,2,'falls back to the existing read');
});
test('Security.gs routes the action only after the session checks and flags appVersion',()=>{
 const sec=fs.readFileSync('gas/Security.gs','utf8');
 const route=sec.indexOf("if(action==='devNewsRss')"),session=sec.indexOf('if(!session)return'),password=sec.indexOf('if(session.p)return');
 assert.ok(route>session&&route>password&&session>0&&password>0);
 assert.match(sec,/typeof devNewsRssEnabled_==='function'&&devNewsRssEnabled_\(\)\?\{developmentNewsRss:1\}:\{\}/);
 assert.ok(!fs.readFileSync('tools/security_patch.py','utf8').includes('DevNewsRss'),'never in the production bundle');
});

// ---- Phase 1: compressed cache ----
const aid=i=>['a','b','c'].map(x=>crypto.createHash('sha512').update(x+i).digest('base64url')).join('');
const item=i=>`<item><title>코스피 기사 ${i} - 매체${i%7}</title><link>https://news.google.com/rss/articles/CBMi${aid(i)}?oc=5</link><guid isPermaLink="false">CBMi${i}</guid><pubDate>Thu, 10 Dec 2026 0${i%10}:1${i%6}:00 GMT</pubDate><description>&lt;a href="https://news.google.com/rss/articles/CBMi${aid(i)}?oc=5" target="_blank"&gt;코스피 기사 ${i}&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;매체${i%7}&lt;/font&gt;</description><source url="https://media${i%7}.example.kr">매체${i%7}</source><media:content url="https://lh3.googleusercontent.com/proxy/${crypto.createHash("sha256").update("m"+i).digest("hex")}" medium="image"/></item>`;
const FEED='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>"코스피 OR 증시" - Google 뉴스</title>'+Array.from({length:100},(_,i)=>item(i)).join('')+'</channel></rss>';
test('a 100-item feed above the old 90k limit is compressed, cached and restored byte-for-byte',()=>{
 assert.ok(FEED.length>90000,'realistic size: live feeds measured 99,952 and 106,325 chars');
 const {reader,state}=fixture({body:FEED});
 const first=reader.read(ask());assert.equal(first.cached,false);assert.equal(state.puts,1);
 const stored=[...state.store.values()][0];assert.ok(stored.length<FEED.length/2,'compressed entry '+stored.length);
 state.now+=299000;const second=reader.read(ask());
 assert.equal(second.cached,true);assert.equal(second.body,FEED,'source, timestamps and text unchanged');assert.equal(second.fetchedAt,1765400000000,'original fetch time kept');
 assert.equal(state.fetches.length,1);
});
test('expired, tampered or undecodable entries are ignored and the feed is fetched again',()=>{
 const cases=[
  e=>({...e,fetchedAt:e.fetchedAt-301000}),
  e=>({...e,sha:'0'.repeat(64)}),
  e=>({...e,len:e.len+1}),
  e=>({...e,gz:Buffer.from('not gzip').toString('base64')}),
  e=>({...e,gz:zlib.gzipSync(Buffer.from('<html>consent</html>')).toString('base64'),len:20}),
  e=>({body:FEED,fetchedAt:e.fetchedAt}),
 ];
 for(const mutate of cases){
  const {reader,state}=fixture({body:FEED});reader.read(ask());const [k,v]=[...state.store.entries()][0];
  state.store.set(k,JSON.stringify(mutate(JSON.parse(v))));
  const r=reader.read(ask());assert.equal(r.cached,false);assert.equal(r.body,FEED);assert.equal(state.fetches.length,2);
 }
 const {reader,state}=fixture({body:FEED});reader.read(ask());const k=[...state.store.keys()][0];state.store.set(k,'{broken');
 assert.equal(reader.read(ask()).cached,false);
});
test('compression failure keeps the existing uncached read; cache outage never blocks news',()=>{
 const {reader,state}=fixture({body:FEED,gzip:false});
 assert.equal(reader.read(ask()).body,FEED);assert.equal(state.puts,0);assert.equal(reader.read(ask()).cached,false);assert.equal(state.fetches.length,2);
 const down=fixture({body:FEED});down.state.store={get(){throw new Error('down')},set(){},entries(){return [][Symbol.iterator]()}};
 assert.equal(down.reader.read(ask()).body,FEED);
});
test('old v1 plain entries are not read and the two queries never share an entry',()=>{
 const {reader,state}=fixture({body:FEED});
 assert.ok(!code.includes("'dev-news-rss-v1:'"));
 reader.read(ask());reader.read(ask({q:'(삼성전자 OR SK하이닉스 OR 한미반도체 OR 알테오젠) when:2d'}));
 assert.equal(state.fetches.length,2);assert.equal(state.store.size,2);
 for(const k of state.store.keys())assert.match(k,/^dev-news-rss-v2:[0-9a-f]{64}$/);
});

const W='../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/move-reasons.mjs',T0=Date.parse('2026-12-28T01:00:00Z');
test('stock searches: every query the relay can build is accepted, in both regions, without descriptions',async()=>{
 const {newsUrl,askOf}=await import(W),M=require('../js/move-reasons-v1.js'),p=['2026-08-20','2026-12-28'];
 const {reader,state}=fixture({now:T0,body:'<rss version="2.0"><channel><title>t</title><item><title>a</title><description>&lt;a&gt;x&lt;/a&gt;</description></item></channel></rss>'});
 let count=0;for(const [name,code,market] of [['가상전자','000010','KR'],['NAVER','035420','KR'],['KT&G','033780','KR'],['대상','001680','KR'],['Target Corporation','TGT','US'],['엔비디아','NVDA','US'],["Lowe's Companies Inc.",'LOW','US'],['Micron Technology Inc.','MU','US']]){
  const a=askOf(newsUrl(M.searchNames(name,code,market),p,code,market)),r=reader.read({action:'devNewsRss',q:a.q,stock:a.lang});assert.equal(r.success,true,a.q);assert.ok(!r.body.includes('description'));count++;
  const u=new URL(state.fetches.at(-1).url);assert.equal(u.origin+u.pathname,'https://news.google.com/rss/search');assert.equal(u.searchParams.get('q'),a.q);assert.equal(u.searchParams.get('hl'),a.lang==='en'?'en-US':'ko');
 }
 assert.equal(state.fetches.length,count);
});
test('stock searches: anything else is refused before a fetch, and answers are cached apart',()=>{
 const {reader,state}=fixture({now:T0}),tail=' after:2026-12-20 before:2026-12-29',read=(q,stock='ko',x={})=>reader.read({action:'devNewsRss',q,stock,...x});
 for(const q of ['가상전자'+tail,'"가상전자"','"가상전자" site:evil.example'+tail,'"a" OR "b"'+tail,'"가상전자" after:2025-01-01 before:2026-12-29','"가상전자" after:2026-12-29 before:2026-12-20','"가상전자" after:2026-12-20 before:2027-02-01','("a"'+tail,'"'+'가'.repeat(61)+'"'+tail,Q,['"가상전자"'+tail],null])assert.equal(read(q).code,'DEV_NEWS_QUERY_DENIED',String(q));
 for(const stock of ['kr','',null,1])assert.equal(read('"가상전자"'+tail,stock).code,'DEV_NEWS_BAD_REQUEST');assert.equal(read('"가상전자"'+tail,'ko',{url:'x'}).code,'DEV_NEWS_BAD_REQUEST');assert.equal(state.fetches.length,0);
 assert.equal(reader.read(ask({q:'"가상전자"'+tail})).code,'DEV_NEWS_QUERY_DENIED','the fixed form still takes only the fixed queries');
 assert.equal(read('"Synth"'+tail,'ko').cached,false);assert.equal(read('"Synth"'+tail,'en').cached,false);assert.equal(read('"Synth"'+tail,'en').cached,true);assert.equal(state.fetches.length,2);
 assert.match(fs.readFileSync('gas/Security.gs','utf8'),/devStockNewsEnabled_\(\)\?\{developmentStockNews:1\}/);
});
