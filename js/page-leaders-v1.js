(function(root){
'use strict';
/* 시장주도 TOP20 menu (between 글로벌 시장 and 산업·테마).
 * Default list: top-theme constituents ranked by turnover / change / combined,
 * with leader-stock checks. Last chosen options are kept as a UI preference
 * only (no market data or account data is stored). Approved whole-market
 * rankings, when a host publishes them, stay in the existing movers panel. */
const PREF_KEY='myinvest_leaders_top20_v1';
const METRICS=Object.freeze({turnover:'거래대금',rate:'등락률',combined:'종합(등락률·거래대금)'});
const FILTERS=Object.freeze({all:'전체',up:'상승 종목',leader:'테마 대장주만',big:'거래대금 1천억↑',new20:'20일 신고가',new60:'60일 신고가',new52:'52주 신고가'});
// 52주는 한국 증시로 약 245거래일이다. 저장된 일봉이 이보다 적으면 '52주'라 하지 않고 며칠치인지 적는다.
const STATS_AGAIN=30*60000,YEAR_DAYS=245,yearName=days=>days>=YEAR_DAYS?'52주':days+'일';
const LAYOUTS=Object.freeze({cards:'카드형',table:'목록형'});
const BASES=Object.freeze({theme:'상위 테마 구성종목(당일)',krx:'거래대금 상위(장중 실시간·마감 후 KRX 확정치)'});
// 시장: 자동(장 시간)은 홈과 같은 규칙(한국 시간 07~21시 한국, 그 밖 미국). 전에 저장한 선택(mv 없음)은 자동으로 옮긴다.
const MARKETS=Object.freeze({AUTO:'자동',KR:'한국',US:'미국'});
const DEFAULTS=Object.freeze({market:'AUTO',metric:'turnover',filter:'all',usFilter:'all',layout:'cards',basis:'theme'});
const usApi=()=>root.MYInvestUsTopV1||null,US_FILTERS=()=>usApi()?.FILTERS||{all:'전체'};
// 한국 목록 선정 방식(화면 '선정 방식' 펼침).
const KR_METHOD=Object.freeze({
 theme:['후보: 네이버 국내 테마 중 오르는 테마 12개를 상승률·거래대금·거래량으로 점수 매긴 상위 6개 테마의 구성종목입니다. 한국 전체 종목 순위가 아닙니다.','대장주: 각 테마 안에서 거래대금이 가장 큰 종목입니다.'],
 krx:['후보: 장중에는 서버가 5분마다 쌓는 거래대금 상위 기록(전 영업일 거래대금 상위 100 + 관심 종목)과 오늘 상위 테마 구성종목, 장 마감 뒤 KRX가 확정치를 공개하면 코스피·코스닥 전 종목입니다.','종합 기준은 거래대금 상위 300 안에서 계산합니다.'],
 common:['거래대금: 원 단위 거래대금(원천이 원 단위를 주지 않으면 원천 단위 그대로)으로 정렬합니다.','종합: 후보 안에서 등락률 순위와 거래대금 순위를 0~1로 바꿔 평균한 점수입니다.','20·60일 신고가: 서버에 저장된 전 종목 일봉으로 전 영업일까지의 고가를 넘었는지 봅니다. 저장된 일봉이 60일보다 적으면 60일 신고가는 판정하지 않습니다.','52주 신고가: 저장된 전 종목 일봉(최대 250거래일)에서 기준일 고가가 가장 높은 종목입니다. 일봉이 245거래일에 못 미치는 동안에는 배지에 며칠치인지 적습니다. 새로 상장해 일봉이 모자란 종목은 판정하지 않습니다.','장중 신고가: 오늘 받은 현재가가 저장된 일봉의 최고가를 넘으면 마감을 기다리지 않고 \'장중\'을 붙여 표시합니다. 잠깐 넘었다가 내려온 종목은 표시하지 않습니다.','신고가는 모두 기준일 거래대금 상위 300종목만 판정합니다. 액면분할이나 병합처럼 주가 기준이 바뀐 종목은 틀릴 수 있습니다.','배지: 거래대금 1천억 원 이상, +10% 이상(장대양봉), +29% 이상(상한가권).']
});
const finite=v=>typeof v==='number'&&Number.isFinite(v);

function loadPrefs(storage){
 try{const v=JSON.parse(storage?.getItem(PREF_KEY)||'null');if(!v||typeof v!=='object')return {...DEFAULTS};
  const us=US_FILTERS();return {market:v.mv===2&&Object.hasOwn(MARKETS,v.market)?v.market:DEFAULTS.market,usFilter:Object.hasOwn(us,v.usFilter)?v.usFilter:DEFAULTS.usFilter,metric:Object.hasOwn(METRICS,v.metric)?v.metric:DEFAULTS.metric,
   filter:Object.hasOwn(FILTERS,v.filter)?v.filter:DEFAULTS.filter,layout:Object.hasOwn(LAYOUTS,v.layout)?v.layout:DEFAULTS.layout,basis:Object.hasOwn(BASES,v.basis)?v.basis:DEFAULTS.basis}}catch{return {...DEFAULTS}}
}
function savePrefs(storage,prefs){try{storage?.setItem(PREF_KEY,JSON.stringify({...prefs,mv:2}))}catch{}}
// 지금 보여 줄 시장(자동이면 장 시간으로 고른다).
function marketOf(prefs,date=new Date()){return prefs?.market==='US'||prefs?.market==='KR'?prefs.market:(root.HomeMarketPolicy?.regionAt?.(date)||'KR')}

// Flatten theme constituents, one entry per stock code with all its themes.
// live: 테마 시세가 지표 기준일보다 뒤인 오늘 장에서 받은 값인가(장중 신고가를 볼 수 있는가).
function rank(themes,{metric='turnover',filter='all'}={},radar=root.MYInvestLeaderRadarV1,stats,live=false){
 const byCode=flatten(themes,radar);if(live)for(const e of byCode.values())e.today=true;
 return {total:byCode.size,rows:order([...byCode.values()],{metric,filter},radar,stats)};
}
function flatten(themes,radar){
 const won=r=>radar?.amountWon?.(r)??null,byCode=new Map();
 for(const t of Array.isArray(themes)?themes:[]){
  const rows=Array.isArray(t?.rows)?t.rows.filter(r=>r&&r.code&&finite(r.rate)):[];
  const top=rows.slice().sort((a,b)=>(won(b)??b.val??-1)-(won(a)??a.val??-1))[0];
  for(const r of rows){
   const code=String(r.code),e=byCode.get(code)||{code,name:String(r.name||code),rate:r.rate,price:finite(r.price)?r.price:null,val:finite(r.val)?r.val:null,won:won(r),themes:[],leaderOf:[]};
   e.themes.push(String(t.name||''));if(top&&String(top.code)===code)e.leaderOf.push(String(t.name||''));
   byCode.set(code,e);
  }
 }
 return byCode;
}
// KRX 전 종목 일별 행 → 같은 순위 규칙. 테마 자료가 있으면 대장주·테마 이름을 붙인다.
function rankKrx(rows,themes,{metric='turnover',filter='all'}={},radar=root.MYInvestLeaderRadarV1,stats){
 const info=flatten(themes,radar);
 const list=(Array.isArray(rows)?rows:[]).filter(r=>r&&typeof r.code==='string'&&finite(r.rate)).map(r=>{const t=info.get(r.code);
  return {code:r.code,name:r.name,rate:r.rate,price:finite(r.close)?r.close:null,val:null,won:finite(r.value)?r.value:null,themes:t?t.themes:[r.venue==='KOSDAQ'?'코스닥':'코스피'],leaderOf:t?t.leaderOf:[],venue:r.venue}});
 return {total:list.length,rows:order(list,{metric,filter},radar,stats)};
}
// 장중 기준: 서버가 5분마다 쌓는 거래대금 상위 기록(전 영업일 상위 100 + 관심) + 오늘 상위 테마 구성종목(그 목록에 없는 오늘 급등주)
// 이름·시장은 KRX 확정치 행 → 테마 행 순으로 찾는다.
// today: 5분 기록이 지표 기준일 뒤의 오늘 값인가, themeToday: 테마 시세도 그런가.
function rankLive(liveRows,krxRows,themes,{metric='turnover',filter='all'}={},radar=root.MYInvestLeaderRadarV1,stats,{today=false,themeToday=false}={}){
 const info=flatten(themes,radar),names=new Map((Array.isArray(krxRows)?krxRows:[]).map(r=>[r.code,r]));
 const list=(Array.isArray(liveRows)?liveRows:[]).filter(r=>r&&typeof r.code==='string'&&finite(r.rate)).map(r=>{const t=info.get(r.code),k=names.get(r.code);
  return {code:r.code,today,name:k?.name||t?.name||r.code,rate:r.rate,price:finite(r.price)?r.price:null,observedAt:r.observedAt??null,val:null,won:finite(r.value)?r.value:null,themes:t?t.themes:[k?.venue==='KOSDAQ'?'코스닥':'코스피'],leaderOf:t?t.leaderOf:[],venue:k?.venue}});
 const seen=new Set(list.map(x=>x.code));let added=0;
 for(const e of info.values())if(!seen.has(e.code)&&e.won!==null&&finite(e.rate)){list.push({...e,today:themeToday,themes:[...e.themes],leaderOf:[...e.leaderOf]});added++}
 // 같은 종목은 공용 현재가 하나로(테마 목록·서버 5분 기록·관심 종목 시세 중 가장 새로운 값). 순위는 그 값으로 매긴다.
 try{const hub=root.MYInvestQuoteHubV1,n=list.length-added;hub?.align?.(list.slice(0,n),'S');hub?.align?.(list.slice(n),'N')}catch{}
 return {total:list.length,added,rows:order(list,{metric,filter},radar,stats)};
}
// 장중 신고가: 오늘 값이 저장된 일봉의 최고가를 넘었는가. 일봉이 모자라 판정하지 않는 종목(new52 null)은 빼고,
// 어제 종가로 되돌린 값이 최고가보다 높으면 주가 기준이 바뀐 것(병합 등)이므로 판정하지 않는다.
const breaks=(x,s)=>x.today===true&&typeof s?.new52==='boolean'&&finite(s.h250)&&s.h250>0&&finite(x.price)&&x.price>s.h250&&finite(x.rate)&&x.price/(1+x.rate/100)<=s.h250*1.005;
// stats: 코드 → 전 종목 일봉 지표(20·60일 신고가 등, 전 영업일 기준). 없으면 신고가 조건은 빈 목록.
function order(list,{metric='turnover',filter='all'}={},radar=root.MYInvestLeaderRadarV1,stats){
 if(stats instanceof Map)for(const x of list){const s=stats.get(x.code);x.new20=!!s?.new20;x.new60=!!s?.new60;x.new52=s?.new52===true;x.up52=breaks(x,s);x.value20=s?.value20??null}
 if(filter==='new20')list=list.filter(x=>x.new20||x.new60||x.new52||x.up52);
 if(filter==='new60')list=list.filter(x=>x.new60||x.new52||x.up52);
 if(filter==='new52')list=list.filter(x=>x.new52||x.up52);
 if(filter==='up')list=list.filter(x=>x.rate>0);
 if(filter==='leader')list=list.filter(x=>x.leaderOf.length);
 if(filter==='big')list=list.filter(x=>x.won!==null&&x.won>=(radar?.RULES?.turnover??1e11));
 const amount=x=>x.won??x.val??-1;
 if(metric==='combined'&&list.length){
  const pct=(arr,f)=>{const s=arr.map(f).sort((a,b)=>a-b);return x=>{const v=f(x);let i=0;while(i<s.length&&s[i]<v)i++;return s.length>1?i/(s.length-1):1}};
  const pr=pct(list,x=>x.rate),pa=pct(list,amount);
  for(const x of list)x.score=(pr(x)+pa(x))/2;
  list.sort((a,b)=>b.score-a.score||amount(b)-amount(a));
 }else if(metric==='rate')list.sort((a,b)=>b.rate-a.rate||amount(b)-amount(a));
 else list.sort((a,b)=>amount(b)-amount(a)||b.rate-a.rate);
 return list.slice(0,20);
}

const CSS='.ldt{display:grid;gap:8px;min-width:0}.ldt-controls{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:end}.ldt-controls label{display:grid;gap:3px;font-size:12px;color:#b6c5d9;min-width:0}'+
'.ldt-controls select{min-height:40px;border:1px solid #465775;border-radius:7px;background:#172238;color:#e7eef9;padding:5px 8px;max-width:100%}.ldt-status{font-size:12px;color:#b6c5d9;margin:0;overflow-wrap:anywhere}'+
'.ldt-list{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}@media(max-width:1100px){.ldt-list{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:760px){.ldt-list{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:380px){.ldt-list{grid-template-columns:1fr}}'+
'.ldt-card{border:1px solid #465775;border-radius:8px;background:#172238;padding:7px 9px;min-width:0;display:grid;gap:3px}.ldt-card button.ldt-name{all:unset;cursor:pointer;font-weight:700;font-size:13px;overflow-wrap:anywhere}.ldt-card button.ldt-name:focus-visible{outline:2px solid #9bd8ff}'+
'.ldt-line{display:flex;justify-content:space-between;gap:6px;font-variant-numeric:tabular-nums;font-size:13px}.ldt-up{color:#ff6b6b}.ldt-down{color:#5ea8ff}.ldt-themes{font-size:11px;color:#b6c5d9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'+
'.ldt-badges{display:flex;flex-wrap:wrap;gap:3px}.ldt-badges span{font-size:10px;border:1px solid #2e6b4b;background:#142a20;border-radius:5px;padding:0 4px}.ldt-badges span.lead{border-color:#b88935;background:#2a2213}'+
'.ldt-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:12px;font-variant-numeric:tabular-nums}.ldt-table :is(th,td){border-bottom:1px solid #2c3a52;padding:4px;text-align:right;overflow-wrap:anywhere}.ldt-table :is(th,td):nth-child(2){text-align:left;width:38%}.ldt-table tr:hover td{background:#1b2944}.ldt-table td{padding:5px 4px}.ldt-view{display:flex;gap:0;align-self:end}.ldt-view button{min-height:40px;border:1px solid #465775;background:#172238;color:#e7eef9;padding:4px 12px;font-size:12px}.ldt-market button{white-space:nowrap;font-size:12px;padding:4px 8px}.ldt-view button:first-child{border-radius:7px 0 0 7px}.ldt-view button:last-child{border-radius:0 7px 7px 0;border-left:0}.ldt-view button[aria-pressed="true"]{background:#264365;border-color:#72b5ff;font-weight:700}.ldt-rows{list-style:none;margin:0;padding:0;display:grid;font-size:12px;font-variant-numeric:tabular-nums}.ldt-row{display:grid;grid-template-columns:28px minmax(0,1fr) 78px 64px 96px;gap:6px;align-items:center;padding:5px 4px;border-bottom:1px solid #2c3a52}.ldt-row>span{text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ldt-row>.ldt-rank{text-align:center;color:#b6c5d9}.ldt-row>.ldt-rname{text-align:left;display:flex;gap:6px;align-items:baseline;min-width:0}.ldt-rname button{all:unset;cursor:pointer;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex-shrink:1;min-width:0}.ldt-rname button:focus-visible{outline:2px solid #9bd8ff}.ldt-rname small{color:#b6c5d9;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}.ldt-view button{white-space:nowrap}#appContainer .ldt-rows button,.ldt-rows button{min-height:0;padding:0}.ldt-head{color:#b6c5d9;font-size:11px;padding-top:2px}.ldt-head>span:nth-child(2){text-align:left}.ldt-row:not(.ldt-head):hover{background:#1b2944}@media(max-width:519px){.ldt-row{grid-template-columns:22px minmax(0,1fr) 58px 78px;gap:4px}.ldt-row>.ldt-price{display:none}.ldt-rname{flex-direction:column;gap:0!important}.ldt-view button{min-height:34px;padding:3px 8px}}.ldt-table :is(th,td):first-child{width:9%;text-align:center}.ldt-table button{all:unset;cursor:pointer;font-weight:600}'+
'.ldt-spark{height:22px;min-width:0}.ldt-spark svg{display:block;width:100%;height:22px}'+
'.ldt-head{display:grid;gap:4px;min-width:0}.ldt-basis{margin:0;font-size:15px;font-weight:700;padding:6px 10px;border-radius:8px;border:1px solid #465775;background:#13233d;justify-self:start;max-width:100%}.ldt-basis.live{border-color:#2fbf71;color:#7be0a6}.ldt-basis.final{border-color:#b88935;color:#ffd37a}.ldt-basis[hidden]{display:none}'+
'.ldt-method{font-size:12px;color:#b6c5d9}.ldt-method summary{cursor:pointer;min-height:32px;display:flex;align-items:center}.ldt-method ul{margin:4px 0;padding-left:18px;display:grid;gap:3px}'+
'.ldt-links{display:flex;flex-wrap:wrap;gap:8px;font-size:12px}#appContainer .ldt-card button.ldt-plan{min-height:28px;padding:2px 10px;justify-self:start;font-size:12px}';

function create(){
 const {node,button}=DashboardPages;
 let marketTimer=null,view=null,ctxRef=null,off=null,prefs=loadPrefs(root.localStorage),stored=null,asked=false,key=null,moversPanel=null,krx={state:'idle',value:null,sort:null},stats={state:'idle',value:null},statsAt=0,intra={key:null,value:null},live={state:'idle',value:null},periodPanel=null,periodHost=null,us={state:'idle',value:null},ctlRef=null;
 const status=node('p',null,'ldt-status'),output=node('div'),links=node('div',null,'ldt-links');status.setAttribute('role','status');
 // 목록이 어느 시점 자료인지 크게 보여 주는 표시(실시간 HH:MM / MM/DD 확정치).
 const basisTag=node('p',null,'ldt-basis'),head=node('div',null,'ldt-head');basisTag.hidden=true;head.append(basisTag,status);
 // 선정 방식(기본 접힘, 누르면 펼침).
 const method=(()=>{const d=node('details',null,'ldt-method'),body=node('ul');d.append(node('summary','선정 방식'),body);return {d,body}})();
 const kstNow=()=>{const k=new Date(Date.now()+9*36e5);return {day:k.toISOString().slice(0,10),wd:k.getUTCDay(),m:k.getUTCHours()*60+k.getUTCMinutes()}};
 const md=d=>Number(d.slice(5,7))+'/'+Number(d.slice(8,10));
 function tag(text,kind){basisTag.textContent=text;basisTag.className='ldt-basis '+kind;basisTag.hidden=!text}
 // 평일 09:00 이후이고 오늘 KRX 확정치가 아직 없으면 장중 기록을 쓴다(장 마감 후에도 확정치가 들어올 때까지 마지막 5분 기록).
 // 휴장일에는 오늘 기록이 없으므로 묻지 않는다(확정치만 보인다). 늦게 여는 날은 여는 시각부터 묻는다.
 function wantLive(){const k=kstNow(),cal=root.MyInvestKrxSavedClosePanel;return mkt()==='KR'&&prefs.basis==='krx'&&k.wd>0&&k.wd<6&&cal?.dayStatus?.(k.day)!=='closed'&&k.m>=(cal?.openMinute?.(k.day)??540)&&!(krx.value?.ok&&krx.value.tradingDay>=k.day)}
 // 지표가 바로 전 거래일까지 들어 있는가. 오늘이면 오늘 고가가 이미 들어 있고, 더 옛날이면(일봉이 밀린 날) 그 사이 고가를 몰라 장중 신고가를 말할 수 없다.
 const statsReady=()=>!!stats.value?.day&&stats.value.day===root.MYInvestMarketRestV1?.lastDay?.('KR',Date.now());
 // 오늘 장이 열린 뒤 받은 값인가.
 function afterOpen(at){const k=kstNow(),cal=root.MyInvestKrxSavedClosePanel;if(!finite(at)||k.wd<1||k.wd>5||cal?.dayStatus?.(k.day)==='closed'||!statsReady())return false;
  const open=Date.parse(k.day+'T00:00:00+09:00')+(cal?.openMinute?.(k.day)??540)*60000;return at>=open&&at<=Date.now()+60000}
 // 실패한 답에는 받은 시각이 없다. 시각이 없으면 '5분 지남'으로 보여 그리기→조회→그리기가 쉬지 않고 돌아 화면이 굳으므로,
 // 받은 답에는 성공이든 실패든 시각을 꼭 남긴다(실패도 5분 붙들고, 장중 1분 주기 갱신과 조회 버튼은 그대로 새로 묻는다).
 const stamp=(v,message)=>({...(v&&typeof v==='object'?v:{ok:false,message}),receivedAt:finite(v?.receivedAt)?v.receivedAt:Date.now()});
 function loadLive(force){
  const svc=root.MYInvestKrxStockDailyV1?.shared;if(!svc?.loadIntradayTop||live.state==='loading')return;
  live={state:'loading',value:live.value};
  svc.loadIntradayTop({force}).then(v=>{live={state:'done',value:stamp(v,'장중 순위 조회 실패')};if(view)draw(true)},()=>{live={state:'done',value:stamp(null,'장중 순위 조회 실패')};if(view)draw(true)});
 }
 function themes(){
  const live=typeof THM!=='undefined'&&Array.isArray(THM)&&THM.length?THM:null;
  // 일부 테마만 받은 경우(휴장일·원천 일부 실패)에는 받은 테마로 만들고 안내 줄에 표시한다.
  const part=!live&&typeof THM_PARTIAL!=='undefined'&&THM_PARTIAL?.rows?.length?THM_PARTIAL:null;
  if(part&&!stored)return {rows:part.rows,at:part.at,live:true,partial:part.rows.length+'/'+part.total};
  return {rows:live??stored?.rows??[],at:live&&typeof THM_AT!=='undefined'?THM_AT:stored?.received??null,live:!!live};
 }
 // 테마 수신 상태 문구(빈 목록일 때 '대기 중'에 머물지 않도록 실제 상태를 보여 준다).
 function themeState(){
  const st=typeof THM_STATUS!=='undefined'?THM_STATUS:null,msg=typeof THM_MSG==='string'?THM_MSG:'';
  if(st?.kind==='loading'||fetching)return '국내 상위 테마 구성종목 불러오는 중…';
  if(st?.kind==='failed'||st?.kind==='partial')return (msg||'테마 구성종목 수신 실패')+' · 조회 버튼으로 다시 불러오세요.';
  if(st?.kind==='ready')return msg||'현재 상승 중인 테마가 없습니다.';
  return '국내 상위 테마 구성종목을 아직 불러오지 않았습니다. 조회 버튼을 누르세요.';
 }
 const mkt=()=>marketOf(prefs);
 // 시장에 맞춰 컨트롤·기간 후보·선정 방식을 바꾼다(미국은 목록 기준이 없고 기간 후보는 단타·5일·20일만, 종목 유형이 다름).
 function sync(M){
  const c=ctlRef;if(!c)return;
  c.basis.hidden=M==='US';if(periodPanel?.setMarket)periodPanel.setMarket(M);else if(periodHost)periodHost.hidden=M==='US';
  const entries=M==='US'?US_FILTERS():FILTERS,k=M==='US'?'usFilter':'filter';
  if(c.filter.dataset.market!==M){c.filter.replaceChildren(...Object.entries(entries).map(([v,t])=>{const o=node('option',t);o.value=v;return o}));c.filter.dataset.market=M}
  c.filter.value=Object.hasOwn(entries,prefs[k])?prefs[k]:'all';
  // '자동' 하나와, 지금 시장을 보이고 누를 때마다 한국↔미국으로 바뀌는 단추 하나.
  const [auto,swap]=c.market.children,other=M==='US'?'KR':'US';
  auto.setAttribute('aria-pressed',String(prefs.market==='AUTO'));
  swap.textContent=MARKETS[M]+' ⇄';swap.dataset.market=M;swap.setAttribute('aria-pressed',String(prefs.market!=='AUTO'));swap.setAttribute('aria-label','지금 '+MARKETS[M]+' 목록, 누르면 '+MARKETS[other]+'으로 바꾸기');swap.title='누르면 '+MARKETS[other]+' 목록';
  c.auto.textContent=prefs.market==='AUTO'?'자동: 지금 '+MARKETS[M]+' 목록 · 한국 시간 07~21시 한국, 그 밖 미국':'';
  const lines=M==='US'?(usApi()?.METHOD||[]):[...KR_METHOD[prefs.basis==='krx'?'krx':'theme'],...KR_METHOD.common];
  method.body.replaceChildren(...lines.map(x=>node('li',x)));
 }
 function usLoad(force){
  const api=usApi();if(!api){us={state:'done',value:stamp(null,'미국 목록 모듈을 불러오지 못했어요.')};return Promise.resolve()}
  if(us.state==='loading')return Promise.resolve();
  us={state:'loading',value:us.value};
  return api.shared.load({force}).then(v=>{us={state:'done',value:stamp(v,'미국 목록을 받지 못했어요.')}},()=>{us={state:'done',value:stamp(null,'미국 목록을 받지 못했어요.')}}).finally(()=>{if(view)draw(true)});
 }
 const fmtUsd=n=>Number.isFinite(n)?'$'+n.toLocaleString('en-US',{minimumFractionDigits:n<10?2:0,maximumFractionDigits:2}):'—';
 function drawUs(){
  const api=usApi(),v=us.value;
  if(us.state==='idle'||us.state==='done'&&Date.now()-(v?.receivedAt||0)>5*60000){void usLoad(false);if(!v){status.textContent='미국 목록 불러오는 중…';return}}
  if(!v){status.textContent='미국 목록 불러오는 중…';return}
  if(!v.ok){status.textContent=(v.message||'미국 목록을 받지 못했어요.')+' · 아래 외부 순위 링크로 볼 수 있어요.';return}
  const rows=api.rank(v.rows,{metric:prefs.metric,filter:prefs.usFilter}),at=v.at?new Date(v.at):null;
  const t=at?at.toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'시각 미확인';
  const ny=at?at.toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hour12:false}):'';
  const sess=api.marketState?.(v)||{live:false,text:''};
  tag((v.stale?'지난 목록 · ':'')+'미국 '+sess.text+' · '+t+' KST'+(ny?' (뉴욕 '+ny+')':''),!v.stale&&sess.live?'live':'final');
  status.textContent=api.METRICS[prefs.metric]+' 순 · '+(api.FILTERS[prefs.usFilter]||'전체')+' · '+(api.sourceText?.(v)||'Yahoo 공개 목록(거래 활발·상승 상위)')+' '+v.rows.length+'종목 안의 순위 · 미국 전체 순위 아님'+(v.stale?' · 새 목록을 받지 못해 저장본 표시('+api.reasonText(v.reason)+')':'');
  if(!rows.length){output.append(node('p','선택 조건에 맞는 종목이 없습니다.','ldt-status'));return}
  const open=(x,strategy)=>{const opts={name:x.name,source:'top20',market:'US'};if(strategy){if(root.InvestWorkflow?.select?.(x.code,opts))root.location.hash='#/strategy'}else root.MYInvestStockSelection?.open?.(x.code,opts)};
  if(prefs.layout==='table'){
   const list=node('ol',null,'ldt-rows'),head=node('li',null,'ldt-row ldt-head');head.setAttribute('aria-hidden','true');for(const [h,c] of [['#','ldt-rank'],['종목','ldt-rname'],['현재가','ldt-price'],['등락률'],['거래대금']])head.append(node('span',h,c||null));list.append(head);
   rows.forEach((x,i)=>{const li=node('li',null,'ldt-row'),name=node('span',null,'ldt-rname'),b=node('button',x.name);b.type='button';b.setAttribute('aria-label','차트 미리보기 · '+x.name);b.addEventListener('click',()=>open(x,false));name.append(b,node('small',x.code+(x.etf?' · ETF':'')));
    li.append(node('span',String(i+1),'ldt-rank'),name,node('span',fmtUsd(x.price),'ldt-price'),node('span',fmtPct(x.rate),x.rate>0?'ldt-up':x.rate<0?'ldt-down':null),node('span',api.usd(x.usd)));list.append(li)});
   output.append(list);return;
  }
  const ol=node('ol',null,'ldt-list');
  rows.forEach((x,i)=>{const li=node('li',null,'ldt-card'),b=node('button',(i+1)+'. '+x.name+' ('+x.code+')','ldt-name');b.type='button';b.setAttribute('aria-label','차트 미리보기 · '+x.name);b.addEventListener('click',()=>open(x,false));
   const line=node('div',null,'ldt-line');line.append(node('span',fmtPct(x.rate),x.rate>0?'ldt-up':x.rate<0?'ldt-down':null),node('span',fmtUsd(x.price)));
   const bd=node('div',null,'ldt-badges');for(const w of api.why(x,prefs.metric))bd.append(node('span',w));
   const plan=button('투자전략',()=>open(x,true));plan.className='ldt-plan';
   li.append(b,line,bd,node('div',x.exchange||'','ldt-themes'),plan);ol.append(li)});
  output.append(ol);
 }
 function select(r,strategy){
  const theme=(r.themes||[])[0],opts={name:r.name,source:'top20',market:'KR',...(theme&&!['코스피','코스닥'].includes(theme)?{theme}:{})};
  if(strategy){if(root.InvestWorkflow?.select?.(r.code,opts))root.location.hash='#/strategy'}
  else root.MYInvestStockSelection?.open?.(r.code,opts);
 }
 const fmtPct=v=>(v>0?'+':'')+v.toFixed(2)+'%';
 const fmtWon=x=>x.won!==null?(x.won>=1e12?(x.won/1e12).toFixed(2)+'조':Math.round(x.won/1e8).toLocaleString('ko-KR')+'억'):x.val!==null?x.val.toLocaleString('ko-KR')+'(원천 단위)':'—';
 function badges(x){
  const b=node('div',null,'ldt-badges'),turn=root.MYInvestLeaderRadarV1?.RULES?.turnover??1e11;
  if(x.leaderOf.length){const s=node('span','대장주 · '+x.leaderOf[0]);s.className='lead';b.append(s)}
  if(x.won!==null&&x.won>=turn)b.append(node('span','거래대금 1천억↑'));
  if(x.up52){const s=node('span','장중 '+yearName(stats.value?.storedDays||0)+' 신고가');s.className='lead';b.append(s)}
  if(x.new52)b.append(node('span',yearName(stats.value?.storedDays||0)+' 신고가'));else if(x.new60)b.append(node('span','60일 신고가'));else if(x.new20)b.append(node('span','20일 신고가'));
  if(x.rate>=10)b.append(node('span','장대양봉 +10%↑'));
  if(x.rate>=29)b.append(node('span','상한가권'));
  return b;
 }
 function external(){
  const a=(t,u)=>{const e=node('a',t);e.href=u;e.target='_blank';e.rel='noopener noreferrer';return e};
  links.replaceChildren(...(mkt()==='KR'?[a('Npay 증권 거래대금 상위 ↗','https://stock.naver.com/market/stock/kr/stocklist/trading'),a('다음 금융 랭킹 ↗','https://finance.daum.net/domestic/ranking')]:
   [a('Yahoo Finance 상승률 ↗','https://finance.yahoo.com/markets/stocks/gainers/'),a('TradingView 거래량 급증 ↗','https://www.tradingview.com/markets/stocks-usa/market-movers-unusual-volume/')]));
 }
 function draw(force){
  if(!view)return;
  if(mkt()==='KR'&&statsDue())loadStats();
  const t=themes(),M=mkt(),next=JSON.stringify([prefs,M,us.state,us.value?.receivedAt??null,M==='US'&&us.value?.ok?usApi()?.marketState?.(us.value)?.text:null,t.at,t.rows.length,t.partial||'',typeof THM_STATUS!=='undefined'?THM_STATUS?.kind??null:null,fetching,krx.state,krx.value?.receivedAt??null,stats.state,live.state,live.value?.receivedAt??null]);if(!force&&next===key)return;key=next;external();sync(M);
  const sm=stats.value?.ok?stats.value.map:null;
  output.replaceChildren();
  tag('','');
  if(M==='US'){drawUs();return}
  let r,fallback='';
  if(prefs.basis==='krx'){
   const sort=prefs.metric==='rate'?'rate':'value';
   if(krx.state==='idle'||krx.sort!==sort&&krx.state!=='loading'){loadKrx(false);return}
   if(krx.state==='loading'){status.textContent='KRX 전 종목 일별 시세 불러오는 중…';return}
   // KRX 확정치를 못 받으면 빈 화면 대신 상위 테마 구성종목 목록으로 대신 보여 준다(사유는 안내 줄에 남김).
   if(!krx.value?.ok&&!t.rows.length){status.textContent=(krx.value?.message||'KRX 일별 시세 조회 실패')+' · 목록 기준을 \'상위 테마 구성종목\'으로 바꾸면 당일 목록을 볼 수 있습니다.';output.append(retryKrx());return}
   if(!krx.value?.ok)fallback='KRX 전 종목 확정치를 받지 못해('+(krx.value?.message||'조회 실패')+') 상위 테마 구성종목 기준으로 대신 표시 · ';
  }
  const k=kstNow(),liveOn=prefs.basis==='krx'&&wantLive();
  if(liveOn&&(live.state==='idle'||live.state==='done'&&Date.now()-(live.value?.receivedAt||0)>5*60000))loadLive(false);
  const lv=liveOn&&live.value?.ok&&live.value.day===k.day?live.value:null;
  if(lv){
   r=rankLive(lv.rows,krx.value?.ok?krx.value.rows:[],t.rows,prefs,undefined,sm,{today:statsReady(),themeToday:afterOpen(t.at)});
   const hm=lv.t.slice(0,2)+':'+lv.t.slice(2),closed=k.m>935;
   tag(closed?'오늘 장 마감 집계 '+hm+' · '+md(k.day)+' 확정치 전':'실시간 '+hm+' 기준 · 5분 간격','live');
   status.textContent=METRICS[prefs.metric]+' 순 · '+FILTERS[prefs.filter]+' · 오늘 장중 거래대금 기록 '+lv.rows.length+'종목(전 영업일 거래대금 상위 100 + 관심)'+(r.added?' + 오늘 상위 테마 구성종목 '+r.added+'개':'')+' · 전체 시장 순위 아님 · 확정치는 KRX 공개 뒤 자동 전환';
  }else if(prefs.basis==='krx'&&!fallback){
   const v=krx.value,total=(v.counts.KOSPI||0)+(v.counts.KOSDAQ||0);
   tag(md(v.tradingDay)+' 확정치 (KRX 전 영업일)'+(liveOn?(live.state==='loading'?' · 장중 순위 불러오는 중':live.value&&!live.value.ok?' · 장중 순위 없음: '+(live.value.message||''):''):''),'final');
   r=rankKrx(v.rows,t.rows,prefs,undefined,sm);
   status.textContent=METRICS[prefs.metric]+' 순 · '+FILTERS[prefs.filter]+' · KRX 전 종목 '+total.toLocaleString('ko-KR')+'개(코스피 '+(v.counts.KOSPI||0)+' · 코스닥 '+(v.counts.KOSDAQ||0)+') 기준 · 기준일 '+v.tradingDay+' 확정치'+(prefs.metric==='combined'?' · 종합은 거래대금 상위 300 안에서 계산':'')+(t.rows.length?'':' · 테마 정보 수신 전');
  }else{
  if(!t.rows.length){status.textContent=fallback+(ctxRef?.authenticated?.()===false?'로그인 후 국내 상위 테마 구성종목으로 기본 TOP20을 만듭니다.':themeState());return}
  r=rank(t.rows,prefs,undefined,sm,afterOpen(t.at));
  const at=t.at?new Date(t.at).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'}):'시각 미확인';
  tag(t.rows.length?'오늘 상위 테마 구성종목 · 수신 '+at:'',t.live?'live':'final');
  status.textContent=fallback+METRICS[prefs.metric]+' 순 · '+FILTERS[prefs.filter]+' · 네이버 상위 테마 '+t.rows.length+'개의 구성종목 '+r.total+'개 중 · 수신 '+at+' KST'+(t.partial?' · 일부 테마만 수신('+t.partial+') · 순위 미확정':t.live?'':' · 저장본')+' · 전체 시장 순위 아님';
  }
  status.textContent+=statsNote();
  if(!r.rows.length){output.append(node('p',(prefs.filter==='new20'||prefs.filter==='new60'||prefs.filter==='new52')&&!sm?'신고가 판정 자료(전 종목 일봉)를 아직 받지 못했습니다.':prefs.filter==='new52'&&!stats.value?.has52?'서버가 아직 52주 신고가 값을 보내지 않습니다.':prefs.filter==='new52'&&!judged52()?'기간 지표가 아직 계산되지 않아 52주 신고가를 판정하지 못했습니다. 신고가 종목이 없다는 뜻이 아닙니다.':'선택 조건에 맞는 종목이 없습니다.','ldt-status'));return}
  if(prefs.layout==='table'){
   // 목록형: 표 대신 줄 목록(좁은 화면의 표 쌓기 변환을 피하고 한 줄에 한 종목).
   const list=node('ol',null,'ldt-rows'),head=node('li',null,'ldt-row ldt-head');head.setAttribute('aria-hidden','true');for(const [h,c] of [['#','ldt-rank'],['종목','ldt-rname'],['현재가','ldt-price'],['등락률'],['거래대금']])head.append(node('span',h,c||null));list.append(head);
   r.rows.forEach((x,i)=>{const li=node('li',null,'ldt-row'),name=node('span',null,'ldt-rname'),b=node('button',x.name);b.type='button';b.setAttribute('aria-label','차트 미리보기 · '+x.name);b.addEventListener('click',()=>select(x,false));name.append(b,node('small',(x.up52?'장중 '+yearName(stats.value?.storedDays||0)+' 신고가 · ':'')+(x.leaderOf.length?'대장주 · '+x.leaderOf[0]:x.themes[0]||'')));
    li.append(node('span',String(i+1),'ldt-rank'),name,node('span',Number.isFinite(x.price)?x.price.toLocaleString('ko-KR'):'—','ldt-price'),node('span',fmtPct(x.rate),x.rate>0?'ldt-up':x.rate<0?'ldt-down':null),node('span',fmtWon(x)));list.append(li)});
   output.append(list);
  }else{
   const ol=node('ol',null,'ldt-list');
   r.rows.forEach((x,i)=>{const li=node('li',null,'ldt-card'),b=node('button',(i+1)+'. '+x.name+' ('+x.code+')','ldt-name');b.type='button';b.setAttribute('aria-label','차트 미리보기 · '+x.name);b.addEventListener('click',()=>select(x,false));
    const line=node('div',null,'ldt-line');line.append(node('span',fmtPct(x.rate),x.rate>0?'ldt-up':x.rate<0?'ldt-down':null),node('span',fmtWon(x)));
    const plan=button('투자전략',()=>select(x,true));plan.className='ldt-plan';
    const spark=node('div',null,'ldt-spark');spark.dataset.code=x.code;
    li.append(b,line,badges(x),spark,node('div',x.themes.join(' · '),'ldt-themes'),plan);ol.append(li)});
   output.append(ol);loadIntraday(r.rows.map(x=>x.code),ol);
  }
 }
 // 전 종목 일봉 지표(신고가 등). 실패해도 배지·조건만 빠진다.
 // 앱을 며칠 켜 두면 지표가 지난 날짜에 머물러 장중 신고가를 못 가린다. 기준일이 바로 전 거래일보다 이르면(못 받았을 때도) 다시 받는다.
 // 서버 일봉이 아직 안 들어온 새벽에 거듭 묻지 않도록 30분을 두고, 화면을 보고 있을 때만 묻는다. 다시 받는 동안과 실패했을 때는 있던 값을 그대로 쓴다.
 function statsDue(){
  if(stats.state==='idle')return true;if(stats.state==='loading'||root.document?.hidden===true||Date.now()-statsAt<STATS_AGAIN)return false;
  const last=root.MYInvestMarketRestV1?.lastDay?.('KR',Date.now());return !!last&&!(stats.value?.day>=last);
 }
 function loadStats(){
  const svc=root.MYInvestStockStoreV1?.shared,had=stats.value?.ok?stats.value:null,done=v=>{stats=v?.ok?{state:'ok',value:v}:{state:had?'ok':'fail',value:had||v};if(view)draw(true)};
  statsAt=Date.now();if(!svc){stats={state:'fail',value:null};return}
  stats={state:'loading',value:had};
  svc.leaders().then(done,()=>done(null));
  try{svc.syncWatch?.()?.catch?.(()=>{})}catch{}
 }
 // 52주 칸은 왔지만 모두 비어 있으면(기간 지표 계산이 아직이거나 실패) '없음'이 아니라 '판정 못 함'이다.
 function judged52(){for(const x of stats.value?.map?.values?.()||[])if(typeof x.new52==='boolean')return true;return false}
 function statsNote(){
  const v=stats.value;if(mkt()!=='KR')return '';
  if(stats.state==='loading')return ' · 신고가 판정 자료 확인 중';
  if(!v?.ok)return '';
  return ' · 신고가 판정: KRX 일봉 '+v.storedDays+'일 보관'+(v.day?'(기준 '+v.day+')':'')+(v.storedDays<60?' · 60일 미만이라 60일 신고가는 아직 판정 안 함':'')+(prefs.filter==='new52'&&v.has52&&judged52()&&v.storedDays<YEAR_DAYS?' · 52주(약 '+YEAR_DAYS+'거래일)에 못 미쳐 저장된 '+v.storedDays+'일 안의 최고가로 판정':'');
 }
 // 오늘 장중 5분 흐름(서버 예약 수집)을 카드에 작은 선으로 표시. 기록이 없으면 아무것도 그리지 않는다.
 function loadIntraday(codes,list){
  const svc=root.MYInvestStockStoreV1?.shared;if(!svc||!codes.length)return;
  const k=codes.join(',');intra.key=k;
  svc.intraday(codes).then(v=>{if(!view||intra.key!==k||!v?.ok)return;
   for(const box of list.querySelectorAll('.ldt-spark')){const pts=v.series?.[box.dataset.code];if(Array.isArray(pts)&&pts.length>=2)box.replaceChildren(sparkline(pts,v.day))}}).catch(()=>{});
 }
 function sparkline(pts,day){
  const ns='http://www.w3.org/2000/svg',w=120,h=22,p=pts.map(x=>x[1]).filter(Number.isFinite),lo=Math.min(...p),hi=Math.max(...p),span=hi-lo||1;
  const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 '+w+' '+h);svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('role','img');
  svg.setAttribute('aria-label',(day||'')+' 장중 5분 흐름 '+pts[0][0].replace(/(\d\d)(\d\d)/,'$1:$2')+'~'+pts.at(-1)[0].replace(/(\d\d)(\d\d)/,'$1:$2'));
  const line=document.createElementNS(ns,'polyline');line.setAttribute('fill','none');line.setAttribute('stroke-width','1.5');line.setAttribute('vector-effect','non-scaling-stroke');
  line.setAttribute('stroke',p.at(-1)>=p[0]?'#ff6b6b':'#5ea8ff');line.setAttribute('points',p.map((v,i)=>(i/(p.length-1)*w).toFixed(1)+','+(h-1-(v-lo)/span*(h-2)).toFixed(1)).join(' '));
  svg.append(line);return svg;
 }
 function loadKrx(force){
  const svc=root.MYInvestKrxStockDailyV1?.shared,sort=prefs.metric==='rate'?'rate':'value';
  if(!svc){krx={state:'fail',value:{ok:false,message:'KRX 모듈을 불러오지 못했습니다.'},sort};draw(true);return}
  krx={state:'loading',value:krx.value,sort};draw(true);
  svc.load({top:300,sort,force}).then(v=>{if(krx.sort!==sort)return;krx={state:v?.ok?'ok':'fail',value:v,sort};if(view)draw(true)},()=>{krx={state:'fail',value:null,sort};if(view)draw(true)});
 }
 function retryKrx(){const b=button('KRX 다시 조회',()=>loadKrx(true));b.className='ldt-plan';return b}
 // 조회: 테마 구성종목(그리고 KRX 기준이면 KRX 확정치)을 새로 받아 다시 그린다.
 let fetching=false;
 async function reload(){
  if(!ctxRef||fetching)return;fetching=true;key=null;draw(true);
  try{if(prefs.basis==='krx')loadKrx(true);if(mkt()==='KR')await ctxRef.sectors?.(true);else void usLoad(true)}catch{}finally{fetching=false;if(view)draw(true)}
 }
 function controls(){
  const box=node('div',null,'ldt-controls');
  const pick=(label,entries,k)=>{const wrap=node('label',label),s=node('select');s.setAttribute('aria-label',label);s.dataset.pref=k;
   for(const [v,t] of Object.entries(entries)){const o=node('option',t);o.value=v;s.append(o)}s.value=prefs[k];
   s.addEventListener('change',()=>{const key2=k==='filter'&&mkt()==='US'?'usFilter':k;prefs={...prefs,[key2]:s.value};savePrefs(root.localStorage,prefs);draw(true)});wrap.append(s);box.append(wrap);return {wrap,s}};
  // 시장은 '일반 종목' 왼쪽의 작은 버튼으로 고른다. 고른 값은 저장한다.
  const market=node('div',null,'t2p-seg ldt-market');market.setAttribute('role','group');market.setAttribute('aria-label','시장');
  // 미국으로 바꿀 때 지난번에 목록을 받지 못했으면 새로 받는다. '자동'을 다시 눌러도 같다.
  const choose=v=>{const same=prefs.market===v;if(!same){prefs={...prefs,market:v};savePrefs(root.localStorage,prefs)}
   if(mkt()==='US'&&us.state==='done'&&!us.value?.ok){if(!same)draw(true);void reload()}else if(!same)draw(true)};
  const auto=button(MARKETS.AUTO,()=>choose('AUTO'));auto.title='한국 시간 07~21시는 한국, 그 밖은 미국';
  market.append(auto,button('',()=>choose(mkt()==='US'?'KR':'US')));
  const basis=pick('목록 기준',BASES,'basis');pick('순위 기준',METRICS,'metric');const filter=pick('종목 유형',FILTERS,'filter');
  ctlRef={market,basis:basis.wrap,filter:filter.s,auto:node('p','','ldt-status')};// 카드형·목록형은 눈에 띄게 바로 누르는 두 버튼으로 고른다(마지막 선택은 저장).
  const seg=node('div',null,'ldt-view');seg.setAttribute('role','group');seg.setAttribute('aria-label','보기 방식');
  for(const [v,t] of Object.entries(LAYOUTS)){const b=button(t,()=>{if(prefs.layout===v)return;prefs={...prefs,layout:v};savePrefs(root.localStorage,prefs);for(const x of seg.children)x.setAttribute('aria-pressed',String(x.dataset.view===prefs.layout));draw(true)});b.dataset.view=v;b.setAttribute('aria-pressed',String(prefs.layout===v));seg.append(b)}
  box.append(seg);
  const go=button('조회',()=>reload());go.className='ldt-query';go.setAttribute('aria-label','선택한 조건으로 다시 조회');box.append(go,ctlRef.auto);
  return box;
 }
 function readStored(ctx){
  if(asked||ctx?.development?.()!==true)return;asked=true;
  const session=root.MYInvestDataFreshnessPolicyV1?.observationScope?.('KR',Date.now());
  Promise.resolve(session?root.MYInvestFinalPublicSeriesIdbV1?.readKrDay?.('theme',session):null).then(record=>{if(view&&record&&root.MYInvestSectorPublicPreviewV1?.krDayFresh?.(record,session)===true&&Array.isArray(record.rows)){stored=record;draw()}}).catch(()=>{});
 }
 // 기기별 기본 배치. --ldt-cols=카드 열 수.
 let dlDetach=null;
 // 최대 --ldt-cols 열, 카드가 140px보다 좁아지면 열을 줄인다(아주 좁은 화면 넘침 방지).
 const LEADER_LAYOUT_CSS='.ldt.dl-on .ldt-list{grid-template-columns:repeat(auto-fill,minmax(max(min(100%,140px),calc((100% - (var(--ldt-cols,3) - 1) * 6px) / var(--ldt-cols,3))),1fr))}';
 const LEADER_LAYOUTS={
  unfold:{lanes:[1],order:['status','output','movers','intro','links'],place:{},vars:{'--ldt-cols':3}},
  fold:{lanes:[1],order:['status','output','movers','intro','links'],place:{},vars:{'--ldt-cols':2}},
  pc:{lanes:[1],order:['intro','status','output','movers','links'],place:{},vars:{'--ldt-cols':5}},
  tabL:{lanes:[1],order:['intro','status','output','movers','links'],place:{},vars:{'--ldt-cols':4}},
  tabP:{lanes:[1],order:['status','output','movers','intro','links'],place:{},vars:{'--ldt-cols':3}}
 };
 const onTheme=()=>draw();
 return {
  mount(container,ctx){
   ctxRef=ctx;view=node('section',null,'ldt');const style=node('style');style.textContent=CSS;
   const intro=node('p','주도주 매매 기준: 거래대금이 몰린 테마의 1등(대장주)에 집중합니다. 종목 이름을 누르면 차트 미리보기(그 안에서 종목 분석), 투자전략은 매매 계획으로 이동합니다.','ldt-status'),bar=controls();
   view.append(style,intro,bar,head,method.d,output,links);
   // 기간별 주도주 후보(일반/ETF, 단타·5·20·60일)를 맨 위에. 아래 기존 목록은 당일 거래대금·테마 기준.
   periodPanel=root.MYInvestTop20PeriodV1?.create(ctx)||null;periodHost=periodPanel?.mount(view,{lead:ctlRef.market,market:mkt()})||null;
   // 시장 버튼은 그 안의 '일반 종목' 왼쪽에 둔다(미국일 때도 남음). 기간별 후보를 못 띄우면 화면 맨 처음에 둔다.
   if(!periodHost||!periodPanel.setMarket)view.prepend(ctlRef.market);
   // 장중 1분 주기는 live-refresh-v1(로그인·화면 표시 중일 때만)이 refresh()를 불러 처리한다.
   const movers=root.MYInvestMountSectorMovers;let holder=null;
   if(typeof movers==='function'){holder=node('div');view.append(holder);moversPanel=movers(holder,ctx,mkt,()=>({mode:'day',period:'1d'}),'승인 수신 전체 시장 순위 (연결 시 표시)')}
   container.replaceChildren(view);key=null;draw(true);
   // 기기별 배치: 카드 열 수(--ldt-cols)와 블록 위치를 화면 종류마다 따로 둔다.
   const dl=root.MYInvestDeviceLayoutV1?.attach('leaders',{container:view,title:'시장주도 TOP20',anchor:bar,css:LEADER_LAYOUT_CSS,blocks:[
    {id:'intro',label:'매매 기준 안내',get:()=>intro},{id:'status',label:'수신 상태',get:()=>head},{id:'method',label:'선정 방식',get:()=>method.d},{id:'output',label:'TOP20 목록',get:()=>output},
    {id:'links',label:'바로가기',get:()=>links},{id:'movers',label:'전체 시장 순위',get:()=>holder}],defaults:LEADER_LAYOUTS});
   const dlBtn=dl?.button?.('배치');if(dlBtn)bar.append(dlBtn);dlDetach=dl?.detach||null;
   off=ctx.subscribe?.(()=>draw());root.addEventListener?.('myinvest:theme-preview',onTheme);
   // 장 시간 자동: 장 밖(21~23시 반, 07~09시)에도 1분마다 시장이 바뀌었는지 본다. 바뀌었을 때만 다시 그림(draw의 비교 키에 시장 포함).
   // 미국은 장이 끝난 순간 '정규장'이라는 글도 바뀌도록 함께 본다(비교 키에 장 상태 글 포함).
   root.clearInterval?.(marketTimer);marketTimer=root.setInterval?.(()=>{if(!view)return;if(prefs.market==='AUTO'||mkt()==='US'||statsDue())draw();periodPanel?.tick?.()},60000)??null;
   if(!themes().rows.length)readStored(ctx);
  },
  async refresh(ctx,force=false){
   // 미국: 받은 지 5분이 지났으면 새로 받는다(중계가 저장본을 주므로 원천 호출은 늘지 않음).
   if(mkt()==='US'){const age=Date.now()-(us.value?.receivedAt||0);if(force||!us.value||age>5*60000)await usLoad(force);else draw();void periodPanel?.refresh(force);return}
   if(wantLive())loadLive(force);
   void periodPanel?.refresh(force);
   if(typeof THM!=='undefined'&&Array.isArray(THM)&&THM.length&&!force){draw();return}
   if(ctx.authenticated?.()===false||ctx.publicConnected?.()===false){draw(true);return}
   try{await ctx.sectors(force)}finally{draw(true)}
  },
  unmount(){root.clearInterval?.(marketTimer);marketTimer=null;live={state:'idle',value:null};periodPanel?.unmount();periodPanel=null;periodHost=null;ctlRef=null;dlDetach?.();dlDetach=null;off?.();off=null;root.removeEventListener?.('myinvest:theme-preview',onTheme);moversPanel?.dispose?.();moversPanel=null;view?.remove();view=null;ctxRef=null;key=null},
  getStatus(){return {status:view?'mounted':'unmounted',market:mkt(),setting:prefs.market}}
 };
}

const api=Object.freeze({rank,rankKrx,rankLive,loadPrefs,savePrefs,marketOf,PREF_KEY,DEFAULTS,MARKETS,METRICS,FILTERS,BASES,KR_METHOD});
if(typeof module==='object'&&module.exports)module.exports=api;
else{root.MYInvestLeadersTop20V1=api;if(root.DashboardPages&&root.AppRouter?.routes?.includes('leaders'))root.DashboardPages.register('leaders',create)}
})(globalThis);
