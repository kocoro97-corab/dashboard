/* ===== themes.js: 주도 테마 & 강도판 (거래대금·거래량·상승률 종합) ===== */
const TH_API='https://stock.naver.com/api/domestic/market/theme/';
// Verified public list response: {groups:[{no,name,changeRate,...}]}.
const TH_LIST_URL='https://m.stock.naver.com/api/stocks/theme?page=1&pageSize=100';
// Naver lists more than 100 themes (263 on 2026-12-10). The list is only verified when every
// page is read, so pages 2..N (at most TH_LIST_MAX_PAGES) are read and joined in order.
const TH_LIST_MAX_PAGES=5;
const TH_LIST_PAGE_URL=n=>'https://m.stock.naver.com/api/stocks/theme?page='+n+'&pageSize=100';
async function themeListDoc(options){
  const first=await getJSON(TH_LIST_URL,options),total=Number(first?.totalCount);
  if(!first||!Array.isArray(first.groups)||!Number.isInteger(total)||total<=first.groups.length||first.groups.length!==100)return first;
  const pages=Math.ceil(total/100);
  if(pages>TH_LIST_MAX_PAGES)return first;
  const readRest=()=>Promise.all(Array.from({length:pages-1},(_,i)=>getJSON(TH_LIST_PAGE_URL(i+2),options)));
  const valid=(docs,t)=>!docs.some((d,i)=>!Array.isArray(d?.groups)||Number(d.totalCount)!==t||(i<pages-2?d.groups.length!==100:!d.groups.length));
  const rest=await readRest();
  if(!valid(rest,total))return first;
  const groups=[first.groups,...rest.map(d=>d.groups)].flat(),key=g=>String(g?.no??g?.groupNo??'');
  if(new Set(groups.map(key)).size===total)return {...first,groups,pagesRead:pages};
  // The list is ordered by live change rate, so a theme can move across a page boundary
  // between page reads (one duplicated, one missed). Read the pages once more and merge
  // by theme number, keeping the latest entry; verification still requires every theme.
  const again=[await getJSON(TH_LIST_URL,options),...await readRest()];
  if(!valid(again.slice(1),total)||!Array.isArray(again[0]?.groups)||Number(again[0].totalCount)!==total)return {...first,groups,pagesRead:pages};
  const merged=new Map();
  for(const g of [...groups,...again.flatMap(d=>d.groups)])if(key(g))merged.set(key(g),g);
  if(merged.size!==total)return {...first,groups,pagesRead:pages};
  const order=again.flatMap(d=>d.groups).map(key),rank=new Map(order.map((k,i)=>[k,i]));
  const union=[...merged.values()].sort((x,y)=>(rank.get(key(x))??1e9)-(rank.get(key(y))??1e9));
  return {...again[0],groups:union,pagesRead:pages*2-1,merged:true};
}
const TH_CAND=12,TH_TOP=6;
const TH_CACHE_MS=10*60*1000;   // 자동 갱신 아님: 설정 저장 등으로 곧바로 다시 불릴 때 재수신을 막는 캐시 (↻ 버튼은 THM_AT=0 으로 무시)
// Whole-list breadth and edges from the same list read (no extra request), for the home heatmap.
let THM_LIST=null;
// THM_PARTIAL: 일부 테마 구성종목만 받은 경우, 받은 테마만 따로 둔다(TOP20 화면이 빈칸 대신 쓰도록). 순위 확정치 아님.
let THM_PARTIAL=null;
let THM=[],THM_MSG='',THM_BUSY=false,THM_AT=0,THM_SCOPE=null,THM_RUN=0,THM_PREVIEW=[],THM_COMPLETE_READ=null,THM_STATUS=null,THM_RECOVERY=null;

