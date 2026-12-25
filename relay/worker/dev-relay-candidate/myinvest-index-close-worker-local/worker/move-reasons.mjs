// '왜 움직였나' 재료: 크게 움직인 날의 공시(국내 DART, 미국 SEC)와 뉴스(Google 뉴스 RSS 검색)를 모은다.
// - 같은 날 나온 자료를 나란히 보여 줄 뿐, 그것이 움직임의 원인이라고 판단하지 않는다.
// - 비밀값: DART_API_KEY(40자리). 없으면 공시 칸만 '설정 전'이 되고 뉴스는 그대로 읽는다. 키는 응답·오류·저장본 어디에도 넣지 않는다.
// - SEC는 자동 접속 때 User-Agent에 연락처를 밝히라고 안내한다. 값(SEC_USER_AGENT)이 없으면 SEC를 부르지 않는다(CONTACT_MISSING).
// - 글자 처리가 많아 별도 이름의 문지기 객체(REASONS_OBJECT) 안에서만 돈다. 저장도 그 객체의 저장소를 쓰고 D1은 읽지도 쓰지도 않는다
//   (전 종목 일봉 채우기가 쓰는 D1 하루 쓰기 한도와 분리).
// - 부르는 주소는 아래 네 곳으로 고정이고, 밖에서 오는 값은 종목코드·종목명(기사에 쓰는 이름 포함)·날짜뿐이며 모두 형식 검사를 거친다.
import {fetchNoRedirect,readRss,rssArticles,plainText} from './ai-market-brief.mjs';

export const REASONS_OBJECT='move-reasons-v1';
export const REASONS=Object.freeze({DAYS_MAX:6,BACK_DAYS:130,NAME_MAX:40,NAMES_MAX:4,DISC_MAX:6,NEWS_MAX:4,DISC_FRESH_MS:20*60000,NEWS_FRESH_MS:30*60000,NEWS_SETTLED_DAYS:3,STALE_MS:7*86400000,
 MAP_FRESH_MS:30*86400000,MAP_RETRY_MS:24*3600000,NEWS_REST_MS:10*60000,SOURCE_REST_MS:10*60000,QUOTA_REST_MS:60*60000,TOTAL_MS:14000,ZIP_MAX:12*1024*1024,JSON_MAX:6*1024*1024,KEEP_MS:140*86400000,KEEP_MAX:Object.freeze({'news:':1500,'disc:':200}),PRUNE_MS:86400000});
const DAY=/^\d{4}-\d\d-\d\d$/,KR=/^[0-9][0-9A-Z]{5}$/,US=/^[A-Z][A-Z0-9.\-]{0,9}$/;
const NAME=/^[0-9A-Za-z가-힣][0-9A-Za-z가-힣 .&'()\-·+]*$/;
const dayMs=d=>{if(!DAY.test(d||''))return NaN;const t=Date.parse(d+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===d?t:NaN};
const addDays=(d,n)=>new Date(dayMs(d)+n*86400000).toISOString().slice(0,10);
const kstDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
const compact=d=>d.replace(/-/g,'');

// 요청 형식 검사(중계와 객체가 같은 규칙을 쓴다). days는 [직전 거래일, 그날] 쌍.
export function reasonsShape(v,now=Date.now()){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join('|')!=='days|market|names|symbol')return null;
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
 return {symbol,market,names:names.slice(),days:days.map(p=>[p[0],p[1]])};
}

// ── 공통 ──
const fail=code=>Object.assign(new Error(code),{code});
async function bytes(res,max){
 const n=Number(res.headers?.get?.('content-length'));if(Number.isFinite(n)&&n>max){try{await res.body?.cancel?.()}catch{}throw fail('TOO_LARGE')}
 const reader=res.body?.getReader?.();if(!reader)throw fail('FORMAT');
 const parts=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){try{await reader.cancel()}catch{}throw fail('TOO_LARGE')}parts.push(value)}
 const out=new Uint8Array(size);let at=0;for(const p of parts){out.set(p,at);at+=p.byteLength}return out;
}
// 외부 오류는 주소(키가 들어 있을 수 있음)를 버리고 정해 둔 이름만 남긴다.
const codeOf=e=>/^(?:HTTP_\d{3}|TOO_LARGE|FORMAT|REDIRECT|KEY_INVALID|KEY_BLOCKED|QUOTA|SOURCE_\d{3}|NO_COMPANY|TIMEOUT)$/.test(e?.code||'')?e.code:e?.name==='TimeoutError'||e?.name==='AbortError'?'TIMEOUT':'NETWORK';
async function get(fetchImpl,url,{headers={},max,ms}){
 if(!(ms>300))throw fail('TIMEOUT');
 const res=await fetchNoRedirect(fetchImpl,url,{method:'GET',headers,signal:AbortSignal.timeout(Math.min(ms,9000))});
 if(res.status!==200){try{await res.body?.cancel?.()}catch{}throw fail('HTTP_'+(res.status>=100&&res.status<600?res.status:500))}
 return bytes(res,max);
}
const json=b=>{try{return JSON.parse(new TextDecoder().decode(b))}catch{throw fail('FORMAT')}};

