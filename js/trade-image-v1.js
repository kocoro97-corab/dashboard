(function(root){
'use strict';
/* 매매목록 캡처 이미지 → 체결 원장 후보(국내 주식). 저장 방식 3가지(증권사 조회 API·이미지·파일) 중 "이미지".
 * - 글자 인식은 브라우저 안의 Tesseract(외부계좌 이미지 인식과 같은 엔진·같은 로더)를 쓰고 이미지는 어디에도 보내지 않는다.
 * - 줄마다 날짜·매수/매도·종목(6자리 코드 또는 KRX 종목 마스터의 정확한 이름)·수량·금액을 찾는다.
 *   날짜만 있는 줄(예: 2026.12.10 또는 12.10(수))은 아래 줄들의 날짜로 쓴다.
 * - 결과는 표준 표로 만들어 기존 검토(파일 검증·미리보기) → 원장 저장(두 번 누르기, 업로드 단위 되돌리기) 절차를 그대로 탄다.
 * - 체결 id: nhi:{gen|isa|irp}:날짜:해시:순번. 원장 저장 때 같은 계좌의 API·파일 거래와 묶음 비교해 중복을 막는다.
 * 금액이 하나뿐이면 그 값을 거래금액으로, 둘 이상이면 가장 큰 값을 거래금액으로 본다. 단가는 원장 정책상 비운다. 주문 기능 없음. */
const FIELDS=['id','at','listingId','currency','side','quantity','priceMinor','grossMinor','feeMinor','taxMinor','correctionId'];
const norm=v=>String(v??'').normalize('NFKC').replace(/[​-‍﻿\s]/g,'').toUpperCase();
function fnv(s){let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h.toString(16).padStart(8,'0')}
const kstToday=now=>new Date(now+9*3600000).toISOString().slice(0,10);
function dateIn(line,now){
 let m=/(20\d\d)\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})/.exec(line);
 if(m)return {day:m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'),text:m[0]};
 m=/(?:^|\s)(\d{1,2})[.\/](\d{1,2})(?=\s*(?:\(|$|\s))/.exec(line);
 if(m){const today=kstToday(now);let y=Number(today.slice(0,4));const d=y+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0');if(d>today)y--;return {day:y+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0'),text:m[0]}}
 return null;
}
const valid=d=>/^\d{4}-\d\d-\d\d$/.test(d)&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
function sideIn(line){const s=line.replace(/\s+/g,'');if(/취소|정정|미체결|거부/.test(s))return 'SKIP';const b=/매수/.test(s),x=/매도/.test(s);return b&&!x?'BUY':x&&!b?'SELL':null}
// 종목: 6자리 코드가 있으면 그것, 없으면 줄의 글자 조각을 이어 붙여 마스터 이름과 정확히 맞는 가장 긴 것.
function stockIn(line,master){
 // 쉼표 있는 금액(180,000)을 코드로 오인하지 않게 쉼표를 지우지 않고 찾는다.
 const code=/(?:^|[^0-9,])A?([0-9][0-9A-Z]{5})(?![0-9A-Z,])/.exec(line);
 if(code&&/[0-9]{6}/.test(code[1])&&master?.byCode?.has?.(code[1]))return {code:code[1],name:master.byCode.get(code[1]).name};
 const words=line.replace(/[0-9,.:%()\[\]\/-]+/g,' ').replace(/매수|매도|체결|정정|취소|주문|원|주\b/g,' ').split(/\s+/).filter(Boolean);
 let best=null;
 for(let i=0;i<words.length;i++)for(let j=Math.min(words.length,i+4);j>i;j--){const name=norm(words.slice(i,j).join(''));const hit=master?.byName?.get?.(name);if(hit&&hit.length===1&&(!best||name.length>best.len))best={code:hit[0].code,name:hit[0].name,len:name.length}}
 // 마스터가 없을 때만 6자리 숫자를 코드로 믿는다(마스터가 있으면 마스터에 있는 코드만).
 return best?{code:best.code,name:best.name}:!master&&code&&/^[0-9]{6}$/.test(code[1])?{code:code[1],name:null}:null;
}
function numbersIn(line,dateText){
 const s=(dateText?line.replace(dateText,' '):line).replace(/(?:^|[^0-9])A?[0-9]{6}(?![0-9,])/g,' ').replace(/\d{1,2}:\d{2}(:\d{2})?/g,' ');
 const out=[];for(const m of s.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)(\s*주)?/g)){const v=Number(m[1].replace(/,/g,''));if(Number.isSafeInteger(v)&&v>0)out.push({v,share:!!m[2]})}
 return out;
}
function parse(text,{account='gen',master=null,now=Date.now()}={}){
 if(!['gen','isa','irp'].includes(account))throw Object.assign(Error('ACCOUNT_REQUIRED'),{code:'ACCOUNT_REQUIRED'});
 const lines=String(text||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean),today=kstToday(now);
 const rows=[],skipped=[],count=new Map();let day=null;
 for(let i=0;i<lines.length;i++){
  const line=lines[i],d=dateIn(line,now);if(d&&valid(d.day))day=d.day;
  const side=sideIn(line);if(!side)continue;if(side==='SKIP'){skipped.push({line:i+1,reason:'취소·정정·미체결'});continue}
  // 종목명이 윗줄에 따로 있는 화면도 있어 한 줄 위까지 본다.
  const stock=stockIn(line,master)||(i>0&&!sideIn(lines[i-1])?stockIn(lines[i-1],master):null);
  if(!stock){skipped.push({line:i+1,reason:'종목 확인 불가'});continue}
  if(!day){skipped.push({line:i+1,reason:'날짜 없음'});continue}
  if(day>today){skipped.push({line:i+1,reason:'미래 날짜'});continue}
  const nums=numbersIn(line,d?.text);const shareTok=nums.find(n=>n.share);
  const qty=shareTok?shareTok.v:nums.length>=2?Math.min(...nums.map(n=>n.v)):null;
  const gross=nums.length?Math.max(...nums.map(n=>n.v)):null;
  if(!qty||!gross||gross<=qty){skipped.push({line:i+1,reason:'수량·금액 확인 불가'});continue}
  const sig=[account,day,stock.code,side,qty,gross].join('|'),n=(count.get(sig)||0)+1;count.set(sig,n);
  rows.push(['nhi:'+account+':'+day.replace(/-/g,'')+':'+fnv(sig)+':'+n,day+'T00:00:00+09:00','KR:'+stock.code,'KRW',side,String(qty),'',String(gross),'','','']);
 }
 return {table:{headers:FIELDS.slice(),rows},stats:{lines:lines.length,trades:rows.length,skipped}};
}
// Tesseract: 외부계좌 이미지 인식과 같은 로더(window.__myInvestOcrLoader)를 함께 쓴다.
async function engine(){
 if(!root.Tesseract&&root.DevelopmentOCR)await root.DevelopmentOCR.ready();
 if(!root.Tesseract){
  if(!root.__myInvestOcrLoader){root.__myInvestOcrLoader=new Promise((resolve,reject)=>{const s=root.document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';s.async=true;
   const t=setTimeout(()=>done(Error('OCR_LOAD_TIMEOUT')),15000);function done(e){clearTimeout(t);s.onload=s.onerror=null;if(e){s.remove();reject(e)}else resolve()}
   s.onload=()=>done(root.Tesseract?null:Error('OCR_ENGINE_UNAVAILABLE'));s.onerror=()=>done(Error('OCR_LOAD_FAILED'));root.document.head.appendChild(s)}).catch(e=>{root.__myInvestOcrLoader=null;throw e})}
  try{await root.__myInvestOcrLoader}catch{}
 }
 if(!root.Tesseract)throw Error('OCR 엔진을 불러오지 못했습니다. 인터넷 연결 또는 보안 정책을 확인하세요.');
 return root.Tesseract;
}
async function recognize(files,{progress}={}){
 const T=await engine(),opts=root.DevelopmentOCR?root.DevelopmentOCR.options:{},texts=[];
 for(let i=0;i<files.length;i++){const r=await T.recognize(files[i],'kor+eng',{...opts,logger:m=>{if(m.status==='recognizing text'&&progress)progress(i,files.length,m.progress||0)}});texts.push(r?.data?.text||'')}
 return texts.join('\n');
}
async function master(){
 try{if(typeof loadExternalMaster==='function')await loadExternalMaster()}catch{}
 try{return typeof EXT_MASTER!=='undefined'?EXT_MASTER:null}catch{return null}
}
const api={parse,recognize,master,dateIn,sideIn,stockIn,numbersIn};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestTradeImageV1=Object.freeze(api);
})(globalThis);