const sm=a=>a.reduce((s,x)=>s+(x||0),0);
const escA=v=>esc(v).replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const dbg=(l,o)=>{NET.log.push('테마 응답 필드 수: '+(o&&typeof o==='object'?Object.keys(o).length:0));if(NET.log.length>30)NET.log.shift()};
const fv=(o,names,re)=>{
  if(!o)return null;
  for(const n of names){const v=o[n];if(v!=null&&typeof v!=='object')return v}
  if(re)for(const k in o){const v=o[k];if(re.test(k)&&v!=null&&typeof v!=='object')return v}
  return null;
};
const rowsOf=j=>{
  if(Array.isArray(j))return j;
  if(!j||typeof j!=='object')return [];
  for(const k of ['stocks','stockList','groups','themes','themeList','items','list','datas','data','result','contents']){
    const v=j[k];
    if(Array.isArray(v))return v;
    if(v&&typeof v==='object'){const r=rowsOf(v);if(r.length)return r}
  }
  for(const v of Object.values(j)){if(Array.isArray(v)&&v.length&&typeof v[0]==='object')return v}
  return [];
};
const RATE_RE=/(fluct|change).*(ratio|rate)/i;
function parseTheme(o){return{
  no:fv(o,['no','themeNo','categoryNo','themeId','id'],/(^no$|No$|Id$)/),
  name:String(fv(o,['name','themeName','categoryName','title'],/name/i)||''),
  rate:nsgn(o,nnum(fv(o,['changeRate','fluctuationsRatio','fluctuationRate'],RATE_RE)))}}
function parseStock(o){
  const code=String(fv(o,['itemCode','stockCode','code','symbolCode'],/code$/i)||'');
  return{code:code,price:nnum(o.closePrice),observedAt:typeof o.localTradedAt==='string'?o.localTradedAt:null,
    name:String(fv(o,['stockName','itemName','name'],/name/i)||code),
    rate:nsgn(o,nnum(fv(o,['fluctuationsRatio','changeRate','fluctuationRate'],RATE_RE))),
    val:nnum(fv(o,['accumulatedTradingValue','tradingValue','accumulatedTradingAmount','amount'],/(trading|accum).*(value|amount)/i)),
    vol:nnum(fv(o,['accumulatedTradingVolume','tradingVolume','volume'],/(trading|accum).*volume/i))}}
async function pool(items,n,fn){
  let i=0;
  await Promise.all(Array.from({length:n},async()=>{
    while(i<items.length){const t=items[i++];try{await fn(t)}catch(e){}}
  }));
}
const TH_STOCK_URLS=no=>[
  'https://m.stock.naver.com/api/stocks/theme/'+no+'?page=1&pageSize=100',
  TH_API+no+'/stocklist?marketType=ALL&orderType=priceTop&startIdx=0&pageSize=100'
];
let TH_URL_IDX=0;   // 성공한 주소 번호를 기억해 다음부터 먼저 시도
async function themeStocks(no,logIt){
  const urls=TH_STOCK_URLS(no);
  for(let k=0;k<urls.length;k++){
    const i=(TH_URL_IDX+k)%urls.length;
    const data=await getJSON(urls[i],{sharedPublic:true,sharedTag:'sectors'}),raw=rowsOf(data);
    const rows=raw.map(parseStock).filter(r=>/^[0-9][0-9A-Z]{5}$/.test(r.code)&&r.name&&r.rate!=null);
    if(logIt){
      if(raw[0])dbg('테마종목(주소'+(i+1)+')',raw[0]);
      NET.log.push('테마종목 주소'+(i+1)+': 원본 '+raw.length+'행 · 사용 '+rows.length+'행');
      if(NET.log.length>30)NET.log.shift();
    }
    // 같은 종목은 공용 현재가 하나로 맞춘다(다른 화면에서 더 새로 받은 값이 있으면 그 값).
    try{window.MYInvestQuoteHubV1?.align?.(rows,'N')}catch(e){}
    if(rows.length){TH_URL_IDX=i;const total=data?.totalCount,id=data?.groupInfo?.no??data?.themeInfo?.no;return {rows,complete:rows.length===raw.length&&(id==null||String(id)===String(no))&&(total==null||Number(total)===raw.length)}}
  }
  return {rows:[],complete:false};
}
const prank=(list,f)=>{const v=list.map(f);return v.map(x=>list.length>1?v.filter(y=>y<x).length/(list.length-1):1)};

