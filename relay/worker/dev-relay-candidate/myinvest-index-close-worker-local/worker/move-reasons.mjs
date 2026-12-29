// '왜 움직였나' 재료: 크게 움직인 날의 공시(국내 DART, 미국 SEC)와 뉴스(Google 뉴스 RSS 검색)를 모은다.
// - 같은 날 나온 자료를 나란히 보여 줄 뿐, 그것이 움직임의 원인이라고 판단하지 않는다.
// - 비밀값: DART_API_KEY(40자리). 없으면 공시 칸만 '설정 전'이 되고 뉴스는 그대로 읽는다. 키는 응답·오류·저장본 어디에도 넣지 않는다.
// - SEC는 자동 접속 때 User-Agent에 연락처를 밝히라고 안내한다. 값(SEC_USER_AGENT)이 없으면 SEC를 부르지 않는다(CONTACT_MISSING).
// - 글자 처리가 많아 별도 이름의 문지기 객체(REASONS_OBJECT) 안에서만 돈다. 저장도 그 객체의 저장소를 쓰고 D1은 읽지도 쓰지도 않는다
//   (전 종목 일봉 채우기가 쓰는 D1 하루 쓰기 한도와 분리).
// - 차트 아래 줄(events)은 같은 공시 저장본에 배당락(Yahoo 공개 일봉)을 더한다.
// - 뉴스는 종목마다 최근 130일치를 한 번에 묻고(pool), 차트 줄과 날짜별 칸이 그 한 벌을 나눠 쓴다. 한 번에 최대 100건만 오므로
//   꽉 찬 응답에서 기사가 없는 날은 '없음'이 아니라 일부만 받은 것(PART)이다. '다시 확인'(force)을 누르면 그런 날만 따로 묻는다.
// - Google이 이 서버를 막으면 물을 검색말(ask)만 돌려준다. 로그인 확인을 마친 중계가 사용자의 구글 스크립트로 읽어 글(via)로 다시 넘겨준다.
// - 부르는 주소는 아래 다섯 곳(DART·SEC 2·Google 뉴스·Yahoo)으로 고정이고, 밖에서 오는 값은 종목코드·종목명(기사에 쓰는 이름 포함)·날짜뿐이며 모두 형식 검사를 거친다.
import {READER_AGENT,RSS_HEADERS,fetchNoRedirect,readRss,rssArticles,plainText} from './ai-market-brief.mjs';

export const REASONS_OBJECT='move-reasons-v1';
export const REASONS=Object.freeze({DAYS_MAX:6,BACK_DAYS:130,NAME_MAX:40,NAMES_MAX:4,DISC_MAX:6,NEWS_MAX:4,DISC_FRESH_MS:20*60000,NEWS_FRESH_MS:30*60000,NEWS_SETTLED_DAYS:3,STALE_MS:7*86400000,
 MAP_FRESH_MS:30*86400000,MAP_RETRY_MS:24*3600000,NEWS_REST_MS:10*60000,NEWS_WAIT_MS:6000,NEWS_ITEMS:100,NEWS_EXTRA:2,SOURCE_REST_MS:10*60000,QUOTA_REST_MS:60*60000,TOTAL_MS:14000,ZIP_MAX:12*1024*1024,JSON_MAX:6*1024*1024,KEEP_MS:140*86400000,KEEP_MAX:Object.freeze({'news:':1500,'disc:':200,'pool:':150,'evn:':0,'evd:':300,'div2:':300,'divdoc:':900,'rest:news:':200}),PRUNE_MS:86400000});
const DAY=/^\d{4}-\d\d-\d\d$/,KR=/^[0-9][0-9A-Z]{5}$/,US=/^[A-Z][A-Z0-9.\-]{0,9}$/;
const NAME=/^[0-9A-Za-z가-힣][0-9A-Za-z가-힣 .&'()\-·+]*$/;
export const dayMs=d=>{if(!DAY.test(d||''))return NaN;const t=Date.parse(d+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===d?t:NaN};
export const addDays=(d,n)=>new Date(dayMs(d)+n*86400000).toISOString().slice(0,10);
export const kstDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
export const compact=d=>d.replace(/-/g,'');

// force:true는 사용자가 '다시 확인'을 눌렀다는 표시다. 있으면 true만 받는다.
const keysAre=(v,want)=>(!('force' in v)||v.force===true)&&Object.keys(v).filter(k=>k!=='force').sort().join('|')===want;
// 요청 형식 검사(중계와 객체가 같은 규칙을 쓴다). days는 [직전 거래일, 그날] 쌍.
export function reasonsShape(v,now=Date.now()){
 if(!v||typeof v!=='object'||Array.isArray(v)||!keysAre(v,'days|market|names|symbol'))return null;
 const {symbol,market,names,days}=v;
 if(!['KR','US'].includes(market)||typeof symbol!=='string'||!(market==='KR'?KR:US).test(symbol))return null;
 // names: 등록 이름과 기사에 쓰는 이름 1~4개. 한 번의 검색에 함께 넣으므로 수가 늘어도 바깥 요청 수는 그대로다.
 if(!Array.isArray(names)||!names.length||names.length>REASONS.NAMES_MAX||new Set(names).size!==names.length)return null;
 for(const name of names)if(typeof name!=='string'||name.length>REASONS.NAME_MAX||name!==name.trim()||name.length<2||!NAME.test(name))return null;
 if(!Array.isArray(days)||!days.length||days.length>REASONS.DAYS_MAX)return null;
 const last=dayMs(kstDay(now)),first=last-REASONS.BACK_DAYS*86400000,seen=new Set();
 for(const p of days){
  if(!Array.isArray(p)||p.length!==2)return null;const a=dayMs(p[0]),b=dayMs(p[1]);
  if(!(a<b)||b-a>15*86400000||a<first||b>last||seen.has(p[1]))return null;seen.add(p[1]);
 }
 return {symbol,market,names:names.slice(),days:days.map(p=>[p[0],p[1]]),...(v.force?{force:true}:{})};
}

// 차트 아래 '공시·뉴스·배당락' 줄 재료: 날짜 없이 종목 하나의 최근 약 석 달치를 한 번에 묻는다.
export const EVENTS=Object.freeze({DISC_MAX:60,NEWS_DAYS:84,NEWS_DAY_MAX:12,NEWS_PER_DAY:3,NEWS_FRESH_MS:6*3600000,DIV_FRESH_MS:20*3600000});
export function eventsShape(v,now=Date.now()){
 if(!v||typeof v!=='object'||Array.isArray(v)||!keysAre(v,'events|market|names|symbol')||v.events!==true)return null;
 const day=kstDay(now),q=reasonsShape({symbol:v.symbol,market:v.market,names:v.names,days:[[addDays(day,-1),day]]},now);
 return q&&{symbol:q.symbol,market:q.market,names:q.names,events:true,...(v.force?{force:true}:{})};
}

// 배당 캘린더 재료: 종목 1~5개의 지난 2년 배당락(Yahoo)과 최근 배당 결정 공시(DART, 국내). 종목코드와 시장 말고는 받지 않는다.
export const DIVIDENDS=Object.freeze({CODES_MAX:5,PAST_MAX:60,DOC_MAX:4,DOC_BYTES:3*1024*1024,DOC_RETRY_MS:12*3600000,BUDGET_MS:13000,MIN_MS:2500});
export function dividendsShape(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).join('|')!=='dividends'||!Array.isArray(v.dividends)||!v.dividends.length||v.dividends.length>DIVIDENDS.CODES_MAX)return null;
 const seen=new Set(),out=[];for(const x of v.dividends){
  if(!x||typeof x!=='object'||Object.keys(x).sort().join('|')!=='code|market'||typeof x.code!=='string'||!(x.market==='KR'?KR:x.market==='US'?US:/$^/).test(x.code)||seen.has(x.code))return null;
  seen.add(x.code);out.push({code:x.code,market:x.market})}
 return {dividends:out};
}

