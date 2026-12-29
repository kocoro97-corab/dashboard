/* MY INVEST V2 — DEV ONLY: Google News RSS read through the isolated TEST GAS.
 * Approved 2026-12-10: Google News answers the Cloudflare relay with intermittent 429/503,
 * so the development relay asks this GAS (UrlFetchApp) instead.
 * Off unless the TEST GAS script property MYINVEST_DEV_NEWS_RSS is exactly 'true'; the
 * production bundle (tools/security_patch.py) does not include this file.
 * Only the fixed public queries below, and stock searches built exactly like the relay's newsUrl()
 * (quoted names, one fixed word group, a date range of at most 140 days), are fetched.
 * The address, language and region are made here. No token, user, query or response text is logged.
 */
function createDevNewsRssReader_(deps){
  'use strict';
  const QUERIES=['(삼성전자 OR SK하이닉스 OR 한미반도체 OR 알테오젠) when:2d','코스피 OR 증시 OR 나스닥 when:2d'];
  // Phase 1 (approved 2026-12-11): bodies are gzip+base64 compressed so the ~100k-char feeds fit
  // one CacheService entry (100 KB limit). An entry that does not fit, or fails to restore and
  // verify (length + SHA-256 of the exact text), is ignored and the feed is fetched as before.
  const MAX_CHARS=1500000,CACHE_CHARS=95000,CACHE_SECONDS=300,CACHE_PREFIX='dev-news-rss-v2:';
  // Stock search (approved 2026-12-30): stock:'ko'|'en' picks one of two fixed regions.
  const REGION={ko:'&hl=ko&gl=KR&ceid=KR:ko',en:'&hl=en-US&gl=US&ceid=US:en'};
  const NAME='"[0-9A-Za-z가-힣][0-9A-Za-z가-힣 .&\'()\\-·+]{0,59}"',WORDS=' (주가 OR 특징주 OR 급등 OR 급락 OR 실적 OR 공시 OR 수주)';
  const TERMS=new RegExp('^(?:'+NAME+'|\\('+NAME+'(?: OR '+NAME+'){1,15}\\))$');
  const DATES=/ after:(\d{4}-\d\d-\d\d) before:(\d{4}-\d\d-\d\d)$/;
  function stockQuery(q){
    if(typeof q!=='string'||q.length>900)return false;
    const m=DATES.exec(q);if(!m)return false;
    const from=Date.parse(m[1]+'T00:00:00Z'),to=Date.parse(m[2]+'T00:00:00Z'),day=86400000;
    if(!(from<to)||to-from>140*day||to>deps.now()+4*day||from<deps.now()-140*day)return false;
    let terms=q.slice(0,m.index);if(terms.slice(-WORDS.length)===WORDS)terms=terms.slice(0,-WORDS.length);
    return TERMS.test(terms);
  }
  // The feed repeats every title as escaped HTML in <description>; the relay never reads it.
  const slim=text=>text.replace(/<description>[\s\S]*?<\/description>/g,'');
  const error=(code,extra)=>Object.assign({success:false,code,layer:'gas'},extra||{});
  const hex=bytes=>bytes.map(n=>('0'+(n&255).toString(16)).slice(-2)).join('');
  function enabled(){
    try{return deps.properties().getProperty('MYINVEST_DEV_NEWS_RSS')==='true'}catch(e){return false}
  }
  const sha=text=>hex(deps.Utilities.computeDigest(deps.Utilities.DigestAlgorithm.SHA_256,text,deps.Utilities.Charset.UTF_8));
  const isRss=text=>/^\s*(?:<\?xml[^>]*\?>\s*)?<rss[\s>]/.test(text);
  function store(cache,key,text,fetchedAt){
    try{
      const U=deps.Utilities,gz=U.base64Encode(U.gzip(U.newBlob(text,'application/rss+xml','rss.xml')).getBytes());
      const value=JSON.stringify({v:2,fetchedAt,len:text.length,sha:sha(text),gz});
      if(typeof gz==='string'&&gz&&value.length<=CACHE_CHARS){cache.put(key,value,CACHE_SECONDS);return true}
    }catch(e){}
    return false;
  }
  function restore(cache,key){
    try{
      const raw=cache.get(key);if(typeof raw!=='string'||!raw)return null;
      const v=JSON.parse(raw);
      if(!v||v.v!==2||typeof v.gz!=='string'||!v.gz||!Number.isFinite(v.fetchedAt)||!Number.isSafeInteger(v.len)||typeof v.sha!=='string')return null;
      if(v.fetchedAt>deps.now()+60000||deps.now()-v.fetchedAt>CACHE_SECONDS*1000)return null;
      const U=deps.Utilities,text=U.ungzip(U.newBlob(U.base64Decode(v.gz),'application/x-gzip','rss.gz')).getDataAsString('UTF-8');
      if(typeof text!=='string'||text.length!==v.len||text.length>MAX_CHARS||!isRss(text)||sha(text)!==v.sha)return null;
      return {body:text,fetchedAt:v.fetchedAt};
    }catch(e){return null}
  }
  function read(body){
    if(!enabled())return error('DEV_NEWS_DISABLED');
    const keys=Object.keys(body||{}).filter(k=>k!=='token'&&k!=='stagingBinding').sort().join(',');
    const stock=keys==='action,q,stock';
    if(!stock&&keys!=='action,q'||body.action!=='devNewsRss')return error('DEV_NEWS_BAD_REQUEST');
    if(stock&&body.stock!=='ko'&&body.stock!=='en')return error('DEV_NEWS_BAD_REQUEST');
    if(stock?!stockQuery(body.q):QUERIES.indexOf(body.q)<0)return error('DEV_NEWS_QUERY_DENIED');
    const key=CACHE_PREFIX+(stock?body.stock+':':'')+sha(body.q);
    let cache=null;
    try{cache=deps.cache()}catch(e){cache=null}
    if(cache){
      const hit=restore(cache,key);
      if(hit)return {success:true,body:hit.body,fetchedAt:hit.fetchedAt,cached:true};
    }
    const url='https://news.google.com/rss/search?q='+encodeURIComponent(body.q)+REGION[stock?body.stock:'ko'];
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
    if(!isRss(text))return error('DEV_NEWS_NOT_RSS');
    if(stock)text=slim(text);
    const fetchedAt=deps.now();
    if(cache)store(cache,key,text,fetchedAt);
    return {success:true,body:text,fetchedAt,cached:false};
  }
  return Object.freeze({enabled,read,queries:()=>QUERIES.slice()});
}
function devNewsRssEnabled_(){
  try{return PropertiesService.getScriptProperties().getProperty('MYINVEST_DEV_NEWS_RSS')==='true'}catch(e){return false}
}
// Same switch as above. A separate flag tells the relay that this version takes stock searches.
function devStockNewsEnabled_(){return devNewsRssEnabled_()}
function devNewsRssRead_(body){
  // The doPost caller has already required a valid session that needs no password change.
  try{return createDevNewsRssReader_({
    properties:()=>PropertiesService.getScriptProperties(),
    cache:()=>CacheService.getScriptCache(),
    UrlFetchApp:UrlFetchApp,Utilities:Utilities,now:()=>Date.now()
  }).read(body)}
  catch(e){return {success:false,code:'DEV_NEWS_READ_FAILED',layer:'gas'}}
}
