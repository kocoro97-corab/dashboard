// 미국 종목 예비 조회처(네이버)의 실제 응답이 해석기와 맞는지 보는 읽기 전용 확인 도구. 로그인·키를 쓰지 않고 아무것도 저장하지 않는다.
// 사용: node tools/probe_us_quotes.mjs            (네이버에 접속할 수 있는 환경에서만. 막힌 환경에서는 '접속 못 함'만 출력)
// 공개 종목 몇 개만 묻는다. 보유 종목은 넣지 않는다.
import {createRequire} from 'node:module';
import {slimNaverRank,US_TOP_NAVER,usTopNaverUrl} from '../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/us-top.mjs';
const Q=createRequire(import.meta.url)('../js/us-quote-v1.js');
const SAMPLES=[['AAPL',{exchange:'NASDAQ'}],['T',{exchange:'NYSE'}],['BRK-B',{exchange:'NYSE'}],['QQQ',{exchange:'NASDAQ',type:'ETF'}]];
async function get(url){
  try{const r=await fetch(url,{headers:{Accept:'application/json','User-Agent':'Mozilla/5.0',Referer:'https://stock.naver.com/'},redirect:'manual',signal:AbortSignal.timeout(10000)});
    const text=await r.text();return {http:r.status,text}}catch{return {http:0,text:''}}
}
const parse=t=>{try{return JSON.parse(t)}catch{return null}};
let bad=0;const say=(ok,...x)=>{if(!ok)bad++;console.log(ok?'맞음 ':'확인 필요',...x)};
for(const [symbol,row] of SAMPLES)for(const [what,url,read] of [['현재가',Q.naverQuoteUrl,j=>Q.naverQuote(j,symbol)],['일봉',x=>Q.naverDailyUrl(x),j=>Q.naverDaily(j)]]){
  let hit=null;const tried=[];
  for(const x of Q.naverCodes(symbol,row)){const r=await get(url(x)),v=r.http===200?read(parse(r.text)):null;tried.push(x.code+'='+(r.http||'접속 못 함'));if(v){hit=v;break}}
  say(!!hit,symbol,what,tried.join(' '),hit?(Array.isArray(hit)?hit.length+'일':JSON.stringify(hit)):'');
}
for(const list of US_TOP_NAVER){const r=await get(usTopNaverUrl(list)),rows=r.http===200?slimNaverRank(r.text):null;say(!!rows,'TOP20',list,r.http||'접속 못 함',rows?rows.length+'종목':'')}
process.exitCode=bad?1:0;
