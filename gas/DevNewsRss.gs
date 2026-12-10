/* MY INVEST V2 — DEV ONLY: Google News RSS read through the isolated TEST GAS.
 * Approved 2026-12-10: Google News answers the Cloudflare relay with intermittent 429/503,
 * so the development relay asks this GAS (UrlFetchApp) instead.
 * Off unless the TEST GAS script property MYINVEST_DEV_NEWS_RSS is 'true', or the TEST-only file
 * DevNewsRssSwitch defines devNewsRssSwitch_() returning true and the property is unset. The
 * production bundle (tools/security_patch.py) does not include this file.
 * Only the fixed public queries below are fetched. No token, user or response text is logged.
 */
function createDevNewsRssReader_(deps){
  'use strict';
  const QUERIES=['(삼성전자 OR SK하이닉스 OR 한미반도체 OR 알테오젠) when:2d','코스피 OR 증시 OR 나스닥 when:2d'];
  const MAX_CHARS=1500000,CACHE_CHARS=90000,CACHE_SECONDS=300;
  const error=(code,extra)=>Object.assign({success:false,code,layer:'gas'},extra||{});
  const hex=bytes=>bytes.map(n=>('0'+(n&255).toString(16)).slice(-2)).join('');
  // On when the property is 'true', or when the TEST-only switch file says so and the property
  // is not 'false' (the Apps Script API cannot set properties; 'false' always turns it off).
  function enabled(){
    let value=null;
    try{value=deps.properties().getProperty('MYINVEST_DEV_NEWS_RSS')}catch(e){return false}
    if(value==='true')return true;
    if(value!==null&&value!==undefined)return false;
    try{return typeof deps.switchOn==='function'&&deps.switchOn()===true}catch(e){return false}
  }
  function read(body){
    if(!enabled())return error('DEV_NEWS_DISABLED');
    const keys=Object.keys(body||{}).filter(k=>k!=='token'&&k!=='stagingBinding').sort().join(',');
    if(keys!=='action,q'||body.action!=='devNewsRss')return error('DEV_NEWS_BAD_REQUEST');
    if(QUERIES.indexOf(body.q)<0)return error('DEV_NEWS_QUERY_DENIED');
    const key='dev-news-rss-v1:'+hex(deps.Utilities.computeDigest(deps.Utilities.DigestAlgorithm.SHA_256,body.q,deps.Utilities.Charset.UTF_8));
    let cache=null;
    try{cache=deps.cache()}catch(e){cache=null}
    if(cache){
      try{
        const hit=cache.get(key);
        if(typeof hit==='string'&&hit){const v=JSON.parse(hit);if(v&&typeof v.body==='string'&&Number.isFinite(v.fetchedAt))return {success:true,body:v.body,fetchedAt:v.fetchedAt,cached:true}}
      }catch(e){}
    }
    const url='https://news.google.com/rss/search?q='+encodeURIComponent(body.q)+'&hl=ko&gl=KR&ceid=KR:ko';
    let response;
    try{
      response=deps.UrlFetchApp.fetch(url,{method:'get',muteHttpExceptions:true,followRedirects:false,
        headers:{Accept:'application/rss+xml, application/xml;q=0.9, */*;q=0.1'}});
    }catch(e){return error('DEV_NEWS_NETWORK')}
    const status=response.getResponseCode();
    if(status!==200)return error('DEV_NEWS_UPSTREAM_HTTP',{upstreamHttp:Number.isInteger(status)?status:null});
    let text;
    try{text=response.getContentText('UTF-8')}catch(e){return error('DEV_NEWS_UNREADABLE')}
    if(typeof text!=='string'||!text||text.length>MAX_CHARS)return error('DEV_NEWS_SIZE');
    if(!/^\s*(?:<\?xml[^>]*\?>\s*)?<rss[\s>]/.test(text))return error('DEV_NEWS_NOT_RSS');
    const fetchedAt=deps.now();
    if(cache&&text.length<=CACHE_CHARS){try{cache.put(key,JSON.stringify({body:text,fetchedAt}),CACHE_SECONDS)}catch(e){}}
    return {success:true,body:text,fetchedAt,cached:false};
  }
  return Object.freeze({enabled,read,queries:()=>QUERIES.slice()});
}
function devNewsRssSwitchOn_(){return typeof devNewsRssSwitch_==='function'&&devNewsRssSwitch_()===true}
function devNewsRssEnabled_(){
  try{return createDevNewsRssReader_({properties:()=>PropertiesService.getScriptProperties(),switchOn:devNewsRssSwitchOn_}).enabled()}catch(e){return false}
}
function devNewsRssRead_(body){
  // The doPost caller has already required a valid session that needs no password change.
  try{return createDevNewsRssReader_({
    properties:()=>PropertiesService.getScriptProperties(),
    cache:()=>CacheService.getScriptCache(),switchOn:devNewsRssSwitchOn_,
    UrlFetchApp:UrlFetchApp,Utilities:Utilities,now:()=>Date.now()
  }).read(body)}
  catch(e){return {success:false,code:'DEV_NEWS_READ_FAILED',layer:'gas'}}
}
