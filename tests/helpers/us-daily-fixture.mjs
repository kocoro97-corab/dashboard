// 합성 미국 일봉: 거래일마다 봉 하나(뉴욕 09:30), 마지막 봉은 마감 시각까지 반영된 Yahoo 차트 답 모양.
import {usTradingDay} from '../../relay/worker/dev-relay-candidate/myinvest-index-close-worker-local/worker/us-top.mjs';
const DAY=86400000;
export function usOpenSec(day){for(const h of [13,14]){const t=Date.parse(day+'T'+h+':30:00Z');if(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',hourCycle:'h23'}).format(t)==='09')return t/1000}}
export function usDays(last,n){const out=[];for(let t=Date.parse(last+'T00:00:00Z');out.length<n;t-=DAY){const d=new Date(t).toISOString().slice(0,10);if(usTradingDay(d))out.unshift(d)}return out}
export function chartText(code,last,{n=251,close=i=>100+i/10,volume=i=>1000000+i*1000,high,meta={},range='1y'}={}){
 const ts=usDays(last,n).map(usOpenSec),c=ts.map((_,i)=>close(i,n)),end=ts.at(-1)+6.5*3600;
 return JSON.stringify({chart:{result:[{meta:{currency:'USD',symbol:code,exchangeName:'NMS',fullExchangeName:'NasdaqGS',instrumentType:'EQUITY',firstTradeDate:345479400,regularMarketTime:end+1,hasPrePostMarketData:true,gmtoffset:-18000,timezone:'EST',exchangeTimezoneName:'America/New_York',regularMarketPrice:c.at(-1),regularMarketDayHigh:c.at(-1)*1.01,regularMarketVolume:1,longName:'Synthetic Inc.',chartPreviousClose:99.5,priceHint:2,currentTradingPeriod:{pre:{timezone:'EST',start:ts.at(-1)-19800,end:ts.at(-1),gmtoffset:-18000},regular:{timezone:'EST',start:ts.at(-1),end,gmtoffset:-18000},post:{timezone:'EST',start:end,end:end+14400,gmtoffset:-18000}},dataGranularity:'1d',range,validRanges:['1d','5d','1mo','3mo','6mo','1y','2y','5y','10y','ytd','max'],...meta},
  timestamp:ts,indicators:{quote:[{open:c.map(x=>x*0.99+0.00000123),high:c.map((x,i)=>high?high(i,n):x*1.01+0.00000123),low:c.map(x=>x*0.98+0.00000123),close:c,volume:ts.map((_,i)=>volume(i,n))}],adjclose:[{adjclose:c.map(x=>x*0.995+0.00000123)}]}}],error:null}});
}
