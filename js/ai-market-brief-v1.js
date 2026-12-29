// 뉴스·이벤트 'AI 지금 장 요약(Gemini)'. 'AI 생성' 버튼은 AI 뉴스 원문 날짜·시간 버튼 옆에 붙는다(attach).
// 완성되면 기존 뉴스 창(원문 자리)에 요약을 보여 주고, 실패하면 기존 뉴스는 그대로 두고 버튼 밑에 이유·코드를 적는다.
// 정기 뉴스는 이 화면만 읽을 수 있어, 여기서 '시장 전망' 부분만 추려 생성 요청에 싣는다(extractOutlook). 확실하지 않으면 싣지 않고 까닭만 보낸다.
// 보유 종목은 다 만들어진 글과 이 화면 안에서만 맞춰 보고 어디에도 보내지 않는다. 만든 글은 90일치를 날짜·시간으로 골라 본다.
// 키는 중계 비밀값에만 있다. 화면은 글자만 그린다(textContent). 원문 보기(V2)가 없을 때만 따로 칸을 만든다(mount).
(function(root){
'use strict';
const REASON={OWNER_ONLY:'AI 뉴스는 대시보드 주인 계정에서만 볼 수 있습니다.',TRUNCATED:'Gemini 답이 출력 한도에서 잘려 보여 드리지 않았습니다. 3분 뒤 다시 눌러 주세요.',CACHED:'같은 30분 안에 만든 요약이 있어 그것을 보여 드립니다.',RUNNING:'다른 요청이 만드는 중입니다. 잠시 뒤 다시 눌러 주세요.',DAY_LIMIT:'오늘 만들 수 있는 횟수를 다 썼습니다. 내일 다시 쓸 수 있습니다.',TOO_SOON:'너무 빨리 다시 눌렀습니다.',KEY_MISSING:'Gemini 키가 아직 설정되지 않았습니다.',QUOTA:'Gemini 무료 사용량이 잠시 찼습니다. 조금 뒤 다시 해 주세요.',KEY_OR_REQUEST:'Gemini 키나 요청이 거부되었습니다. 키를 확인해 주세요.',KEY:'Gemini가 키를 거부했습니다. 키를 확인해 주세요.',REQUEST:'Gemini가 요청 형식을 거부했습니다.',LOCATION:'Gemini가 중계 서버 위치(지역)에서의 사용을 막았습니다. 하루 횟수는 쓰지 않았습니다.',REDIRECT:'Gemini 주소가 다른 곳으로 넘기려 해서 막았습니다.',MODEL:'Gemini 모델을 찾지 못했습니다.',MODEL_NAME:'Gemini 모델 이름 설정이 잘못됐습니다.',UPSTREAM:'Gemini 서버가 응답하지 않았습니다.',NETWORK:'Gemini에 연결하지 못했습니다.',NOT_FOUND:'보관 기간(90일)이 지났거나 없는 AI 뉴스입니다.',NO_DATA:'요약할 시세·뉴스 자료를 찾지 못했습니다.',BLOCKED:'Gemini가 답을 막았습니다.',EMPTY:'Gemini가 빈 답을 보냈습니다.',FORMAT:'Gemini 답을 읽지 못했습니다.',STORE:'요약 저장소를 열지 못했습니다.',TIMEOUT:'시간 안에 자료를 다 모으지 못했습니다. 잠시 뒤 다시 해 주세요.',ERROR:'만드는 중 오류가 났습니다.'};
// 중계까지 가는 길에서 난 오류(extPost 예외의 diagnostic.code).
const TRANSPORT={CLIENT_TIMEOUT:'응답이 너무 오래 오지 않아 기다리기를 멈췄습니다(중계 지연 또는 연결 끊김). 요약이 늦게 완성되면 \'보기\'로 열 수 있습니다.',FRONTEND_NETWORK:'중계 서버에서 응답을 받지 못했습니다(연결 끊김 또는 중계 오류).',RELAY_BUSY:'중계 서버가 다른 요청을 처리하느라 바빠 세 번 시도했지만 받지 못했습니다. 횟수는 쓰지 않았습니다. 잠시 뒤 다시 눌러 주세요.',RELAY_RATE_LIMIT:'1분 요청 한도를 넘었습니다. 1분 뒤 다시 눌러 주세요.',AUTH_REQUIRED:'로그인 세션이 끝났습니다. 다시 로그인해 주세요.',NO_TOKEN:'로그인이 필요합니다.',SESSION_CHANGED:'요청 중에 로그인 세션이 바뀌었습니다.',RELAY_SCOPE_BLOCKED:'중계에서 이 기능이 아직 켜져 있지 않습니다.',RELAY_BAD_REQUEST:'중계가 요청 형식을 거부했습니다.',RELAY_BAD_RESPONSE:'중계 안에서 오류가 났습니다.',RELAY_CONFIG_INVALID:'개발 연결 설정이 맞지 않습니다.',GAS_HTTP:'중계가 오류 페이지를 보냈습니다.',GAS_NON_JSON:'중계 응답을 읽지 못했습니다.'};
const kst=v=>Number.isFinite(v)&&v>0?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'미확인';
const hhmm=v=>Number.isFinite(v)&&v>0?new Date(v).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const kstDay=v=>new Date(v+9*3600000).toISOString().slice(0,10);
function message(r){if(!r||typeof r!=='object')return '응답을 읽지 못했습니다.';if(r.status==='ok')return '';const base=REASON[r.reason]||'요약을 만들지 못했습니다.';return r.reason==='TOO_SOON'&&r.retryAt?base+' '+hhmm(r.retryAt)+' 이후 가능합니다.':base}
const safeCode=v=>typeof v==='string'&&/^[A-Z][A-Z0-9_]{1,40}$/.test(v)?v:'';
// 코드 꼬리표: (코드 LOCATION · HTTP 400 · FAILED_PRECONDITION)
function codeTag(code,http,extra){const p=[];if(code)p.push('코드 '+code);if(Number.isInteger(http)&&http>0)p.push('HTTP '+http);if(extra)p.push(extra);return p.length?' ('+p.join(' · ')+')':''}
// 위치 막힘이면 중계가 실제로 나간 지역(예: HK-HKG)을 덧붙이고, 횟수를 쓰지 않았음을 알린다.
const egress=v=>typeof v==='string'&&/^[A-Z]{2,3}(-[A-Z]{3})?(,[A-Z]{2,3}(-[A-Z]{3})?)?$/.test(v)?'나간 지역 '+v:'';
function failText(r){const g=safeCode(r?.gstatus),e=egress(r?.egress);return '요약을 만들지 못했습니다. '+message(r)+codeTag(safeCode(r?.reason),r?.http,[g,e].filter(Boolean).join(' · '))}
function errorCode(e){if(e?.name==='StaleSession')return 'SESSION_CHANGED';const c=safeCode(e?.diagnostic?.code)||safeCode(e?.code);if(c)return c;if(e?.message==='로그인이 필요합니다.')return 'NO_TOKEN';return 'CLIENT_ERROR'}
function transportText(e){const code=errorCode(e),http=Number(e?.diagnostic?.http);return '요약을 만들지 못했습니다. '+(TRANSPORT[code]||'요청 중 오류가 났습니다.')+codeTag(code,Number.isInteger(http)?http:0)}
// ── 정기 뉴스에서 시장 전망만 추리기 ──
// 중계(worker/ai-market-brief.mjs OUTLOOK_RULES)와 같은 규칙이고, 두 쪽이 같은지 시험이 확인한다. 중계가 다시 검사한다.
const OUTLOOK_RULES=Object.freeze({
 MARKET:/(?:국채|채권|년물|금리)\s*수익률|순매[수도]|매[수도]\s*(?:세|우위)|가계\s*대출|대출\s*(?:규제|금리)|(?:외국인|글로벌|해외|기관|벤처)\s*투자금|(?:경쟁력|강점|기술력?|점유율|매력|여력|의미|기대감?|부담|영향력?|특허|우려|관심|자신감)[을를]?\s*(?:갖고|가지고)\s*있|투자금이?\s*(?:몰(?!빵|려\s*있)|유입)(?!.*(?:\d|[십백천]\s*[만억]|[십백천만억조]\s*(?:원|달러)))|(?:은행권|저축은행업계|보험업계|증권업계|연준)[은의]?\s*총\s*자산(?!.*(?:\d|[십백천]\s*[만억]|[십백천만억조]\s*(?:원|달러)))|퇴직연금\s*(?:시장|업계|사업자)(?!.*(?:\d|[십백천]\s*[만억]|[십백천만억조]\s*(?:원|달러)))|(?:MSCI|지수|ETF|펀드|연기금|기관|외국인)[가이은는]\s*(?:새로\s*|신규\s*)?편입한|지수에\s*(?:새로\s*|신규\s*)?편입한|(?<![Mm]y\s)(?<![Oo]ur\s)\b[Cc]urrent\s+[Aa]ccount\b(?!\s*(?:[Nn]o\b|[Nn]umber|[:#]|\d))|(?<![Mm]y\s)(?<![Oo]ur\s)\b(?:Arm|ARM|PDD|Booking|Nu|Grab|CrowdStrike|United Airlines|Marathon Digital|Celsius)(?:\s+Group)?\s+Holdings?\b(?!\s*[:\d])|52주/g,
 OWN:/(?<![가-힣])(?:내(?!(?<=(?:업종|섹터|테마|업계|그룹) 내)\s*(?:종목|주식))(?!(?<=(?:(?<!\d)\d{1,2} ?년|분기|기간) 내)\s*(?:투자\s*(?:규모|확대|집행|유치)|순매[수도]\s*(?:전환|확대))(?!.*(?:\d|[십백천]\s*[만억]|[십백천만억조]\s*(?:원|달러))))|제|우리(?!투자증권|\s*주식\s*시장(?!가)))\s*(?:종목|주식|계좌|자산(?!운용|신탁)|돈|계획|투자|순?매[수도])|(?<![가-힣])(?:내가|제가|저는)(?![가-힣])|(?<![가-힣])(?:내(?<!(?:업종|섹터|테마|업계|업권|산업|그룹|시장|증시|지수|미국|중국|일본|한국|홍콩|대만|인도|베트남|유럽|아시아|반도체|바이오|대형주|중소형주|(?:코스피|코스닥|나스닥) ?\d{0,4}|S&P ?500|한 달|주일|기간|분기|\d ?(?:년|주|일|개월|거래일|시간)) 내)|제)\s+[가-힣A-Za-z0-9]+\s*(?:종목|주식)/,
 PRIVATE:/(?:들고|갖고|가지고|물려)\s*있|담아\s*[둔두]|투자금(?!융)|총\s*자산|취득가|평균가(?![격동치])|매입\s*평균|소유한|퇴직연금|연금저축|(?<![A-Z])ISA(?![A-Z])|(?:손실|수익)\s*중(?![심요추간소립복시])|\b(?:holdings?|account|avg\.?\s*price|my\s+(?:stock|position)s?)\b|\d{10,}|보유|평단|평균\s*단가|평가\s*(?:액|금액|손익)|매[입수]\s*(?:가(?![능세담팔장파])|가능\s*(?:금?액|현금)|단가|금액)|계좌|잔고|예수금|예탁금|손익|수익률|원금|허용액|손실\s*(?:허용|한도)|나의|본인|사용자|포트폴리오|대출|월급|생활비|가족|배우자|\d[\d,]*\s*주(?!\s*(?:일|간|째|차|연속|만|전|후|내|뒤))|\d[\d,]*\s*株|(?<![가-힣])(?=[가-힣]*[십백천])[일이삼사오육칠팔구십백천만]+\s*주(?=[를은가의씩]?(?![가-힣]))(?!\s*(?:일|간|째|차|연속|만|전|후|내|뒤))|편입한|(?<!운용\s*)(?<!(?<!(?<![가-힣])(?:내|제|우리|(?:우리\s*|제\s*|내\s*)?(?:나|저|저희|아내|남편|와이프|집사람|부모님?|어머니|아버지|어머님|아버님|엄마|아빠|아들|딸|자녀|동생|형|누나|언니|오빠|할머니|할아버지|장인|장모|처제|처남)의?(?:\s*명의의?)?)\s*)가상(?=자산\s*\d+(?:\.\d+)?\s*만\s*달러))자산[은이]?\s*[:：]?\s*(?:약\s*)?\d[\d,.]*(?![\d,.]|\s*(?:조|종|가지|개|위|배|%|분기|월|일|년|(?:(?<=\d\d)|[천백십])\s*억\s*달러))|\S+@\S+|(?<!\d)(?!20\d\d-\d\d-\d\d(?!\d))\d{2,6}-\d{2,6}-\d{2,8}/i,
 PLAN:/비중|단타|스윙|손절|익절|진입|분할|매수|매도|물타기|추격|관망|목표가|현금|청산|계획|전략|대응|원칙(?!적)/,
 LINK:/https?:|www\.|[<>\u0000-\u001f]/i
});
// 글자 꼴을 맞춘 뒤 본다: 풀어 쓴 한글·전각은 합치고, 보이지 않는 글자는 지우고, 낱글자로 띄어 쓴 말('보 유')은 붙인 글로 한 번 더.
// OWN('내 순매수' 등)은 시장 말(MARKET)을 지우기 전 글로 본다.
const flagOf=line=>{
 const t=String(line).normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g,''),joined=t.replace(/(?<![가-힣])([가-힣])[\s.·_-]+(?=[가-힣](?:[은는이가을를의에도로와과한])?(?![가-힣]))/g,'$1');let plan=false;
 for(const x of joined===t?[t]:[t,joined]){const y=x.replace(OUTLOOK_RULES.MARKET,' ');if(OUTLOOK_RULES.OWN.test(x)||OUTLOOK_RULES.PRIVATE.test(y))return 'PRIVATE';plan||=OUTLOOK_RULES.PLAN.test(y)}
 return plan?'PLAN':OUTLOOK_RULES.LINK.test(t)?'LINK':null;
};
// 링크가 지워지고 남은 '근거: , ,' 꼬리를 떼고, 글자가 없는 조각은 버린다.
const tidy=x=>{const t=x.replace(/[\s(,;·|]*(?:근거|출처|자료)\s*[:：][\s,;·|().]*$/,'').replace(/([:：])\s*(?:[,;·]\s*)+(?=\S)/g,'$1 ').replace(/[\s,;·|]+$/,'').trim();return /[가-힣A-Za-z0-9]/.test(t)?t:''};
// '원칙: …'으로 시작하는 줄은 매매 원칙이라 여러 문장이어도 줄 전체를 뺀다.
const RULE_LINE=/^(?:나의\s*|매매\s*|투자\s*|운용\s*)?원칙\s*(?:[:：|]|\d)/;
const SECTIONS=[['points',/핵심\s*판단/],['themes',/주도\s*테마|산업\s*[·ㆍ・/와및 ]*\s*테마/],['scenarios',/시나리오/]],LIMIT={points:[12,300],themes:[8,200],scenarios:[6,200]},OUTLOOK_MAX=4200;
const outlookDay=ms=>kstDay(ms-7*3600000);
// 물결표 하나는 숫자 범위(10~12%)라 남기고 취소선(~~)만 뺀다.
const plain=t=>t.normalize('NFC').replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g,'').replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/https?:\/\/\S+|www\.\S+/gi,' ').replace(/<[^>]*>/g,' ').replace(/&(?:lt|gt|amp|nbsp|quot);/g,' ').replace(/~~/g,'').replace(/[*_`<>]/g,'').replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim();
// 핵심 판단·주도 테마·시나리오 장만 본다. 머리말·뉴스·지표·단타·스윙·일정 장은 읽지도 보내지도 않는다.
// local: 이 화면 안에서만 쓰는 복기 채점용. 밖으로 보내지 않으므로 계좌·보유가 나온 줄만 빼고 나머지를 쓴다. 보낼 글에는 쓰지 않는다.
// 이 장들 안에 계좌·보유를 뜻할 수 있는 말이 하나라도 있으면 그 정기 뉴스는 통째로 보내지 않는다. 매매 계획 문장과 보유 종목이 나온 문장은 그 문장만 뺀다.
function extractOutlook(content,date,held=[],{local=false}={}){
 const parts=String(content||'').slice(0,280000).split(/^##[ \t]+(?!#)/m).slice(1).map(x=>{const i=x.indexOf('\n');return {title:plain(i<0?x:x.slice(0,i)),body:i<0?'':x.slice(i+1)}});
 const got={points:[],themes:[],scenarios:[]},used=new Set();let size=0,left=0;
 if(parts.length<4||!/핵심\s*판단/.test(parts[0].title))return {missing:'FORMAT'};
 for(const {title,body} of parts){
  const key=SECTIONS.find(([,re])=>re.test(title))?.[0];if(!key)continue;
  if(used.has(key))return {missing:'FORMAT'};used.add(key);
  if(!local&&flagOf(title)==='PRIVATE')return {missing:'PRIVATE'};
  // 그림(svg)은 글자만, 차트 태그·코드 울타리·출처 목록은 뺀다.
  const lines=[];let cited=false;
  for(const raw of body.replace(/<svg[\s\S]*?<\/svg>/gi,m=>'\n'+[...m.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi)].map(x=>'- '+x[1].replace(/\s+/g,' ')).join('\n')+'\n').replace(/<([A-Za-z]\w*)[^>]*\/>/g,' ').split('\n')){
   const t=raw.trim();if(!t||/^```/.test(t))continue;
   if(/^#{3,}|^\*\*[^*]+\*\*$/.test(t))cited=false;
   if(/^(?:#+\s*|[-*]\s*|\*\*)*(?:출처|자료\s*출처|참고\s*자료)/.test(t)){cited=true;continue}
   if(cited)continue;lines.push(t);
  }
  if(!local&&lines.some(t=>flagOf(plain(t))==='PRIVATE'))return {missing:'PRIVATE'};
  let header=true;
  for(const t of lines){
   if(/^#/.test(t)||/^\|?\s*:?-{2,}/.test(t))continue;
   const table=/^\|/.test(t);if(table&&header){header=false;continue}
   if(!table)header=true;
   if(RULE_LINE.test(plain(t.replace(/^(?:\|\s*|[-*•]\s+|\d+[.)]\s+)/,''))))continue;
   const pieces=(table?t.split('|').map(plain):plain(t.replace(/^(?:[-*•]|\d+[.)])\s+/,'')).split(/(?<=[.!?])\s+/)).map(tidy).filter(Boolean);
   const keep=pieces.filter(x=>{if(flagOf(x))return false;if(heldIn(x,held).length){left++;return false}return true});
   const [max,len]=LIMIT[key];let line='';for(const x of keep){const next=line?line+(table?' | ':' ')+x:x;if(next.length>len)break;line=next}
   if(line.length<2||got[key].length>=max||size+line.length>OUTLOOK_MAX||flagOf(line))continue;got[key].push(line);size+=line.length;
  }
 }
 return got.points.length?{outlook:{date,...got},left}:{missing:'FORMAT'};
}
// ── 보유 종목 맞춰 보기(이 화면 안에서만) ──
// 이름 뒤에 다른 글자가 이어지면 다른 회사일 수 있어(예: 이름이 더 긴 종목) 조사로 끝날 때만 같은 종목으로 본다.
const JOSA='(?:은|는|이|가|을|를|의|에|도|로|와|과|만|등|까지|부터|보다|처럼|으로|으로는|에서|에서는|에는|에게|이며|이나|이라|이라서|라서|이다|였다|이었다|까지는|에도|에게는|에게도|보다는|부터는|처럼은)';
const heldCache=new Map();
// 이름은 띄어쓰기와 영문 대소문자가 달라도 같은 것으로 본다. 세 글자 이하 이름은 띄어 쓰면 다른 말이 되기 쉬워 붙여 쓴 것만,
// 영문 대문자 5자 이하(미국 종목 코드 꼴)는 보통 낱말(all, on)과 섞이지 않게 대소문자까지 같을 때만. 국내 코드는 앞에 A가 붙어도 된다.
function heldRe(name){let r=heldCache.get(name);if(!r){const esc=x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),bare=name.replace(/\s+/g,''),code=/^\d[0-9A-Z]{5}$/.test(name),strict=code||/^[A-Z]{1,5}(?:[.-][A-Z])?$/.test(name);
 const body=code?'A?'+name:strict?esc(name):[...bare].length<=3?name.trim().split(/\s+/).map(esc).join('\\s*'):[...bare].map(esc).join('\\s*');
 r=new RegExp('(?<![가-힣A-Za-z0-9])'+body+'(?=$|[^가-힣A-Za-z0-9]|'+JOSA+'(?:$|[^가-힣]))',strict?'g':'gi');if(heldCache.size>400)heldCache.clear();heldCache.set(name,r)}r.lastIndex=0;return r}
const wordsOf=h=>[String(h?.name||'').replace(/\s*\([^)]*\)\s*$/,'').trim(),String(h?.code||'').trim()].filter(x=>x.length>=2);
function heldIn(text,held){return (Array.isArray(held)?held:[]).filter(h=>wordsOf(h).some(w=>heldRe(w).test(text)))}
// 글을 [{t, held}] 조각으로 나눠 보유 종목 이름만 강조할 수 있게 한다.
function markHeld(text,held){
 const hits=[];for(const h of held||[])for(const w of wordsOf(h))for(const m of text.matchAll(heldRe(w)))hits.push([m.index,m.index+m[0].length,h]);
 hits.sort((a,b)=>a[0]-b[0]||b[1]-a[1]);const out=[];let at=0;
 for(const [i,j,h] of hits){if(i<at)continue;if(i>at)out.push({t:text.slice(at,i)});out.push({t:text.slice(i,j),held:h});at=j}
 if(at<text.length)out.push({t:text.slice(at)});return out;
}
// ── 만든 글 ──
const MODE={pre:'장 전',open:'장중',close:'마감 뒤',us:'미국장',rest:'쉬는 날'};
const OUTLOOK={USED:'아침 정기 뉴스의 시장 전망과 비교했습니다. 정기 뉴스에서는 시장 전망만 보내고 계좌·보유 내용은 보내지 않았습니다.',NONE:'이 시간에 맞는 정기 뉴스가 없어 아침 전망과 비교하지 못했습니다.',UNREAD:'정기 뉴스를 읽지 못해 아침 전망과 비교하지 못했습니다.',FORMAT:'정기 뉴스에서 시장 전망 부분을 확실히 가려내지 못해 보내지 않았습니다. 아침 전망 비교는 빠졌습니다.',PRIVATE:'정기 뉴스의 전망 부분에 개인 내용이 섞였을 수 있어 보내지 않았습니다. 아침 전망 비교는 빠졌습니다.',DATE:'정기 뉴스 날짜가 맞지 않아 아침 전망과 비교하지 못했습니다.',UNSENT:'아침 정기 뉴스의 전망이 함께 오지 않아 비교가 빠졌습니다.'};
const httpsLink=v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username?u.href:''}catch{return ''}};
function cleanBrief(b){if(!b||typeof b!=='object'||typeof b.text!=='string'||!b.text.trim())return null;return {text:b.text.slice(0,6000),model:typeof b.model==='string'?b.model.slice(0,60):'',generatedAt:Number(b.generatedAt),dataAt:Number(b.dataAt),counts:b.counts&&typeof b.counts==='object'?b.counts:{},
 mode:Object.hasOwn(MODE,b.mode||'')?b.mode:'',outlook:Object.hasOwn(OUTLOOK,b.outlook?.state||'')?b.outlook.state:'',
 articles:(Array.isArray(b.articles)?b.articles:[]).slice(0,14).filter(a=>a&&typeof a.t==='string'&&a.t).map(a=>({s:String(a.s||'').slice(0,20),t:a.t.slice(0,140),at:Number(a.at)||0,u:typeof a.u==='string'?httpsLink(a.u):'',n:Number(a.n)||1,o:(Array.isArray(a.o)?a.o:[]).slice(0,3).map(x=>[String(x?.[0]||'').slice(0,20),Number(x?.[1])||0])})),
 unverified:(Array.isArray(b.unverified)?b.unverified:[]).slice(0,8).map(x=>String(x).slice(0,20))}}