// ── 공통 ──
export const fail=(code,seen='')=>Object.assign(new Error(code),{code,seen});
async function bytes(res,max){
 const n=Number(res.headers?.get?.('content-length'));if(Number.isFinite(n)&&n>max){try{await res.body?.cancel?.()}catch{}throw fail('TOO_LARGE')}
 const reader=res.body?.getReader?.();if(!reader)throw fail('FORMAT');
 const parts=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){try{await reader.cancel()}catch{}throw fail('TOO_LARGE')}parts.push(value)}
 const out=new Uint8Array(size);let at=0;for(const p of parts){out.set(p,at);at+=p.byteLength}return out;
}
// 외부 오류는 주소(키가 들어 있을 수 있음)를 버리고 정해 둔 이름만 남긴다.
export const codeOf=e=>/^(?:HTTP_\d{3}|TOO_LARGE|FORMAT|REDIRECT|KEY_INVALID|KEY_BLOCKED|QUOTA|SOURCE_\d{3}|NO_COMPANY|TIMEOUT)$/.test(e?.code||'')?e.code:e?.name==='TimeoutError'||e?.name==='AbortError'?'TIMEOUT':'NETWORK';
// 왜 못 받았는지 다음에 바로 알 수 있게 남기는 짧은 표시(순수). 넘겨주기는 응답 번호와 넘겨준 곳의 호스트·경로만, 연결 실패는 갈래 이름만 적는다.
// 오류 문장에는 키가 든 주소가 들어 있을 수 있으므로 그대로 옮기지 않는다.
export function detailOf(e){
 const c=codeOf(e);if(c==='REDIRECT')return ((e.http>=300&&e.http<400?e.http+' ':'')+(typeof e.to==='string'?e.to:'')).trim().slice(0,100);
 if(c==='FORMAT')return e.seen==='HTML'?'HTML':'';if(c!=='NETWORK')return '';
 const m=String(e?.message||'');return /certificate|handshake|\b(?:ssl|tls)\b/i.test(m)?'TLS':/\bdns\b|getaddrinfo|resolve host/i.test(m)?'DNS':/connection (?:lost|reset|refused|closed)|disconnected/i.test(m)?'CONNECTION':'';
}
// DART에 보내는 머리말. 접속 이름표가 없으면 다른 주소로 돌려보낸 예가 여럿 있어 넣는다.
export const DART_HEADERS=Object.freeze({Accept:'application/json, application/zip, application/xml;q=0.9, */*;q=0.8','Accept-Language':'ko,en;q=0.8','User-Agent':READER_AGENT});
export async function get(fetchImpl,url,{headers={},max,ms}){
 if(!(ms>300))throw fail('TIMEOUT');
 const res=await fetchNoRedirect(fetchImpl,url,{method:'GET',headers,signal:AbortSignal.timeout(Math.min(ms,9000))});
 if(res.status!==200){try{await res.body?.cancel?.()}catch{}throw fail('HTTP_'+(res.status>=100&&res.status<600?res.status:500))}
 return bytes(res,max);
}
const isHtml=t=>/^\s*(?:<!doctype html|<html)/i.test(t);
export const json=b=>{const t=new TextDecoder().decode(b);try{return JSON.parse(t)}catch{throw fail('FORMAT',isHtml(t.slice(0,300))?'HTML':'')}};
// 뉴스 검색 응답이 RSS인지 본다. 안내 화면(HTML)이 대신 오면 그렇게 적는다.
export const rssOnly=xml=>{if(!/<(?:rss|channel)[\s>]/.test(xml))throw fail('FORMAT',isHtml(xml.slice(0,300))?'HTML':'');return xml};

// ── DART ──
export const dartKey=env=>{const k=typeof env?.DART_API_KEY==='string'?env.DART_API_KEY.trim():'';return !k?null:/^[0-9A-Za-z]{40}$/.test(k)?k:false};
// ZIP의 첫 파일을 읽는 통로(순수). 형식이 다르면 FORMAT.
function zipFirst(zip){
 const v=new DataView(zip.buffer,zip.byteOffset,zip.byteLength);let e=-1;
 for(let i=zip.byteLength-22;i>=0&&i>=zip.byteLength-22-65535;i--)if(v.getUint32(i,true)===0x06054b50){e=i;break}
 if(e<0)throw fail('FORMAT');
 const c=v.getUint32(e+16,true);if(c+46>zip.byteLength||v.getUint32(c,true)!==0x02014b50)throw fail('FORMAT');
 const method=v.getUint16(c+10,true),size=v.getUint32(c+20,true),h=v.getUint32(c+42,true);
 if(h+30>zip.byteLength||v.getUint32(h,true)!==0x04034b50)throw fail('FORMAT');
 const from=h+30+v.getUint16(h+26,true)+v.getUint16(h+28,true);if(from+size>zip.byteLength||![0,8].includes(method))throw fail('FORMAT');
 let stream=new Blob([zip.subarray(from,from+size)]).stream();if(method===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
 return stream;
}
// 고유번호 파일(ZIP 안의 XML 하나)에서 상장사만 'KRX코드6+고유번호8' 14글자씩 이어 붙인 한 줄로 만든다.
export async function corpMap(zip){
 const reader=zipFirst(zip).getReader(),dec=new TextDecoder(),seen=new Map();let s='',total=0;
 for(;;){const {done,value}=await reader.read();
  if(value){total+=value.byteLength;if(total>80*1024*1024){try{await reader.cancel()}catch{}throw fail('TOO_LARGE')}s+=dec.decode(value,{stream:true})}
  for(let i=s.indexOf('<stock_code>');i>=0;i=s.indexOf('<stock_code>',i+12)){
   const code=s.slice(i+12,i+18);if(!KR.test(code)||s.slice(i+18,i+31)!=='</stock_code>')continue;
   const k=s.lastIndexOf('<corp_code>',i),corp=k<0?'':s.slice(k+11,k+19);if(/^\d{8}$/.test(corp))seen.set(code,corp);
  }
  const cut=s.lastIndexOf('</list>');if(cut>=0)s=s.slice(cut+7);if(s.length>200000)throw fail('FORMAT');
  if(done)break}
 if(seen.size<1)throw fail('FORMAT');
 return [...seen].map(([a,b])=>a+b).join('');
}
export function corpOf(map,code){for(let i=0;i+14<=map.length;i+=14)if(map.startsWith(code,i))return map.slice(i+6,i+14);return null}
export const DART_STATUS={'010':'KEY_INVALID','011':'KEY_INVALID','012':'KEY_BLOCKED','020':'QUOTA','901':'KEY_INVALID'};
// 주가와 관련이 큰 공시를 앞에 둔다(순서만 바꾸고 나머지도 버리지 않음).
const DART_FIRST=/공급계약|유상증자|무상증자|전환사채|신주인수권|교환사채|영업\(?잠정|잠정\)?실적|매출액또는손익|자기주식|자사주|합병|분할|최대주주|소송|조회공시|풍문|거래정지|상장폐지|감자|배당|투자판단|주요경영사항|주요사항|영업정지|횡령|배임|양수|양도|신규시설|임상|품목허가|특허/;
const DART_LAST=/임원.{0,3}주요주주|주식등의대량보유|의결권대리행사|기업설명회|주주명부|증권발행실적|투자설명서/;
const rank=(t,a,b)=>a.test(t)?0:b.test(t)?2:1;
export const discRank=t=>rank(t.replace(/\s/g,''),DART_FIRST,DART_LAST);
// 위험 공시(순수): 보고서 이름만 보고 고른다. 본문(감사의견 내용 등)은 읽지 않으므로 이름에 드러나지 않는 위험은 잡지 못한다.
const RISKS=[['상장폐지',/상장폐지|상장적격성|정리매매/],['거래정지',/(?<!당좌)거래정지/],['관리종목',/관리종목|투자주의환기/],['횡령·배임',/횡령|배임/],['감사의견',/감사의견|의견거절|감사범위제한|비적정|부적정의견|감사보고서제출지연|사업보고서(?:등)?(?:제출지연|미제출)|제출기한연장/],['회생·파산',/회생절차|파산|부도|관리절차|워크아웃|당좌거래정지|해산사유/],
 ['불성실공시',/불성실공시/],['영업정지',/영업정지|생산중단|조업중단|허가취소|면허취소/],['감자',/감자/],['유상증자',/유상증자|유무상증자/],['전환사채 등',/전환사채|신주인수권부사채|교환사채/],['소송',/소송/],['계약 해지',/(?:공급|판매)계약해지/],['최대주주 변경',/최대주주(?:등)?변경|최대주주변경을수반|경영권분쟁/],['제재',/과징금|벌금등의부과|제재금/],['원리금 미지급',/원리금미지급|대출원리금연체|채무불이행/],
 ['자본잠식·매출 미달',/자본(?:금)?(?:전액|완전|일부|부분)?잠식|매출액\d*억?원?미만/],['회계처리 위반',/회계처리(?:기준)?(?:등)?위반/],['파생상품 손실',/파생상품거래(?:등)?(?:의)?손실/],['기한이익 상실',/기한(?:의)?이익(?:의)?상실/]];
// 풀렸거나 벗어난 공시(심사 대상 제외, 미지정, 취하, 파산신청 기각·각하), 결과만 알리는 공시, 권리 행사·조정 안내는 위험으로 치지 않는다(중요 공시로는 남는다).
// '회생절차 개시신청 기각'은 회사에 나쁜 소식일 수 있어 위험으로 둔다.
// 무혐의는 횡령·배임과 회계처리 위반에만 듣는다. 제목이 '그 혐의 + 무혐의'만으로 되어 있을 때만 풀고,
// 다른 사람·다른 혐의·재판 같은 말이 하나라도 더 있으면 위험으로 둔다(막을 말을 늘어놓지 않고 풀어 줄 모양을 정한다).
const CLEARED=/^(?:횡령(?:(?:및|또는|과|,|\/)?배임)?|배임|회계처리(?:기준)?(?:등)?위반)(?:혐의)?(?:사실확인|진행사항|불기소)?\(?(?:무혐의|혐의(?:가)?없음)(?:처분|결정|통보)?\)?(?:\(자율공시\))?$/;
const cleared=t=>CLEARED.test(t);
const RELIEF=/해제|해소|취소|철회|종결|졸업|발행결과|발행실적|최종발행가액|행사가액|전환가액|청구권행사|전환청구|만기전사채취득|자기전환사채|매도결정|미발행|대상(?:에서)?제외|대상(?:이)?아님|미지정|지정유예|취하|파산(?:선고)?신청(?:의)?(?:기각|각하)|상장유지결정/;
export function riskOf(title){
 const t=String(title||'').replace(/^(?:[\[(][^\])]*[\])])+/,'').replace(/[\sㆍ·]/g,'').replace(/(?:및|ㆍ)정지해제/g,'').replace(/허가취소|면허취소/g,'영업정지');
 if(RELIEF.test(t))return null;const ok=cleared(t);return RISKS.find(([z,re])=>re.test(t)&&!(ok&&(z==='횡령·배임'||z==='회계처리 위반')))?.[0]||null;
}
const DART_PAGES=5;
export function dartRows(j){
 const st=String(j?.status??'');if(st==='013')return {rows:[],pages:1,cut:false};
 if(st!=='000')throw fail(DART_STATUS[st]||(/^\d{3}$/.test(st)?'SOURCE_'+st:'FORMAT'));
 if(!Array.isArray(j.list))throw fail('FORMAT');
 const rows=[];for(const r of j.list){
  const no=String(r?.rcept_no??''),d=String(r?.rcept_dt??''),t=plainText(String(r?.report_nm??''),90),day=d.replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3');
  if(!/^\d{14}$/.test(no)||!Number.isFinite(dayMs(day))||!t)continue;
  rows.push({d:day,t,u:'https://dart.fss.or.kr/dsaf001/main.do?rcpNo='+no,r:discRank(t)});
 }
 if(j.list.length&&!rows.length)throw fail('FORMAT');
 const total=Math.max(1,Number(j.total_page)||1);
 return {rows,pages:Math.min(DART_PAGES,total),cut:total>DART_PAGES};
}

