/* 복기 계산(순수): 주도주·대장주 기록과 채점 풀기, 매입·매도 규칙 비교, 20거래일 보완 보고, 아침 전망 채점, 내 매매 맞춰 보기, 기간 피드백.
 * 네트워크·저장 없음. 계좌 자료는 이 계산 안에서만 쓰고 어디에도 보내지 않는다. 모르는 값은 0으로 채우지 않고 빼고 센다. */
(function(root){
'use strict';
const KST=9*3600000,DAY=86400000,fin=v=>typeof v==='number'&&Number.isFinite(v);
const kstDay=ms=>new Date(ms+KST).toISOString().slice(0,10),shift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const MIN_N=5,REPORT_DAYS=20,GROUP_N=10,GAP=1,GRADE_DAYS=45; // GRADE_DAYS: 중계가 채점을 되돌아보는 날 수(REVIEW.LOOK_BACK와 같음)
// 매입 방법끼리 '더 나았다'고 말하는 최소 조건(개발하면서 정한 값): 같은 종목 20건, 5거래일, 평균 차이 0.5%p, 날마다의 차이가 우연으로 보기 어려울 만큼 고름(t 3).
const PAIR=Object.freeze({n:20,days:5,gap:.5,t:3});
// 기간: 이번 주·지난주는 월요일부터, 이번 달·지난달은 1일부터.
const PERIODS=Object.freeze({week:'이번 주',lastWeek:'지난주',month:'이번 달',lastMonth:'지난달'});
function range(kind,now){
 const today=kstDay(now),mon=shift(today,-((new Date(today+'T00:00:00Z').getUTCDay()+6)%7)),first=today.slice(0,8)+'01',prev=shift(first,-1);
 return {week:{from:mon,to:today},lastWeek:{from:shift(mon,-7),to:shift(mon,-1)},month:{from:first,to:today},lastMonth:{from:prev.slice(0,8)+'01',to:prev}}[kind]||null;
}
// ── 기록 풀기 ── 답의 모양이 다르면 그 줄만 버린다.
function parse(d){
 if(!d||!Array.isArray(d.picks)||!Array.isArray(d.grades)||!Array.isArray(d.pickFields)||!d.gradeFields)return null;
 const by=new Map(),body=s=>{try{return JSON.parse(s)}catch{return null}},obj=(f,r)=>Object.fromEntries(f.map((k,i)=>[k,r[i]??null]));
 for(const [day,slot,rule,,text] of d.picks){const b=body(text);if(!b||!Array.isArray(b.picks))continue;
  const e=by.get(day)||{day,slots:{}};by.set(day,e);
  e.slots[slot]={rule,t:b.t,up:fin(b.up)?b.up:null,themes:Array.isArray(b.themes)?b.themes:null,picks:b.picks.map(r=>{const p=obj(d.pickFields,r);return {...p,hit:p.hit?String(p.hit).split(','):[],unknown:p.unknown?String(p.unknown).split(','):[],themes:Array.isArray(p.themes)?p.themes:[]}})};
 }
 for(const [day,slot,step,,text] of d.grades){const s=by.get(day)?.slots[slot],b=body(text),f=d.gradeFields[step];if(!s||!b||!Array.isArray(b.rows)||!Array.isArray(f))continue;
  const at=t=>/^\d{4}$/.test(t||'')?t.slice(0,2)+':'+t.slice(2):null,m=new Map(b.rows.map(r=>{const o=obj(f,r);if(step==='d0'){o.highAt=at(o.highAt);o.lowAt=at(o.lowAt)}return [r[0],o]}));for(const p of s.picks)p[step]=m.get(p.code)||null;s[step+'Done']=true}
 return {market:d.market,rule:typeof d.rule==='string'?d.rule:null,more:d.more===true,days:[...by.values()].sort((a,b)=>a.day<b.day?1:-1)};
}
const inRange=(days,r)=>days.filter(x=>x.day>=r.from&&x.day<=r.to);
// 뽑힌 종목(주도주·대장주)만. 조건을 다 못 채운 후보는 기준 보완 보고에서만 견준다.
const chosen=(days,slot,all=false)=>days.flatMap(d=>(d.slots[slot]?.picks||[]).filter(p=>all||p.kind>0).map(p=>({...p,day:d.day,slot,up:d.slots[slot].up})));
const stat=v=>{const a=v.filter(fin);return {n:a.length,mean:mean(a),win:a.length?a.filter(x=>x>0).length/a.length:null,best:a.length?Math.max(...a):null,worst:a.length?Math.min(...a):null}};
function leaders(days,market='KR'){
 const at10=chosen(days,'10'),close=chosen(days,'close');
 return {days:days.length,picked:at10.length,closePicked:close.length,sameDay:stat(at10.map(p=>p.d0?.close)),high:stat(at10.map(p=>p.d0?.high)),low:stat(at10.map(p=>p.d0?.low)),
  next:stat(close.map(p=>p.d1?.close)),five:stat(close.map(p=>p.d5?.close)),kept:market==='KR'?keptShare(days):null};
}
// 10시에 뽑힌 종목이 마감에도 주도주로 남은 비율(두 기록이 다 있는 날만).
function keptShare(days){let n=0,k=0;for(const d of days){const a=d.slots['10'],b=d.slots.close;if(!a||!b)continue;const s=new Set(b.picks.filter(p=>p.kind>0).map(p=>p.code));for(const p of a.picks)if(p.kind>0){n++;if(s.has(p.code))k++}}return n?{n,share:k/n}:null}
const RULE_NAMES=Object.freeze({hold:'10시에 사서 마감까지',ruled:'10시에 사서 3% 익절·5% 손절',pull:'눌림에 나눠 사서 마감까지',pullRuled:'눌림에 나눠 사서 3% 익절·5% 손절',nextOpen:'마감에 사서 다음 날 시가까지',nextClose:'마감에 사서 다음 날 마감까지',five:'마감에 사서 5거래일 뒤까지'});
// 같은 종목끼리 견준다. 같은 날 종목들은 함께 움직이므로 날마다 평균 차이를 낸 뒤 그 차이가 고른지 본다. 살 기회가 안 온 방법은 그 종목을 0%(안 삼)로 넣는다.
function pairs(list,base,key){
 const by=new Map();for(const p of list){const a=base(p),b=key(p);if(!fin(a)||!fin(b))continue;by.set(p.day,[...(by.get(p.day)||[]),b-a])}
 const all=[...by.values()].flat(),d=[...by.values()].map(mean),m=mean(d),sd=d.length>1?Math.sqrt(d.reduce((s,x)=>s+(x-m)**2,0)/(d.length-1)):null;
 const diff=mean(all),enough=all.length>=PAIR.n&&d.length>=PAIR.days;
 return {n:all.length,days:d.length,diff,enough,clear:enough&&diff>=PAIR.gap&&m>0&&m>=PAIR.t*sd/Math.sqrt(d.length)};
}
function compare(days,market='KR'){
 const a=chosen(days,'10'),c=chosen(days,'close'),row=(key,v)=>({key,name:RULE_NAMES[key],...stat(v)}),out=[];
 if(market==='KR'){const done=a.filter(p=>p.d0&&fin(p.d0.close));
  out.push(row('hold',done.map(p=>p.d0.close)),row('ruled',done.map(p=>p.d0.ruled)),{...row('pull',done.map(p=>p.d0.pullClose)),missed:done.filter(p=>p.d0.fills===0).length},{...row('pullRuled',done.map(p=>p.d0.pullRuled)),missed:done.filter(p=>p.d0.fills===0).length})}
 out.push(row('nextOpen',c.map(p=>p.d1?.open)),row('nextClose',c.map(p=>p.d1?.close)),row('five',c.map(p=>p.d5?.close)));
 // 10시에 고른 종목은 '10시에 사서 마감까지'와, 마감에 고른 종목은 다음 날 시가와 마감끼리만 견준다(고른 때가 다르면 종목이 달라 견주지 않는다).
 const buy=k=>p=>p.d0.fills===0?0:p.d0[k],sets=[...(market==='KR'?[['ruled',p=>p.d0.ruled],['pull',buy('pullClose')],['pullRuled',buy('pullRuled')]].map(([k,f])=>['hold',k,a.filter(p=>p.d0&&fin(p.d0.close)),p=>p.d0.close,f]):[]),
  ['nextOpen','nextClose',c,p=>p.d1?.open,p=>p.d1?.close],['nextClose','nextOpen',c,p=>p.d1?.close,p=>p.d1?.open]];
 const tried=sets.map(([base,key,list,f,g])=>({key,base,name:RULE_NAMES[key],baseName:RULE_NAMES[base],...pairs(list,f,g)})),clear=tried.filter(x=>x.clear);
 return {rows:out,enough:tried.some(x=>x.enough),best:clear.length?clear.reduce((x,y)=>y.diff>x.diff?y:x):null};
}
// 하루 가운데 가장 높았던 때가 몇 시쯤이었나(10시에 뽑힌 종목). 오래 들고 갈지 일찍 팔지 볼 때 쓴다.
const TIMES=[['10시대','10:00','11:00'],['11시~13시','11:00','13:00'],['13시~14시 30분','13:00','14:30'],['마감 앞(14시 30분 뒤)','14:30','24:00']];
function peakTimes(days){const at=chosen(days,'10').map(p=>p.d0?.highAt).filter(t=>/^\d\d:\d\d$/.test(t||''));return at.length?TIMES.map(([n,a,b])=>[n,at.filter(t=>t>=a&&t<b).length,at.length]):null}
// ── 20거래일 보완 보고 ── 기준은 바꾸지 않고 견준 결과와 살펴볼 점만 낸다.
// 조건(core)은 주도주를 정하는 데 쓰는 것, 나머지는 기록만 남기는 참고값. ok: true 채움, false 못 채움, null 모름.
const byHit=k=>p=>p.hit.includes(k)?true:p.unknown.includes(k)?null:false;
const CONDS=Object.freeze([['gapDay','오늘 고가 가까이',true,byHit('gapDay')],['gap20','20일 고점 가까이',true,byHit('gap20')],['mult','거래대금 평소의 2배 이상',false,p=>fin(p.mult)?p.mult>=2:null],['new60','60일 신고가',false,p=>p.new60===null||p.new60===undefined?null:!!p.new60]]);
const MOODS=Object.freeze([['좋음(오른 종목 60% 이상)',u=>u>=60],['보통(40~60%)',u=>u>=40&&u<60],['나쁨(40% 미만)',u=>u<40]]);
function report(days,market='KR'){
 const slot=market==='KR'?'10':'close',value=p=>market==='KR'?p.d0?.close:p.d1?.close,use=days.slice(0,REPORT_DAYS);
 const versions=[...new Set(use.map(d=>d.slots[slot]?.rule).filter(Boolean))],last=versions[0]??null;
 // 기준이 바뀌었으면 가장 새 기준으로 남긴 날만 견준다(다른 기준을 섞으면 비교가 안 된다).
 const same=use.filter(d=>d.slots[slot]?.rule===last),all=chosen(same,slot,true).filter(p=>fin(value(p)));
 const g=(name,list)=>({name,...stat(list.map(value))});
 const keys=CONDS.map(([key,name,core,ok])=>({key,name,core,yes:stat(all.filter(p=>ok(p)===true).map(value)),no:stat(all.filter(p=>ok(p)===false).map(value))})).filter(x=>x.yes.n+x.no.n);
 const top=all.filter(p=>p.kind>0),mood=MOODS.map(([name,f])=>g(name,top.filter(p=>fin(p.up)&&f(p.up)))).filter(x=>x.n);
 const kinds=[g('대장주',all.filter(p=>p.kind===2)),g('주도주',all.filter(p=>p.kind===1)),g('조건을 다 못 채운 후보',all.filter(p=>p.kind===0))].filter(x=>x.n);
 const names=new Map();for(const p of top)for(const t of p.themes.slice(0,1))names.set(t,[...(names.get(t)||[]),p]);
 const themes=[...names].map(([n,l])=>g(n,l)).filter(x=>x.n>=3).sort((a,b)=>b.mean-a.mean).slice(0,6);
 const ideas=[];
 for(const k of keys)if(k.yes.n>=GROUP_N&&k.no.n>=GROUP_N){const d=k.yes.mean-k.no.mean;
  if(k.core&&d<=-GAP)ideas.push('‘'+k.name+'’ 조건을 채운 종목이 못 채운 종목보다 평균 '+Math.abs(d).toFixed(1)+'%p 낮았어요. 이 조건을 빼거나 값을 바꾸는 것을 살펴볼 만해요.');
  else if(d>=2*GAP)ideas.push('‘'+k.name+'’ 조건을 채운 종목이 평균 '+d.toFixed(1)+'%p 높았어요. 이 조건을 '+(k.core?'더 좁히는':'기준에 더하는')+' 것을 살펴볼 만해요.')}
 const cand=kinds.find(x=>x.name==='조건을 다 못 채운 후보'),lead=stat(top.map(value));if(cand&&cand.n>=GROUP_N&&lead.n>=GROUP_N&&cand.mean>=lead.mean+GAP)ideas.push('조건을 다 못 채운 후보가 주도주보다 평균 '+(cand.mean-lead.mean).toFixed(1)+'%p 높았어요. 주도주 기준을 다시 볼 만해요.');
 const bad=mood.find(x=>x.name.startsWith('나쁨')),good=mood.find(x=>x.name.startsWith('좋음'));if(bad&&good&&bad.n>=GROUP_N&&good.n>=GROUP_N&&good.mean-bad.mean>=GAP)ideas.push('오른 종목이 40%가 안 되는 날은 결과가 평균 '+(good.mean-bad.mean).toFixed(1)+'%p 낮았어요. 그런 날은 기준을 더 높이거나 쉬는 것을 살펴볼 만해요.');
 return {ready:same.length>=REPORT_DAYS,days:same.length,need:REPORT_DAYS,from:same.at(-1)?.day??null,to:same[0]?.day??null,rule:last,mixed:versions.length>1,measure:market==='KR'?'10시에 고른 뒤 그날 마감까지':'마감에 고른 뒤 다음 날 마감까지',n:all.length,keys,mood,kinds,themes,ideas};
}
// ── 아침 전망 채점 ── 방향이 분명하고 견줄 값이 있는 줄만 맞음·빗나감으로 센다.
const UP=/강세|상승|수혜|호조|긍정|반등|회복|개선|유망|순환매|모멘텀|훈풍|랠리/,DOWN=/약세|하락|부담|조정|둔화|부정|차익\s*실현|악화|위축|급락|냉각/,IF=/만약|경우|(?<![측반국화전표장단양대정후직])면(?=[\s,]|$)|제한|불구|여부|시나리오|않|아니|없/;
const INDEX=[['KOSDAQ','코스닥',/코스닥/],['KOSPI','코스피',/코스피|국내\s*증시|우리\s*증시|한국\s*증시/]];
const STOP=new Set(['관련','시장','테마','업종','산업','기업','정책','글로벌','국내','미국','중국','투자','수혜','강세','상승','약세','하락','대형','주도','오늘','금리','환율','실적','수출','코스피','코스닥','종목','기대','부담','소재','부품','장비','서비스','지수','확대','전망']);
const norm=s=>String(s||'').replace(/\s+/g,'').toLowerCase();
const themeKeys=name=>[...new Set([norm(name),norm(String(name).split(/[(/·]/)[0]),...String(name).split(/[()/·,]/).map(norm)])].filter(k=>k.length>=2&&!STOP.has(k));
function hasWord(line,key){let i=-1;const latin=/^[a-z0-9]+$/.test(key);while((i=line.indexOf(key,i+1))>=0){if(!latin)return true;if(!/[a-z0-9]/.test(line[i-1]||'')&&!/[a-z0-9]/.test(line[i+key.length]||''))return true}return false}
function matchThemes(line,themes){
 const raw=String(line),text=raw.toLowerCase(),flat=norm(raw);let got=themes.filter(([name])=>themeKeys(name).some(k=>hasWord(/^[a-z0-9]+$/.test(k)?text:flat,k)));
 if(!got.length){const words=new Set((raw.match(/[가-힣A-Za-z0-9]{2,}/g)||[]).flatMap(w=>[w,w.replace(/(?:에서|으로|까지|부터|은|는|이|가|을|를|의|에|도|와|과|로)$/,''),w.replace(/주$/,'')]).map(norm).filter(w=>w.length>=2&&!STOP.has(w)&&!/^\d+$/.test(w)));
  got=themes.filter(([name])=>[...words].some(w=>norm(name).startsWith(w)))}
 return got.slice(0,8);
}
// 방향 낱말이 있어도 뜻이 뒤집히거나(꺾임·줄어듦·걸림돌), 지난 일이거나, 다른 것(유가·환율·비용)의 오르내림을 말하는 줄은 판단하지 않는다.
const TURN=/꺾|줄(?=어|었|이|여|고|며|면|기(?!세포))|감소|완화|해소|진정|걸림돌|발목|주춤|멈[추췄춰]|그[치쳤칠]|(?:상승|반등|강세)[^,.]{0,3}(?:우려|압박)/;
const PAST=/어제|전일|전날|간밤|지난\s*(?:주|달|밤|해|분기|\d)|(?:[했었았였렸랐됐갔냈]|(?<!커|높아)졌)(?:습니다|다|어요|으나|지만|고)|마감한/;
const CAUSE=/(?:유가|금리|환율|달러|엔화|원화|물가|국채|운임|원자재|임금)[^,.]{0,6}(?:상승|하락|강세|약세|급등|급락|반등|둔화)|비용|원가|(?:상승|하락|강세|약세|급등|급락|반등|둔화|악화|부진)세?(?:으로|로|에\s*따|때문|탓)(?!\s*(?:출발|시작|전환|돌아|이어))/;
function direction(line,fallback){const u=UP.test(line),d=DOWN.test(line);if(IF.test(line)||TURN.test(line)||PAST.test(line)||CAUSE.test(line)||u&&d)return 0;return u?1:d?-1:fallback}
const verdict=(dir,v,edge)=>!dir||!fin(v)?'unknown':v*dir>=edge?'hit':v*dir<=-edge?'miss':'flat';
function outlook(o,result){
 if(!o||!result?.index||!Array.isArray(result.themes))return null;const items=[],seen=new Set();
 const one=(kind,line)=>{
  if(kind==='theme'||kind==='point'){
   const th=matchThemes(line,result.themes),dir=direction(line,kind==='theme'?1:0);
   if(th.length){const v=mean(th.map(t=>t[1])),key='t'+dir+th.map(t=>t[0]).sort().join('|');if(dir&&seen.has(key))return;if(dir)seen.add(key);items.push({kind,line,what:th.slice(0,3).map(t=>t[0]).join('·')+(th.length>3?' 외 '+(th.length-3):''),names:th.map(t=>t[0]),dir,value:v,verdict:verdict(dir,v,.5)});return}
   const ix=INDEX.find(([,,re])=>re.test(line));
   if(ix&&kind==='point'){const v=result.index[ix[0]],key='i'+dir+ix[0];if(dir&&seen.has(key))return;if(dir)seen.add(key);items.push({kind,line,what:ix[1],names:[],dir,value:v,verdict:verdict(dir,v,.3)});return}
  }
  items.push({kind,line,what:null,names:[],dir:0,value:null,verdict:'unknown'});
 };
 for(const l of o.themes||[])one('theme',l);for(const l of o.points||[])one('point',l);
 return {date:o.date,items,...tally(items),index:result.index,up:result.up};
}
const tally=items=>{const c=k=>items.filter(x=>x.verdict===k).length,hit=c('hit'),miss=c('miss'),flat=c('flat');return {hit,miss,flat,unknown:c('unknown'),rate:hit+miss+flat?hit/(hit+miss+flat):null}};
const parseMissing=pages=>[...new Set((Array.isArray(pages)?pages:[]).flat().filter(x=>/^\d{4}-\d\d-\d\d$/.test(x)))].sort();
const parseResults=rows=>new Map((Array.isArray(rows)?rows:[]).flatMap(([day,,text])=>{try{const b=JSON.parse(text);return b&&b.index&&Array.isArray(b.themes)?[[day,b]]:[]}catch{return []}}));
// ── 내 매매 맞춰 보기 ── 매도는 선입선출 손익(수수료·세금 반영), 매수는 그날과 앞 3일의 주도주 기록·그날 전망과 견준다.
function trades(list,{from,to},{match,days=[],outlooks=new Map(),lateStop=-7,maxNames=3}={}){
 const inside=at=>{const d=kstDay(at);return d>=from&&d<=to},out={};
 const picksAt=new Map();for(const d of days)for(const s of Object.values(d.slots))for(const p of s.picks)if(p.kind>0){const m=picksAt.get(d.day)||new Map();if(!m.has(p.code)||m.get(p.code).kind<p.kind)m.set(p.code,p);picksAt.set(d.day,m)}
 const recorded=[...picksAt.keys()].sort();
 for(const cur of ['KRW','USD']){
  const m=match(list,cur),closed=m.closed.filter(x=>inside(x.at)),adds=m.adds.filter(x=>inside(x.at)),buys=m.rows.filter(t=>t.side==='BUY'&&inside(t.at));
  if(!closed.length&&!buys.length)continue;
  const wins=closed.filter(x=>x.pnl>0),losses=closed.filter(x=>x.pnl<0),avgWin=mean(wins.map(x=>x.ret)),avgLoss=mean(losses.map(x=>x.ret));
  // 같은 날 같은 종목을 나눠 산 것은 한 번으로 센다.
  const uniq=new Map();for(const t of buys){const code=String(t.listingId).replace(/^[A-Z]+:/,''),k=kstDay(t.at)+code;if(!uniq.has(k))uniq.set(k,{day:kstDay(t.at),code})}
  let known=0,leader=0,themed=0,themeKnown=0;const perDay=new Map();
  for(const b of uniq.values()){
   perDay.set(b.day,(perDay.get(b.day)||0)+1);if(cur!=='KRW')continue;
   const near=recorded.filter(d=>d<=b.day&&d>=shift(b.day,-5)).slice(-4);if(near.length){known++;const p=near.map(d=>picksAt.get(d).get(b.code)).filter(Boolean).at(-1);if(p){leader++;const o=outlooks.get(b.day);if(o){themeKnown++;if(o.items.some(i=>i.dir>0&&i.names.some(n=>p.themes.includes(n))))themed++}}}
  }
  out[cur]={buys:uniq.size,closed:closed.length,wins:wins.length,losses:losses.length,winRate:closed.length?wins.length/closed.length:null,avgWin,avgLoss,payoff:avgWin!==null&&avgLoss!==null&&avgLoss<0?avgWin/-avgLoss:null,realized:Math.round(closed.reduce((s,x)=>s+x.pnl,0)),
   late:losses.filter(x=>x.ret<=lateStop).map(x=>({listingId:x.listingId,ret:x.ret,at:x.at})),adds:adds.length,busy:[...perDay.values()].filter(n=>n>maxNames).length,leader:{known,hit:leader},theme:{known:themeKnown,hit:themed}};
 }
 return out;
}
// ── 기간 피드백 ── 잘된 것과 다음에 지킬 것(많아야 셋씩). 표본이 적으면 말하지 않는다.
const pp=v=>(v>0?'+':'')+v.toFixed(1)+'%',ratio=v=>Math.round(v*100)+'%';
const better=b=>'같은 종목 '+b.n+'건에서 ‘'+b.name+'’ 방법이 ‘'+b.baseName+'’보다 평균 '+b.diff.toFixed(1)+'%p 나았어요.';
function feedback({lead,rules,news,mine,held}={}){
 const good=[],next=[];
 if(lead?.sameDay?.n>=MIN_N){const s=lead.sameDay;(s.mean>0?good:next).push('10시 주도주 '+s.n+'개가 마감까지 평균 '+pp(s.mean)+'였어요'+(s.mean>0?'.':'. 10시에 바로 따라 사기보다 눌림이나 마감을 기다리는 쪽을 살펴보세요.'))}
 if(rules?.best)good.push(better(rules.best));
 if(news&&news.hit+news.miss+news.flat>=MIN_N)(news.rate>=.5?good:next).push('아침 전망은 견줄 수 있던 '+(news.hit+news.miss+news.flat)+'개 중 '+news.hit+'개가 맞았어요'+(news.rate>=.5?'.':'. 전망만 보고 사지 말고 장 초반 거래대금을 함께 확인하세요.'));
 const urgent=[];
 for(const [c,m] of Object.entries(mine||{})){const w=c==='USD'?'미국 ':'';
  if(m.late.length)urgent.push(w+'손절선(평단 −5%)을 지나 −7%보다 더 내려간 뒤 판 매도가 '+m.late.length+'건이에요. 손절선에 닿은 날 정리하는 것을 먼저 지켜 보세요.');
  if(m.adds)urgent.push(w+'평단보다 3% 넘게 낮은 값에 더 산 것이 '+m.adds+'번이에요. 떨어질 때 더 사기보다 처음 정한 눌림 계획 안에서만 나눠 사 보세요.');
  if(m.busy)urgent.push(w+'하루에 4종목 이상 산 날이 '+m.busy+'일이에요. 하루 3종목 안으로 줄여 보세요.');
  if(m.leader.known>=MIN_N){const r=m.leader.hit/m.leader.known;(r>=.5?good:next).push('한국 매수 '+m.leader.known+'건 중 '+m.leader.hit+'건이 주도주·대장주 기록에 있던 종목이에요'+(r>=.5?'.':'. 기록에 없는 종목을 살 때는 까닭을 먼저 적어 보세요.'))}
  if(m.closed>=MIN_N&&m.payoff!==null)(m.payoff>=1.5?good:next).push(w+'평균 이익이 평균 손실의 '+m.payoff.toFixed(1)+'배예요'+(m.payoff>=1.5?'.':'(기준 1.5배). 이익은 조금 더 길게, 손실은 더 짧게 가져가 보세요.'))}
 if(held?.hit)urgent.push('지금 손절선 아래에 있는 보유 종목이 '+held.hit+'개예요. 계속 들고 갈 까닭이 있는지 다시 확인해 보세요.');
 return {good:good.slice(0,3),next:[...urgent,...next].slice(0,3)};
}
const api=Object.freeze({PERIODS,REPORT_DAYS,MIN_N,PAIR,GRADE_DAYS,RULE_NAMES,better,parseMissing,range,parse,inRange,leaders,compare,peakTimes,report,parseResults,matchThemes,direction,outlook,tally,trades,feedback,kstDay,shift});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestReviewCalcV1=api;
})(globalThis);
