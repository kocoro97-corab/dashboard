/* 주도주·대장주 선정 기준(화면용). 중계의 worker/review-rule.mjs와 같은 값·같은 계산이며 시험이 두 벌을 견준다.
 * 값은 사용자가 정한 뒤에만 채운다. 바꿀 때는 두 파일을 함께 고치고 version을 올린다. */
(function(root){
'use strict';
const LEADER_RULE=Object.freeze({
 version:null,                                        // 예: 'leader-1'
 gate:Object.freeze({rate:null,KR:null,US:null}),     // 하루 등락률(%) 이상, 거래대금(원/달러) 이상
 points:Object.freeze({rate:null,mult:null,gap20:null,new60:null,gapDay:null}), // 조건마다 1점: 등락률 이상, 평소의 배수 이상, 20일 고점 몇 % 안, 60일 신고가(true), 오늘 고가 몇 % 안
 leaderAt:null,                                       // 몇 점 이상이면 주도주
 theme:Object.freeze({rise:null})                     // 대장주: 관련주 가운데 오르는 종목 비율(0~1)이 이만큼 이상인 오르는 테마의 거래대금 1위 주도주
});
const fin=v=>typeof v==='number'&&Number.isFinite(v),r2=v=>Math.round(v*100)/100;
const POINT_KEYS=Object.freeze(['rate','mult','gap20','new60','gapDay']);
function ruleReady(rule=LEADER_RULE){
 return !!rule&&typeof rule.version==='string'&&/^[a-z0-9][a-z0-9-]{0,23}$/.test(rule.version)&&fin(rule.gate?.rate)&&rule.gate.KR>0&&rule.gate.US>0&&
  POINT_KEYS.some(k=>rule.points?.[k]!=null)&&POINT_KEYS.every(k=>{const v=rule.points[k];return v==null||(k==='new60'?v===true:fin(v)&&v>0)})&&
  Number.isInteger(rule.leaderAt)&&rule.leaderAt>=1&&rule.leaderAt<=POINT_KEYS.length&&fin(rule.theme?.rise)&&rule.theme.rise>=0&&rule.theme.rise<=1;
}
// 재료 → 조건 값. h20·h60은 오늘을 뺀 앞선 20일·60일 최고가. 모르는 값은 null(점수로 세지 않고 '모름'으로 남긴다).
function features({price,rate,value,base,h20,h60,high}){
 return {rate:fin(rate)?r2(rate):null,value:fin(value)?value:null,mult:fin(value)&&base>0?r2(value/base):null,gap20:price>0&&h20>0?r2((price/h20-1)*100):null,
  new60:price>0&&h60>0?price>h60:null,gapDay:price>0&&high>0?r2(Math.min(0,(price/Math.max(high,price)-1)*100)):null};
}
function scoreLeader(f,market,rule=LEADER_RULE){
 if(!f||f.rate===null||f.value===null||f.rate<rule.gate.rate||f.value<rule.gate[market])return null;
 const p=rule.points,hit=[],unknown=[],ask=(k,ok)=>{if(p[k]==null)return;const v=f[k];if(v===null)unknown.push(k);else if(ok(v))hit.push(k)};
 ask('rate',v=>v>=p.rate);ask('mult',v=>v>=p.mult);ask('gap20',v=>v>=-p.gap20);ask('new60',v=>v===true);ask('gapDay',v=>v>=-p.gapDay);
 return {points:hit.length,hit,unknown,leader:hit.length>=rule.leaderAt};
}
// 점수 높은 순, 같은 점수는 '종합'(등락률·거래대금 순위를 0~1로 바꾼 평균) 순. rows: [{rate,value,points,…}]
function orderLeaders(rows){
 const pct=k=>{const s=rows.map(x=>x[k]).sort((a,b)=>a-b);return v=>{let i=0;while(i<s.length&&s[i]<v)i++;return s.length>1?i/(s.length-1):1}},pr=pct('rate'),pv=pct('value');
 return rows.map(x=>({...x,combined:(pr(x.rate)+pv(x.value))/2})).sort((a,b)=>b.points-a.points||b.combined-a.combined||b.value-a.value);
}
// 대장주: 오르는 테마(관련주도 함께 오름)에서 거래대금이 가장 큰 주도주. 한 종목은 한 번만. themes: [{name,rate,codes,up,count}]
function topOfThemes(leaders,themes,rule=LEADER_RULE){
 const out=new Map();
 for(const t of themes){
  if(!(t.rate>0)||!(t.count>0)||t.up/t.count<rule.theme.rise)continue;
  const best=leaders.filter(x=>t.codes.includes(x.code)).sort((a,b)=>b.value-a.value)[0];
  if(best&&!out.has(best.code))out.set(best.code,t.name);
 }
 return out;
}
root.MYInvestLeaderRuleV1=Object.freeze({LEADER_RULE,POINT_KEYS,ruleReady,features,scoreLeader,orderLeaders,topOfThemes});
})(typeof window==='undefined'?globalThis:window);
