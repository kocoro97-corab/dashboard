'use strict';
// Synthetic: the TEST GAS Google News reader. No Google, GAS or network access.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const code=fs.readFileSync('gas/DevNewsRss.gs','utf8');
const Q='코스피 OR 증시 OR 나스닥 when:2d',RSS='<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>t</title></channel></rss>';
function fixture({enabled='true',status=200,body=RSS,throws=false,switchOn}={}){
 const state={fetches:[],puts:0,store:new Map()};
 const Utilities={DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},
  computeDigest:(_,text)=>[...crypto.createHash('sha256').update(Buffer.from(text,'utf8')).digest()].map(n=>n>127?n-256:n)};
 const cache={get:k=>state.store.get(k)??null,put:(k,v,s)=>{assert.equal(s,300);state.puts++;state.store.set(k,v)}};
 const UrlFetchApp={fetch:(url,opt)=>{state.fetches.push({url,opt});if(throws)throw new Error('net');return {getResponseCode:()=>status,getContentText:()=>body}}};
 const ctx=vm.createContext({});vm.runInContext(code,ctx,{filename:'gas/DevNewsRss.gs'});
 const reader=ctx.createDevNewsRssReader_({properties:()=>({getProperty:k=>k==='MYINVEST_DEV_NEWS_RSS'?enabled:null}),cache:()=>cache,UrlFetchApp,Utilities,now:()=>1765400000000,switchOn});
 return {reader,state};
}
const ask=(extra={})=>({action:'devNewsRss',q:Q,token:'a'.repeat(64),...extra});

test('off unless the TEST GAS property is exactly true',()=>{
 for(const value of [null,'TRUE','1','']){const {reader,state}=fixture({enabled:value});assert.equal(reader.read(ask()).code,'DEV_NEWS_DISABLED');assert.equal(state.fetches.length,0)}
});
test('the TEST-only switch enables it only while the property is unset',()=>{
 assert.equal(fixture({enabled:null,switchOn:()=>true}).reader.read(ask()).success,true);
 assert.equal(fixture({enabled:'false',switchOn:()=>true}).reader.read(ask()).code,'DEV_NEWS_DISABLED');
 assert.equal(fixture({enabled:null,switchOn:()=>'yes'}).reader.read(ask()).code,'DEV_NEWS_DISABLED');
 assert.equal(fixture({enabled:null,switchOn:()=>{throw new Error('x')}}).reader.read(ask()).code,'DEV_NEWS_DISABLED');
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
 const big=fixture({body:'<rss version="2.0">'+'x'.repeat(100000)+'</rss>'});assert.equal(big.reader.read(ask()).success,true);assert.equal(big.state.puts,0,'too large for CacheService');
});
test('Security.gs routes the action only after the session checks and flags appVersion',()=>{
 const sec=fs.readFileSync('gas/Security.gs','utf8');
 const route=sec.indexOf("if(action==='devNewsRss')"),session=sec.indexOf('if(!session)return'),password=sec.indexOf('if(session.p)return');
 assert.ok(route>session&&route>password&&session>0&&password>0);
 assert.match(sec,/typeof devNewsRssEnabled_==='function'&&devNewsRssEnabled_\(\)\?\{developmentNewsRss:1\}:\{\}/);
 assert.ok(!fs.readFileSync('tools/security_patch.py','utf8').includes('DevNewsRss'),'never in the production bundle');
});