async function fetchTopThemes({maxAge=TH_CACHE_MS,force=false,scopeKey=null}={}){
  const session=LS('invest_session_token');
  if(THM_SCOPE!==session){
    THM=[];THM_AT=0;THM_COMPLETE_READ=null;THM_STATUS=null;THM_RECOVERY=null;THM_BUSY=false;THM_LIST=null;THM_PARTIAL=null;
  }
  if(THM_BUSY)return;
  if(!force&&THM_STATUS?.kind==='ready'&&THM.length&&Date.now()-THM_AT<maxAge)return true;
  THM_BUSY=true;THM_SCOPE=session;THM_PREVIEW=[];const run=++THM_RUN,startedAt=Date.now();
  const current=()=>session===LS('invest_session_token')&&run===THM_RUN;
  const old=THM_RECOVERY;
  const recovering=scopeKey&&old?.scopeKey===scopeKey&&startedAt>=old.startedAt&&startedAt-old.startedAt<maxAge;
  let receiptAt=recovering?old.startedAt:startedAt;
  THM_STATUS={kind:'loading',rows:[]};$('thS').textContent='테마 분석 중...';
  function finish(kind,rows=[],reason=''){
    if(!current())return false;
    THM_STATUS={kind,rows};
    const holding=THM.length?' · 이전 수신 자료 유지':'';
    THM_MSG=kind==='partial'?'테마 구성종목 일부 수신 실패 · 순위 미확정'+holding:
      kind==='failed'?(reason||'테마 데이터 수신 실패')+holding:'';
    return kind==='ready'||kind==='partial';
  }
  try{
    const doc=recovering?old.doc:await themeListDoc({sharedPublic:true,sharedTag:'sectors'}),raw=rowsOf(doc);
    if(!current())return false;
    dbg('테마목록',raw[0]);
    const all=raw.map(parseTheme).filter(t=>/^\d{1,6}$/.test(String(t.no))&&t.name&&Number.isFinite(t.rate));
    const listVerified=Array.isArray(doc?.groups)&&doc.groups===raw&&raw.length===all.length&&
       new Set(all.map(t=>String(t.no))).size===all.length&&
       (doc.totalCount==null||Number(doc.totalCount)===raw.length);
    if(!all.length){THM_RECOVERY=null;return finish('failed')}
    if(listVerified||all.length>=100){
      const byRate=all.slice().sort((a,b)=>b.rate-a.rate),edge=t=>Object.freeze({no:String(t.no),name:t.name,rate:t.rate});
      THM_LIST=Object.freeze({total:all.length,up:all.filter(t=>t.rate>0).length,down:all.filter(t=>t.rate<0).length,verified:listVerified,at:Date.now(),
        top:Object.freeze(byRate.slice(0,12).map(edge)),bottom:Object.freeze(byRate.slice(-6).reverse().map(edge)),all:Object.freeze(byRate.map(edge))});
    }
    const cand=all.filter(t=>t.rate>0).sort((a,b)=>b.rate-a.rate).slice(0,TH_CAND);
    THM_PREVIEW=cand.map(t=>({name:t.name,rate:t.rate}));
    renderThemes();
    if(typeof window!=='undefined'&&typeof window.dispatchEvent==='function'&&typeof window.Event==='function')
      window.dispatchEvent(new window.Event('myinvest:theme-preview'));
    if(!cand.length){
      THM_RECOVERY=null;
      if(!listVerified)return finish('failed');
      THM=[];THM_AT=Date.now();THM_COMPLETE_READ=null;
      finish('ready');THM_MSG='현재 상승 중인 테마가 없습니다.';return true;
    }
    const done=recovering?new Map(old.done):new Map();
    await pool(cand,4,async t=>{
      const key=String(t.no);
      if(!done.has(key)){
        const {rows,complete}=await themeStocks(t.no,t===cand[0]);
        if(complete&&new Set(rows.map(r=>r.code)).size===rows.length)done.set(key,rows);
      }
      const rs=done.get(key)||[];
      t.rows=rs;t.complete=done.has(key);t.val=sm(rs.map(r=>r.val));t.vol=sm(rs.map(r=>r.vol));
    });
    if(!current())return false;
    if(!listVerified||!cand.every(t=>t.complete)){
      THM_RECOVERY=scopeKey&&listVerified?{scopeKey,startedAt:receiptAt,doc,done}:null;
      const got=cand.filter(t=>t.complete&&t.rows.length);
      THM_PARTIAL=got.length?Object.freeze({at:Date.now(),total:cand.length,rows:Object.freeze(got.map(t=>Object.freeze({no:String(t.no),name:t.name,rate:t.rate,val:t.val,vol:t.vol,rows:Object.freeze(t.rows.slice())})))}):THM_PARTIAL;
      return finish('partial',cand.map(t=>({name:t.name,rate:t.rate,complete:t.complete})));
    }
    THM_RECOVERY=null;
    const rr=prank(cand,t=>t.rate),rv=prank(cand,t=>t.val||0),rq=prank(cand,t=>t.vol||0),tot=sm(cand.map(t=>t.val));
    cand.forEach((t,i)=>{t.sc=Math.round(100*(.35*rr[i]+.45*rv[i]+.2*rq[i]));t.share=tot?t.val/tot*100:null});
    const top=cand.sort((a,b)=>b.sc-a.sc||b.rate-a.rate).slice(0,TH_TOP);
    top.forEach(t=>{
      t.top=Object.freeze(t.rows.slice().sort((a,b)=>b.rate-a.rate).slice(0,5));
      t.rows.forEach(Object.freeze);Object.freeze(t.rows);Object.freeze(t);
    });
    Object.freeze(top);
    THM=top;THM_AT=Date.now();THM_COMPLETE_READ={rows:top,startedAt:receiptAt,received:THM_AT};THM_PARTIAL=null;
    // 그날 테마 요약(거래대금 합계·대장주)을 30분에 한 번 서버에 저장. 실패해도 화면과 무관.
    // 화면 조회와 겹치지 않게 1분 뒤 가장 최근 결과로 한 번만 보낸다(백그라운드 쓰기).
    try{const g=globalThis;if(g.MYInvestStockStoreV1&&typeof g.setTimeout==='function'){g.clearTimeout(g.__myInvestThemeSaveTimer);g.__myInvestThemeSaveTimer=g.setTimeout(()=>{try{g.MYInvestStockStoreV1?.shared?.saveThemes?.(THM,{at:THM_COMPLETE_READ?.startedAt})?.catch?.(()=>{})}catch(e){}},60000)}}catch(e){}
    $('thS').textContent=(openKR()?'장중':'장마감')+' · 상승률·거래대금·거래량 종합 · '+new Date().toLocaleTimeString('ko-KR');
    return finish('ready');
  }catch(e){
    return finish('failed',[],'테마 분석 중 오류가 발생했습니다.');
  }finally{
    if(run===THM_RUN){THM_BUSY=false;THM_PREVIEW=[];if(current()){if(THM_MSG)$('thS').textContent=THM_MSG;renderThemes()}}
  }
}