// 배당 결정 공시의 제목(순수). 자회사 것을 대신 낸 공시, 주주명부 기준일 공시, 주식배당은 여기서 다루지 않는다.
const DIV_TITLE=/^(?:[[(][^\])]*[\])])*현금[^가-힣]?현물배당결정$/;
export const dividendTitle=t=>DIV_TITLE.test(String(t||'').replace(/\s/g,''));
// 공시 본문(ZIP 안의 글) → 배당 내용(순수). 정정 공시는 앞에 '정정 전·후' 표가 붙으므로 마지막 '배당구분'부터 읽는다.
// 금액·기준일을 못 읽으면 null로 두고 짐작하지 않는다.
export async function dividendDoc(zip){
 const parts=[],reader=zipFirst(zip).getReader();let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>DIVIDENDS.DOC_BYTES){try{await reader.cancel()}catch{}throw fail('TOO_LARGE')}parts.push(value)}
 const all=new Uint8Array(size);let at=0;for(const p of parts){all.set(p,at);at+=p.byteLength}
 let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(all)}catch{try{text=new TextDecoder('euc-kr').decode(all)}catch{throw fail('FORMAT')}}
 return dividendText(text);
}
export function dividendText(html){
 const flat=String(html).replace(/<(?:style|script)\b[^>]*>[\s\S]*?<\/(?:style|script)>/gi,'').replace(/<[^>]*>/g,'|').replace(/&nbsp;|&#160;/g,' ').replace(/&cr;/gi,'').replace(/\s+/g,'').replace(/\|+/g,'|');
 const from=[...flat.matchAll(/배당구분\|[가-힣]{2,6}배당\|/g)].at(-1)?.index??-1;if(from<0)throw fail('FORMAT');const s=flat.slice(from,from+4000);
 const won=v=>{const n=v==null?NaN:Number(v.replace(/,/g,''));return n>0&&n<1e8?n:null};
 const date=re=>{const m=re.exec(s);if(!m)return null;const d=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');return Number.isFinite(dayMs(d))?d:null};
 const N='([\\d,]+(?:\\.\\d+)?|-)',D='\\|(\\d{4})[-./년](\\d{1,2})[-./월](\\d{1,2})',per=new RegExp('1주당배당금\\(원\\)\\|보통주식\\|'+N+'(?:\\|종류주식\\|'+N+')?').exec(s);
 return {kind:/^배당구분\|([가-힣]{2,6}배당)\|/.exec(s)?.[1]||null,common:won(per?.[1]),other:won(per?.[2]),record:date(new RegExp('배당기준일'+D)),pay:date(new RegExp('배당금지급예정일자'+D))};
}
const oldest=rows=>rows.reduce((d,r)=>!d||r.d<d?r.d:d,null);

// ── SEC ──
// 사용자가 정해 넣은 접속 표시. 비어 있으면 부르지 않고, 코드가 대신 만들지 않는다.
export const secAgent=env=>{const a=typeof env?.SEC_USER_AGENT==='string'?env.SEC_USER_AGENT.trim():'';return a.length>=5&&a.length<=120&&/^[\x20-\x7e]+$/.test(a)?a:null};
const FORMS=Object.freeze({'8-K':'주요 사건 보고(8-K)','10-Q':'분기 보고서(10-Q)','10-K':'연간 보고서(10-K)','6-K':'해외기업 수시 보고(6-K)','20-F':'해외기업 연간 보고서(20-F)','40-F':'해외기업 연간 보고서(40-F)','S-1':'증권 신고서(S-1)','S-3':'증권 신고서(S-3)','F-3':'증권 신고서(F-3)','S-4':'합병 관련 신고서(S-4)','DEF 14A':'주주총회 안내(DEF 14A)','SC 13D':'대량보유 보고(13D)','SC 13G':'대량보유 보고(13G)','SCHEDULE 13D':'대량보유 보고(13D)','SCHEDULE 13G':'대량보유 보고(13G)','424B5':'증권 발행 설명서(424B5)','4':'내부자 거래 신고(Form 4)'});
const ITEMS=Object.freeze({'1.01':'중요 계약 체결','1.02':'중요 계약 종료','1.03':'파산·회생','1.05':'사이버 보안 사고','2.01':'인수·매각 완료','2.02':'실적 발표','2.03':'채무 발생','2.05':'구조조정 비용','2.06':'자산 손상','3.01':'상장 유지 기준 통보','3.02':'미등록 증권 발행','4.01':'감사인 변경','4.02':'과거 재무제표 정정','5.01':'지배권 변경','5.02':'임원·이사 변경','5.07':'주주총회 결과','7.01':'공정공시 자료','8.01':'기타 사건'});
// SEC의 최근 목록은 1,000건까지다. 그보다 많으면 읽은 가장 오래된 날(since)을 함께 준다.
export function secRows(j,cik){
 const f=j?.filings?.recent;if(!f||!Array.isArray(f.form)||!Array.isArray(f.filingDate)||!Array.isArray(f.accessionNumber))throw fail('FORMAT');
 const rows=[];let i=0;for(;i<f.form.length&&rows.length<400;i++){
  const raw=String(f.form[i]||''),base=raw.replace(/\/A$/,''),label=Object.hasOwn(FORMS,base)?FORMS[base]:null,d=String(f.filingDate[i]||''),acc=String(f.accessionNumber[i]||'');
  if(!label||!Number.isFinite(dayMs(d))||!/^\d{10}-\d\d-\d{6}$/.test(acc))continue;
  const items=base==='8-K'?String(f.items?.[i]||'').split(',').map(x=>ITEMS[x.trim()]).filter(Boolean).slice(0,3):[],doc=String(f.primaryDocument?.[i]||'');
  rows.push({d,t:label+(raw!==base?' 정정':'')+(items.length?' · '+items.join(', '):''),u:'https://www.sec.gov/Archives/edgar/data/'+cik+'/'+acc.replace(/-/g,'')+'/'+(/^[A-Za-z0-9._\-]{1,80}$/.test(doc)?doc:''),r:['8-K','6-K','10-Q','10-K','20-F','40-F'].includes(base)?0:base==='4'?2:1});
 }
 const last=String(f.filingDate[i-1]||'');
 return {rows,since:(i<f.form.length||i>=1000)&&Number.isFinite(dayMs(last))?last:null};
}

// ── 뉴스 ──
// 뉴욕 현지 시각의 그날 0시(UTC ms). 서머타임은 표준 시간대 자료로 계산한다.
export function nyMidnight(day){
 for(const h of [4,5]){const t=dayMs(day)+h*3600000,p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t)).map(x=>[x.type,x.value]));if(p.year+'-'+p.month+'-'+p.day===day&&p.hour==='00')return t}
 return dayMs(day)+5*3600000;
}
// 직전 거래일 정규장 마감부터 그날 자정까지(현지 시각).
export const newsWindow=(market,[prev,day])=>market==='KR'?[dayMs(prev)+6.5*3600000,dayMs(day)+15*3600000]:[nyMidnight(prev)+16*3600000,nyMidnight(addDays(day,1))];
// 흔한 영어 낱말과 같은 회사 이름(Target, Gap, Block, Visa…). 미국 등록 이름 전체를 낱말 빈도와 맞춰 뽑고, 회사로 더 알려진 이름은 뺐다.
// 이 이름은 뒤에 stock·shares·earnings·Inc 같은 말이 붙은 제목만 그 회사로 본다.
const COMMON=new Set('111 abbott adc adp aes affirm agm alamo albany alight align alps amber amplitude andersen ani apa api apollo arcadia arm ars ashland atrium ats avalon aware ball bandwidth banner bark baxter bce bentley bicycle bill blend block booking box brady brunswick buckle bullish cabot cactus cadence cadre canaan capri carlisle carlyle carnival carpenter carriage carrier cato celsius cgi charter cheer circle citizens city click cns coffee cognition cohen coherent compass copa cps crane crawford crown cue cumberland dana dave decent decoy delta deluxe dine dmc dole dolphin donaldson dover dow duluth eastern eaton edison elastic employers enact enhanced ennis ensign equitable ethos eton eve everest fathom ferguson figs flex fluent flutter fold fortress fossil founder fox freedom freight friedman frontier frontline gaia gap gee genius gibraltar gorilla grab graham grail grande gravity hackett happen harmonic harrow hawkins hayward hello here heron hershey highway hilltop hippo hub icon imax immersion ing innovate intelligent inter interface intrusion itt jacobs jade jasper ke kirby knowles kt latham lattice lear lemonade lennox lexicon ligand lindsay lineage linkage lion liquidity lotus lucid lumen magna maison mara marcus marker marsh match matthews maximus maze mccormick megan mercer meridian merlin millennium minerals mink mira mohawk mosaic myers nasdaq navigator nerdy neutron newell news ni nice nip noah noodles nov nova nu on opera optimum orion otis outdoor parsons pattern pdf pearson penguin penn people perimeter pics polaris pool popular porch post ppg ppl prelude prog progressive protagonist proto q2 quantum rafael rapport recon reformation regis rein relay reliance repay revelation revolve rh ribbon riot rogers rollins root roper rpm rum sabre saga scholastic scribe sea seaboard seer shell shuttle sinclair skye snail snap sonic sonoma sos sound southern sphere spire star stem stewards stoke strategy stride strive su sui tactile tango tapestry target tat team tempest ten tennant thor tic tim toast toro travelers tron troops universal upland vale vantage vida viking vince visa waters werewolf werner westwood wise woodward xp yeti zebra zoom unity'.split(' '));
// 흔한 우리말과 같은 회사 이름. 제목에 주식·실적 이야기가 함께 있을 때만 그 회사로 본다.
const COMMON_KO=new Set('대상 남성 태양 레이 성우 영광 진영 대원 동양 캐리 카스 진도 파라다이스 코디 전방 신원 레몬 디오 나노 선진 서산 동서 동방 서원 러셀 테스 유신 유니크 오로라 엘리스 아크릴 신흥 손오공 삼진 보령 대교 화신 우진 서연 노을 하스 프리티 제우스 우성 스피어 서한 대동 핑거 케이프 배럴 대덕 하츠 유니온 오공 아스트 디바이스 서남 비비안 대현 대모 머큐리 그래피 국전 흥국 알트 넵튠 무학 피노 파루 자비스 위츠 야스 대창 덕성 조흥 원림 신풍 세동 태성 원익 부방 광무 상보 일승 알톤 포톤 앱튼 베셀 딜리 이월드 네이블 우리로 더코디 사람인 링크드 메카로 모비스 이지스 인산가 아바코 나무가 정다운 이글루 가비아 방림 선광 삼영 세방 원풍 서흥 금비 영흥 풍강 센코 힘스 꿈비 산돌 천보 클리오 리파인 샤페론 레메디 저스템 채비 조비 상상인 더라미 원준 우양 태웅 알파벳 서클 디어 로우스 체크포인트 new nc nice sbs ytn npc tp eg cs'.split(' '));
// 네 글자 이하 영문 줄임말(ADC, CRA)도 다른 뜻이 많아 흔한 낱말처럼 다룬다. 회사로 널리 알려진 것만 뺀다.
const KNOWN=new Set('AMD IBM HP HPE GM KLA UPS TSMC AIG BP SAP ASML HSBC UBS CVS MGM NXP BMO PNC CME MSCI HCA CSX TJX NRG CDW GE RTX BBVA ABB BHP CRH KB NIO JD KKR SLB EOG TKO GSK LG KT SK EPAM ARM AMC'.split(' '));
const KO=/[가-힣]/,LATIN=/^[A-Za-z0-9 .&'()\-+]+$/;
const strictKo=(name,market)=>(KO.test(name)||market==='KR')&&COMMON_KO.has(name.toLowerCase()),strictEn=(name,market)=>market==='US'&&(COMMON.has(name.toLowerCase())||/^[A-Z]{2,4}$/.test(name)&&!KNOWN.has(name));
// 영문 이름의 미국 종목은 "AAPL stock"처럼 종목코드로 쓴 기사도 함께 찾는다. 코드만 넣으면 흔한 낱말(NOW, ALL)이 쏟아져 뒤에 낱말을 붙인다.
const byTicker=(names,symbol,market)=>market==='US'&&names.every(n=>LATIN.test(n))&&symbol.length>=2;
// 이름이 여럿이어도 검색은 하루에 한 번이다. 화면이 '찾은 이름'으로 적으므로 받은 이름은 하나도 빼지 않는다.
// 흔한 영어 낱말은 'Target stock'처럼 주식 말을 붙여 찾고, 국내의 흔한 말(대상, SBS)이 있으면 주식 낱말이 함께 있는 기사로 좁힌다.
export function newsUrl(names,[prev,day],symbol='',market='KR'){
 names=[names].flat();const ko=names.some(n=>KO.test(n))||market==='KR',tick=byTicker(names,symbol,market);
 const terms=names.flatMap(n=>strictEn(n,market)?['"'+n+' stock"','"'+n+' shares"','"'+n+' earnings"']:['"'+n+'"']);
 const words=market==='KR'&&names.some(n=>strictKo(n,market))?' (주가 OR 특징주 OR 급등 OR 급락 OR 실적 OR 공시 OR 수주)':'';
 if(tick)terms.push('"'+symbol+' stock"','"'+symbol+' shares"');
 const q=(terms.length>1?'('+terms.join(' OR ')+')':terms[0])+words;
 return 'https://news.google.com/rss/search?q='+encodeURIComponent(q+' after:'+addDays(prev,-1)+' before:'+addDays(day,2))+(ko?'&hl=ko&gl=KR&ceid=KR:ko':'&hl=en-US&gl=US&ceid=US:en');
}
export const MOVE=/급등|급락|상승|하락|강세|약세|상한가|하한가|신고가|신저가|특징주|폭등|폭락|수주|계약|실적|공시|surge|jump|soar|rall|plunge|drop|fall|slump|tumble|earnings|shares/i;
export const flat=t=>t.toLowerCase().replace(/[^0-9a-z가-힣]/g,'');
const esc=s=>s.replace(/[.*+?^${}()|[\]\\\-]/g,'\\$&');
// 이름 바로 뒤에 붙어도 같은 회사로 보는 말. 이 밖의 글자가 붙으면 다른 회사일 수 있어(LG와 LG전자, 한국전력과 한국전력기술) 뺀다.
const JOSA='(?:'+['은|는|이|가|을|를|의|에|도|로|와|과|만|등|측|주|서|발|향','에(?:는|도|서|게|선|겐|만)','에서(?:는|도|만|의)','에게(?:는|도|서|만)','으로(?:는|도|서|써|만|의|부터)?','로(?:는|도|서|써|만|의|부터)','(?:으로|로)부터의','(?:와|과)(?:는|도|의)','까지(?:도|는|의)?','부터(?:는|도|의)?','보다(?:는|도)?','처럼|마저|마다|하고|한테|조차(?:도)?|뿐(?:만|이|인|아니라)?','만(?:이|은|을|의|도|으로)','(?:이)?(?:나|며|라|란|라는|라고|라며|랑|든|자|고|지만)','(?:이)?였(?:다|던|고|으나|지만)|이었(?:다|던|고|으나|지만)|이다|인|인데','주(?:는|도|가|의|를|들|식)','주가(?:는|도|가|를|에)','측(?:은|이|에|의|도|과)'].join('|')+')';
// 제목에서 이름을 찾는 식. 낱말 사이 띄어쓰기·부호는 달라도 되지만 '&'는 있어야 하고(L&F와 LF는 다른 회사), 한 글자 영문은 앞뒤와 떨어져 있어야 한다.
// 대문자로 시작하는 영문 낱말은 제목에서도 대문자로 시작해야 한다("price target raised"는 Target이 아님).
function bodyOf(name){
 const word=w=>/[가-힣]/.test(w)?w:[...w].map((c,i)=>/[A-Za-z]/.test(c)?i===0&&c===c.toUpperCase()?c:'['+c.toLowerCase()+c.toUpperCase()+']':c).join('');
 const parts=name.match(/[0-9A-Za-z]+|[가-힣]+/g)||[];let out='',at=0;
 parts.forEach((p,i)=>{const j=name.indexOf(p,at),gap=name.slice(at,j),was=parts[i-1];if(i)out+=gap.includes('&')?'\\s{0,2}(?:&|앤|[Aa]nd)\\s{0,2}':'[^0-9A-Za-z가-힣]{'+(gap&&LATIN.test(was+p)&&(was.length===1||p.length===1)?1:0)+',3}';out+=word(p);at=j+p.length});
 return out+(name.endsWith('+')?'\\+':'');
}
const STOCKY=/주가|주식|증시|코스피|코스닥|특징주|급등|급락|폭등|폭락|상한가|하한가|신고가|신저가|상승|하락|강세|약세|반등|실적|영업이익|영업손실|매출|순이익|순손실|흑자|적자|공시|수주|공급계약|배당|유상증자|무상증자|자사주|목표가|목표주가|주주|종목|투자의견/;
// 'Booking Holdings stock', 'Lucid Group shares'처럼 회사 말이 사이에 끼어도 같은 회사로 본다.
const FIRM='(?:\\s+(?:Holdings?|Group|Companies))?';
const SAY=FIRM+"(?:['’]s)?\\s+(?:[Qq][1-4]\\s+)?(?:[Ss]tock|STOCK|[Ss]hares?|SHARES?|[Ee]arnings|EARNINGS)(?![A-Za-z0-9])";
// 그룹 이름 뒤에 한 칸 띄고 이어지면 다른 상장사나 야구단인 말(CJ ENM, LG CNS, LG 트윈스). 등록된 국내 이름 전체에서 뽑았다.
const NEXT='(?!\\s(?:ENM|CGV|바이오사이언스|U\\+|유플러스|CNS|I&C|ELECTRIC|일렉트릭|D&D|C&C|Life Design|PLUS|KCP|KPS|KDN|트윈스|위즈|베어스|이글스|자이언츠|라이온즈|타이거즈|랜더스|다이노스|히어로즈))';
// 짧게 줄인 미국 이름 뒤에 이 말이 이어지면 다른 회사다(Citi Trends, J&J Snack Foods, Vertex Inc., Hilton Grand Vacations, Marriott Vacations, Novo Banco).
const OTHER_US=Object.freeze({C:'\\s+Trends',JNJ:'\\s+Snack',VRTX:',?\\s+Inc(?![a-z])',HLT:'\\s+Grand\\s+Vac',MAR:'\\s+(?:Vacations|Vacation\\s+Club)',NVO:'\\s+Banco'});
// '대상'은 '임직원 대상 지급', '상장폐지 대상 종목'처럼 거의 모든 기사에 나온다. 제목 맨 앞이나 부호 바로 뒤에서 주어로 쓰였거나 종목코드·주가가 바로 붙은 것만 회사로 본다.
const DAESANG=new RegExp('(?:^|[\\])>"\'“”‘’,·…|:/]\\s*|특징주\\s+)대상(?!\\s*(?:홀딩스|종목|기업|회사|업체|은행|상품|펀드|주식|주주|확대|축소|아니|여부|지역|선정|제외|추가))(?=$|[^0-9A-Za-z가-힣]|'+JOSA+'(?:$|[^0-9A-Za-z가-힣]))|(?<![가-힣])대상(?:\\s?\\(001680\\)|\\s주가)');
// 회사 이름을 쓰는 운동팀 경기 기사(가스공사, KCC 꺾고 3연승). 주식 이야기가 분명하면 남긴다.
const SPORT=/\d연[승패]|꺾[고은었]|꺾어|완파|역전승|프로농구|프로야구|프로배구|KBL|V리그|플레이오프|홈경기|원정경기|챔프전/,MONEY=/주가|주식|증시|코스피|코스닥|특징주|상한가|하한가|실적|영업이익|매출|공시|수주|목표가/;
function nameTest(name,symbol,market){
 const body=bodyOf(name),pref=market==='KR'&&symbol&&!symbol.endsWith('0')?'(?:\\d?우(?:[BC]|선주)?)?':'';
 if(market!=='US'||!LATIN.test(name)){
  // 이름 뒤에 '&'로 다른 글자가 이어지면 다른 회사다(KT와 KT&G).
  const re=new RegExp('(?<![0-9A-Za-z가-힣])'+body+pref+'(?!&[0-9A-Za-z가-힣])'+NEXT+'(?=$|[^0-9A-Za-z가-힣]|'+JOSA+'(?:$|[^0-9A-Za-z가-힣]))');
  if(name==='대상')return t=>DAESANG.test(t)&&STOCKY.test(t);
  const game=t=>market==='KR'&&SPORT.test(t)&&!MONEY.test(t);
  return strictKo(name,market)?t=>re.test(t)&&STOCKY.test(t):t=>re.test(t)&&!game(t);
 }
 const own='(?<![A-Za-z0-9])'+body+'(?!&[0-9A-Za-z])'+(OTHER_US[symbol]?'(?!'+OTHER_US[symbol]+')':'');
 const re=strictEn(name,market)?new RegExp(own+'(?:'+SAY+"|"+FIRM+",?\\s+(?:Inc|Corp|Corporation|PLC|Ltd)(?![A-Za-z0-9]))|(?<![A-Za-z])(?:[Ss]hares|[Ss]tock) of "+body+"(?![A-Za-z0-9]|\\s+[A-Z]|&[0-9A-Za-z])"):new RegExp(own+'(?![A-Za-z0-9])');
 return t=>re.test(t);
}
// 이름이 흔한 낱말이라 주식 이야기가 있는 제목만 골랐는지. 이때 비어 있다고 '없음'이라고 하면 안 된다.
export const stockOnly=(names,market)=>[names].flat().some(n=>strictKo(n,market)||strictEn(n,market));
// 제목이 이 종목을 가리키는지 보는 검사(순수). 이름이 여럿이면 하나라도 맞으면 된다.
export function titleTest(names,symbol='',market='KR'){
 names=[names].flat();const tests=names.map(n=>nameTest(n,symbol,market));
 if(byTicker(names,symbol,market)){
  // 종목코드는 대문자 그대로이고 주식 이야기임이 드러날 때만. 이름 첫 낱말이 코드와 같으면(Meta Platforms, META) 그 낱말도 같은 조건으로 본다.
  const first=(names[0].match(/[0-9A-Za-z]+/)||[''])[0],word=first.toUpperCase()===symbol?'(?:'+esc(symbol)+'|'+esc(first)+')':esc(symbol);
  const tick=new RegExp('[(:$]'+esc(symbol)+'(?![A-Za-z0-9])|(?<![A-Za-z0-9])'+word+SAY);tests.push(t=>tick.test(t));
 }
 return t=>tests.some(f=>f(t));
}
export function pickNews(list,names,[from,to],symbol='',market='KR',max=REASONS.NEWS_MAX){
 const seen=new Set(),about=titleTest(names,symbol,market);
 return list.filter(x=>x.u&&x.at!==null&&x.at>=from&&x.at<to&&about(x.t)).filter(x=>{const k=flat(x.t).slice(0,40);if(seen.has(k))return false;seen.add(k);return true})
  .sort((a,b)=>MOVE.test(b.t)-MOVE.test(a.t)||b.at-a.at).slice(0,max).map(x=>({t:x.t,s:x.s||'매체 미확인',at:x.at,u:x.u}));
}

// 검색 주소 → 구글 스크립트에 넘길 검색말과 지역.
export const askOf=url=>{const u=new URL(url);return {q:u.searchParams.get('q'),lang:u.searchParams.get('hl')==='ko'?'ko':'en'}};
// 뉴스 응답 글 → 기사 목록(순수). full: 100건이 꽉 찼거나 중간에 끊겨, 여기 없는 기사가 더 있을 수 있다.
export function feedOf(text){
 const xml=rssOnly(text);let n=0;for(let i=xml.indexOf('</item>');i>=0;i=xml.indexOf('</item>',i+7))n++;
 return {list:rssArticles(xml,{host:'news.google.com',max:REASONS.NEWS_ITEMS}),full:n>=REASONS.NEWS_ITEMS||!/<\/rss>\s*$/.test(xml)};
}
export async function searchNews(fetchImpl,url,ms){
 const res=await fetchNoRedirect(fetchImpl,url,{headers:RSS_HEADERS,signal:AbortSignal.timeout(ms)});
 if(res.status!==200){try{await res.body?.cancel?.()}catch{}throw fail('HTTP_'+(res.status>=100&&res.status<600?res.status:500))}
 return feedOf(await readRss(res,{maxBytes:400000,items:REASONS.NEWS_ITEMS}));
}
// Google이 막은 것과 그 밖의 실패(시간 초과·연결 끊김)를 나눈다. 막힌 것은 '다시 확인'을 눌러도 쉬는 시간을 지킨다.
export const blocked=why=>/^HTTP_(?:403|429|5\d\d)$|^REDIRECT$/.test(why);
// 구글 스크립트가 준 실패 표시 → 여기서 쓰는 사유 이름.
export const gasWhy=r=>r?.code==='DEV_NEWS_UPSTREAM_HTTP'&&r.upstreamHttp>=100&&r.upstreamHttp<600?'HTTP_'+r.upstreamHttp:/^DEV_NEWS_(?:SIZE|NOT_RSS|UNREADABLE)$/.test(r?.code||'')?'FORMAT':'NETWORK';

const nyDay=ms=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ms));
// Yahoo 일봉 응답 → 배당락일(순수). 자료가 열흘 넘게 묵었으면(다른 시장 기호의 껍데기) null.
export function dividendRows(j,now,max=12){
 const x=j?.chart?.result?.[0];if(!x||!x.meta)throw fail('FORMAT');
 const last=Array.isArray(x.timestamp)&&x.timestamp.length?x.timestamp.at(-1)*1000:Number(x.meta.regularMarketTime)*1000;if(!(now-last<10*86400000))return null;
 const off=Number.isFinite(x.meta.gmtoffset)?x.meta.gmtoffset*1000:0,cur=/^[A-Z]{3}$/.test(x.meta.currency||'')?x.meta.currency:null,out=new Map();
 for(const v of Object.values(x.events?.dividends||{})){const at=Number(v?.date)*1000,a=Number(v?.amount);if(!Number.isFinite(at)||at<=0||!(a>0))continue;const d=new Date(at+off).toISOString().slice(0,10);out.set(d,{d,a,...(cur?{c:cur}:{})})}
 return [...out.values()].sort((a,b)=>a.d<b.d?1:-1).slice(0,max);
}

