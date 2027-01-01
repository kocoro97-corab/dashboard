/* MY INVEST V2 — 시장주도 TOP20 기간별 후보(일반 종목 / ETF).
 * 단타: 오늘 5분 기록(거래대금·가격·오늘 최고가) + 20일 평균 거래대금 + 오늘 테마 대장 여부.
 * 주도주: 홈·투자 전략과 같은 기준(leader-pick-v1)을 넘은 종목. 고르는 계산과 조회는 그 모듈이 한다.
 * 5일·20일·60일: 서버가 전 종목 일봉(최대 250영업일)으로 미리 계산한 지표 표에서 조건에 맞는 종목.
 * 미국: 단타·5일·20일까지. 중계가 준 공개 목록(us-top-v1) 안에서 고르고, 일봉은 공개 시세 주소로 필요한 종목만 받는다(장이 닫혀 있으면 중계가 저장해 둔 확정 일봉으로 답한다).
 * 기준 숫자는 화면에서 바꾸며 이 브라우저에만 저장한다. 시세·계좌 자료는 저장하지 않는다.
 */
(function(root){
'use strict';
const KEY='myinvest_top20_period_v1',CODE=/^[0-9][0-9A-Z]{5}$/;
const PERIODS=Object.freeze({day:'단타',['5d']:'5일',['20d']:'20일',['60d']:'60일'});
// 기준 숫자(억 원 단위는 화면 표시용, 서버로는 원 단위).
const DEFAULTS=Object.freeze({minCapEok:1000,minValueEok:50,near:3,dayMult:3,dayRate:5,hiPct:85,loPct:130,rsPct:20,minNetEok:500,maxGap:1});
const LIMITS=Object.freeze({minCapEok:[0,1e6],minValueEok:[0,1e5],near:[0,50],dayMult:[1,20],dayRate:[0,30],hiPct:[50,100],loPct:[100,500],rsPct:[1,100],minNetEok:[0,1e6],maxGap:[0,20]});
const LABELS=Object.freeze({minCapEok:'시총 하한(억)',minValueEok:'20일 평균 거래대금 하한(억)',near:'고점 근처 범위(%)',dayMult:'단타 거래대금 배수',dayRate:'단타 상승률 하한(%)',hiPct:'60일: 52주 고점 대비(%)',loPct:'60일: 저점 대비(%)',rsPct:'60일: 상대강도 상위(%)',minNetEok:'ETF 순자산 하한(억)',maxGap:'ETF 괴리율 한도(±%)'});
const ETF_SORTS=Object.freeze({ret:'수익률',value:'거래대금',excess:'지수 대비',netGrowth:'순자산 증가'});
// 미국 기준(달러). 한국 기준과 따로 저장한다.
const US_PERIODS=Object.freeze({day:'단타',['5d']:'5일',['20d']:'20일'});
const US_DEFAULTS=Object.freeze({minCap:20,minValue:50,near:3,dayMult:3,dayRate:5});
const US_LIMITS=Object.freeze({minCap:[0,1e5],minValue:[0,1e5],near:[0,50],dayMult:[1,20],dayRate:[0,30]});
const US_LABELS=Object.freeze({minCap:'시총 하한(억 달러)',minValue:'평균 거래대금 하한(백만 달러)',near:'고점 근처 범위(%)',dayMult:'단타 거래량 배수',dayRate:'단타 상승률 하한(%)'});
// 일봉을 묻는 종목 수. 중계는 한 번에 주소 12개까지 받으므로 12개씩 차례로 묻고, 한 화면에서 5묶음을 넘기지 않는다.
const US_BATCH=12,US_SWING_MAX=60,US_DAY_MAX=24,US_HI_MS=5*60000,US_BAD_MS=10*60000,US_CODE=/^[A-Z]{1,5}(?:[.-][A-Z])?$/;
const KIND=Object.freeze({lev:'레버리지',inv:'인버스',inv2:'인버스2X'});
const pct=n=>Number.isFinite(n)?(n>0?'+':'')+n.toFixed(1)+'%':'—';
const eok=n=>Number.isFinite(n)?(n>=1e12?(n/1e12).toFixed(2)+'조':Math.round(n/1e8).toLocaleString('ko-KR')+'억'):'—';
function loadPrefs(storage){
 try{const v=JSON.parse(storage?.getItem(KEY)||'null')||{};const c={...DEFAULTS};
  for(const [k,[lo,hi]] of Object.entries(LIMITS))if(typeof v.criteria?.[k]==='number'&&v.criteria[k]>=lo&&v.criteria[k]<=hi)c[k]=v.criteria[k];
  const usCriteria={...US_DEFAULTS};for(const [k,[lo,hi]] of Object.entries(US_LIMITS))if(typeof v.usCriteria?.[k]==='number'&&v.usCriteria[k]>=lo&&v.usCriteria[k]<=hi)usCriteria[k]=v.usCriteria[k];
  return {tab:v.tab==='etf'?'etf':'stock',period:Object.hasOwn(PERIODS,v.period)?v.period:'day',sort:Object.hasOwn(ETF_SORTS,v.sort)?v.sort:'ret',criteria:c,usPeriod:Object.hasOwn(US_PERIODS,v.usPeriod)?v.usPeriod:'day',usCriteria,lead:v.lead===true,usLead:v.usLead===true}}
 catch{return {tab:'stock',period:'day',sort:'ret',criteria:{...DEFAULTS},usPeriod:'day',usCriteria:{...US_DEFAULTS},lead:false,usLead:false}}
}
function savePrefs(storage,p){try{storage?.setItem(KEY,JSON.stringify(p))}catch{}}
const rowsOf=d=>{const F=d?.fields;return Array.isArray(F)&&Array.isArray(d.rows)?d.rows.map(r=>Object.fromEntries(F.map((k,i)=>[k,r[i]]))):[]};
// 선정 방식 설명(순수): 지금 고른 탭·기간과 기준 숫자를 그대로 넣어 보여 준다.
function methodLines(tab,period,c=DEFAULTS){
 const n=v=>Number(v).toLocaleString('ko-KR');
 const common='공통: 보통주만(우선주·스팩 제외), 시가총액 '+n(c.minCapEok)+'억 원 이상, 20일 평균 거래대금 '+n(c.minValueEok)+'억 원 이상. 일봉은 서버가 저장한 KRX 전 종목 일봉(전 영업일까지)입니다.';
 if(tab==='etf')return ['후보: KRX ETF 일별 자료에서 순자산 '+n(c.minNetEok)+'억 원 이상, 괴리율 ±'+c.maxGap+'% 안의 ETF.','정렬: 수익률·거래대금·KODEX 200 대비 초과 수익·순자산 증가율 중 고른 기준으로 상위부터.','레버리지·인버스는 이름으로 판별해 표시만 하고 빼지 않습니다.'];
 if(period==='day')return ['단타: 오늘 거래대금이 20일 평균 거래대금의 '+c.dayMult+'배 이상(장 시작 뒤 지난 시간 비율로 환산)이고, 오늘 '+c.dayRate+'% 이상 오르고, 오늘 고가에서 '+c.near+'% 안에 있는 종목.','오늘 값은 서버가 5분마다 쌓는 기록이고, 그 기록에 없는 종목은 오늘 테마 시세로 채웁니다.','정렬: 오늘 테마 대장주 먼저, 그다음 거래대금 순.','시가총액 '+n(c.minCapEok)+'억 원 미만, 우선주·스팩은 뺍니다.'];
 const rule={'5d':'5일: 종가가 5일선 위, 최근 5일 거래대금이 그 전 5일보다 많고, 20일 고점에서 '+c.near+'% 안(돌파 포함). 저장된 일봉 10일 이상 필요.',
  '20d':'20일: 20일선이 60일선 위(상승 추세), 60일 고점에서 '+c.near+'% 안, 최근 20일 동안 오른 날 거래대금이 내린 날보다 많음. 일봉 61일 이상 필요.',
  '60d':'60일: 20·60·120일선이 차례로 위에 있음(정배열), 저장된 일봉(최대 250영업일, 다 차면 52주) 안 최고가의 '+c.hiPct+'% 이상·최저가의 '+c.loPct+'% 이상, 60일 수익률이 같은 조건 종목 중 상위 '+c.rsPct+'% 안. 일봉 121일 이상 필요.'}[period];
 return [rule,'정렬: 해당 기간 수익률이 높은 순. 이름 옆 이유는 위 조건에서 실제로 계산한 값입니다.',common];
}
// 기간 후보 → 화면 행 + 선정 이유(순수).
function periodRows(data,period,c=DEFAULTS){
 // 저장된 일봉이 1년(약 245거래일)에 못 미치면 '52주'라 하지 않고 며칠치인지 적는다.
 const year=Number.isFinite(data?.days)&&data.days<245?data.days+'일':'52주';
 return rowsOf(data).filter(x=>CODE.test(x.code||'')).map(x=>{
  const why=[],ret=Number(x.ret)*100,m=Number(x.mret)*100;
  if(period==='5d'){why.push('5일 '+pct(ret));if(x.close>x.ma5)why.push('5일선 위');if(x.v5p>0)why.push('거래대금 직전 5일의 '+(x.v5/x.v5p).toFixed(1)+'배');
   if(x.h20p>0)why.push(x.close>x.h20p?'20일 고점 돌파':'20일 고점 '+pct((x.close/x.h20p-1)*100))}
  if(period==='20d'){why.push('20일 '+pct(ret)+(Number.isFinite(m)?' (평균 '+pct(m)+')':''));why.push('20일선>60일선');
   if(x.h60p>0)why.push(x.close>x.h60p?'60일 고점 돌파':'60일 고점 '+pct((x.close/x.h60p-1)*100));if(x.dnv20>0)why.push('상승일 거래대금 '+(x.upv20/x.dnv20).toFixed(1)+'배');else why.push('상승일 거래대금 우위')}
  if(period==='60d'){why.push('60일 '+pct(ret)+' · 상위 '+Math.max(1,Math.round((1-Number(x.pr))*100+0.5))+'%');why.push('20·60·120일선 정배열');
   if(x.h250>0)why.push(year+' 고점의 '+Math.round(x.close/x.h250*100)+'%');if(x.l250>0)why.push('저점 대비 '+pct((x.close/x.l250-1)*100))}
  return {code:x.code,name:x.name||x.code,price:x.close,rate:x.rate,value:x.value,mcap:x.mcap,ret,why};
 });
}
// 5분 기록이 어느 날 것인지에 따른 장 경과 비율(순수, 0~1). 지난 거래일 기록이면(휴장일·주말·장 전) 하루치다.
// 늦게 여는 날은 여는 시각부터 센다.
function krElapsed(day,t){
 const k=new Date(t+9*3600000),today=k.toISOString().slice(0,10),m=k.getUTCHours()*60+k.getUTCMinutes();
 if(day&&day!==today)return 1;
 const open=root.MyInvestKrxSavedClosePanel?.openMinute?.(today)??540;return Math.max(0,Math.min(1,(m-open)/(930-open)));
}
// 단타 후보(순수): 서버 단타 재료 + 오늘 테마(대장 여부, 5분 기록 없는 종목은 테마 시세로).
// elapsed: 장 시작 후 지난 비율(0~1). 거래대금 배수는 20일 평균을 시간으로 환산해 비교한다.
function dayRows(data,themes=[],c=DEFAULTS,{elapsed=1,amountWon}={}){
 const leader=new Map(),theme=new Map();
 for(const t of Array.isArray(themes)?themes:[]){const rows=(t?.rows||[]).filter(r=>r&&CODE.test(String(r.code||'')));
  const won=r=>amountWon?.(r)??r.val??-1,top=rows.slice().sort((a,b)=>won(b)-won(a))[0];
  if(top)leader.set(String(top.code),String(t.name||''));for(const r of rows)if(!theme.has(String(r.code)))theme.set(String(r.code),r)}
 const frac=Math.max(0.05,Math.min(1,elapsed)),out=[];
 for(const x of rowsOf(data)){
  if(!CODE.test(x.code||'')||x.code[5]!=='0'||/스팩/.test(x.name||''))continue;
  const t=theme.get(x.code),price=x.price??(Number.isFinite(t?.price)?t.price:null),rate=x.rate??(Number.isFinite(t?.rate)?t.rate:null);
  const value=x.value??(amountWon?.(t)??null);
  if(!(price>0)||!Number.isFinite(rate)||!(value>0))continue;
  if(Number.isFinite(x.mcap)&&x.mcap<c.minCapEok*1e8)continue;
  const ratio=x.v20>0?value/(x.v20*frac):null;
  if(ratio===null||ratio<c.dayMult||rate<c.dayRate)continue;
  const nearHi=x.hi>0?(price/x.hi-1)*100:null;
  if(nearHi!==null&&nearHi< -c.near)continue;
  const why=['거래대금 20일 평균의 '+ratio.toFixed(1)+'배(시간 환산)',pct(rate)];
  why.push(nearHi===null?'고가 확인 불가(5분 기록 없음)':nearHi>=-0.05?'당일 고가':'고가 대비 '+pct(nearHi));
  if(leader.has(x.code))why.push('테마 대장: '+leader.get(x.code));else if(t)why.push('테마 구성종목');
  out.push({code:x.code,name:x.name||t?.name||x.code,price,rate,value,mcap:x.mcap,ret:rate,ratio,why,leader:leader.has(x.code)});
 }
 return out.sort((a,b)=>(b.leader-a.leader)||(b.value-a.value)).slice(0,20);
}
// ETF 순위 → 화면 행(순수). 서버가 순자산·괴리율로 거른 뒤 정렬해 준다.
function etfRows(data,period){
 const label=period==='day'?'당일':PERIODS[period];
 return (Array.isArray(data?.rows)?data.rows:[]).filter(x=>CODE.test(String(x?.code||''))).map(x=>{
  const why=[];if(KIND[x.kind])why.push(KIND[x.kind]);
  if(Number.isFinite(x.ret))why.push(label+' '+pct(x.ret));
  if(Number.isFinite(x.excess))why.push('KODEX 200 대비 '+pct(x.excess));
  if(Number.isFinite(x.netGrowth))why.push('순자산 '+pct(x.netGrowth));
  why.push(Number.isFinite(x.net)?'순자산 '+eok(x.net):'순자산 확인 못 함','괴리율 '+(x.gap>0?'+':'')+Number(x.gap).toFixed(2)+'%');
  return {code:x.code,name:x.name||x.code,price:x.close,rate:x.rate,value:x.value,ret:x.ret,why,kind:x.kind||''};
 });
}
// 순자산이 그날 값이 아니면 며칠 값인지 알린다. 예전 중계는 netDay를 보내지 않으므로 아무 말도 하지 않는다.
function etfNetNote(d,sort){
 if(!d?.day||d.netDay===undefined)return '';const md=x=>x.slice(5).replace('-','/');
 if(d.netDay===null)return ' · KRX가 최근 며칠 순자산을 보내지 않아 순자산을 받지 못했습니다';
 const own=d.netDay===d.day?'':' · '+md(d.day)+' KRX 순자산이 비어 '+md(d.netDay)+' 값을 썼습니다';
 return own+(sort!=='netGrowth'?'':d.netBase===null&&d.base?' · 순자산 증가는 비교할 값이 없어 계산하지 못했습니다':d.netBase&&d.netBase!==d.base?' · 순자산 증가는 '+md(d.netBase)+' 대비':'');
}
// ---- 미국 ----
// 뉴욕 시각과 정규장 끝나는 시각은 미국 목록 모듈(us-top-v1)의 것을 같이 쓴다.
const usClock=()=>root.MYInvestUsTopV1||(typeof module==='object'&&module.exports?require('./us-top-v1.js'):null);
const nyTime=t=>usClock().nyTime(t);
// 지금 확정됐어야 할 마지막 미국 거래일(뉴욕 16:15 뒤에는 그날, 그 전에는 앞 평일). 미국 공휴일은 모르므로 실제 날짜는 받은 일봉에서 읽는다.
function usDoneDay(t){const n=nyTime(t),d=new Date(n.day+'T00:00:00Z'),off=()=>d.getUTCDay()===0||d.getUTCDay()===6;if(off()||n.m<975)d.setUTCDate(d.getUTCDate()-1);while(off())d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10)}
const usSymbol=code=>String(code).replace('.','-');
// 20일 조건은 61거래일이 필요해 3개월치로는 모자랄 수 있으므로 1년치를 받는다.
const usChartUrl=(code,range='3mo')=>'https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(usSymbol(code))+'?interval=1d&range='+range;
// 확정 일봉(오래된 날 → 최근 날) → 한국 5일·20일 조건과 같은 지표(순수). 봉이 모자란 지표는 null.
function usStat(b){
 const n=b.length,at=k=>b[n-k],avg=(from,to,f)=>{let sum=0,k=0;for(let i=from;i<=to&&i<=n;i++){sum+=f(at(i));k++}return k?sum/k:null},won=x=>x.c*x.v;
 const top=to=>{let hi=null;for(let i=2;i<=to&&i<=n;i++)if(hi===null||at(i).h>hi)hi=at(i).h;return hi},long=n>=61;
 let upv20=0,dnv20=0;for(let i=1;i<=20&&i<n;i++){const x=at(i),was=at(i+1).c;if(x.c>was)upv20+=won(x);else if(x.c<was)dnv20+=won(x)}
 return {n,day:n?at(1).d:null,close:n?at(1).c:null,c5:n>=6?at(6).c:null,ma5:avg(1,5,x=>x.c),v5:avg(1,5,won),v5p:n>=10?avg(6,10,won):null,h20p:top(21),v20:avg(2,21,won),vol20:avg(2,21,x=>x.v),
  c20:long?at(21).c:null,ma20:long?avg(1,20,x=>x.c):null,ma60:long?avg(1,60,x=>x.c):null,h60p:long?top(61):null,upv20,dnv20};
}
// 공개 시세 답 → {at, want, stat, 오늘 고가}. 종목·통화·시간대가 다르거나 형식이 바뀌면 null.
function usParse(text,code,t){
 let j;try{j=JSON.parse(text)}catch{return null}
 const x=j?.chart?.result?.[0],m=x?.meta,q=x?.indicators?.quote?.[0];
 if(!q||!Array.isArray(x.timestamp)||!Array.isArray(q.close)||String(m?.symbol||'').toUpperCase()!==usSymbol(code)||m.currency!=='USD'||m.exchangeTimezoneName!=='America/New_York')return null;
 const want=usDoneDay(t),b=[];
 // 정규장 시각은 세계시로도 같은 날짜다. 아직 끝나지 않은 오늘 봉은 뺀다.
 x.timestamp.forEach((s,i)=>{const c=q.close[i],h=q.high?.[i],v=q.volume?.[i];if(!Number.isFinite(s)||!(c>0)||!(h>0)||!(v>=0))return;
  const d=new Date(s*1000).toISOString().slice(0,10);if(d>want)return;if(b.length&&b[b.length-1].d===d)b.pop();b.push({d,c,h,v})});
 const px=m.regularMarketPrice,hi=m.regularMarketDayHigh;
 return {at:t,want,stat:usStat(b),px:px>0?px:null,hi:hi>0?hi:null,hiDay:Number.isFinite(m.regularMarketTime)?nyTime(m.regularMarketTime*1000).day:null};
}
// 목록이 어느 거래일 값인지와, 목록을 받을 때 그날 정규장이 얼마나 지났는지(0~1). 장 전·휴일이면 지난 정규장 하루치로 본다.
// part: 장중에 받은 목록(거래량이 하루치가 아님). live: 그중 지금도 그 정규장이 열려 있을 때. 휴장일과 조기 폐장일(13시)은 달력으로 안다.
function usBase(v,t=v.at){
 const n=nyTime(v.at),{close}=usClock().closing(n.day),day=usClock().tradeDay(v)||(close&&n.m>=570?n.day:null);
 const part=!!close&&day===n.day&&n.m>=570&&n.m<close,here=nyTime(t),live=part&&here.day===n.day&&here.m<close;
 return {day,part,live,elapsed:part?Math.max(0.05,(n.m-570)/(close-570)):1};
}
const usAvg=x=>x.ratio>0?x.price*x.volume/x.ratio:null;
// 목록에서 주식만, 시가총액·평균 거래대금 하한을 넘는 종목. 모르는 값(예비 목록)은 빼지 않고 뒤에서 일봉으로 다시 본다.
function usPool(rows,c=US_DEFAULTS){return rows.filter(x=>{const a=usAvg(x);return !x.etf&&US_CODE.test(x.code)&&(x.mcap===null||x.mcap>=c.minCap*1e8)&&(a===null||a>=c.minValue*1e6)}).sort((a,b)=>b.usd-a.usd)}
// 5일·20일 후보(순수). 한국과 같은 조건이다.
// 5일: 종가>5일선, 최근 5일 거래대금>직전 5일, 20일 고점 근처, 확정 일봉 10일 이상.
// 20일: 20일선>60일선, 60일 고점 근처, 최근 20일 오른 날 거래대금>내린 날 거래대금, 확정 일봉 61일 이상.
function usSwingRows(pool,bars,c=US_DEFAULTS,period='5d'){
 const near=(s,hi)=>s.close>=hi*(1-c.near/100),far=(s,hi,name)=>s.close>hi?name+' 고점 돌파':name+' 고점 '+pct((s.close/hi-1)*100);
 const read=pool.map(x=>[x,bars.get(x.code)?.stat]).filter(([,s])=>s?.day),day=read.reduce((a,[,s])=>s.day>a?s.day:a,''),out=[];
 for(const [x,s] of read){
  if(s.day!==day||!(s.v20>=c.minValue*1e6))continue;
  let ret,why;
  if(period==='20d'){
   if(s.n<61||!(s.c20>0)||!(s.ma20>s.ma60)||!near(s,s.h60p)||!(s.upv20>s.dnv20))continue;
   ret=(s.close/s.c20-1)*100;why=['20일 '+pct(ret),'20일선>60일선',far(s,s.h60p,'60일'),s.dnv20>0?'상승일 거래대금 '+(s.upv20/s.dnv20).toFixed(1)+'배':'상승일 거래대금 우위'];
  }else{
   if(s.n<10||!(s.c5>0)||!(s.close>s.ma5)||!(s.v5>s.v5p)||!near(s,s.h20p))continue;
   ret=(s.close/s.c5-1)*100;why=['5일 '+pct(ret),'5일선 위'];if(s.v5p>0)why.push('거래대금 직전 5일의 '+(s.v5/s.v5p).toFixed(1)+'배');why.push(far(s,s.h20p,'20일'));
  }
  if(x.mcap===null)why.push('시총 확인 못 함');
  out.push({code:x.code,name:x.name,price:x.price,rate:x.rate,value:x.usd,mcap:x.mcap,ret,why});
 }
 return {day,read:read.length,rows:out.sort((a,b)=>b.ret-a.ret).slice(0,20)};
}
const usMult=(x,base,vol20)=>x.ratio>0?x.ratio/base.elapsed:vol20>0?x.volume/(vol20*base.elapsed):null;
// 단타 1차(목록만으로): 그날 거래된 종목 중 상승률과 거래량 배수를 넘는 것. 평균을 모르면 남겨 두고 일봉으로 본다.
function usDayPool(rows,base,c=US_DEFAULTS){return usPool(rows,c).filter(x=>{const m=usMult(x,base);return x.rate>=c.dayRate&&(m===null||m>=c.dayMult)&&!(x.at&&base.day&&nyTime(x.at).day!==base.day)})}
// 단타 2차(순수): 그날 고가에서 near% 안. 고가를 모르면 빼지 않고 모른다고 적는다.
function usDayRows(pool,bars,base,c=US_DEFAULTS){
 const out=[];
 for(const x of pool){const e=bars.get(x.code),m=usMult(x,base,e?.stat?.vol20);if(m===null||m<c.dayMult)continue;
  if(usAvg(x)===null&&!(e.stat.v20>=c.minValue*1e6))continue;
  const hi=e?.hi&&e.hiDay===base.day?e.hi:null,gap=hi?((e.px||x.price)/hi-1)*100:null;if(gap!==null&&gap< -c.near)continue;
  const why=['거래량 '+(x.ratio>0?'3개월':'20일')+' 평균의 '+m.toFixed(1)+'배'+(base.part?'(시간 환산)':''),pct(x.rate),gap===null?'고가 확인 못 함':gap>=-0.05?'당일 고가':'고가 대비 '+pct(gap)];if(x.mcap===null)why.push('시총 확인 못 함');
  out.push({code:x.code,name:x.name,price:x.price,rate:x.rate,value:x.usd,mcap:x.mcap,ret:x.rate,ratio:m,why});
 }
 return out.sort((a,b)=>b.value-a.value).slice(0,20);
}
function usMethodLines(period,c=US_DEFAULTS){
 const n=v=>Number(v).toLocaleString('ko-KR');
 return ['후보: 아래 미국 목록(거래 활발·상승 상위 공개 목록)에 든 종목 안에서만 고릅니다. 미국 전체 종목에서 고른 것이 아닙니다.',
  period==='20d'?'20일: 20일선이 60일선 위(상승 추세), 60일 고점에서 '+c.near+'% 안(돌파 포함), 최근 20일 동안 오른 날 거래대금이 내린 날보다 많음. 확정 일봉 61일 이상 필요. 정렬은 20일 수익률이 높은 순입니다.'
  :period==='5d'?'5일: 종가가 5일선 위, 최근 5일 거래대금이 그 전 5일보다 많고, 20일 고점에서 '+c.near+'% 안(돌파 포함). 확정 일봉 10일 이상 필요. 정렬은 5일 수익률이 높은 순입니다.'
   :'단타: 거래량이 3개월 평균의 '+c.dayMult+'배 이상(정규장 중에는 지난 시간 비율로 환산)이고, '+c.dayRate+'% 이상 오르고, 당일 고가에서 '+c.near+'% 안에 있는 종목. 정렬은 거래대금 순입니다.',
  period!=='day'?'일봉은 끝난 정규장까지만 씁니다. 장중인 오늘 봉은 조건에 넣지 않고, 가격·등락률·거래대금만 지금 목록 값입니다.':'장이 열리기 전이나 휴일에는 지난 정규장 하루치로 판정합니다.',
  '한국과 다른 점: 하한이 달러입니다(시가총액 '+n(c.minCap)+'억 달러, 평균 거래대금 '+n(c.minValue)+'백만 달러). 단타는 거래대금이 아니라 거래량을 평균과 비교하고, 미국은 테마 자료가 없어 테마 대장 표시와 우선이 없습니다. ETF는 뺍니다.',
  '미국은 단타·5일·20일까지만 고릅니다. 60일 후보는 없습니다.'];
}
// 주도주 결과 → 화면 행(순수). 이유 칸에는 네 조건의 실제 값을 적는다.
function leadRows(v){return (v?.leaders||[]).slice(0,20).map(x=>({code:x.code,name:x.name,price:x.price,rate:x.rate,value:x.value,why:[...(x.top?['대장주 · '+x.top]:x.themes.slice(0,1)),...x.conds.filter(c=>c.key!=='rate'&&c.key!=='value').map(c=>c.text)]}))}
const US_BARS=new Map();
function create(ctx,{post,read,usTop=()=>root.MYInvestUsTopV1,pick=()=>root.MYInvestLeaderPickV1,bars=US_BARS,storage=()=>{try{return root.localStorage}catch{return null}},now=()=>Date.now()}={}){
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 let prefs=loadPrefs(storage()),host=null,body=null,foot=null,methodList=null,state={key:null,at:0,rows:null,msg:''},progress=null,busy=false,failures=0,retryTimer=null;
 let market='KR',us={key:null,at:0,rows:null,msg:''},usJob=0,usBusy=null,redraw=null,rebuildForm=null,critBox=null,picked={KR:null,US:null},picking=false,shown='';
 const isLead=()=>market==='US'?prefs.usLead:prefs.lead&&prefs.tab==='stock';
 // 실패한 결과는 20초만 붙들고, 화면이 떠 있으면 30초 간격으로 두 번까지 스스로 다시 조회한다.
 const FAIL_HOLD_MS=20000,AUTO_RETRIES=2;
 async function call(a,b){const fn=send();if(typeof fn!=='function')throw Object.assign(Error('NO_TRANSPORT'),{code:'NO_TRANSPORT'});return fn(a,b)}
 const themes=()=>typeof THM!=='undefined'&&Array.isArray(THM)?THM:[];
 const kday=t=>new Date(t+9*3600000).toISOString().slice(0,10);
 const el=(t,x,c)=>{const n=document.createElement(t);if(x!=null)n.textContent=x;if(c)n.className=c;return n};
 // 얼마나 붙들지는 고르기 모듈이 정한다(한국 장중 5분, 미국 5분). 받는 동안 보던 목록은 그대로 둔다.
 async function loadLead(force){
  if(!host)return;const M=market,P=pick();if(retryTimer!==null){clearTimeout(retryTimer);retryTimer=null}
  if(!P){picked[M]={ok:false,msg:'주도주 모듈을 불러오지 못했습니다.'};draw();return}
  picking=true;picked[M]??=P.shared.peek(M);draw();
  let v=null;try{v=await (M==='US'?P.shared.us({need:20,force}):P.shared.kr({themes:themes(),force}))}catch{}
  if(!host||market!==M)return;picking=false;picked[M]=v||{ok:false,failed:true,msg:'받지 못했어요. 잠시 뒤 다시 확인해요.'};if(isLead())draw();
 }
 async function load(force=false){
  if(isLead())return loadLead(force);
  if(market==='US')return loadUs(force);
  if(!host||busy)return;const key=prefs.tab+'|'+prefs.period+'|'+(prefs.tab==='etf'?prefs.sort:'')+'|'+JSON.stringify(prefs.criteria),ttl=state.failed?FAIL_HOLD_MS:prefs.period==='day'?55000:600000;
  if(retryTimer!==null){clearTimeout(retryTimer);retryTimer=null}
  if(!force&&state.key===key&&now()-state.at<ttl){draw();return}
  busy=true;state={...state,failed:false,msg:'불러오는 중…'};draw();
  const c=prefs.criteria;
  try{
   if(prefs.tab==='etf'){
    const d=await call('krxEtfTop',{period:prefs.period==='day'?'1d':prefs.period,minNet:c.minNetEok*1e8,maxGap:c.maxGap,sort:prefs.sort,top:20});
    state={key,at:now(),rows:etfRows(d,prefs.period),msg:d?.day?'KRX ETF 일별 '+d.days+'영업일 · '+d.day+' 기준'+(Number.isFinite(d.bench)?' · KODEX 200 '+pct(d.bench):'')+(d.base===null&&prefs.period!=='day'?' · 기간 자료 채우는 중':'')+etfNetNote(d,prefs.sort):''};
   }else if(prefs.period==='day'){
    const codes=[...new Set(themes().flatMap(t=>(t?.rows||[]).map(r=>String(r?.code||''))).filter(x=>CODE.test(x)))].slice(0,100);
    const d=await call('krxDayTop',codes.length?{codes}:{});
    state={key,at:now(),rows:dayRows(d,themes(),c,{elapsed:krElapsed(d?.day,now()),amountWon:r=>root.MYInvestLeaderRadarV1?.amountWon?.(r)??null}),msg:d?.day?(d.day===kday(now())?'오늘 5분 기록 ':'지난 거래일 5분 기록 ')+d.day+' 기준':''};
   }else{
    const d=await call('krxPeriodTop',{period:prefs.period,minCap:c.minCapEok*1e8,minValue:c.minValueEok*1e8,near:c.near/100,hiPct:c.hiPct/100,loPct:c.loPct/100,rsPct:c.rsPct/100,top:20});
    state={key,at:now(),rows:periodRows(d,prefs.period,c),msg:d?.day?'전 종목 일봉 '+d.days+'영업일 · '+d.day+' 기준':''};
   }
   failures=0;
  }catch(e){const code=String(e?.diagnostic?.code||e?.code||e?.message||''),fixed=/KRX_KEY_DENIED|KRX_EMPTY|SCOPE_BLOCKED|BAD_REQUEST|AUTH/.test(code);
   state={key,at:now(),rows:[],msg:prefs.tab==='etf'&&/KRX_KEY_DENIED/.test(code)?'KRX ETF 일별매매정보 이용 승인 전입니다. 승인되면 자동으로 채워집니다.':prefs.tab==='etf'&&/KRX_EMPTY/.test(code)?'ETF 일별 자료를 아직 받지 않았습니다(장 마감 뒤 자동으로 채움).':/KRX_EMPTY/.test(code)?'아직 계산된 자료가 없습니다(과거 일봉 채우는 중).':/SCOPE_BLOCKED|BAD_REQUEST/.test(code)?'서버(중계)에 새 기능이 아직 배포되지 않았습니다.':/AUTH/.test(code)?'로그인 후 표시됩니다.':(/RELAY_BUSY/.test(code)?'서버가 붐벼 불러오지 못했습니다':'불러오지 못했습니다')+(failures<AUTO_RETRIES?' · 30초 뒤 다시 시도합니다.':' · 아래 버튼으로 다시 조회해 주세요.'),failed:!fixed};
   // 잠깐 실패한 결과를 10분씩 붙들지 않는다. 화면이 떠 있는 동안 30초 간격으로 두 번까지 스스로 다시 조회한다.
   if(!fixed&&failures++<AUTO_RETRIES&&host)retryTimer=setTimeout(()=>{retryTimer=null;if(host&&market==='KR'&&document.hidden!==true)void load(true)},30000)}
  finally{busy=false}
  draw();
  if(prefs.tab!=='etf'&&(!progress||now()-progress.at>600000))call('krxBackfillStatus',{}).then(p=>{progress={at:now(),v:p};drawFoot()},()=>{progress={at:now(),v:null}});
 }
 // 일봉을 12종목씩 차례로 받아 이 화면의 기억에만 둔다. 서버가 붐비거나 한 묶음이 모두 실패하면 거기서 멈춘다. 돌려주는 값은 멈춘 까닭(없으면 '').
 async function usBars(codes,good,alive,step,range='3mo'){
  const fn=read||(typeof getTxt==='function'?getTxt:root.getTxt),held=e=>e&&(e.bad?now()-e.at<US_BAD_MS:good(e)),need=codes.filter(c=>!held(bars.get(c)));
  if(need.length&&typeof fn!=='function')return 'NO_TRANSPORT';
  for(let i=0;i<need.length;i+=US_BATCH){
   const part=need.slice(i,i+US_BATCH);let code='';
   const got=await Promise.all(part.map(async s=>{try{return usParse(await fn(usChartUrl(s,range),{onReadError:e=>{code=e?.code||code}}),s,now())}catch{return null}}));
   const stop=/RATE_LIMIT|BUSY|COOLDOWN|AUTH|DENIED|CLOSED/.test(code)||got.every(x=>!x);
   got.forEach((e,k)=>{if(e)bars.set(part[k],range==='1y'?{...e,year:true}:e);else if(!stop)bars.set(part[k],{bad:true,at:now()})});
   while(bars.size>400)bars.delete(bars.keys().next().value);
   if(!alive())return 'GONE';if(stop)return code||'NETWORK';
   step?.(need.length-Math.min(need.length,i+US_BATCH));
  }
  return '';
 }
 async function loadUs(force=false,again=false){
  if(!host)return;const c=prefs.usCriteria,period=prefs.usPeriod,key=period+'|'+JSON.stringify(c);
  if(usBusy===key)return;
  if(!force&&us.key===key&&now()-us.at<(us.failed?FAIL_HOLD_MS:55000)){draw();return}
  const job=++usJob,alive=()=>!!host&&job===usJob;usBusy=key;
  // 같은 조건을 다시 볼 때는 보던 목록을 둔 채 뒤에서 바꾼다.
  if(us.key!==key||!us.rows?.length){us={key,at:us.key===key?us.at:0,rows:null,msg:'미국 목록 받는 중…'};draw()}
  const set=(rows,msg,why='')=>{us={key,at:now(),rows,failed:!!why,get msg(){return (typeof msg==='function'?msg():msg)+(why?' · '+(/AUTH/.test(why)?'로그인 후 표시됩니다.':/DENIED|NO_TRANSPORT/.test(why)?'서버가 일봉을 주지 않습니다.':(/RATE_LIMIT|BUSY|COOLDOWN/.test(why)?'서버가 붐벼':'원천에서')+' 일봉을 다 받지 못했습니다. 잠시 뒤 다시 조회해 주세요.'):'')}};draw()};
  try{
   const api=usTop();if(!api){set([],'미국 목록 모듈을 불러오지 못했습니다.');return}
   const v=await api.shared.load({force:again});if(!alive())return;
   if(!v?.ok){us={key,at:now(),rows:[],failed:true,msg:v?.message||'미국 목록을 받지 못했어요.'};draw();return}
   const want=usDoneDay(now()),old=v.stale?'지난 목록 · ':'';
   if(period!=='day'){
    const all=usPool(v.rows,c),pool=all.slice(0,US_SWING_MAX);
    const show=(left,why)=>{const r=usSwingRows(pool,bars,c,period);set(r.rows,old+(r.day?r.day+'(뉴욕) 확정 일봉까지 · ':'')+'목록 '+v.rows.length+'종목 중 기준을 넘는 주식 '+all.length+'개'+(all.length>pool.length?'에서 거래대금 상위 '+pool.length+'개':'')+' · 일봉 확인 '+r.read+'개'+(left?' · 나머지 '+left+'개 받는 중':''),why)};
    // 1년치를 받아 둔 종목은 5일에도 그대로 쓴다. 3개월치만 있는 종목은 61일이 안 되면 20일에서 1년치로 다시 받는다.
    const long=period==='20d',why=await usBars(pool.map(x=>x.code),e=>e.want===want&&(!long||e.year===true||e.stat.n>=61),alive,left=>{if(left)show(left)},long?'1y':'3mo');if(alive())show(0,why);
   }else{
    const base=usBase(v,now()),pool=usDayPool(v.rows,base,c).slice(0,US_DAY_MAX);
    const why=await usBars(pool.map(x=>x.code),e=>now()-e.at<US_HI_MS||!base.live&&e.want===base.day,alive);
    // 장이 끝나면 글도 바뀌어야 하므로, 받은 때의 말이 아니라 그리는 때의 장 상태로 적는다.
    if(alive())set(usDayRows(pool,bars,base,c),()=>{const b=usBase(v,now());return old+(b.live?'오늘 정규장 진행 중':'지난 정규장'+(b.day?' '+b.day+'(뉴욕)':'')+(b.part?' 마감 전에 받은 값':' 하루치'))+' 기준 · 목록 '+v.rows.length+'종목 안에서 고름'},why);
   }
  }catch{if(alive())set(us.rows||[],'미국 후보를 만들지 못했습니다.','ERROR')}
  finally{if(job===usJob)usBusy=null}
 }
 function drawFoot(){if(!foot)return;const p=progress?.v;
  if(isLead()){foot.textContent=(market==='US'?'미국은 공개 목록(거래 활발·상승 상위) 안에서 고릅니다 · ':'한국은 5분 기록(거래대금 상위 100종목과 오늘 테마 종목) 안에서 고릅니다 · ')+'매수 신호가 아닙니다';return}
  if(market==='US'){foot.textContent='미국은 공개 목록 안에서 고른 후보이며 미국 전체 순위가 아닙니다 · 매수 신호가 아닙니다';return}
  foot.textContent=prefs.tab==='etf'?'ETF: 순자산·괴리율 기준으로 거른 뒤 정렬 · 레버리지·인버스는 이름으로 표시':p?.success?'과거 일봉 '+p.storedDays+'/'+p.keepDays+'영업일 저장'+(p.oldest?' ('+p.oldest+' ~ '+p.latest+')':'')+(p.storedDays<p.keepDays?' · 장 밖 시간에 하루 약 '+Math.max(1,Math.round((Number(p.rowCap)||45000)/5600))+'일치씩 채우는 중 · 60일 조건은 121일 이상부터':''):''}
 function draw(){
  if(!body)return;body.replaceChildren();drawFoot();drawMethod();
  if(critBox)critBox.hidden=isLead();
  const US=market==='US',LD=isLead(),state=LD?leadState():US?us:krState(),price=n=>!Number.isFinite(n)?'—':US?'$'+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):n.toLocaleString('ko-KR'),money=n=>US?usTop()?.usd?.(n)??'—':eok(n);
  shown=state.msg||'';if(shown)body.append(el('p',shown,'t2p-muted'));
  if(state.failed){const again=el('button','다시 조회','t2p-again');again.type='button';again.addEventListener('click',()=>{failures=0;void (LD?loadLead(true):US?loadUs(true,true):load(true))});body.append(again);if(!US&&!LD)return}
  const rows=state.rows||[];
  if(LD&&!rows.length)return;
  if(US&&!rows.length){if(state.rows&&!state.failed)body.append(el('p','받은 목록 안에는 조건에 맞는 종목이 없습니다. 아래 기준 숫자를 조정해 보세요.','t2p-muted'));return}
  if(!rows.length){if(state.rows&&!state.msg.includes('승인')&&!state.msg.includes('받지'))body.append(el('p','조건에 맞는 '+(prefs.tab==='etf'?'ETF가':'종목이')+' 없습니다. 아래 기준 숫자를 조정해 보세요.','t2p-muted'));return}
  const ol=el('ol',null,'t2p-list');
  rows.forEach((r,i)=>{const li=el('li',null,'t2p-row'),top=el('div',null,'t2p-top'),name=el('button',(i+1)+'. '+r.name+(US?' ('+r.code+')':''),'t2p-name');name.type='button';name.setAttribute('data-stock',r.code+'|'+r.name);
   top.append(name,el('span',price(r.price),'t2p-price'),el('span',pct(r.rate),r.rate>0?'t2p-up':r.rate<0?'t2p-down':null),el('span',money(r.value),'t2p-val'));
   const why=el('div',null,'t2p-why');for(const w of r.why)why.append(el('span',w));li.append(top,why);ol.append(li)});
  body.append(ol);
 }
 const krState=()=>state;
 // 화면을 켜 둔 채 장이 끝난 때: 상태 글이 달라졌을 때만 다시 그린다. 새로 묻지 않는다.
 function tick(){if(host&&(isLead()?leadState():market==='US'?us:krState()).msg!==shown)draw()}
 // 주도주 칸의 상태 글: 기준 시각과, 덜 확인했거나 없을 때의 까닭.
 function leadState(){const v=picked[market],P=pick();if(!v)return {rows:null,msg:'주도주 고르는 중…'};
  return {rows:v.ok?leadRows(v):[],failed:!picking&&v.failed===true,msg:[v.ok?P?.basisText(v,now()):'',P?.countText(v)||v.msg||'',picking?'새로 확인하는 중…':''].filter(Boolean).join(' · ')}}
 function controls(lead){
  const bar=el('div',null,'t2p-bar'),tabs=el('div',null,'t2p-seg'),per=el('div',null,'t2p-seg'),sort=el('div',null,'t2p-seg');
  const seg=(box,items,cur,on)=>{box.replaceChildren();for(const [k,label] of items){const b=el('button',label);b.type='button';b.setAttribute('aria-pressed',String(k===cur));b.addEventListener('click',()=>on(k));box.append(b)}};
  redraw=()=>{
   if(market==='US'){// 미국은 일반 종목의 단타·5일·20일만. 한국에서 고른 탭과 기간은 그대로 기억해 둔다.
    seg(tabs,[['stock','일반 종목']],'stock',()=>{});sort.replaceChildren();sort.hidden=true;
    seg(per,[['lead','주도주'],...Object.entries(US_PERIODS)],prefs.usLead?'lead':prefs.usPeriod,k=>{prefs=k==='lead'?{...prefs,usLead:true}:{...prefs,usLead:false,usPeriod:k};usJob++;usBusy=null;savePrefs(storage(),prefs);redraw();void load()});return}
   seg(tabs,[['stock','일반 종목'],['etf','ETF']],prefs.tab,k=>{prefs={...prefs,tab:k};savePrefs(storage(),prefs);redraw();void load()});
   seg(per,[...(prefs.tab==='etf'?[]:[['lead','주도주']]),...Object.entries(PERIODS).map(([k,v])=>[k,prefs.tab==='etf'&&k==='day'?'당일':v])],isLead()?'lead':prefs.period,k=>{prefs=k==='lead'?{...prefs,lead:true}:{...prefs,...(prefs.tab==='etf'?{}:{lead:false}),period:k};savePrefs(storage(),prefs);redraw();void load()});
   if(prefs.tab==='etf')seg(sort,Object.entries(ETF_SORTS),prefs.sort,k=>{prefs={...prefs,sort:k};savePrefs(storage(),prefs);redraw();void load()});else sort.replaceChildren();
   sort.hidden=prefs.tab!=='etf'};
  redraw();bar.append(...(lead?[lead]:[]),tabs,per,sort);
  const det=el('details',null,'t2p-crit'),form=el('div',null,'t2p-form');det.append(el('summary','기준 숫자'),form);
  rebuildForm=()=>{
   const US=market==='US',name=US?'usCriteria':'criteria',limits=US?US_LIMITS:LIMITS,base=US?US_DEFAULTS:DEFAULTS,inputs=[];form.replaceChildren();
   const put=c=>{prefs={...prefs,[name]:c};savePrefs(storage(),prefs);void load(true)};
   for(const [k,label] of Object.entries(US?US_LABELS:LABELS)){const w=el('label',label+' '),i=el('input');i.type='number';i.dataset.key=k;i.value=String(prefs[name][k]);i.min=String(limits[k][0]);i.max=String(limits[k][1]);inputs.push(i);
    i.addEventListener('change',()=>{const v=Number(i.value),[lo,hi]=limits[k];if(!(v>=lo&&v<=hi)){i.value=String(prefs[name][k]);return}put({...prefs[name],[k]:v})});w.append(i);form.append(w)}
   const reset=el('button','기본값');reset.type='button';reset.addEventListener('click',()=>{for(const i of inputs)i.value=String(base[i.dataset.key]);put({...base})});form.append(reset);
   form.append(el('p',US?'미국 기준은 한국 기준과 따로 저장됩니다.':'공통: 보통주만(우선주 제외)·스팩 제외·거래 없는 종목 제외. 관리종목 표시는 지금 받는 KRX 일별 자료에 없어 거르지 못합니다.','t2p-muted'));
  };rebuildForm();
  return {bar,det};
 }
 // 선정 방식(기본 접힘). 탭·기간·기준 숫자가 바뀌면 다시 쓴다.
 function drawMethod(){if(!methodList)return;methodList.replaceChildren(...(isLead()?pick()?.METHOD||[]:market==='US'?usMethodLines(prefs.usPeriod,prefs.usCriteria):methodLines(prefs.tab,prefs.period,prefs.criteria)).map(x=>el('li',x)))
 }
 const CSS='.t2p{margin:0 0 10px;padding:8px 10px;border:1px solid var(--line,#2a3550);border-radius:12px}.t2p h3{margin:0 0 6px;font-size:15px}.t2p-bar{display:flex;flex-wrap:wrap;gap:6px 10px;margin-bottom:6px}.t2p-seg{display:flex;gap:4px}.t2p-seg button[aria-pressed=true]{background:var(--accent,#2563eb);color:#fff}'+
  '.t2p-muted{color:var(--muted,#8a94a6);font-size:12px;margin:4px 0}.t2p-list{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:6px}.t2p-row{padding:6px 8px;border:1px solid var(--line,#2a3550);border-radius:9px}'+
  '.t2p-top{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}.t2p-name{font-weight:600;background:none;border:0;color:inherit;padding:0;cursor:pointer;text-align:left}.t2p-price{margin-left:auto}.t2p-up{color:#ef4444}.t2p-down{color:#3b82f6}.t2p-val{color:var(--muted,#8a94a6);font-size:12px}'+
  '.t2p-why{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}.t2p-why span{font-size:11px;padding:1px 6px;border-radius:8px;background:rgba(148,163,184,.12)}.t2p-form{display:flex;flex-wrap:wrap;gap:6px 12px;font-size:12px;margin:6px 0}.t2p-form input{width:80px}.t2p-how{margin:4px 0;padding-left:18px;font-size:12px;display:grid;gap:3px;color:var(--muted,#8a94a6)}';
 // lead: 탭 왼쪽에 함께 둘 단추 묶음(시장주도 TOP20의 시장 선택). market: 처음 보일 시장.
 function mount(container,{lead=null,market:first='KR'}={}){
  market=first==='US'?'US':'KR';
  host=el('section',null,'t2p');host.dataset.module='top20-period';
  if(!document.getElementById('t2p-style')){const st=el('style');st.id='t2p-style';st.textContent=CSS;document.head.append(st)}
  const {bar,det}=controls(lead);critBox=det;body=el('div');foot=el('p','','t2p-muted');
  const how=el('details',null,'t2p-crit');methodList=el('ul',null,'t2p-how');how.append(el('summary','선정 방식'),methodList);drawMethod();
  host.append(el('h3','주도주 후보 · 기간별'),bar,body,det,how,foot);container.prepend(host);void load();
  return host;
 }
 // 시장이 바뀌면 단추는 그 자리에 둔 채 기간·기준·목록만 그 시장 것으로 바꾼다.
 function setMarket(m){
  const next=m==='US'?'US':'KR';if(!host||next===market)return;market=next;usJob++;usBusy=null;
  if(retryTimer!==null){clearTimeout(retryTimer);retryTimer=null}
  redraw?.();rebuildForm?.();draw();void load();
 }
 function unmount(){if(retryTimer!==null){clearTimeout(retryTimer);retryTimer=null}failures=0;usJob++;usBusy=null;host?.remove();host=body=foot=methodList=redraw=rebuildForm=critBox=null;picking=false}
 return {mount,unmount,setMarket,tick,refresh:(force)=>load(!!force)};
}
const api=Object.freeze({PERIODS,DEFAULTS,LIMITS,loadPrefs,periodRows,krElapsed,dayRows,etfRows,etfNetNote,methodLines,US_DEFAULTS,US_PERIODS,usDoneDay,usChartUrl,usParse,usStat,usBase,usPool,usSwingRows,usDayPool,usDayRows,usMethodLines,leadRows,create});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestTop20PeriodV1=api;
})(globalThis);
