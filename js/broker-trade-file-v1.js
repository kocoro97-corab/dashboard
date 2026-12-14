(function(root){
'use strict';
/* 증권사가 내려 주는 거래내역 파일(NH 등)을 체결 원장 표준 표로 바꾼다. 브라우저 안에서만 동작하고
 * 네트워크·저장은 하지 않는다. 바꾼 표는 기존 검토(js/official-trade-file-v1.js review)와
 * 원장 저장 절차(검토 → 두 번 누르기 → 되돌리기 가능)를 그대로 거친다.
 * - 인코딩: UTF-8이 아니면 한글 CP949(EUC-KR)로 읽는다.
 * - 형식: CSV·TSV·XLSX, 그리고 증권사가 흔히 주는 ".xls"인데 실제로는 HTML 표인 파일. 진짜 엑셀 97-2003(.xls)은 안내만 한다.
 * - 위쪽 제목·계좌 줄은 건너뛰고 열 이름 줄을 찾는다.
 * - 열 이름으로 거래일자·종목코드·매매구분·수량·단가·금액·수수료·세금을 찾는다(국내 주식만).
 * - 파일에 계좌 정보가 없어서 계좌 구분(일반종합·ISA·IRP)은 사용자가 고르고, 체결 id에 넣어 원장에서 나눠 본다.
 * 계좌번호는 받지도 저장하지도 않는다. 주문 기능 없음. */
const ACCOUNTS=Object.freeze([['gen','일반종합'],['isa','ISA'],['irp','IRP']]);
const MAX_SCAN=30,FIELDS=['id','at','listingId','currency','side','quantity','priceMinor','grossMinor','feeMinor','taxMinor','correctionId'];
const fail=code=>{throw Object.assign(Error(code),{code})};
const KEY=/일자|날짜|일시|종목|수량|단가|금액|매매|거래|구분|수수료|세금/;

function decodeText(bytes){
 const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
 try{return {text:new TextDecoder('utf-8',{fatal:true}).decode(b).replace(/^﻿/,''),encoding:'UTF-8'}}catch{}
 try{return {text:new TextDecoder('euc-kr').decode(b),encoding:'CP949'}}catch{fail('ENCODING')}
}
function splitDelimited(text,delimiter){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<=text.length;i++){
  const c=i===text.length?'\n':text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else quoted=false}else cell+=c;continue}
  if(c==='"'&&cell.trim()===''){cell='';quoted=true;continue}
  if(c===delimiter||c==='\n'||c==='\r'){row.push(cell.trim());cell='';if(c!==delimiter){if(c==='\r'&&text[i+1]==='\n')i++;if(row.some(x=>x!==''))rows.push(row);row=[];if(rows.length>20000)fail('ROW_LIMIT')}}
  else cell+=c;
 }
 return rows;
}
function htmlRows(text,doc){
 const Parser=root.DOMParser;if(typeof Parser!=='function')fail('HTML_UNSUPPORTED');
 const d=new Parser().parseFromString(text,'text/html'),rows=[];
 for(const tr of d.querySelectorAll('tr')){const row=[...tr.querySelectorAll('th,td')].map(c=>c.textContent.replace(/\s+/g,' ').trim());if(row.some(x=>x!==''))rows.push(row);if(rows.length>20000)fail('ROW_LIMIT')}
 return rows;
}
// 파일 바이트 → 원본 행 배열. xlsx는 official-trade-file의 안전한 해석기를 쓴다.
async function readRows(bytes,name,{sheetIndex=0}={}){
 const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),lower=String(name||'').toLowerCase();
 if(b.length>8*1024*1024)fail('FILE_LIMIT');
 if(b[0]===0xD0&&b[1]===0xCF&&b[2]===0x11&&b[3]===0xE0)fail('XLS_BINARY');
 if(b[0]===0x50&&b[1]===0x4B){const x=root.MYInvestOfficialTradeFileV1;if(!x)fail('XLSX_UNSUPPORTED');const r=await x.xlsx(b,{sheetIndex,raw:true});return {rows:r.rows,sheetNames:r.sheetNames,encoding:'XLSX'}}
 const {text,encoding}=decodeText(b),head=text.slice(0,2000).trimStart().toLowerCase();
 if(head.startsWith('<')&&/<table|<tr/.test(text.slice(0,200000).toLowerCase()))return {rows:htmlRows(text),encoding:encoding+' HTML'};
 const delimiter=/\.tsv$/.test(lower)||(!/\.csv$/.test(lower)&&(text.split('\n',3).join('').split('\t').length>text.split('\n',3).join('').split(',').length))?'\t':',';
 return {rows:splitDelimited(text,delimiter),encoding};
}
function findHeader(rows){
 for(let i=0;i<Math.min(rows.length,MAX_SCAN);i++){const r=rows[i].map(x=>String(x??'').trim()),filled=r.filter(Boolean);
  if(filled.length>=4&&filled.filter(x=>KEY.test(x)).length>=3&&new Set(filled).size>=filled.length-1)return i}
 return -1;
}
// 두 줄 머리(위: 거래, 아래: 수량·단가)도 있어 같은 이름은 뒤에 번호를 붙인다.
function headersOf(row){const seen=new Map();return row.map((h,i)=>{let x=String(h??'').replace(/\s+/g,'')||'열'+(i+1);const n=(seen.get(x)||0)+1;seen.set(x,n);return n>1?x+'('+n+')':x})}
const RULES={
 date:[/^(거래|체결|매매|결제)일자$/,/^(거래|체결|매매)일$/,/일자$/,/날짜|일시/],
 code:[/^종목코드$/,/종목번호|단축코드|종목코드/,/ISIN|표준코드/i],
 name:[/^종목명$/,/종목명|종목한글명/],
 side:[/^매매구분$/,/^(거래|매매)(구분|종류)(명)?$/,/^적요(명)?$/,/구분|종류|적요/],
 qty:[/^(체결|거래|매매)?수량$/,/수량/],
 price:[/^(체결|거래|매매)?단가$/,/단가|체결가|평균가/],
 gross:[/^(거래|체결|매매|약정)금액$/,/^금액$/,/(거래|체결|매매|약정)금액/],
 fee:[/^수수료$/,/수수료/],
 tax:[/^(제?세금|제세금|거래세|세금합계)$/,/세금|거래세|농특세|제세/],
 settle:[/^정산금액$/],
 realDate:[/^실거래일자$/]
};
function columns(headers){
 const used=new Set(),out={};
 for(const [k,list] of Object.entries(RULES)){
  if(k==='tax'){const all=headers.map((h,i)=>[h,i]).filter(([h,i])=>!used.has(i)&&list.some(r=>r.test(h))).map(x=>x[1]);
   // 세금 합계 열이 있으면 그것만, 없으면 세금 계열을 더한다.
   const total=all.find(i=>/합계|^제?세금$|^제세금$/.test(headers[i]));out.tax=total!==undefined?[total]:all;all.forEach(i=>used.add(i));continue}
  for(const r of list){const i=headers.findIndex((h,j)=>!used.has(j)&&r.test(h));if(i>=0){out[k]=i;used.add(i);break}}
 }
 return out;
}
const digits=v=>{const s=String(v??'').replace(/[,\s원₩]/g,'');if(s===''||s==='-')return null;const m=/^-?(\d+)(?:\.(\d+))?$/.exec(s);return m?{int:m[1].replace(/^0+(?=\d)/,''),frac:m[2]||''}:undefined};
function dateOf(v){
 const s=String(v??'').trim();let m=/^(\d{4})[.\-\/년 ]\s*(\d{1,2})[.\-\/월 ]\s*(\d{1,2})/.exec(s)||/^(\d{4})(\d{2})(\d{2})$/.exec(s);
 if(m){const d=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');return Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d?d:null}
 if(/^\d{5}(\.\d+)?$/.test(s)){const n=Math.floor(Number(s));if(n>20000&&n<80000)return new Date(Date.UTC(1899,11,30)+n*86400000).toISOString().slice(0,10)}
 return null;
}
function codeOf(v){const s=String(v??'').trim().toUpperCase();let m=/^A?([0-9][0-9A-Z]{5})$/.exec(s);if(m)return m[1];m=/^KR7([0-9][0-9A-Z]{5})[0-9A-Z]{3}$/.exec(s);return m?m[1]:null}
// 진짜 취소는 '취소·정정' 표기뿐이다. 대체입금·대체출금·정산 같은 줄은 돈이 오간 기록이라 매매가 아닌 줄(입출금 등)로 넘긴다.
function sideOf(v){const s=String(v??'').replace(/\s+/g,'');if(/취소|정정/.test(s))return 'CANCEL';if(/입고|출고|배당|이자|입금|출금|환전|이체|대체|정산/.test(s))return null;
 const buy=/매수/.test(s),sell=/매도/.test(s);return buy&&!sell?'BUY':sell&&!buy?'SELL':null}
function fnv(s){let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h.toString(16).padStart(8,'0')}
// 저장된 형식 패턴(js/import-patterns-v1.js): 열 이름 → 표준 항목, 적요 → 분류. 실제 값은 없다.
// map 값은 열 이름(공백 제거) 하나 또는 배열(세금처럼 여러 열). 모든 열 이름이 있는 줄을 머리글로 본다.
const normLabel=v=>String(v??'').replace(/\s+/g,'');
function patternLayout(rows,pattern){
 const map=pattern&&pattern.map&&typeof pattern.map==='object'?pattern.map:null;if(!map)return null;
 const names=Object.values(map).flat().map(normLabel).filter(Boolean);if(!names.length)return null;
 for(let i=0;i<Math.min(rows.length,MAX_SCAN);i++){
  const headers=headersOf(rows[i]||[]);if(!names.every(n=>headers.includes(n)))continue;
  const col={};for(const [k,v] of Object.entries(map)){if(Array.isArray(v))col[k]=v.map(n=>headers.indexOf(normLabel(n))).filter(x=>x>=0);else if(v)col[k]=headers.indexOf(normLabel(v))}
  return {at:i,headers,col};
 }
 return null;
}
const RULE_SIDES=new Set(['BUY','SELL','CANCEL']);
// 패턴 규칙이 있으면 그 분류가 먼저다. 규칙에 없는 적요는 기본 판단을 쓴다.
function ruleOf(pattern,label){const r=pattern&&pattern.rules;if(!r||typeof r!=='object')return undefined;const k=normLabel(label);return Object.prototype.hasOwnProperty.call(r,k)?r[k]:undefined}
function sideWith(pattern,label){const r=ruleOf(pattern,label);if(r!==undefined)return RULE_SIDES.has(r)?r:null;return sideOf(label)}

// 원본 행 → 표준 표({headers:FIELDS, rows}) + 요약. account: gen|isa|irp
function convert(rows,{account='gen',now=Date.now(),usMap=null,pattern=null}={}){
 if(!ACCOUNTS.some(a=>a[0]===account))fail('ACCOUNT_REQUIRED');
 const lay=pattern?patternLayout(rows,pattern):null;if(pattern&&!lay)fail('PATTERN_MISMATCH');
 const at=lay?lay.at:findHeader(rows);if(at<0)fail('HEADER_NOT_FOUND');
 const headers=lay?lay.headers:headersOf(rows[at]),col=lay?lay.col:columns(headers),need=['date','side','qty','gross'].filter(k=>col[k]===undefined);
 if(col.code===undefined)need.push('code');
 const stats={headerRow:at+1,headers,matched:Object.fromEntries(Object.entries(col).map(([k,v])=>[k,Array.isArray(v)?v.map(i=>headers[i]):headers[v]])),missing:need,total:0,trades:0,nonTrade:0,cancel:0,noCode:0,foreign:0,kr:0,us:0,unmapped:0,bad:0,future:0};
 if(need.length)return {table:null,stats};
 const out=[],count=new Map(),today=new Date(now+9*3600000).toISOString().slice(0,10);
 for(const r of rows.slice(at+1)){
  const cell=i=>String(r[i]??'').trim();if(!r.some(x=>String(x??'').trim()))continue;
  if(/합계|소계|총계/.test(r.slice(0,3).join('')))continue;
  stats.total++;
  const side=sideWith(pattern,cell(col.side));if(side===null){stats.nonTrade++;continue}if(side==='CANCEL'){stats.cancel++;continue}
  // 시장 구분: 국내 종목코드(6자리·KR ISIN)는 원화, 미국 상장(ISIN이 미국 종목표에 있거나 US…)은 달러. 그 밖의 해외는 집계만 한다.
  // 미국 종목은 NH 체결 조회(티커 AAPL 형식)와 같은 US:티커로 저장해야 두 경로가 같은 종목으로 묶인다(usMap: ISIN→티커).
  const rawCode=cell(col.code).toUpperCase(),code=codeOf(rawCode),ticker=usMap?.get?.(rawCode)||null,us=!code&&(!!ticker||/^US[0-9A-Z]{9}[0-9]$/.test(rawCode));
  if(!code&&!us){if(/^(?!KR)[A-Z]{2}[0-9A-Z]{9}[0-9]$/.test(rawCode)||/외화|해외/.test(cell(col.side)))stats.foreign++;else stats.noCode++;continue}
  const dayCell=col.realDate!==undefined&&cell(col.realDate)?cell(col.realDate):cell(col.date);
  const day=dateOf(dayCell),q=digits(cell(col.qty)),g=digits(cell(col.gross)),p=col.price!==undefined?digits(cell(col.price)):null;
  if(!day||!q||q.frac.replace(/0+$/,'')||!g||q.int==='0'||(g.int==='0'&&!/[1-9]/.test(g.frac))){stats.bad++;continue}
  if(us&&g.frac.length>2&&/[1-9]/.test(g.frac.slice(2))){stats.bad++;continue}
  if(day>today){stats.future++;continue}
  const fee=col.fee!==undefined?digits(cell(col.fee)):null,set=col.settle!==undefined?digits(cell(col.settle)):null;
  // 원화는 정수 원, 달러는 센트 정수로 계산하고 표준 표에는 원·달러 단위 문자열로 넣는다.
  const minor=d=>!d||d.int===''?null:us?BigInt(d.int)*100n+BigInt((d.frac+'00').slice(0,2)):BigInt(d.int)+(d.frac&&Number('0.'+d.frac)>=0.5?1n:0n);
  const major=v=>v===null?'':us?(v/100n).toString()+'.'+String(v%100n).padStart(2,'0'):v.toString();
  let tax=null;for(const i of col.tax||[]){const t=minor(digits(cell(i)));if(t!==null)tax=(tax||0n)+t}
  const gross=minor(g);let feeV=minor(fee);
  // 수수료·세금 열이 0인데 정산금액이 거래금액과 다르면 그 차이를 수수료로 본다(해외 거래 수수료가 정산금액에만 들어오는 경우).
  const settle=minor(set);if(settle!==null&&!(feeV>0n)&&!(tax>0n)){const diff=side==='BUY'?settle-gross:gross-settle;if(diff>0n)feeV=diff}
  const unitSeen=p&&p.int?p.int+'.'+p.frac:'',listing=us?'US:'+(ticker||rawCode):'KR:'+code;if(us&&!ticker)stats.unmapped++;
  const sig=[account,day,listing,side,q.int,gross,unitSeen].join('|'),n=(count.get(sig)||0)+1;count.set(sig,n);
  // 체결단가는 원장 정책상 비워 둔다(거래금액÷수량으로 만들지 않음). 단가 열은 서명에만 쓴다.
  out.push(['nhf:'+account+':'+day.replace(/-/g,'')+':'+fnv(sig)+':'+n,day+'T00:00:00+09:00',listing,us?'USD':'KRW',side,q.int,'',major(gross),feeV===null?'':major(feeV),tax===null?'':major(tax),'']);
  if(us)stats.us++;else stats.kr++;
  stats.trades++;
 }
 return {table:{headers:FIELDS.slice(),rows:out},stats};
}
// 매매가 아닌 줄(배당·분배금·이자·대여수수료·입출금 등)을 적요로 나눠 모은다. 화면에 보여 주기만 하고 원장에는 넣지 않는다.
const CASH_KINDS=Object.freeze([['dividend','배당금'],['distribution','분배금'],['interest','이자'],['lending','대여수수료'],['deposit','입금'],['withdraw','출금'],['transfer','주식 입출고'],['other','기타']]);
function cashKind(v){const s=String(v??'').replace(/\s+/g,'');
 if(/분배/.test(s))return 'distribution';if(/배당/.test(s))return 'dividend';if(/대여|대주/.test(s))return 'lending';if(/이용료|이자/.test(s))return 'interest';
 if(/입고|출고/.test(s))return 'transfer';if(/출금/.test(s))return 'withdraw';if(/입금/.test(s))return 'deposit';return 'other'}
function cashEvents(rows,{pattern=null}={}){
 const lay=pattern?patternLayout(rows,pattern):null;
 const at=lay?lay.at:findHeader(rows);if(at<0)return null;
 const headers=lay?lay.headers:headersOf(rows[at]),col=lay?lay.col:columns(headers);if(col.side===undefined||col.date===undefined)return null;
 const events=[],sum=Object.fromEntries(CASH_KINDS.map(([k])=>[k,{count:0,amount:0}]));
 for(const r of rows.slice(at+1)){
  const cell=i=>i===undefined?'':String(r[i]??'').trim();if(!r.some(x=>String(x??'').trim()))continue;if(/합계|소계|총계/.test(r.slice(0,3).join('')))continue;
  const label=cell(col.side),rule=ruleOf(pattern,label);if(rule==='IGNORE')continue;const side=sideWith(pattern,label);if(side==='BUY'||side==='SELL'||side==='CANCEL'||!label)continue;
  const day=dateOf(cell(col.date));if(!day)continue;
  // 받은·나간 돈은 정산금액을 먼저 쓰고(세금 뗀 뒤 금액), 없으면 거래금액을 쓴다. 원화 정수만 센다.
  const pick=[col.settle,col.gross].map(i=>i===undefined?null:digits(cell(i))).find(d=>d&&d.int&&d.int!=='0'),amount=pick?Number(pick.int):0;
  const kind=rule&&CASH_KINDS.some(([k])=>k===rule)?rule:cashKind(label),code=col.code!==undefined?codeOf(cell(col.code)):null;
  events.push({date:day,kind,label:label.slice(0,30),code:code||'',name:col.name!==undefined?cell(col.name).slice(0,60):'',amount});sum[kind].count++;sum[kind].amount+=amount;
 }
 return {events,sum};
}
// 잔고 파일(NH 나무 등) → 외부계좌 보유종목 후보. 같은 종목의 현금·대여 등 여러 줄은 합치고
// 평균매입가는 매입금액 합 ÷ 수량으로 다시 구한다. 국내(원화)만, 해외는 개수만 센다. 저장은 기존 외부계좌 검토 절차가 한다.
const HOLD_RULES={name:[/^종목(명)?$/,/종목명|종목한글명/],code:[/^종목코드$/,/종목코드|단축코드/],qty:[/^(잔고|보유)수량$/,/잔고수량|보유수량|^수량$/],avg:[/^(매입|평균매입|매입평균)(가|단가)$/,/매입가|매입단가|평균단가/],cost:[/^매입금액$/,/매입금액/],
 market:[/^국가$/,/국가|시장/],currency:[/^통화$/,/통화/]};
function holdingColumns(headers){const used=new Set(),out={};for(const [k,list] of Object.entries(HOLD_RULES))for(const r of list){const i=headers.findIndex((h,j)=>!used.has(j)&&r.test(h));if(i>=0){out[k]=i;used.add(i);break}}return out}
function convertHoldings(rows,{pattern=null}={}){
 const lay=pattern?patternLayout(rows,pattern):null;if(pattern&&!lay)fail('PATTERN_MISMATCH');
 let at=lay?lay.at:-1;if(!lay)for(let i=0;i<Math.min(rows.length,MAX_SCAN);i++){const r=rows[i].map(x=>String(x??'').replace(/\s+/g,''));if(r.some(x=>/^종목(명)?$|종목명|종목한글명/.test(x))&&r.some(x=>/수량/.test(x))&&r.some(x=>/매입/.test(x))){at=i;break}}
 if(at<0)fail('HEADER_NOT_FOUND');
 const headers=lay?lay.headers:headersOf(rows[at]),col=lay?lay.col:holdingColumns(headers),missing=['name','qty'].filter(k=>col[k]===undefined);if(col.avg===undefined&&col.cost===undefined)missing.push('avg');
 const stats={headerRow:at+1,missing,total:0,foreign:0,bad:0,merged:0,holdings:0};if(missing.length)return {holdings:[],stats};
 const map=new Map();
 for(const r of rows.slice(at+1)){
  const cell=i=>i===undefined?'':String(r[i]??'').trim(),name=cell(col.name);if(!name||/합계|소계|총계|예수금|^현금$/.test(name))continue;stats.total++;
  if(/^(USD|JPY|EUR|HKD|CNY)$/i.test(cell(col.currency))||cell(col.market)&&!/국내|한국|KR/i.test(cell(col.market))){stats.foreign++;continue}
  const q=digits(cell(col.qty)),a=col.avg!==undefined?digits(cell(col.avg)):null,c=col.cost!==undefined?digits(cell(col.cost)):null;
  if(!q||!q.int||q.int==='0'||q.frac.replace(/0+$/,'')){stats.bad++;continue}
  const qty=Number(q.int),cost=c&&c.int?Number(c.int+'.'+(c.frac||'0')):a?Number(a.int+'.'+(a.frac||'0'))*qty:null;if(!(cost>0)){stats.bad++;continue}
  const code=col.code!==undefined?codeOf(cell(col.code)):null,key=code||name.replace(/\s+/g,'');
  const prev=map.get(key);if(prev){prev.quantity+=qty;prev.cost+=cost;stats.merged++}else map.set(key,{name:name.slice(0,60),code:code||'',quantity:qty,cost});
 }
 const holdings=[...map.values()].map(h=>({name:h.name,code:h.code,quantity:h.quantity,avgPrice:Math.round(h.cost/h.quantity),source:'file'}));stats.holdings=holdings.length;
 return {holdings,stats};
}
// 미국 ISIN→티커 표(js/nh-us-isin-ticker-v1.js 전역 문자열, 없으면 data/nh-us-isin-ticker-v1.txt). NH 해외종목 마스터에서 만든 공개 종목 정보.
let usJob=null;
function parseUsMap(text){const m=new Map();for(const line of String(text||'').split('\n')){const x=/^([A-Z]{2}[0-9A-Z]{9}[0-9])=([A-Z0-9][A-Z0-9.\-]{0,14})$/.exec(line.trim());if(x)m.set(x[1],x[2])}return m}
function loadUsMap({fetchImpl=root.fetch,url='data/nh-us-isin-ticker-v1.txt'}={}){
 // 게시본은 js/nh-us-isin-ticker-v1.js가 표를 전역 문자열로 싣는다(게시 도구가 새 스크립트만 추가 가능).
 if(typeof root.MYINVEST_NH_US_ISIN_V1==='string'){const m=parseUsMap(root.MYINVEST_NH_US_ISIN_V1.replace(/\\n/g,'\n'));if(m.size)return Promise.resolve(m)}
 if(!usJob)usJob=Promise.resolve().then(()=>fetchImpl(url,{cache:'force-cache'})).then(r=>r&&r.ok?r.text():'').then(parseUsMap).catch(()=>new Map()).then(m=>{if(!m.size)usJob=null;return m});
 return usJob;
}
const hasForeignCode=rows=>rows.some(r=>Array.isArray(r)&&r.some(x=>/^(?!KR)[A-Z]{2}[0-9A-Z]{9}[0-9]$/.test(String(x??'').trim().toUpperCase())));
// 매매내역 화면의 계좌 이름. NH 자동 수신(일반)과 토스, 직접 등록한 계좌가 서로 섞이지 않게 증권사까지 붙인다.
const NH_LABEL=Object.freeze({gen:'NH 일반',isa:'NH ISA',irp:'NH IRP'});
const accountOf=id=>{const s=String(id||''),m=/^nh[fim]:(gen|isa|irp):/.exec(s);if(m)return NH_LABEL[m[1]];const x=/^x[fim]:([A-Za-z0-9-]{1,64}):/.exec(s);if(x){const a=root.ExternalAccountUI?.list?.().find(a=>a.id===x[1]);return a?(a.broker||'증권사 미지정')+' · '+a.accountName:'기타 계좌'}if(/^toss([fim])?:/.test(s))return '토스 일반';return /^(nh|nhus):/.test(s)?'NH 일반':null};
const MESSAGES=Object.freeze({XLS_BINARY:'엑셀 97-2003(.xls) 형식은 읽지 못합니다. 엑셀에서 "다른 이름으로 저장 → Excel 통합 문서(.xlsx)" 또는 CSV로 저장해 올려 주세요.',
 HEADER_NOT_FOUND:'열 이름 줄(거래일자·종목·수량·금액 등)을 찾지 못했습니다. 위쪽 30줄 안에 열 이름이 있는 거래내역 파일인지 확인하세요.',
 ENCODING:'파일 글자 인코딩을 읽지 못했습니다.',FILE_LIMIT:'파일이 8MB보다 큽니다. 기간을 나눠 내려받으세요.',ROW_LIMIT:'행이 너무 많습니다. 기간을 나눠 내려받으세요.',ACCOUNT_REQUIRED:'계좌 구분을 고르세요.'});
const FIELD_LABEL=Object.freeze({date:'거래일자',code:'종목코드',side:'매매구분',qty:'수량',gross:'거래금액'});
const api={CASH_KINDS,cashKind,cashEvents,patternLayout,sideWith,RULES,HOLD_RULES,holdingColumns,ACCOUNTS,readRows,convertHoldings,parseUsMap,loadUsMap,hasForeignCode,findHeader,headersOf,columns,convert,decodeText,accountOf,MESSAGES,FIELD_LABEL,dateOf,codeOf,sideOf};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestBrokerTradeFileV1=Object.freeze(api);
})(globalThis);