function stampLine(b){const c=b.counts||{},parts=[];if(c.indices)parts.push('지수·환율 '+c.indices);if(c.movers)parts.push('종목 '+c.movers);if(c.news)parts.push('뉴스 제목 '+c.news);if(c.articles)parts.push('기사 앞부분 '+c.articles);return 'AI 요약(Gemini'+(b.model?' · '+b.model:'')+') · 생성 '+kst(b.generatedAt)+' · 자료 '+kst(b.dataAt)+(parts.length?' · '+parts.join(', '):'')+' · AI가 만든 글이라 틀릴 수 있고 매매 권유가 아닙니다.'}
// 글 창에 넣을 내용: 보유 종목 줄, 본문(보유 종목 강조), 전망·뉴스 상태, 확인 안 된 숫자, 참고한 뉴스. held가 null이면 계좌를 아직 못 읽은 것, held.partial이면 일부만 읽은 것.
function renderBrief(doc,b,{held=null,openStock}={}){
 const el=(t,txt,style)=>{const n=doc.createElement(t);if(txt!=null)n.textContent=txt;if(style)n.setAttribute('style',style);return n};
 const small='margin:4px 0;font-size:13px;color:#9fb3c8;line-height:1.5',box=el('div'),whole=b.text+'\n'+b.articles.map(a=>a.t).join('\n');box.dataset.aiBrief='1';
 const rich=(node,text)=>{const parts=markHeld(text,held||[]);if(!parts.some(p=>p.held)){node.textContent=text;return node}for(const p of parts)node.append(p.held?el('mark',p.t,'background:#5a4a12;color:#ffe28a;border-radius:3px;padding:0 2px'):el('span',p.t));return node};
 const mine=heldIn(whole,held||[]),row=el('p',null,'margin:0 0 8px;font-size:14px;line-height:1.9');row.dataset.aiHeld=String(mine.length);
 if(!held)row.textContent='계좌를 아직 불러오지 않아 보유 종목 표시는 빠졌습니다. 계좌가 조회된 뒤 이 뉴스를 다시 열면 표시됩니다.';
 else if(!mine.length)row.textContent='이 뉴스에 내 보유 종목은 나오지 않습니다.';
 else{row.append(el('strong','내 보유 종목 언급 '));for(const h of mine.slice(0,12)){const k=el('button',wordsOf(h)[0],'margin:0 6px 4px 0;padding:3px 9px;min-height:30px;border-radius:7px;border:1px solid #b8962e;background:#3a3010;color:#ffe28a;cursor:pointer');k.type='button';k.setAttribute('title','종목 분석 열기');k.addEventListener('click',()=>openStock?.(h));row.append(k)}}
 box.append(row);
 if(held?.partial)box.append(el('p','계좌나 시세를 일부만 읽어 빠진 보유 종목이 있을 수 있습니다.',small));
 for(const line of b.text.split('\n')){const t=line.trim();if(!t)continue;
  box.append(/^[-•]\s*/.test(t)?rich(el('p',null,'margin:3px 0;padding-left:.9em;text-indent:-.9em;line-height:1.65;overflow-wrap:anywhere'),'· '+t.replace(/^[-•]\s*/,'')):rich(el('h4',null,'margin:12px 0 4px;font-size:1em;color:#8ec5ff'),t))}
 const c=b.counts,notes=[];if(b.outlook)notes.push(OUTLOOK[b.outlook]);
 if(Number.isFinite(c.events))notes.push(!c.events?'뉴스를 받지 못해 시세만으로 썼습니다.':c.articles?'기사는 전문이 아니라 언론사가 공개한 앞부분까지만 읽었습니다.':'기사 앞부분을 읽지 못해 뉴스 제목만 썼습니다.');
 if(b.unverified.length)notes.push('자료에서 그대로 확인되지 않은 숫자: '+b.unverified.join(', ')+' (AI가 계산했거나 틀렸을 수 있습니다)');
 for(const n of notes)box.append(el('p',n,small));
 if(b.articles.length){const d=el('details',null,'margin:8px 0');d.append(el('summary','참고한 뉴스 '+b.articles.length+'건 (매체·시각)','cursor:pointer;min-height:32px;padding:4px 0'));
  for(const a of b.articles){const p=el('p',null,'margin:5px 0;font-size:14px;line-height:1.5;overflow-wrap:anywhere'),t=a.u?el('a',null,'color:inherit'):el('span');if(a.u){t.href=a.u;t.target='_blank';t.rel='noopener noreferrer'}rich(t,a.t);
   p.append(t,el('small',' '+[[a.s,a.at],...a.o].map(([s,at])=>(s||'매체 미확인')+' '+kst(at)).join(', ')+(a.n>1?' · 매체 '+a.n+'곳':''),'color:#9fb3c8'));d.append(p)}
  box.append(d)}
 return box;
}
const usable=()=>{const c=root.MYINVEST_TRANSPORT_CONFIG;return c?.devSession===true&&c?.publicMarket===true&&typeof (typeof extPost==='function'?extPost:root.extPost)==='function'};
const call=x=>(typeof extPost==='function'?extPost:root.extPost)('aiMarketBrief',x||{});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// bar: 버튼을 넣을 줄, under: 버튼 밑 안내 줄, show({meta,text,label,at,render}): 기존 뉴스 창에 요약 표시.
// regular(date,{signal}): 그날 정기 뉴스 글(없으면 null). held(): 보유 종목 목록 또는 null. archive([{at,label}],open): 날짜·시간 목록에 지난 AI 뉴스 넣기.
function attach({doc,bar,under,show,chip,post,usable:canUseOpt,now=Date.now,retryMs=2500,timeoutMs=45000,pollMs=3000,lateMs=30000,regular,regularMs=9000,held,openStock,archive,memo,due,hide}={}){
 if(!doc||!bar||!under||typeof show!=='function')return null;
 const raw=post||call,canUse=canUseOpt||usable;// blocked: 만들 수 없는 까닭(키 없음·주인 계정 아님). 있으면 버튼을 켜지 않는다.
 let alive=true,busy=false,last=null,max=null,count=null,blocked='',waits=0,run=0,opening=0,keeps=null,blind='',list=null,opened=new Map();const timers=new Set();
 const later=(f,ms)=>{const t=setTimeout(()=>{timers.delete(t);if(alive)f()},ms);timers.add(t)};
 // 화면 쪽 시간 제한: 중계 생성 마감(약 23초)보다 넉넉히. 넘으면 CLIENT_TIMEOUT으로 끝내고 버튼을 푼다.
 const send=(x,ms=timeoutMs)=>new Promise((ok,no)=>{let done=false;const t=setTimeout(()=>{if(!done){done=true;no(Object.assign(new Error('CLIENT_TIMEOUT'),{code:'CLIENT_TIMEOUT'}))}},ms);
  Promise.resolve().then(()=>raw(x)).then(v=>{if(!done){done=true;clearTimeout(t);ok(v)}},e=>{if(!done){done=true;clearTimeout(t);no(e)}})});
 const el=(t,txt)=>{const n=doc.createElement(t);if(txt!=null)n.textContent=txt;return n};
 const gen=el('button','AI 생성');gen.type='button';gen.setAttribute('style',(chip||'min-height:34px;padding:4px 10px;border-radius:7px;white-space:nowrap'));
 gen.setAttribute('title','지금 시세·주요 뉴스와 아침 정기 뉴스의 시장 전망을 모아 Gemini 무료 API로 뉴스를 만듭니다. 계좌와 보유 종목은 보내지 않습니다. 실패해도 하루 횟수를 1회 씁니다(위치 막힘은 제외).');gen.setAttribute('aria-label','AI 지금 장 요약 생성');
 bar.append(gen);
 const info=el('span'),view=el('button','보기');info.setAttribute('role','status');view.type='button';view.hidden=true;
 view.setAttribute('style','margin-left:6px;padding:2px 8px;border-radius:6px;min-height:28px');
 // 긴 오류 문구가 날짜·시간 버튼 줄을 밀지 않게: 줄 폭에 기여하지 않고(width:0;min-width:100%) 그 안에서 줄바꿈.
 under.setAttribute('style','display:block;width:0;min-width:100%;margin:4px 0 0;font-size:13px;overflow-wrap:anywhere');under.append(info,view);
 const left=()=>Number.isFinite(max)&&Number.isFinite(count)?' 오늘 '+count+'/'+max+'회 사용.':'';
 const mine=()=>{try{const h=typeof held==='function'?held():null;return Array.isArray(h)?h:null}catch{return null}};
 const showBrief=b=>{opening++;show({meta:stampLine(b),text:b.text,label:'AI '+hhmm(b.generatedAt),at:b.generatedAt,render:x=>renderBrief(x||doc,b,{held:mine(),openStock})})};
 // 지난 AI 뉴스 열기: 이미 읽은 것은 그대로, 아니면 중계 보관본. 그 사이 다른 것을 골랐으면 덮지 않는다.
 async function open(at){const turn=++opening,b=last?.generatedAt===at?last:opened.get(at);if(b){showBrief(b);return}
  info.textContent='지난 AI 뉴스를 불러오는 중입니다.';
  try{const r=await send({read:at});if(!alive||turn!==opening)return;const v=cleanBrief(r?.brief);if(!v){info.textContent='지난 AI 뉴스를 불러오지 못했습니다. '+(REASON[r?.reason]||'');return}
   opened.set(at,v);if(opened.size>20)opened.delete(opened.keys().next().value);info.textContent='';showBrief(v)}
  catch(e){if(alive&&turn===opening)info.textContent='지난 AI 뉴스를 불러오지 못했습니다.'+codeTag(errorCode(e),Number(e?.diagnostic?.http)||0)}}
 // 정기 뉴스에서 시장 전망만. 새 중계(보관 목록을 주는 중계)일 때만 싣고, 읽지 못하면 까닭만 보낸다. blind: 보유 종목 문장을 다 가려내지 못했을 수 있는 까닭.
 async function outlookInput(){blind='';if(!keeps)return {};if(typeof regular!=='function')return {noOutlook:'UNREAD'};
  const date=outlookDay(now()),stop=new AbortController();let t;
  try{const text=await Promise.race([regular(date,{signal:stop.signal}),new Promise((_,no)=>{t=setTimeout(()=>{no(new Error('LATE'));stop.abort()},regularMs)})]);
   if(text==null)return {noOutlook:'NONE'};const h=mine(),x=extractOutlook(text,date,h||[]);if(!x.outlook)return {noOutlook:x.missing};
   blind=!h?' 계좌를 아직 읽지 않아, 보낸 시장 전망에서 보유 종목 이름이 나온 문장은 빼지 못했습니다.':h.partial?' 계좌를 일부만 읽어, 보낸 시장 전망에 보유 종목 이름이 남았을 수 있습니다.':'';return {outlook:x.outlook}}
  catch{return {noOutlook:'UNREAD'}}finally{clearTimeout(t)}}
 // 받아 둔 AI 뉴스: 로그인(원문과 같은 세션 범위) 동안 메모리에만 둔다(memo). 메뉴를 다시 열면 묻지 않고 바로 쓰고, 뒤에서 다시 묻는 때는 원문과 같다(due).
 const mem=()=>{try{return typeof memo==='function'?memo()||null:null}catch{return null}};
 function keep(m,r){if(!m||m!==mem())return;if(r?.reason==='OWNER_ONLY'){delete m.ai;return}
  if(r?.status==='ok'&&!blocked)m.ai={at:now(),last,max,count,keeps,list,opened,failedAt:null,askedAt:null};else if(m.ai)Object.assign(m.ai,{last,max,count})}
 function restore(a){last=a.last;max=a.max;count=kstDay(a.at)===kstDay(now())?a.count:null;keeps=a.keeps;list=a.list;opened=a.opened;if(list)tellArchive()}
 function forget(){opening++;if(!last&&!opened.size&&!list)return;last=null;list=null;opened=new Map();keeps=null;max=null;count=null;view.hidden=true;info.textContent='';if(typeof archive==='function')archive([],open)}
 function tellArchive(){if(typeof archive==='function')archive(list.filter(x=>Array.isArray(x)&&Number.isSafeInteger(x[0])&&x[0]>0).slice(0,1200).map(([at,m])=>({at,label:'AI '+(MODE[m]||'뉴스')})),open)}
 // sure: 저장본 조회의 답. 정상 답인데 보관 목록이 없으면 예전 중계다. 생성 거절 답에는 목록이 없으므로 그것으로는 판단하지 않는다.
 function note(r,sure=false){if(sure&&r?.status==='ok'&&keeps===null)keeps=false;if(Number.isFinite(r?.max))max=r.max;if(Number.isFinite(r?.count))count=r.count;const b=cleanBrief(r?.brief);if(b)last=b;
  if(Array.isArray(r?.archive)){keeps=true;list=r.archive;tellArchive()}
  if(r?.reason==='OWNER_ONLY'){if(last||list){forget();hide?.()}blocked='OWNER_ONLY'}else if(r?.ai===false||r?.reason==='KEY_MISSING')blocked='KEY_MISSING';if(blocked)gen.disabled=true}
 function offerLast(){view.hidden=!(last&&Number.isFinite(last.generatedAt)&&kstDay(last.generatedAt)===kstDay(now()))}
 view.addEventListener('click',()=>{if(last)showBrief(last)});
 // 연결 전에 만들어졌으면 연결될 때까지 잠깐씩 다시 보고(최대 약 2분), 연결되면 버튼을 켠다.
 // force: 새로고침. 받아 둔 것이 있어도 바로 묻는다. 묻는 동안과 실패한 뒤에도 받아 둔 것은 그대로 보인다.
 const lastLine=()=>((view.hidden?'':'마지막 AI 요약 '+hhmm(last.generatedAt)+' 생성.')+left()).trim();
 const missed=a=>(lastLine()+' 새 AI 뉴스가 있는지 확인하지 못했습니다(마지막 확인 '+kst(a.at)+').'+codeTag(a.code)).trim();
 async function load(force=false){if(!alive||force&&busy)return;if(!canUse()){gen.disabled=true;info.textContent='AI 생성은 개발 연결 뒤에 쓸 수 있습니다.';if(waits++<40)later(()=>load(force),pollMs);return}
  if(!busy&&!blocked)gen.disabled=false;
  const m=mem(),a=m?.ai&&now()>=m.ai.at?m.ai:null;
  if(a){if(!last&&!list)restore(a);if(!busy){offerLast();info.textContent=a.failedAt?missed(a):lastLine()}
   if(!force&&typeof due==='function'&&!due(a,now()))return;a.askedAt=now()}
  try{const r=await send({});if(!alive)return;note(r,true);keep(m,r);if(busy)return;offerLast();
   info.textContent=blocked?REASON[blocked]:lastLine()}
  catch(e){if(a&&m===mem()&&m.ai===a){a.failedAt=now();a.askedAt=null;a.code=errorCode(e);if(alive&&!busy)info.textContent=missed(a)}
   else if(alive&&!busy)info.textContent='저장된 AI 요약을 불러오지 못했습니다.'+codeTag(errorCode(e),Number(e?.diagnostic?.http)||0)}}
 // 중계 혼잡(503 RELAY_BUSY)은 문지기가 요청을 받기 전에 거절한 것이라 생성·하루 횟수가 시작되지 않았다.
 // 그래서 그때만 조금씩 더 기다렸다가 두 번까지 다시 보낸다(중계가 알려 주는 대기 5초 안팎). 다른 오류는 바로 알린다.
 async function request(body,ms){
  for(let i=0;;i++){
   try{return await send(body,ms)}
   catch(e){if(errorCode(e)!=='RELAY_BUSY'||i>=2||!alive)throw e;
    info.textContent='중계 서버가 바빠 '+(i+1)+'번째로 다시 시도합니다. 아래 뉴스는 그대로입니다.';await wait(retryMs*(i+1));if(!alive)throw e}
  }
 }
 gen.addEventListener('click',async()=>{if(busy||!canUse())return;busy=true;const turn=++run,m=mem();let before=last?.generatedAt??now()-60000;gen.disabled=true;gen.textContent='생성 중…';view.hidden=true;
  info.textContent='시세·뉴스를 모아 요약하는 중입니다. 20초쯤 걸릴 수 있습니다. 그동안 아래 뉴스는 그대로입니다.';
  try{
   // 첫 조회가 실패했거나 아직이면 먼저 물어본다. 모르는 채 만들면 아침 전망이 조용히 빠지고 하루 횟수만 쓴다. 끝내 모르면 만들지 않는다.
   if(keeps===null){let r=null,err=null;try{r=await request({},Math.min(timeoutMs,15000))}catch(e){err=e}if(!alive)return;note(r,true);if(r)keep(m,r);
    if(keeps===null&&!blocked){const c=err?errorCode(err):safeCode(r?.reason);offerLast();
     info.textContent='중계 서버 상태를 확인하지 못해 만들기를 시작하지 않았습니다. 하루 횟수는 쓰지 않았습니다. '+(err&&c!=='CLIENT_TIMEOUT'&&c!=='RELAY_BUSY'&&TRANSPORT[c]||'잠시 뒤 다시 눌러 주세요.')+codeTag(c,Number(err?.diagnostic?.http)||0);return}
    if(blocked){info.textContent=REASON[blocked];return}
    before=last?.generatedAt??before}
   const input=await outlookInput();if(!alive)return;const r=await request({generate:true,...input});if(!alive)return;note(r);keep(m,r);const b=cleanBrief(r?.brief);
   if(b&&(r.status==='ok'||r.reason==='CACHED')){showBrief(b);offerLast();info.textContent=((r.status==='ok'?'AI 요약을 만들어 아래 뉴스 창에 띄웠습니다.':message(r))+left()+(r.status==='ok'?blind:'')).trim()}
   else{info.textContent=(failText(r)+left()).trim();offerLast()}}
  catch(e){if(alive){info.textContent=transportText(e);offerLast();
   // 기다리기를 멈춘 뒤에도 중계가 늦게 완성했을 수 있으니 30초 뒤 저장본을 한 번 다시 본다('보기'로 열 수 있게).
   // 그 사이 다시 눌렀으면 그쪽 결과를 덮지 않고, 멈추기 전 저장본보다 새것일 때만 알린다.
   if(errorCode(e)==='CLIENT_TIMEOUT')later(async()=>{if(turn!==run)return;try{const r=await send({});if(!alive||turn!==run)return;note(r,true);keep(m,r);offerLast();
    if(!view.hidden&&last.generatedAt>before)info.textContent+=' 늦게 완성된 요약이 있습니다.'}catch{}},lateMs)}}
  finally{busy=false;if(alive){gen.textContent='AI 생성';if(!blocked)gen.disabled=false}}});
 void load();
 return {destroy(){alive=false;for(const t of timers)clearTimeout(t);timers.clear();gen.remove?.();info.remove?.();view.remove?.()},refresh:()=>{waits=0;return load(true)},check:()=>mem()?.ai?load():undefined,forget,cancelOpen:()=>{opening++}};
}
// 원문 보기(V2)가 없을 때 쓰는 따로 칸. 요약은 이 칸 안에만 보이고 아래 브리핑은 건드리지 않는다.
function mount(host,opts={}){
 const doc=host.ownerDocument||root.document;
 const el=(t,txt,cls)=>{const n=doc.createElement(t);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n};
 const box=el('section',undefined,'nev5-card');box.dataset.newsBlock='ai-market-brief';
 const head=el('div',undefined,'nev5-nav'),title=el('h3','AI 뉴스 (Gemini)');head.append(title);
 const under=el('p',undefined,'nev5-muted'),stamp=el('p','','nev5-muted'),body=el('div');
 box.append(head,under,stamp,body);host.append(box);
 const a=attach({doc,bar:head,under,show:v=>{stamp.textContent=v.meta;body.replaceChildren(v.render(doc))},held:opts.held,openStock:opts.openStock,post:opts.post,usable:opts.usable,now:opts.now,retryMs:opts.retryMs,timeoutMs:opts.timeoutMs,pollMs:opts.pollMs});
 return {destroy(){a?.destroy();box.remove()},refresh:()=>a?.refresh()};
}
root.MYInvestAiMarketBriefV1={attach,mount,message,stampLine,cleanBrief,transportText,errorCode,extractOutlook,heldIn,markHeld,renderBrief,outlookDay,OUTLOOK_RULES};
if(typeof module!=='undefined'&&module.exports)module.exports=root.MYInvestAiMarketBriefV1;
})(typeof window!=='undefined'?window:globalThis);