function renderThemes(){
  const box=$('themes');
  if(!THM.length){box.innerHTML='<div class="card mini">'+(THM_MSG||'테마 불러오는 중...')+'</div>';return}
  const my={};H.forEach(r=>{if(isKR(r[7]||'')){const q=Q[r[7]];my[r[7]]=q?(q.p/r[3]-1)*100:r[6]}});
  box.innerHTML=THM.map(t=>{
    const rows=(t.top||[]).map((r,i)=>{
      const m=my[r.code];
      return `<div class="kr" style="cursor:pointer;padding:3px 0" data-code="${escA(r.code)}" data-name="${escA(r.name)}"><span>${i+1}. ${esc(r.name)}${m!=null?`<b style="font-size:9px;color:var(--amber);margin-left:4px">[보유 ${m>=0?'+':''}${m.toFixed(1)}%]</b>`:''}</span><b class="${r.rate>=0?'up':'down'}">${r.rate>=0?'+':''}${r.rate.toFixed(2)}%</b></div>`;
    }).join('');
    return `<div class="card"><div class="cl"><b>${esc(t.name)}</b><span>강도 ${t.sc} · 테마 +${t.rate.toFixed(2)}%</span></div><div class="bar" style="margin-bottom:4px"><i style="width:${t.sc}%"></i></div><div class="mini" style="margin-bottom:4px">${t.share!=null?'거래대금 비중 '+t.share.toFixed(0)+'%':''}</div>${rows||'<div class="mini">종목 불러오기 실패</div>'}</div>`;
  }).join('');
}
$('themes').addEventListener('click',e=>{const d=e.target.closest('[data-code]');if(d)showQ(d.dataset.code,d.dataset.name,'')});
