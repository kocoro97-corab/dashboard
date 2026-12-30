// 주도주·대장주 선정 기준(한 곳). 중계의 review-rule.mjs와 같은 값·같은 계산이며 시험이 두 벌을 견준다.
// 2026-12-30 사용자 결정: 등락률·거래대금·오늘 고가 3% 안·20일 고점 3% 안을 모두 넘는 종목. 이 조합의 성적은 재 보지 않았으므로 화면에 '검증된 기준'으로 적지 않는다.
// 기준을 바꿀 때는 값을 고치고 version을 새 이름으로 올린다. 옛 기록에는 그때의 version이 남는다(기록은 고치지 않음).
(function(root){
'use strict';
const LEADER_RULE=Object.freeze({
 version:'leader-1',
 gate:Object.freeze({rate:2,KR:1e11,US:1e9}),         // 하루 등락률(%) 이상, 거래대금(원/달러) 이상
 near:Object.freeze({gapDay:3,gap20:3}),              // 오늘 고가의 몇 % 안, 20일 고점(오늘 포함)의 몇 % 안. 둘 다 넘어야 주도주
 theme:Object.freeze({rise:0.5})                      // 대장주: 관련주 가운데 오르는 종목 비율(0~1)이 이만큼 이상인 오르는 테마의 거래대금 1위 주도주
});
const fin=v=>typeof v==='number'&&Number.isFinite(v),r2=v=>Math.round(v*100)/100;
const NEAR_KEYS=Object.freeze(['gapDay','gap20']);
function ruleReady(rule=LEADER_RULE){
 return !!rule&&typeof rule.version==='string'&&/^[a-z0-9][a-z0-9-]{0,23}$/.test(rule.version)&&fin(rule.gate?.rate)&&rule.gate.KR>0&&rule.gate.US>0&&
  NEAR_KEYS.every(k=>fin(rule.near?.[k])&&rule.near[k]>0)&&fin(rule.theme?.rise)&&rule.theme.rise>=0&&rule.theme.rise<=1;
}
// 재료 → 조건 값. h19는 오늘을 뺀 앞선 19거래일 최고가(오늘 고가와 합쳐 20일 고점), h60은 앞선 60거래일 최고가, high는 오늘 고가.
// 모르는 값은 null('모름'이며 넘은 것으로 치지 않는다). gap은 경계 판정이 달라지지 않게 반올림하지 않는다. mult·new60은 기록에 남기는 참고값이다.
function features({price,rate,value,base,h19,h60,high}){
 const top=price>0&&high>0?Math.max(high,price):null;
 return {rate:fin(rate)?rate:null,value:fin(value)?value:null,mult:fin(value)&&base>0?r2(value/base):null,gap20:top&&h19>0?(price/Math.max(top,h19)-1)*100:null,
  new60:price>0&&h60>0?price>h60:null,gapDay:top?(price/top-1)*100:null};
}
// 등락률·거래대금을 못 넘으면 null(후보 아님). 넘으면 나머지 조건을 따진다. 하나라도 모르거나 못 넘으면 주도주가 아니다.
function judgeLeader(f,market,rule=LEADER_RULE){
 if(!f||f.rate===null||f.value===null||f.rate<rule.gate.rate||f.value<rule.gate[market])return null;
 const hit=[],unknown=[];for(const k of NEAR_KEYS){if(f[k]===null)unknown.push(k);else if(f[k]>=-rule.near[k]-1e-9)hit.push(k)}
 return {hit,unknown,leader:hit.length===NEAR_KEYS.length};
}
// 주도주 먼저, 그 안에서는 '종합'(등락률·거래대금 순위를 0~1로 바꾼 평균) 순. rows: 등락률·거래대금을 넘은 종목 [{rate,value,leader,…}]
function orderLeaders(rows){
 const pct=k=>{const s=rows.map(x=>x[k]).sort((a,b)=>a-b);return v=>{let i=0;while(i<s.length&&s[i]<v)i++;return s.length>1?i/(s.length-1):1}},pr=pct('rate'),pv=pct('value');
 return rows.map(x=>({...x,combined:(pr(x.rate)+pv(x.value))/2})).sort((a,b)=>(b.leader===true)-(a.leader===true)||b.combined-a.combined||b.value-a.value);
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
const api=Object.freeze({LEADER_RULE,NEAR_KEYS,ruleReady,features,judgeLeader,orderLeaders,topOfThemes});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestLeaderRuleV1=api;
})(typeof globalThis!=='undefined'?globalThis:this);
