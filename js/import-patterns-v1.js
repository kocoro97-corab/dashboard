(function(root){
'use strict';
/* 업로드 형식 패턴: 증권사·계좌마다 다른 파일 형식과 캡처 형태를 구분해 저장한다.
 * - 파일 패턴: 열 이름 → 표준 항목(날짜·종목·수량·금액…), 적요 → 분류(매수·매도·입금·배당…).
 * - 이미지 패턴: 캡처에서 읽힌 머리글 단어(정해진 어휘만) → 보유/매매 화면, 연결 계좌.
 * - 실제 값(종목·금액·이름·계좌번호)은 저장하지 않는다. 열 이름·규칙·계좌 목록 id만 저장한다.
 * - 저장: 브라우저(바로)와 서버(로그인 사용자별, 서버 반영 후). 서버가 없으면 브라우저 것만 쓴다.
 * - 기본 패턴: NH 나무 거래내역·잔고. */
const LOCAL_KEY='myinvest_import_patterns_v1',MAX_PATTERNS=30,MAX_HEADERS=40,MAX_RULES=40;
const TRADE_FIELDS=Object.freeze(['date','side','code','name','qty','price','gross','fee','tax','settle','realDate']);
const HOLD_FIELDS=Object.freeze(['name','code','qty','avg','cost','market','currency']);
const FIELD_NAMES=Object.freeze({date:'거래일자',side:'구분(적요)',code:'종목코드',name:'종목명',qty:'수량',price:'단가',gross:'거래금액',fee:'수수료',tax:'세금',settle:'정산금액',realDate:'실거래일자',avg:'평균매입가',cost:'매입금액',market:'국가·시장',currency:'통화'});
const REQUIRED=Object.freeze({trade:['date','side','qty','gross'],hold:['name','qty']});
const RULE_KINDS=Object.freeze([['BUY','매수'],['SELL','매도'],['CANCEL','취소·정정(무시)'],['deposit','입금'],['withdraw','출금'],['dividend','배당금'],['distribution','분배금'],['interest','이자'],['lending','대여수수료'],['transfer','주식 입출고'],['other','기타'],['IGNORE','무시']]);
// 이미지 패턴에 남길 수 있는 단어(머리글·증권사 표시). 이 밖의 글자(종목명·숫자·이름)는 저장하지 않는다.
const IMAGE_WORDS=Object.freeze(['종목명','종목','수량','보유수량','잔고수량','평균단가','평균매입가','매입가','매입금액','평가금액','평가손익','수익률','현재가','매수','매도','체결','체결가','거래일','주문','예수금','총자산','ISA','IRP','연금','연금저축','퇴직연금','잔고','손익','기준가','현금성자산','위험자산','나무','NH','토스','키움','미래에셋','삼성','한국투자','KB','신한']);
const BUILTIN=Object.freeze([
 Object.freeze({id:'b-nh-namu-trade',builtin:true,kind:'file',type:'trade',broker:'NH투자증권',title:'NH 나무 거래내역',
  headers:Object.freeze(['거래일자','종목한글명','종목코드','거래수량','거래단가','거래금액','정산금액','거래후예수금','거래후잔고수량','이자금액','거래발생수수료','세금합계','상대고객성명','적요코드한글약명','의뢰인성명','거래후외화예수금','실거래일자']),
  map:Object.freeze({date:'거래일자',side:'적요코드한글약명',code:'종목코드',name:'종목한글명',qty:'거래수량',price:'거래단가',gross:'거래금액',fee:'거래발생수수료',tax:Object.freeze(['세금합계']),settle:'정산금액',realDate:'실거래일자'}),rules:Object.freeze({}),accountIds:Object.freeze([])}),
 // NH 퇴직연금 '잔고·매도' 캡처: 표 머리글 없이 종목마다 카드(잔고·평가금액·매입가 | 손익·수익률·현재가/기준가). 낱말만 저장.
 Object.freeze({id:'b-nh-pension-card',builtin:true,kind:'image',type:'hold',broker:'NH투자증권',title:'NH 퇴직연금 잔고 캡처(카드형)',
  words:Object.freeze(['퇴직연금','잔고','평가금액','매입가','손익','수익률']),accountIds:Object.freeze([])}),
 Object.freeze({id:'b-nh-namu-hold',builtin:true,kind:'file',type:'hold',broker:'NH투자증권',title:'NH 나무 잔고',
  headers:Object.freeze(['종목','구분','평가손익','수익률','잔고수량','평가금액','현재가','매입가','매입금액','매도가능수량','보유비중','미결제수량(매도/매수)','대출일','만기일','매입환율','현재환율','국가','통화']),
  map:Object.freeze({name:'종목',qty:'잔고수량',avg:'매입가',cost:'매입금액',market:'국가',currency:'통화'}),rules:Object.freeze({}),accountIds:Object.freeze([])})
]);
const norm=v=>String(v??'').replace(/\s+/g,'');
const SAFE=/^[^=+@\-\u0000-\u001f][^\u0000-\u001f]{0,39}$/;
function fnv(s){let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h.toString(16).padStart(8,'0')}
function signature(headers){return fnv([...new Set(headers.map(norm).filter(Boolean))].sort().join('|'))}

// 저장 전 검사: 형식·길이만 남기고, 실제 값처럼 보이는 것(숫자만, 너무 긴 글자)은 버린다.
function clean(p){
 if(!p||typeof p!=='object')return null;
 const kind=p.kind==='image'?'image':'file',type=p.type==='hold'?'hold':'trade';
 const label=v=>{const s=norm(v).slice(0,40);return s&&SAFE.test(s)&&!/^\d+$/.test(s)?s:null};
 const out={id:/^u-[a-z0-9]{6,20}$/.test(p.id)?p.id:'u-'+fnv(JSON.stringify([kind,type,p.headers||p.words||[],p.broker||''])),kind,type,
  broker:label(p.broker)||'',title:String(p.title||'').replace(/[\u0000-\u001f]/g,'').trim().slice(0,40),
  accountIds:(Array.isArray(p.accountIds)?p.accountIds:[]).filter(x=>typeof x==='string'&&/^[A-Za-z0-9-]{1,64}$/.test(x)).slice(0,10),
  updatedAt:Number.isSafeInteger(p.updatedAt)?p.updatedAt:Date.now()};
 if(out.title&&!SAFE.test(out.title))out.title=out.title.replace(/^[=+@\-]+/,'');
 if(kind==='image'){out.words=[...new Set((Array.isArray(p.words)?p.words:[]).map(norm).filter(w=>IMAGE_WORDS.includes(w)))].slice(0,20);return out.words.length?out:null}
 out.headers=[...new Set((Array.isArray(p.headers)?p.headers:[]).map(label).filter(Boolean))].slice(0,MAX_HEADERS);
 const fields=type==='hold'?HOLD_FIELDS:TRADE_FIELDS,map={};
 for(const f of fields){const v=p.map?.[f];if(Array.isArray(v)){const xs=v.map(label).filter(x=>x&&out.headers.includes(x));if(xs.length)map[f]=xs.slice(0,4)}else{const x=label(v);if(x&&out.headers.includes(x))map[f]=x}}
 if(!REQUIRED[type].every(f=>map[f]))return null;
 if(type==='hold'&&!map.avg&&!map.cost)return null;
 out.map=map;out.rules={};
 const kinds=new Set(RULE_KINDS.map(x=>x[0]));
 for(const [k,v] of Object.entries(p.rules||{}).slice(0,MAX_RULES)){const key=label(k);if(key&&kinds.has(v)&&key.length<=20)out.rules[key]=v}
 return out;
}
// ---- 저장(브라우저 + 서버) ---------------------------------------------
let local=null,serverRev=null,serverState='unknown',syncing=null;const listeners=new Set();
const token=()=>{try{return typeof LS==='function'?LS('invest_session_token'):typeof root.LS==='function'?root.LS('invest_session_token'):null}catch{return null}};
function readLocal(){if(local)return local;try{const v=JSON.parse(root.localStorage?.getItem(LOCAL_KEY)||'[]');local=(Array.isArray(v)?v:[]).map(clean).filter(Boolean).slice(0,MAX_PATTERNS)}catch{local=[]}return local}
function writeLocal(list){local=list.map(clean).filter(Boolean).slice(0,MAX_PATTERNS);try{root.localStorage?.setItem(LOCAL_KEY,JSON.stringify(local))}catch{}for(const f of [...listeners]){try{f()}catch{}}}
function list(){return [...readLocal(),...BUILTIN]}
function subscribe(f){listeners.add(f);return()=>listeners.delete(f)}
function post(){return typeof extPost==='function'?extPost:root.extPost}
// 서버 것과 브라우저 것을 합친다(같은 id는 최근 것). 서버가 아직 없으면 조용히 브라우저 것만 쓴다.
async function sync(){
 if(syncing)return syncing;const t=token(),p=post();if(!t||typeof p!=='function')return false;
 syncing=(async()=>{
  try{
   const r=await p('importPatternsRead',{});if(r?.success!==true){serverState='off';return false}
   const remote=(Array.isArray(r.patterns)?r.patterns:[]).map(clean).filter(Boolean),byId=new Map();
   for(const x of [...remote,...readLocal()]){const o=byId.get(x.id);if(!o||x.updatedAt>=o.updatedAt)byId.set(x.id,x)}
   const merged=[...byId.values()].sort((a,b)=>b.updatedAt-a.updatedAt).slice(0,MAX_PATTERNS);serverRev=r.revision||'none';serverState='on';
   writeLocal(merged);
   if(JSON.stringify(remote.map(x=>x.id+x.updatedAt).sort())!==JSON.stringify(merged.map(x=>x.id+x.updatedAt).sort()))await push();
   return true;
  }catch{serverState='off';return false}finally{syncing=null}
 })();
 return syncing;
}
async function push(){
 const p=post();if(serverState!=='on'||typeof p!=='function'||!token())return false;
 try{const r=await p('importPatternsSave',{patterns:readLocal(),expectedRevision:serverRev||'none',confirmReplace:true});if(r?.success===true){serverRev=r.revision;return true}
  if(r?.code==='PATTERN_CONFLICT'){serverRev=null;await sync()}return false}catch{return false}
}
function upsert(p){
 const c=clean({...p,updatedAt:Date.now()});if(!c)throw Error('형식 패턴에 필요한 열(날짜·구분·수량·금액 또는 종목·수량·매입가)이 빠졌어요.');
 const rest=readLocal().filter(x=>x.id!==c.id&&!(x.kind===c.kind&&x.type===c.type&&x.kind==='file'&&signature(x.headers)===signature(c.headers)&&x.broker===c.broker));
 writeLocal([c,...rest]);void push();return c;
}
function remove(id){writeLocal(readLocal().filter(x=>x.id!==id));void push()}
// 이 형식을 이 계좌에서 썼다고 기록한다(기본 패턴이면 사용자 사본을 만든다). 계좌 자동 매칭에 쓴다.
function remember(pattern,accountId){
 if(!pattern||!accountId||!/^[A-Za-z0-9-]{1,64}$/.test(accountId))return null;
 // 기본 패턴은 사용자 사본 하나(id 고정)에 계좌를 모은다.
 const copy=pattern.builtin?readLocal().find(x=>x.id==='u-'+fnv(pattern.id)):null;
 const base=pattern.builtin?copy||{...pattern,id:'u-'+fnv(pattern.id),builtin:false,accountIds:[]}:pattern;
 if((base.accountIds||[]).includes(accountId))return base;
 return upsert({...base,accountIds:[accountId,...(base.accountIds||[]).filter(x=>x!==accountId)]});
}
// ---- 인식 -------------------------------------------------------------
// 원본 행에서 머리글 후보 줄(앞 30줄)과 저장된 패턴을 비교한다. 패턴의 모든 연결 열이 있어야 후보가 된다.
function detect(rows,{type=null}={}){
 const BF=root.MYInvestBrokerTradeFileV1;if(!BF?.patternLayout)return [];
 const out=[];
 for(const p of list()){
  if(p.kind!=='file'||(type&&p.type!==type))continue;
  const lay=BF.patternLayout(rows,p);if(!lay)continue;
  const have=new Set(lay.headers),score=p.headers.filter(h=>have.has(h)).length/Math.max(p.headers.length,have.size);
  out.push({pattern:p,score,at:lay.at});
 }
 return out.sort((a,b)=>b.score-a.score||(a.pattern.builtin?1:0)-(b.pattern.builtin?1:0));
}
// 처음 보는 형식: 머리글 줄과 자동 추정 연결을 돌려준다(미리보기에서 사용자가 고쳐서 저장).
function guess(rows){
 const BF=root.MYInvestBrokerTradeFileV1;if(!BF)return null;
 let at=BF.findHeader(rows);
 if(at<0)for(let i=0;i<Math.min(rows.length,30);i++){const r=(rows[i]||[]).map(x=>String(x??'').trim()).filter(Boolean);if(r.length>=3&&r.filter(x=>!/^[\d,.\-\s%]+$/.test(x)).length>=3){at=i;break}}
 if(at<0)return null;
 const headers=BF.headersOf(rows[at]),trade=BF.columns(headers),hold=BF.holdingColumns(headers),pick=c=>Object.fromEntries(Object.entries(c).map(([k,v])=>[k,Array.isArray(v)?v.map(i=>headers[i]):headers[v]]));
 const tradeScore=REQUIRED.trade.filter(f=>trade[f]!==undefined).length/REQUIRED.trade.length,holdScore=(REQUIRED.hold.filter(f=>hold[f]!==undefined).length+(hold.avg!==undefined||hold.cost!==undefined?1:0))/3;
 // 구분 열 이름이 낯설면(예: '내용') 값에 매수·매도·입금·배당 같은 말이 있는 글자 열을 구분 열로 본다.
 if(trade.side===undefined){const body=rows.slice(at+1,at+201),used=new Set(Object.values(trade).flat());
  const i=headers.findIndex((h,j)=>!used.has(j)&&body.some(r=>/매수|매도|입금|출금|배당|분배|이자/.test(String(r?.[j]??''))));if(i>=0)trade.side=i}
 const side=trade.side;const labels=side===undefined?[]:[...new Set(rows.slice(at+1,at+3001).map(r=>norm(r?.[side])).filter(Boolean))].slice(0,30);
 return {at,headers,type:holdScore>tradeScore?'hold':'trade',map:{trade:pick(trade),hold:pick(hold)},sideLabels:labels};
}
// 이미지: 읽힌 글자에서 정해진 어휘만 뽑는다.
function imageWords(text){const t=String(text||'');return IMAGE_WORDS.filter(w=>t.replace(/\s+/g,'').includes(w))}
function detectImage(text){
 const words=new Set(imageWords(text)),out=[];
 for(const p of list()){if(p.kind!=='image')continue;const hit=p.words.filter(w=>words.has(w)).length;if(hit>=Math.min(3,p.words.length))out.push({pattern:p,score:hit/p.words.length})}
 return out.sort((a,b)=>b.score-a.score);
}
// ---- 계좌 자동 매칭 ------------------------------------------------------
// 단서: 파일 이름·캡처 글자의 계좌 종류·증권사 낱말, 패턴에 연결된 계좌, 잔고 종목과 저장된 보유종목이 겹치는 정도.
// 하나로 좁혀질 때만 추천하고, 여럿이거나 지금 고른 계좌와 다르면 화면이 경고한다. 계좌번호는 쓰지 않는다.
const TYPE_WORDS=[['ISA',/ISA|중개형/i],['PENSION',/연금저축|(?<!퇴직)연금/],['IRP',/IRP|퇴직연금/i],['GENERAL',/일반|종합|위탁/]];
const BROKER_WORDS=[['NH',/NH|나무|엔에이치|농협/i],['토스',/토스|toss/i],['키움',/키움|kiwoom/i],['미래에셋',/미래에셋|mirae/i],['삼성',/삼성증권|samsung/i],['한국투자',/한국투자|한투|kis/i],['KB',/KB|국민/i],['신한',/신한/]];
// current: 지금 고른 계좌. against는 '지금 계좌보다 다른 계좌일 근거(계좌 종류·보유종목 겹침)가 더 강할 때'만 참이다.
// 같은 형식(증권사 공용 파일 모양)은 계좌를 가르지 못하므로 경고 근거로 쓰지 않는다(새 계좌에 같은 증권사 파일을 처음 넣을 때 오경고 방지).
function suggestAccount({fileName='',text='',pattern=null,holdings=[],accounts=[],savedHoldings=[],current=null}={}){
 const hay=String(fileName)+' '+String(text),scores=new Map(),reasons=new Map(),fmt=new Map();
 const add=(id,n,why)=>{scores.set(id,(scores.get(id)||0)+n);if(why==='같은 형식')fmt.set(id,(fmt.get(id)||0)+n);if(why)reasons.set(id,[...(reasons.get(id)||[]),why])};
 const typeHit=TYPE_WORDS.filter(([,r])=>r.test(hay)).map(x=>x[0]),brokerHit=BROKER_WORDS.filter(([,r])=>r.test(hay)).map(x=>x[0]);
 for(const a of accounts){
  if(typeHit.length===1&&a.type===typeHit[0])add(a.id,2,'계좌 종류');
  if(brokerHit.length===1&&String(a.broker||'').toUpperCase().includes(brokerHit[0].toUpperCase()))add(a.id,1,'증권사');
  if(pattern?.accountIds?.includes(a.id))add(a.id,pattern.accountIds.length===1?2:1,'같은 형식');
 }
 if(holdings.length){
  const key=h=>h.code||norm(h.name),mine=new Set(holdings.map(key));
  for(const a of accounts){const theirs=savedHoldings.filter(h=>(h.accountId||'legacy-'+h.accountType)===a.id).map(key);if(!theirs.length)continue;
   const both=theirs.filter(k=>mine.has(k)).length,ratio=both/Math.max(mine.size,theirs.length);if(ratio>=0.5)add(a.id,3*ratio,'보유종목 겹침')}
 }
 const ranked=[...scores].filter(([,n])=>n>=2).sort((a,b)=>b[1]-a[1]);
 const solid=id=>(scores.get(id)||0)-(fmt.get(id)||0);
 const better=current?[...scores.keys()].filter(id=>id!==current&&solid(id)>=2&&solid(id)>solid(current)).sort((a,b)=>solid(b)-solid(a)):[],against=better.length>0;
 if(!ranked.length)return {id:null,candidates:[],reasons:[],against,better};
 const top=ranked[0],tie=ranked.filter(([,n])=>n===top[1]);
 return {id:tie.length===1?top[0]:null,candidates:tie.map(x=>x[0]),reasons:reasons.get(top[0])||[],against,better};
}
root.MYInvestImportPatternsV1=Object.freeze({BUILTIN,TRADE_FIELDS,HOLD_FIELDS,FIELD_NAMES,REQUIRED,RULE_KINDS,IMAGE_WORDS,clean,list,upsert,remove,remember,detect,guess,imageWords,detectImage,suggestAccount,signature,sync,subscribe,serverState:()=>serverState,LOCAL_KEY});
})(globalThis);