// ── DART ──
export const dartKey=env=>{const k=typeof env?.DART_API_KEY==='string'?env.DART_API_KEY.trim():'';return !k?null:/^[0-9A-Za-z]{40}$/.test(k)?k:false};
// 고유번호 파일(ZIP 안의 XML 하나)에서 상장사만 'KRX코드6+고유번호8' 14글자씩 이어 붙인 한 줄로 만든다.
export async function corpMap(zip){
 const v=new DataView(zip.buffer,zip.byteOffset,zip.byteLength);let e=-1;
 for(let i=zip.byteLength-22;i>=0&&i>=zip.byteLength-22-65535;i--)if(v.getUint32(i,true)===0x06054b50){e=i;break}
 if(e<0)throw fail('FORMAT');
 const c=v.getUint32(e+16,true);if(c+46>zip.byteLength||v.getUint32(c,true)!==0x02014b50)throw fail('FORMAT');
 const method=v.getUint16(c+10,true),size=v.getUint32(c+20,true),h=v.getUint32(c+42,true);
 if(h+30>zip.byteLength||v.getUint32(h,true)!==0x04034b50)throw fail('FORMAT');
 const from=h+30+v.getUint16(h+26,true)+v.getUint16(h+28,true);if(from+size>zip.byteLength||![0,8].includes(method))throw fail('FORMAT');
 let stream=new Blob([zip.subarray(from,from+size)]).stream();if(method===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
 const reader=stream.getReader(),dec=new TextDecoder(),seen=new Map();let s='',total=0;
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
const DART_STATUS={'010':'KEY_INVALID','011':'KEY_INVALID','012':'KEY_BLOCKED','020':'QUOTA','901':'KEY_INVALID'};
// 주가와 관련이 큰 공시를 앞에 둔다(순서만 바꾸고 나머지도 버리지 않음).
const DART_FIRST=/공급계약|유상증자|무상증자|전환사채|신주인수권|교환사채|영업\(?잠정|잠정\)?실적|매출액또는손익|자기주식|자사주|합병|분할|최대주주|소송|조회공시|풍문|거래정지|상장폐지|감자|배당|투자판단|주요경영사항|주요사항|영업정지|횡령|배임|양수|양도|신규시설|임상|품목허가|특허/;
const DART_LAST=/임원.{0,3}주요주주|주식등의대량보유|의결권대리행사|기업설명회|주주명부|증권발행실적|투자설명서/;
const rank=(t,a,b)=>a.test(t)?0:b.test(t)?2:1;
const DART_PAGES=5;
export function dartRows(j){
 const st=String(j?.status??'');if(st==='013')return {rows:[],pages:1,cut:false};
 if(st!=='000')throw fail(DART_STATUS[st]||(/^\d{3}$/.test(st)?'SOURCE_'+st:'FORMAT'));
 if(!Array.isArray(j.list))throw fail('FORMAT');
 const rows=[];for(const r of j.list){
  const no=String(r?.rcept_no??''),d=String(r?.rcept_dt??''),t=plainText(String(r?.report_nm??''),90),day=d.replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3');
  if(!/^\d{14}$/.test(no)||!Number.isFinite(dayMs(day))||!t)continue;
  rows.push({d:day,t,u:'https://dart.fss.or.kr/dsaf001/main.do?rcpNo='+no,r:rank(t.replace(/\s/g,''),DART_FIRST,DART_LAST)});
 }
 if(j.list.length&&!rows.length)throw fail('FORMAT');
 const total=Math.max(1,Number(j.total_page)||1);
 return {rows,pages:Math.min(DART_PAGES,total),cut:total>DART_PAGES};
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
const COMMON_KO=new Set('대상 남성 태양 레이 성우 영광 진영 대원 동양 캐리 카스 진도 파라다이스 코디 전방 신원 레몬 디오 나노 선진 서산 동서 동방 서원 러셀 테스 유신 유니크 오로라 엘리스 아크릴 신흥 손오공 삼진 보령 대교 화신 우진 서연 노을 하스 프리티 제우스 우성 스피어 서한 대동 핑거 케이프 배럴 대덕 하츠 유니온 오공 아스트 디바이스 서남 비비안 대현 대모 머큐리 그래피 국전 흥국 알트 넵튠 무학 피노 파루 자비스 위츠 야스 대창 덕성 조흥 원림 신풍 세동 태성 원익 부방 광무 상보 일승 알톤 포톤 앱튼 베셀 딜리 이월드 네이블 우리로 더코디 사람인 링크드 메카로 모비스 이지스 인산가 아바코 나무가 정다운 이글루 가비아 방림 선광 삼영 세방 원풍 서흥 금비 영흥 풍강 센코 힘스 꿈비 산돌 천보 클리오 리파인 샤페론 레메디 저스템 채비 조비 상상인 더라미 원준 우양 태웅 알파벳 서클 디어 로우스 체크포인트 new nc nice sbs ytn npc tp eg'.split(' '));
// 네 글자 이하 영문 줄임말(ADC, CRA)도 다른 뜻이 많아 흔한 낱말처럼 다룬다. 회사로 널리 알려진 것만 뺀다.
const KNOWN=new Set('AMD IBM HP HPE GM KLA UPS TSMC AIG BP SAP ASML HSBC UBS CVS MGM NXP BMO PNC CME MSCI HCA CSX TJX NRG CDW GE RTX BBVA ABB BHP CRH KB NIO JD KKR SLB EOG TKO GSK LG KT SK EPAM ARM AMC'.split(' '));
const KO=/[가-힣]/,LATIN=/^[A-Za-z0-9 .&'()\-+]+$/;
const strictKo=(name,market)=>(KO.test(name)||market==='KR')&&COMMON_KO.has(name.toLowerCase()),strictEn=(name,market)=>market==='US'&&(COMMON.has(name.toLowerCase())||/^[A-Z]{2,4}$/.test(name)&&!KNOWN.has(name));
// 영문 이름의 미국 종목은 "AAPL stock"처럼 종목코드로 쓴 기사도 함께 찾는다. 코드만 넣으면 흔한 낱말(NOW, ALL)이 쏟아져 뒤에 낱말을 붙인다.
const byTicker=(names,symbol,market)=>market==='US'&&names.every(n=>LATIN.test(n))&&symbol.length>=2;
// 이름이 여럿이어도 검색은 하루에 한 번이다. 다른 이름에 이미 들어 있는 긴 이름과 흔한 낱말은 검색말에서 정리한다.
export function newsUrl(names,[prev,day],symbol='',market='KR'){
 names=[names].flat();const ko=names.some(n=>KO.test(n))||market==='KR',tick=byTicker(names,symbol,market);
 const plain=names.filter(n=>!strictKo(n,market)&&!strictEn(n,market)),short=plain.filter(n=>!plain.some(x=>x!==n&&LATIN.test(n)&&(' '+n.toLowerCase()+' ').includes(' '+x.toLowerCase()+' ')));
 const terms=short.map(n=>'"'+n+'"');
 for(const n of names)if(strictEn(n,market))terms.push('"'+n+' stock"','"'+n+' shares"','"'+n+' earnings"');
 const words=terms.length?'':' (주가 OR 특징주 OR 급등 OR 급락 OR 실적 OR 공시 OR 수주)';if(!terms.length)terms.push(...names.map(n=>'"'+n+'"'));
 if(tick)terms.push('"'+symbol+' stock"','"'+symbol+' shares"');
 const q=(terms.length>1?'('+terms.join(' OR ')+')':terms[0])+words;
 return 'https://news.google.com/rss/search?q='+encodeURIComponent(q+' after:'+addDays(prev,-1)+' before:'+addDays(day,2))+(ko?'&hl=ko&gl=KR&ceid=KR:ko':'&hl=en-US&gl=US&ceid=US:en');
}
const MOVE=/급등|급락|상승|하락|강세|약세|상한가|하한가|신고가|신저가|특징주|폭등|폭락|수주|계약|실적|공시|surge|jump|soar|rall|plunge|drop|fall|slump|tumble|earnings|shares/i;
const flat=t=>t.toLowerCase().replace(/[^0-9a-z가-힣]/g,'');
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
const SAY="(?:['’]s)?\\s+(?:[Qq][1-4]\\s+)?(?:[Ss]tock|STOCK|[Ss]hares?|SHARES?|[Ee]arnings|EARNINGS)(?![A-Za-z0-9])";
// 그룹 이름 뒤에 한 칸 띄고 이어지면 다른 상장사나 야구단인 말(CJ ENM, LG CNS, LG 트윈스). 등록된 국내 이름 전체에서 뽑았다.
const NEXT='(?!\\s(?:ENM|CGV|바이오사이언스|U\\+|유플러스|CNS|I&C|ELECTRIC|일렉트릭|D&D|C&C|Life Design|PLUS|KCP|KPS|KDN|트윈스|위즈|베어스|이글스|자이언츠|라이온즈|타이거즈|랜더스|다이노스|히어로즈))';
function nameTest(name,symbol,market){
 const body=bodyOf(name),pref=market==='KR'&&symbol&&!symbol.endsWith('0')?'(?:\\d?우(?:[BC]|선주)?)?':'';
 if(market!=='US'||!LATIN.test(name)){
  // 이름 뒤에 '&'로 다른 글자가 이어지면 다른 회사다(KT와 KT&G).
  const re=new RegExp('(?<![0-9A-Za-z가-힣])'+body+pref+'(?!&[0-9A-Za-z가-힣])'+NEXT+'(?=$|[^0-9A-Za-z가-힣]|'+JOSA+'(?:$|[^0-9A-Za-z가-힣]))');
  return strictKo(name,market)?t=>re.test(t)&&STOCKY.test(t):t=>re.test(t);
 }
 const own='(?<![A-Za-z0-9])'+body+'(?!&[0-9A-Za-z])';
 const re=strictEn(name,market)?new RegExp(own+'(?:'+SAY+"|(?:['’]s)?,?\\s+(?:Inc|Corp|Corporation|PLC|Ltd)(?![A-Za-z0-9]))|(?<![A-Za-z])(?:[Ss]hares|[Ss]tock) of "+body+"(?![A-Za-z0-9]|\\s+[A-Z]|&[0-9A-Za-z])"):new RegExp(own+'(?![A-Za-z0-9])');
 return t=>re.test(t);
}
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
export function pickNews(list,names,[from,to],symbol='',market='KR'){
 const seen=new Set(),about=titleTest(names,symbol,market);
 return list.filter(x=>x.u&&x.at!==null&&x.at>=from&&x.at<to&&about(x.t)).filter(x=>{const k=flat(x.t).slice(0,40);if(seen.has(k))return false;seen.add(k);return true})
  .sort((a,b)=>MOVE.test(b.t)-MOVE.test(a.t)||b.at-a.at).slice(0,REASONS.NEWS_MAX).map(x=>({t:x.t,s:x.s||'매체 미확인',at:x.at,u:x.u}));
}

// ── 모으기(별도 객체 안) ──
export async function moveReasonsOp({storage,env,input,inflight=new Map(),fetchImpl=fetch,now=Date.now}){
 const q=reasonsShape(input,now());if(!q)return null;
 const key=JSON.stringify(q);if(inflight.has(key))return inflight.get(key);
 const job=run().finally(()=>inflight.delete(key));inflight.set(key,job);return job;

 async function run(){
  const t0=now(),left=()=>REASONS.TOTAL_MS-(now()-t0);
  const read=async k=>{try{return await storage.get(k)}catch{return null}},write=async(k,v)=>{try{await storage.put(k,v)}catch{}};
  const resting=async src=>{const r=await read('rest:'+src);return r&&r.until>now()?r.why:null};
  const rest=(src,why,ms)=>write('rest:'+src,{until:now()+ms,why});
  const restFor=(src,why)=>why==='QUOTA'?rest(src,why,REASONS.QUOTA_REST_MS):/^HTTP_(?:403|429|5\d\d)$|^KEY_|^FORMAT$|^TOO_LARGE$|^REDIRECT$/.test(why)?rest(src,why,REASONS.SOURCE_REST_MS):null;
  // 종목 하나의 최근 130일 공시. 새로 받지 못하면 7일 안의 저장본을 '지난 자료'로 준다.
  async function cachedDisc(k,src,load){
   const c=await read(k),age=c?now()-c.at:Infinity;
   if(c&&age>=0&&age<REASONS.DISC_FRESH_MS)return {state:'ok',rows:c.rows,at:c.at,base:c.base,since:c.since};
   let why=await resting(src);
   if(!why)try{const v=await load();await write(k,{at:now(),rows:v.rows,base:v.base||null,since:v.since||null});return {state:'ok',rows:v.rows,at:now(),base:v.base||null,since:v.since||null}}catch(e){why=codeOf(e);if(why!=='NO_COMPANY')await restFor(src,why)}
   return c&&age<REASONS.STALE_MS&&why!=='NO_COMPANY'?{state:'ok',stale:true,why,rows:c.rows,at:c.at,base:c.base,since:c.since}:{state:why,rows:[]};
  }
  async function dart(){
   const k=dartKey(env);if(k===null)return {state:'KEY_MISSING',rows:[]};if(k===false)return {state:'KEY_INVALID',rows:[]};
   return cachedDisc('disc:KR:'+q.symbol,'dart',async()=>{
    let m=await read('corp-map');
    const pull=async()=>{const b=await get(fetchImpl,'https://opendart.fss.or.kr/api/corpCode.xml?crtfc_key='+k,{max:REASONS.ZIP_MAX,ms:left()});
     if(b.byteLength<4||b[0]!==0x50||b[1]!==0x4b){const s=/<status>(\d{3})<\/status>/.exec(new TextDecoder().decode(b.subarray(0,2000)))?.[1];throw fail(DART_STATUS[s]||(s?'SOURCE_'+s:'FORMAT'))}
     m={at:now(),map:await corpMap(b)};await write('corp-map',m)};
    const base=!/0$/.test(q.symbol)?q.symbol.slice(0,5)+'0':null;
    const find=()=>{const own=corpOf(m.map,q.symbol);if(own)return {corp:own,base:null};const b=base&&corpOf(m.map,base);return b?{corp:b,base}:null};
    if(!m)await pull();else if(now()-m.at>REASONS.MAP_FRESH_MS)try{await pull()}catch(e){if(/^KEY_|^QUOTA$/.test(codeOf(e)))throw e}
    let hit=find();if(!hit&&now()-m.at>REASONS.MAP_RETRY_MS){await pull();hit=find()}
    if(!hit)throw fail('NO_COMPANY');
    const end=kstDay(now()),from=addDays(end,-REASONS.BACK_DAYS),page=async n=>dartRows(json(await get(fetchImpl,'https://opendart.fss.or.kr/api/list.json?crtfc_key='+k+'&corp_code='+hit.corp+'&bgn_de='+compact(from)+'&end_de='+compact(end)+'&sort=date&sort_mth=desc&page_count=100&page_no='+n,{max:REASONS.JSON_MAX,ms:left()})));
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
  async function news(p){
   const k='news:'+q.market+':'+q.symbol+':'+p[1]+':'+p[0],c=await read(k),settled=dayMs(p[1])+(REASONS.NEWS_SETTLED_DAYS+1)*86400000;
   const same=!!c&&JSON.stringify(c.names)===JSON.stringify(q.names);
   if(same&&(c.at>=settled||now()-c.at>=0&&now()-c.at<REASONS.NEWS_FRESH_MS))return {state:'ok',rows:c.rows};
   let why=await resting('news');
   if(!why)try{
    if(!(left()>300))throw fail('TIMEOUT');
    const res=await fetchNoRedirect(fetchImpl,newsUrl(q.names,p,q.symbol,q.market),{signal:AbortSignal.timeout(Math.min(5000,left()))});
    if(res.status!==200){try{await res.body?.cancel?.()}catch{}throw fail('HTTP_'+(res.status>=100&&res.status<600?res.status:500))}
    const xml=await readRss(res,{maxBytes:400000,items:100});if(!/<(?:rss|channel)[\s>]/.test(xml))throw fail('FORMAT');
    const rows=pickNews(rssArticles(xml,{host:'news.google.com',max:100}),q.names,newsWindow(q.market,p),q.symbol,q.market);
    await write(k,{at:now(),names:q.names,rows});return {state:'ok',rows};
   }catch(e){why=codeOf(e);if(/^HTTP_(?:403|429|5\d\d)$|^REDIRECT$/.test(why))await rest('news',why,REASONS.NEWS_REST_MS)}
   return same?{state:'ok',stale:true,rows:c.rows}:{state:why,rows:[]};
  }
  // 뉴스는 두 개씩만 나눠 읽는다(한꺼번에 몰아 부르지 않게). 막히면 나머지 날은 부르지 않고 같은 사유를 준다.
  async function allNews(){const out=[];let i=0;const worker=async()=>{while(i<q.days.length){const n=i++;out[n]=await news(q.days[n])}};await Promise.all([worker(),worker()]);return out}
  const [disc,list]=await Promise.all([q.market==='KR'?dart():sec(),allNews()]);
  await prune();
  return {status:'ok',at:now(),disclosure:{state:disc.state,...(disc.at?{at:disc.at}:{}),...(disc.stale?{stale:true}:{}),...(disc.base?{base:disc.base}:{})},
   days:q.days.map(([prev,day],i)=>{const all=disc.rows.filter(r=>r.d>=prev&&r.d<=day).sort((a,b)=>(b.d===day)-(a.d===day)||a.r-b.r||(a.d<b.d?1:-1));
    return {day,prev,disclosures:all.slice(0,REASONS.DISC_MAX).map(({d,t,u})=>({d,t,u})),more:Math.max(0,all.length-REASONS.DISC_MAX),...(disc.since&&prev<=disc.since?{discPart:true}:{}),news:list[i].rows,newsState:list[i].state,...(list[i].stale?{newsStale:true}:{})}})};
 }
 // 하루 한 번만 오래된 저장본을 지운다(뉴스 1,500칸·공시 200종목까지 유지).
 async function prune(){
  try{
   const at=await storage.get('prune-at');if(at&&now()-at<REASONS.PRUNE_MS)return;await storage.put('prune-at',now());
   for(const prefix of ['news:','disc:']){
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
   const v=res.ok?await res.json():null;return v?.status==='ok'&&Array.isArray(v.days)?v:{status:'failed',reason:'READER'}}catch(e){return {status:'failed',reason:e?.name==='TimeoutError'?'TIMEOUT':'READER'}}
 };
}