// ── 모으기(별도 객체 안) ──
// via: 중계가 구글 스크립트로 읽어 온 것 [{day:null|날짜, xml}|{day, fail}]. 이때는 외부를 부르지 않고 뉴스 칸만 돌려준다.
export async function moveReasonsOp({storage,env,input,inflight=new Map(),fetchImpl=fetch,now=Date.now,total=REASONS.TOTAL_MS,one=null}){
 const many=!one&&input&&'dividends' in input?dividendsShape(input):null;if(!one&&input&&'dividends' in input){
  if(!many)return null;
  // 한 종목씩 차례로 읽는다(고유번호 파일을 여러 번 받지 않게). 시간이 모자라 못 본 종목은 WAIT로 두고 화면이 다시 묻는다.
  const start=now(),stocks=[];for(const x of many.dividends){
   const rest=DIVIDENDS.BUDGET_MS-(now()-start);
   stocks.push(rest<DIVIDENDS.MIN_MS?{...x,past:{state:'WAIT',rows:[]},decided:{state:'WAIT',rows:[]}}:await moveReasonsOp({storage,env,inflight,fetchImpl,now,total:rest,one:{symbol:x.code,market:x.market,dividend:true}}));
  }
  return {status:'ok',at:now(),stocks};
 }
 const {via=null,...ask0}=input||{},q=one||eventsShape(ask0,now())||reasonsShape(ask0,now());if(!q||via&&!Array.isArray(via))return null;
 if(via)return run();
 const key=JSON.stringify(q);if(inflight.has(key))return inflight.get(key);
 const job=run().finally(()=>inflight.delete(key));inflight.set(key,job);return job;

 async function run(){
  const t0=now(),left=()=>total-(now()-t0);
  const read=async k=>{try{return await storage.get(k)}catch{return null}},write=async(k,v)=>{try{await storage.put(k,v)}catch{}};
  // 쉬는 동안에도 처음 막힌 사유와 넘겨준 곳을 그대로 돌려준다. 어디로 넘겨줬는지 적지 않던 때의 기록이면 쉬지 않고 다시 물어 적는다.
  const resting=async src=>{const r=await read('rest:'+src);return r&&r.until>now()&&!(r.why==='REDIRECT'&&r.detail===undefined)?r:null};
  const rest=(src,e,ms)=>write('rest:'+src,{at:now(),until:now()+ms,why:codeOf(e),detail:detailOf(e)});
  const restFor=(src,e)=>{const why=codeOf(e);return why==='QUOTA'?rest(src,e,REASONS.QUOTA_REST_MS):/^HTTP_(?:403|429|5\d\d)$|^KEY_|^FORMAT$|^TOO_LARGE$|^REDIRECT$/.test(why)?rest(src,e,REASONS.SOURCE_REST_MS):null};
  // 종목 하나의 최근 130일 공시. 새로 받지 못하면 7일 안의 저장본을 '지난 자료'로 준다.
  // 차트 줄과 '왜 움직였나'가 동시에 물어도 원천은 한 번만 부른다.
  async function cachedDisc(k,src,load){
   if(inflight.has(k))return inflight.get(k);
   const job=freshDisc(k,src,load).finally(()=>inflight.delete(k));inflight.set(k,job);return job;
  }
  async function freshDisc(k,src,load){
   const c=await read(k),age=c?now()-c.at:Infinity;
   if(c&&age>=0&&age<REASONS.DISC_FRESH_MS)return {state:'ok',rows:c.rows,at:c.at,base:c.base,since:c.since};
   let {why,detail}=await resting(src)||{};
   if(!why)try{const v=await load();await write(k,{at:now(),rows:v.rows,base:v.base||null,since:v.since||null});return {state:'ok',rows:v.rows,at:now(),base:v.base||null,since:v.since||null}}catch(e){why=codeOf(e);detail=detailOf(e);if(why!=='NO_COMPANY')await restFor(src,e)}
   return c&&age<REASONS.STALE_MS&&why!=='NO_COMPANY'?{state:'ok',stale:true,why,detail,rows:c.rows,at:c.at,base:c.base,since:c.since}:{state:why,detail,rows:[]};
  }
  async function dart(){
   const k=dartKey(env);if(k===null)return {state:'KEY_MISSING',rows:[]};if(k===false)return {state:'KEY_INVALID',rows:[]};
   return cachedDisc('disc:KR:'+q.symbol,'dart',async()=>{
    let m=await read('corp-map');
    const pull=async()=>{const b=await get(fetchImpl,'https://opendart.fss.or.kr/api/corpCode.xml?crtfc_key='+k,{headers:DART_HEADERS,max:REASONS.ZIP_MAX,ms:left()});
     if(b.byteLength<4||b[0]!==0x50||b[1]!==0x4b){const s=/<status>(\d{3})<\/status>/.exec(new TextDecoder().decode(b.subarray(0,2000)))?.[1];throw fail(DART_STATUS[s]||(s?'SOURCE_'+s:'FORMAT'))}
     m={at:now(),map:await corpMap(b)};await write('corp-map',m)};
    const base=!/0$/.test(q.symbol)?q.symbol.slice(0,5)+'0':null;
    const find=()=>{const own=corpOf(m.map,q.symbol);if(own)return {corp:own,base:null};const b=base&&corpOf(m.map,base);return b?{corp:b,base}:null};
    if(!m)await pull();else if(now()-m.at>REASONS.MAP_FRESH_MS)try{await pull()}catch(e){if(/^KEY_|^QUOTA$/.test(codeOf(e)))throw e}
    let hit=find();if(!hit&&now()-m.at>REASONS.MAP_RETRY_MS){await pull();hit=find()}
    if(!hit)throw fail('NO_COMPANY');
    const end=kstDay(now()),from=addDays(end,-REASONS.BACK_DAYS),page=async n=>dartRows(json(await get(fetchImpl,'https://opendart.fss.or.kr/api/list.json?crtfc_key='+k+'&corp_code='+hit.corp+'&bgn_de='+compact(from)+'&end_de='+compact(end)+'&sort=date&sort_mth=desc&page_count=100&page_no='+n,{headers:DART_HEADERS,max:REASONS.JSON_MAX,ms:left()})));
    const first=await page(1),rows=first.rows;for(let n=2;n<=first.pages;n++)rows.push(...(await page(n)).rows);
    // 최근 것부터 오므로 다 읽지 못했으면 읽은 가장 오래된 날을 남긴다. 그날과 그 앞은 일부만 본 것이다.
    return {rows,base:hit.base,since:first.cut?oldest(rows):null};
   });
  }
  async function sec(){
   const ua=secAgent(env);if(!ua)return {state:'CONTACT_MISSING',rows:[]};
   const headers={'User-Agent':ua,Accept:'application/json'};
   return cachedDisc('disc:US:'+q.symbol,'sec',async()=>{
    let m=await read('cik-map');
    const pull=async()=>{const j=json(await get(fetchImpl,'https://www.sec.gov/files/company_tickers.json',{headers,max:REASONS.JSON_MAX,ms:left()}));
     const t=[];for(const r of Object.values(j||{})){const s=String(r?.ticker||'').toUpperCase(),c=Number(r?.cik_str);if(US.test(s)&&Number.isSafeInteger(c)&&c>0&&c<1e10)t.push(s+':'+c)}
     if(!t.length)throw fail('FORMAT');m={at:now(),map:'|'+t.join('|')+'|'};await write('cik-map',m)};
    const find=()=>{const s='|'+q.symbol.replace(/\./g,'-')+':',i=m.map.indexOf(s);return i<0?null:m.map.slice(i+s.length,m.map.indexOf('|',i+1))};
    if(!m)await pull();else if(now()-m.at>REASONS.MAP_FRESH_MS)try{await pull()}catch{}
    let cik=find();if(!cik&&now()-m.at>REASONS.MAP_RETRY_MS){await pull();cik=find()}
    if(!cik)throw fail('NO_COMPANY');
    const from=addDays(kstDay(now()),-REASONS.BACK_DAYS);
    const v=secRows(json(await get(fetchImpl,'https://data.sec.gov/submissions/CIK'+cik.padStart(10,'0')+'.json',{headers,max:REASONS.JSON_MAX,ms:left()})),cik);
    return {rows:v.rows.filter(r=>r.d>=from),since:v.since&&v.since>=from?v.since:null};
   });
  }
  // ── 뉴스 ──
  const POOL='pool:'+q.market+':'+q.symbol,SOFT='news:'+q.market+':'+q.symbol,asks=[];
  const sameNames=c=>!!c&&JSON.stringify(c.names)===JSON.stringify(q.names),about=q.names?titleTest(q.names,q.symbol,q.market):null;
  const poolRange=()=>[addDays(kstDay(now()),-REASONS.BACK_DAYS),kstDay(now())];
  // 막힌 것은 모든 종목이 함께 쉬고, 시간 초과 같은 실패는 그 종목만 쉰다. '다시 확인'은 뒤의 것만 건너뛴다.
  const newsRest=async()=>await resting('news')||(q.force?null:await resting(SOFT));
  const newsFail=e=>rest(blocked(codeOf(e))?'news':SOFT,e,REASONS.NEWS_REST_MS);
  // 구글 스크립트로 물을 검색말을 남긴다. 그쪽도 방금 실패했으면 쉰다.
  const askGas=async(url,day=null)=>{if(asks.length<REASONS.NEWS_EXTRA&&!await gasRest())asks.push({day,...askOf(url)})};
  const gasRest=async()=>{const r=await resting('newsgas');return r&&!(q.force&&!blocked(r.why))?r:null};
  const keepPool=async f=>{const c={at:now(),names:q.names,full:f.full,list:f.list.filter(x=>x.u&&x.at!==null&&about(x.t)).map(({t,s,at,u})=>({t,s,at,u}))};await write(POOL,c);return c};
  // 종목 하나의 최근 130일 뉴스 한 벌. need: 이 시각 뒤에 받은 것이면 다시 묻지 않는다.
  async function pool(need){
   const c=await read(POOL),same=sameNames(c),age=c?now()-c.at:Infinity;
   if(same&&age>=0&&c.at>=need)return {state:'ok',...c};
   const v=via?via.find(x=>!x.day):null,url=newsUrl(q.names,poolRange(),q.symbol,q.market);let why,detail;
   if(v?.xml)try{return {state:'ok',...await keepPool(feedOf(v.xml))}}catch(e){why=codeOf(e);detail=detailOf(e)}
   else{
    ({why,detail}=await newsRest()||{});
    if(!why&&via)why='NETWORK';
    if(!why)try{
     const job=inflight.get(POOL)||searchNews(fetchImpl,url,REASONS.NEWS_WAIT_MS).then(keepPool).finally(()=>inflight.delete(POOL));inflight.set(POOL,job);
     return {state:'ok',...await job};
    }catch(e){why=codeOf(e);detail=detailOf(e);await newsFail(e)}
   }
   if(!via)await askGas(url);
   return same&&age<REASONS.STALE_MS?{state:'ok',stale:true,why,detail,...c}:{state:why,detail,list:[]};
  }
  async function allNews(){
   const keyOf=p=>'news:'+q.market+':'+q.symbol+':'+p[1]+':'+p[0],settledAt=p=>dayMs(p[1])+(REASONS.NEWS_SETTLED_DAYS+1)*86400000;
   const saved=await Promise.all(q.days.map(p=>read(keyOf(p)))),done=i=>sameNames(saved[i])&&saved[i].at>=settledAt(q.days[i]),wait=q.days.map((_,i)=>i).filter(i=>!done(i));
   const out=saved.map(c=>({state:'ok',rows:c?.rows||[]}));if(!wait.length)return out;
   // 확정된 날(3일 지난 날)만 남았으면 그 뒤에 받은 한 벌이면 되고, 최근 날이 있으면 30분 안의 것이어야 한다.
   const f=await pool(Math.max(...wait.map(i=>Math.min(settledAt(q.days[i]),now()-REASONS.NEWS_FRESH_MS))));
   const keep=async(i,rows,at)=>{if(at>=settledAt(q.days[i]))await write(keyOf(q.days[i]),{at,names:q.names,rows});return {state:'ok',rows}};
   const pick=(list,p)=>pickNews(list,q.names,newsWindow(q.market,p),q.symbol,q.market);let extra=0;
   for(const i of wait){
    const p=q.days[i],c=sameNames(saved[i])?saved[i]:null,v=via?.find(x=>x.day===p[1]);
    if(v?.xml)try{const d=feedOf(v.xml),rows=pick(d.list,p);out[i]=rows.length||!d.full?await keep(i,rows,now()):{state:'PART',rows};continue}catch{}
    if(f.state!=='ok'){out[i]=c?{state:'ok',stale:true,why:f.state,detail:f.detail,rows:c.rows}:{state:f.state,detail:f.detail,rows:[]};continue}
    const rows=pick(f.list,p);
    if(f.stale){out[i]={state:'ok',stale:true,why:f.why,detail:f.detail,rows:rows.length?rows:c?.rows||[]};continue}
    if(rows.length||!f.full){out[i]=await keep(i,rows,f.at);continue}
    out[i]=c?.rows.length?{state:'ok',rows:c.rows}:{state:'PART',rows:[]};
    // 기사가 많은 종목에서 빠진 날은 사용자가 '다시 확인'을 눌렀을 때만, 한 번에 두 날까지 따로 묻는다.
    if(out[i].state==='PART'&&q.force&&!via&&extra<REASONS.NEWS_EXTRA){
     extra++;const url=newsUrl(q.names,p,q.symbol,q.market);
     if(await resting('news')){await askGas(url,p[1]);continue}
     try{if(!(left()>1000))throw fail('TIMEOUT');const d=await searchNews(fetchImpl,url,Math.min(REASONS.NEWS_WAIT_MS,left())),rows=pick(d.list,p);if(rows.length||!d.full)out[i]=await keep(i,rows,now())}
     catch(e){if(blocked(codeOf(e)))await newsFail(e);await askGas(url,p[1])}
    }
   }
   return out;
  }
  // 최근 석 달 뉴스 가운데 기사가 몰린 날. 큰 회사는 날마다 기사가 있어 실적·수주·급등락처럼 주가 이야기가 있는 제목만 센다.
  async function newsDays(){
   const f=await pool(now()-EVENTS.NEWS_FRESH_MS);if(f.state!=='ok')return {state:f.state,detail:f.detail,rows:[]};
   const from=addDays(kstDay(now()),-EVENTS.NEWS_DAYS),by=new Map();
   for(const x of pickNews(f.list,q.names,[dayMs(from)-9*3600000,now()+600000],q.symbol,q.market,100)){if(!MOVE.test(x.t))continue;const d=q.market==='KR'?kstDay(x.at):nyDay(x.at);(by.get(d)||by.set(d,[]).get(d)).push({d,...x})}
   const rows=[...by].sort((a,b)=>b[1].length-a[1].length||(a[0]<b[0]?1:-1)).slice(0,EVENTS.NEWS_DAY_MAX).sort((a,b)=>a[0]<b[0]?1:-1).flatMap(([,v])=>v.slice(0,EVENTS.NEWS_PER_DAY).map((x,i)=>i?x:{...x,n:v.length}));
   return {state:'ok',rows,...(f.stale?{stale:true,why:f.why,detail:f.detail}:{})};
  }
  // 배당락일: Yahoo 공개 일봉의 배당 기록(지난 것만). 국내는 코스피(.KS)로 묻고 없으면 코스닥(.KQ)으로 묻는다.
  async function dividends(range='6mo',prefix='evd:',max=12){
   const k=prefix+q.market+':'+q.symbol,c=await read(k),age=c?now()-c.at:Infinity;if(c&&age>=0&&age<EVENTS.DIV_FRESH_MS)return {state:'ok',rows:c.rows};
   let {why,detail}=await resting('yahoo')||{};
   if(!why)try{
    let rows=null;for(const s of q.market==='KR'?[q.symbol+'.KS',q.symbol+'.KQ']:[q.symbol.replace(/\./g,'-')]){
     try{rows=dividendRows(json(await get(fetchImpl,'https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(s)+'?interval=1d&range='+range+'&events=div',{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0'},max:REASONS.JSON_MAX,ms:left()})),now(),max)}catch(e){if(codeOf(e)!=='HTTP_404')throw e}
     if(rows)break}
    if(!rows)throw fail('NO_COMPANY');
    await write(k,{at:now(),rows});return {state:'ok',rows};
   }catch(e){why=codeOf(e);detail=detailOf(e);if(/^HTTP_(?:401|403|429|5\d\d)$|^REDIRECT$/.test(why))await rest('yahoo',e,REASONS.SOURCE_REST_MS)}
   return c&&age<REASONS.STALE_MS?{state:'ok',stale:true,rows:c.rows}:{state:why,detail,rows:[]};
  }
  // 배당 결정 공시(국내): 최근 130일 목록에서 고르고 본문은 공시마다 한 번만 읽어 둔다. 정정이 나오면 앞의 것은 버린다.
  async function decided(){
   if(q.market!=='KR')return {state:'NOT_COVERED',rows:[]};
   const disc=await dart();if(disc.state!=='ok')return {state:disc.state,...told(disc),rows:[]};
   const list=disc.rows.filter(r=>dividendTitle(r.t)).sort((a,b)=>a.u<b.u?1:-1),rows=[],amended=[];
   for(const r of list.slice(0,DIVIDENDS.DOC_MAX)){
    const no=r.u.slice(-14),row={no,filed:r.d,...await doc(no)},amend=/^[[(][^\])]*정정/.test(r.t);
    // 정정 공시보다 앞선 같은 배당(기준일이나 구분이 같은 것, 읽지 못했으면 바로 앞의 것)은 버린다. 정정이 이어지면 처음 것까지 버린다.
    const same=amended.findIndex(x=>x.record&&x.record===row.record),i=same>=0?same:amended.findIndex(x=>!x.kind||!row.kind||x.kind===row.kind);
    if(i>=0){if(!amend)amended.splice(i,1);continue}
    rows.push(row);if(amend)amended.push(row);
   }
   return {state:'ok',...told(disc),...(disc.base?{base:disc.base}:{}),rows};
  }
  async function doc(no){
   const k='divdoc:'+no,c=await read(k),pick=v=>({kind:v.kind,amount:/0$/.test(q.symbol)?v.common:v.other,record:v.record,pay:v.pay});
   if(c?.v)return pick(c.v);if(c&&now()-c.at<DIVIDENDS.DOC_RETRY_MS)return {why:c.why};
   const held=await resting('dart');if(held)return {why:held.why};
   try{
    const b=await get(fetchImpl,'https://opendart.fss.or.kr/api/document.xml?crtfc_key='+dartKey(env)+'&rcept_no='+no,{headers:DART_HEADERS,max:DIVIDENDS.DOC_BYTES,ms:left()});
    if(b.byteLength<4||b[0]!==0x50||b[1]!==0x4b){const s=/<status>(\d{3})<\/status>/.exec(new TextDecoder().decode(b.subarray(0,2000)))?.[1];throw fail(DART_STATUS[s]||(s?'SOURCE_'+s:'FORMAT'))}
    const v=await dividendDoc(b);await write(k,{at:now(),v});return pick(v);
   }catch(e){
    // 본문 하나를 못 읽은 것은 그 공시만 12시간 쉬고, 키·한도 문제는 공시 전체가 쉰다.
    const why=codeOf(e);if(/^KEY_|^QUOTA$|^HTTP_(?:403|429)$/.test(why))await restFor('dart',e);else if(!/^(?:TIMEOUT|NETWORK)$/.test(why))await write(k,{at:now(),why});
    return {why};
   }
  }
  // 왜 못 받았는지: 저장본을 보여 줄 때도(stale) 새로 받지 못한 사유(why)와 표시(detail)를 함께 준다.
  const told=x=>({...(x.stale?{stale:true}:{}),...(x.stale&&x.why?{why:x.why}:{}),...(x.detail?{detail:x.detail}:{})});
  const newsPart=n=>({state:n.state,...told(n),rows:n.rows});
  const dayPart=n=>({news:n.rows,newsState:n.state,...(n.stale?{newsStale:true}:{}),...(n.stale&&n.why?{newsWhy:n.why}:{}),...(n.detail?{newsDetail:n.detail}:{})});
  // 직접 읽기가 막혔을 때 중계가 할 일(ask)과, 구글 스크립트 쪽도 쉬고 있으면 그 까닭(gas).
  const gasPart=async()=>{const r=await gasRest();return {...(asks.length?{ask:asks}:{}),...(r?{gas:{why:r.why}}:{})}};
  if(via){
   // 구글 스크립트에서 온 것은 요청한 검색말 그대로인지 중계가 확인했다. 실패했으면 적고 쉰다.
   const bad=via.find(x=>typeof x?.fail==='string');if(bad&&!via.some(x=>x?.xml))await write('rest:newsgas',{at:now(),until:now()+REASONS.NEWS_REST_MS,why:codeOf({code:bad.fail}),detail:''});
   const part=q.events?{news:newsPart(await newsDays())}:{days:(await allNews()).map((n,i)=>({day:q.days[i][1],...dayPart(n)}))};
   return {status:'ok',via:true,...part,...await gasPart()};
  }
  if(q.dividend){
   const past=await dividends('2y','div2:',DIVIDENDS.PAST_MAX),plan=await decided();await prune();
   return {code:q.symbol,market:q.market,past:{state:past.state,...told(past),rows:past.rows},decided:plan};
  }
  if(q.events){
   const [disc,news,div]=await Promise.all([q.market==='KR'?dart():sec(),newsDays(),dividends()]);await prune();
   const main=disc.rows.map(x=>({...x,z:q.market==='KR'?riskOf(x.t):null})).filter(x=>x.r===0||x.z).sort((a,b)=>a.d<b.d?1:a.d>b.d?-1:0);
   return {status:'ok',at:now(),...await gasPart(),...(stockOnly(q.names,q.market)?{stockOnly:true}:{}),disclosure:{state:disc.state,...told(disc),...(disc.since||main.length>EVENTS.DISC_MAX?{since:main.length>EVENTS.DISC_MAX?main[EVENTS.DISC_MAX-1].d:disc.since}:{}),...(disc.base?{base:disc.base}:{}),rows:main.slice(0,EVENTS.DISC_MAX).map(({d,t,u,z})=>({d,t,u,...(z?{z}:{})}))},
    news:newsPart(news),dividend:{state:div.state,...told(div),rows:div.rows}};
  }
  const [disc,list]=await Promise.all([q.market==='KR'?dart():sec(),allNews()]);
  await prune();
  return {status:'ok',at:now(),...await gasPart(),...(stockOnly(q.names,q.market)?{stockOnly:true}:{}),disclosure:{state:disc.state,...(disc.at?{at:disc.at}:{}),...told(disc),...(disc.base?{base:disc.base}:{})},
   days:q.days.map(([prev,day],i)=>{const all=disc.rows.filter(r=>r.d>=prev&&r.d<=day).sort((a,b)=>(b.d===day)-(a.d===day)||a.r-b.r||(a.d<b.d?1:-1));
    return {day,prev,disclosures:all.slice(0,REASONS.DISC_MAX).map(({d,t,u})=>({d,t,u})),more:Math.max(0,all.length-REASONS.DISC_MAX),...(disc.since&&prev<=disc.since?{discPart:true}:{}),...dayPart(list[i])}})};
 }
 // 하루 한 번만 오래된 저장본을 지운다(뉴스 1,500칸·공시 200종목까지 유지).
 async function prune(){
  try{
   const at=await storage.get('prune-at');if(at&&now()-at<REASONS.PRUNE_MS)return;await storage.put('prune-at',now());
   for(const prefix of Object.keys(REASONS.KEEP_MAX)){
    const all=[...await storage.list({prefix,limit:4000})].sort((a,b)=>(b[1]?.at||0)-(a[1]?.at||0)),old=all.filter(([,v],i)=>i>=REASONS.KEEP_MAX[prefix]||!(now()-(v?.at||0)<REASONS.KEEP_MS)).map(x=>x[0]);
    for(let i=0;i<old.length;i+=100)await storage.delete(old.slice(i,i+100));
   }
  }catch{}
 }
}
// Worker 쪽: 실패해도 화면이 깨지지 않게 사유만 돌려준다.
export function reasonsCaller(namespace){
 return async input=>{
  try{const res=await namespace.get(namespace.idFromName(REASONS_OBJECT)).fetch('https://gate/move-reasons',{method:'POST',body:JSON.stringify(input),signal:AbortSignal.timeout(REASONS.TOTAL_MS+4000)});
   const v=res.ok?await res.json():null;return v?.status==='ok'&&(Array.isArray(v.days)||Array.isArray(input?.dividends)&&Array.isArray(v.stocks)||input?.events===true&&(v.disclosure||input.via&&v.news))?v:{status:'failed',reason:'READER'}}catch(e){return {status:'failed',reason:e?.name==='TimeoutError'?'TIMEOUT':'READER'}}
 };
}
// Worker 쪽: 직접 읽기가 막혔으면 사용자의 구글 스크립트(TEST GAS)로 한 번 대신 읽어 뉴스 칸만 바꿔 넣는다.
// readGas(ask)는 로그인 확인을 마친 세션으로 구글 스크립트를 부른다. 그쪽이 이 기능이 없는 옛 판이면 구글 뉴스에 묻지 않고 거절로 답하고, 그 뒤 10분은 다시 묻지 않는다.
export function withGas({call,readGas,left}){
 return async input=>{
  const v=await call(input),ask=Array.isArray(v?.ask)?v.ask.slice(0,REASONS.NEWS_EXTRA):[];if(v)delete v.ask;
  if(!ask.length||!readGas||left()<4000)return v;
  const via=await Promise.all(ask.map(async a=>{
   let t;try{const r=await Promise.race([readGas({q:a.q,lang:a.lang}),new Promise((_,no)=>{t=setTimeout(()=>no(fail('TIMEOUT')),Math.min(10000,left()-3000))})]);return r?.success===true&&typeof r.body==='string'?{day:a.day,xml:r.body}:{day:a.day,fail:gasWhy(r)}}catch(e){return {day:a.day,fail:codeOf(e)}}finally{clearTimeout(t)}
  }));
  const {force,...rest}=input,w=await call({...rest,via});if(w?.status!=='ok')return v;
  if(w.gas)v.gas=w.gas;else delete v.gas;
  if(via.some(x=>x.xml)){if(input.events===true)v.news=w.news;else for(const d of v.days){const x=w.days.find(y=>y.day===d.day);if(x){for(const k of ['news','newsState','newsStale','newsWhy','newsDetail'])delete d[k];Object.assign(d,x)}}}
  return v;
 };
}
