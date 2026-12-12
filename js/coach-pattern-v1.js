/* Trading pattern dashboard for the investment coach: compares win rate and
 * payoff across already-validated coach stats (style, weekday, holding, theme…),
 * highlights the weakest pattern with enough samples and maps it to the user's
 * leader-stock rules. Input is the validated in-memory report only: no request,
 * no storage, no orders. Observations, not proof of cause. */
(function(root){
'use strict';
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const MIN_N=5;
const ORDER=['style','holding','weekday','regime','theme','industry','strategy','market','scope'];
const DIM=Object.freeze({style:'투자 방식',holding:'보유',weekday:'요일',regime:'시장 국면',theme:'테마',industry:'산업',strategy:'전략',market:'시장',scope:'투자 구분'});
const KEY=Object.freeze({day:'단타',swing:'스윙',long:'중장기','risk-on':'위험선호',neutral:'중립','risk-off':'위험회피',unknown:'미확인'});
const WEEK=['월','화','수','목','금','토','일'];
const label=(d,k)=>(d==='style'||d==='regime'||k==='unknown')&&KEY[k]?KEY[k]:String(k);

function model(stats,currency){
 const rows=(Array.isArray(stats)?stats:[]).filter(x=>x&&x.currency===currency&&ORDER.includes(x.dimension)&&Number.isSafeInteger(x.n)&&x.n>0);
 const groups=ORDER.map(d=>({dimension:d,name:DIM[d],items:rows.filter(x=>x.dimension===d)
  .map(x=>({key:x.key,label:label(d,x.key),n:x.n,winRate:finite(x.winRate)?x.winRate:null,payoff:finite(x.payoff)?x.payoff:null,ret:finite(x.weightedReturn)?x.weightedReturn:null,net:Number.isSafeInteger(x.netMinor)?x.netMinor:null}))
  .sort((a,b)=>d==='weekday'&&WEEK.includes(a.key)&&WEEK.includes(b.key)?WEEK.indexOf(a.key)-WEEK.indexOf(b.key):b.n-a.n).slice(0,8)})).filter(g=>g.items.length>1);
 const overall=(Array.isArray(stats)?stats:[]).find(x=>x&&x.currency===currency&&['all','overall','total'].includes(x.dimension))||null;
 const pool=groups.flatMap(g=>g.items.map(i=>({...i,dimension:g.dimension,name:g.name}))).filter(i=>i.n>=MIN_N&&(i.payoff!==null||i.ret!==null));
 const badness=i=>(i.ret!==null&&i.ret<0?-1:0)+(i.payoff!==null&&i.payoff<1?-1:0);
 const weakest=pool.slice().sort((a,b)=>badness(a)-badness(b)||(a.ret??0)-(b.ret??0)||(a.payoff??9)-(b.payoff??9))[0]||null;
 const best=pool.slice().sort((a,b)=>(b.ret??-9)-(a.ret??-9)||(b.payoff??0)-(a.payoff??0))[0]||null;
 const weak=weakest&&badness(weakest)<0?weakest:null;
 return {currency,groups,overall:overall?{n:overall.n,winRate:finite(overall.winRate)?overall.winRate:null,payoff:finite(overall.payoff)?overall.payoff:null,ret:finite(overall.weightedReturn)?overall.weightedReturn:null}:null,
  weakest:weak,best:best&&best!==weak&&(best.ret??0)>0?best:null,rules:rules(weak,overall),minN:MIN_N};
}

// Map the weak pattern to the leader-stock rules (references, not instructions).
function rules(w,overall){
 const out=[];
 const p=w?.payoff??(finite(overall?.payoff)?overall.payoff:null),wr=w?.winRate??(finite(overall?.winRate)?overall.winRate:null);
 if(p!==null&&p<1)out.push('손익비가 1 미만입니다. 손실을 이익보다 크게 두고 있다는 뜻이니 −7% 또는 박스 하단 손절을 먼저 지키세요.');
 if(wr!==null&&wr<0.4)out.push('승률이 40% 아래입니다. 대장주가 아닌 2등주·소외주 진입을 줄이고 거래대금 1천억 이상 대장주만 고르세요.');
 if(w?.dimension==='style'&&w.key==='day')out.push('단타가 약합니다. 09:50 이전 추격 진입을 피하고 갭 상승은 1시간 확인 후, 단타 물량은 당일 종가에 정리하세요.');
 if(w?.dimension==='style'&&w.key==='swing')out.push('스윙이 약합니다. 눌림 분할(−3/−6/−9%)로만 들어가고 최대 3종목·종목당 30% 이하를 지키세요.');
 if(w?.dimension==='style'&&w.key==='long')out.push('중장기 보유가 약합니다. 주도 테마에서 빠진 종목은 손절 기준을 다시 정하세요.');
 if(w?.dimension==='weekday')out.push(w.label+' 성과가 약합니다. 그날은 비중을 줄이거나 신규 진입을 쉬는 규칙을 시험해 보세요.');
 if(w?.dimension==='regime'&&w.key==='risk-off')out.push('위험회피 국면 성과가 약합니다. 지수가 약할 때는 대장주라도 비중을 절반으로 줄이세요.');
 if(w&&(w.dimension==='theme'||w.dimension==='industry'))out.push(w.label+'에서 성과가 약합니다. 이 테마는 거래대금 1위 대장주가 확인될 때만 매매하세요.');
 if(!out.length)out.push('표본이 충분한 약점이 아직 없습니다. 지금 원칙(대장주·거래대금·손절)을 유지하며 기록을 쌓으세요.');
 return out.slice(0,3);
}

const pctFmt=v=>finite(v)?(v*100).toFixed(1)+'%':'미확인';
const signed=v=>finite(v)?(v>0?'+':'')+(v*100).toFixed(1)+'%':'미확인';
const CSS='.cpt{border:1px solid #344158;border-radius:9px;background:#131d30;padding:8px 10px;margin:6px 0 10px;color:#e7eef9}.cpt h3{margin:0 0 6px;font-size:14px}.cpt-note{font-size:11px;color:#9fb1c9;margin:3px 0}'+
'.cpt-top{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);gap:8px;margin-bottom:8px}.cpt-stats{display:grid;gap:6px;min-width:0}.cpt-stats .cpt-card{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 10px;align-items:baseline}.cpt-stats .cpt-card b{grid-row:span 2;text-align:right}@media(max-width:700px){.cpt-top{grid-template-columns:1fr}}.cpt-card{border:1px solid #2c3a52;border-radius:8px;padding:7px 9px;min-width:0}.cpt-card.bad{border-color:#8a3b3b;background:#2a1719}.cpt-card.good{border-color:#2e6b4b;background:#142a20}.cpt-card b{display:block;font-size:15px;margin:2px 0}.cpt-card small{color:#9fb1c9;font-size:11px}'+
'.cpt-card ul{margin:4px 0 0;padding-left:16px;font-size:12px;display:grid;gap:3px}'+
'.cpt-grid{columns:3 320px;column-gap:8px}.cpt-group{break-inside:avoid;margin-bottom:8px;border:1px solid #2c3a52;border-radius:8px;padding:7px 9px;min-width:0}.cpt-group h4{margin:0 0 4px;font-size:13px}'+
'.cpt-rows{display:grid;grid-template-columns:minmax(0,0.9fr) minmax(0,1fr) minmax(0,1fr) auto;gap:3px 8px;align-items:center;font-size:12px}.cpt-rows span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cpt-rows em{font-style:normal;color:#9fb1c9;white-space:nowrap;font-variant-numeric:tabular-nums;text-align:right}'+
'.cpt-bar{position:relative;height:12px;background:#1b2740;border-radius:6px;overflow:hidden}.cpt-bar i{position:absolute;left:0;top:0;bottom:0;border-radius:6px}.cpt-bar.win i{background:#5d86c4}.cpt-bar.pay i{background:#2fbf71}.cpt-bar.pay i.low{background:#e05a57}.cpt-bar u{position:absolute;top:0;bottom:0;width:1px;background:#e7eef9;opacity:.6}.cpt-bar b{position:absolute;right:4px;top:-1px;font-size:10px;font-weight:600;color:#fff}'+
'.cpt-head{font-size:10.5px;color:#9fb1c9}.cpt-vs{margin-top:8px;border-top:1px solid #2c3a52;padding-top:6px}.cpt-vsrow{display:grid;grid-template-columns:repeat(5,minmax(0,auto));justify-content:space-between;gap:4px 10px;font-size:12px;padding:3px 6px;border-radius:6px;font-variant-numeric:tabular-nums}.cpt-vsrow.win{background:#142a20}.cpt-vsrow span{white-space:nowrap}@media(max-width:480px){.cpt-vsrow{grid-template-columns:repeat(3,auto)}}';

function render(doc,m){
 if(!doc||!m)return null;
 const el=(t,c,x)=>{const e=doc.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
 const wrap=el('section','cpt');wrap.dataset.module='coach-pattern-v1';
 const style=el('style');style.textContent=CSS;wrap.append(style,el('h3',null,'매매 패턴 분석 · '+(m.currency==='USD'?'달러':'원화')+' 기준'));
 if(!m.groups.length){wrap.append(el('p','cpt-note','비교할 그룹이 2개 이상인 집계가 없습니다. 거래 기록이 쌓이면 표시됩니다.'));return wrap}
 const top=el('div','cpt-top'),statsCol=el('div','cpt-stats');top.append(statsCol);
 const card=(cls,title,value,sub)=>{const c=el('div','cpt-card'+(cls?' '+cls:''));c.append(el('small',null,title),el('b',null,value));if(sub)c.append(el('small',null,sub));statsCol.append(c);return c};
 if(m.overall)card('','전체 성과',signed(m.overall.ret),'승률 '+pctFmt(m.overall.winRate)+' · 손익비 '+(m.overall.payoff===null?'미확인':m.overall.payoff.toFixed(2))+' · '+m.overall.n+'건');
 if(m.weakest)card('bad','가장 큰 약점 · '+m.weakest.name,m.weakest.label+' '+signed(m.weakest.ret),'승률 '+pctFmt(m.weakest.winRate)+' · 손익비 '+(m.weakest.payoff===null?'미확인':m.weakest.payoff.toFixed(2))+' · '+m.weakest.n+'건');
 else card('','가장 큰 약점','뚜렷한 약점 없음','표본 '+m.minN+'건 이상 그룹 기준');
 if(m.best)card('good','가장 잘 맞는 패턴 · '+m.best.name,m.best.label+' '+signed(m.best.ret),'승률 '+pctFmt(m.best.winRate)+' · '+m.best.n+'건');
 const rc=el('div','cpt-card');rc.append(el('small',null,'개선 규칙 제안'));const ul=el('ul');for(const r of m.rules)ul.append(el('li',null,r));rc.append(ul);
 const styleGroup=m.groups.find(g=>g.dimension==='style'),day=styleGroup?.items.find(i=>i.key==='day'),swing=styleGroup?.items.find(i=>i.key==='swing');
 if(day&&swing){const better=(swing.ret??-9)>=(day.ret??-9)?swing:day,worse=better===swing?day:swing;
  const cmp=el('div','cpt-vs');cmp.append(el('small',null,'단타 vs 스윙'));
  for(const i of [day,swing]){const r=el('div','cpt-vsrow'+(i===better?' win':''));r.append(el('span',null,i.label),el('span',null,'수익 '+signed(i.ret)),el('span',null,'승률 '+pctFmt(i.winRate)),el('span',null,'손익비 '+(i.payoff===null?'미확인':i.payoff.toFixed(2))),el('span',null,i.n+'건'));cmp.append(r)}
  cmp.append(el('p','cpt-note',better.label+' 쪽 성과가 낫습니다. '+worse.label+' 비중을 줄이고 '+better.label+' 원칙에 집중하는 것을 검토하세요.'));rc.append(cmp)}
 const leaderNote=el('p','cpt-note','기준: 『빅 트레이더의 주도주 매매법』·홍인기 원칙(대장주·거래대금·손절·시간대). 최대 3개까지 약점 순으로 보여줍니다.');rc.append(leaderNote);top.append(rc);
 wrap.append(top);
 const grid=el('div','cpt-grid');
 for(const g of m.groups){
  const box=el('div','cpt-group');box.append(el('h4',null,g.name+'별 승률 · 손익비'));
  const rows=el('div','cpt-rows');rows.append(el('span','cpt-head','구분'),el('span','cpt-head','승률 (50% 선)'),el('span','cpt-head','손익비 (1.0 선)'),el('em','cpt-head','건수'));
  const peak=Math.max(2,...g.items.map(i=>i.payoff??0));
  for(const i of g.items){
   const w=el('div','cpt-bar win'),wi=el('i');wi.style.width=((i.winRate??0)*100).toFixed(1)+'%';const wm=el('u');wm.style.left='50%';w.append(wi,wm,el('b',null,pctFmt(i.winRate)));
   const p=el('div','cpt-bar pay'),pi=el('i',i.payoff!==null&&i.payoff<1?'low':null);pi.style.width=((i.payoff??0)/peak*100).toFixed(1)+'%';const pm=el('u');pm.style.left=(1/peak*100).toFixed(1)+'%';p.append(pi,pm,el('b',null,i.payoff===null?'미확인':i.payoff.toFixed(2)));
   const name=el('span',null,i.label);name.title=g.name+' '+i.label+' · 가중 수익률 '+signed(i.ret);
   rows.append(name,w,p,el('em',null,i.n+'건'+(i.n<m.minN?' ·적음':'')));
  }
  box.append(rows);grid.append(box);
 }
 wrap.append(grid,el('p','cpt-note','선택한 기간·통화의 검증된 코칭 집계로 계산했습니다. 약점은 표본 '+m.minN+'건 이상 그룹에서 가중 수익률 음수·손익비 1 미만을 우선합니다. 관찰된 패턴이며 원인을 증명하지 않고, 제안은 주도주 원칙에 따른 참고 규칙입니다.'));
 return wrap;
}

const api=Object.freeze({MIN_N,model,rules,render});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestCoachPatternV1=api;
})(typeof globalThis!=='undefined'?globalThis:this);
