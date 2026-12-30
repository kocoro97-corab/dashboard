(function(root){
'use strict';
// Read-only strategy planner. Manual inputs are scenarios, never live quotes or orders.
const KEY='myinvest_strategy_selection_v2';
const valid=s=>/^(?:[0-9][0-9A-Z]{5}|[A-Z][A-Z0-9.=-]{0,14})$/.test(s);
const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
const button=(text,fn)=>{const e=make('button',text);e.type='button';e.addEventListener('click',fn);return e};
const fmt=n=>Number.isFinite(n)?n.toLocaleString('ko-KR',{maximumFractionDigits:2}):'미확인';
function readSelection(){const shared=root.InvestWorkflow?.current();if(shared)return shared;try{const x=JSON.parse(sessionStorage.getItem(KEY)||'null');return x&&valid(x.symbol)&&Number.isFinite(x.at)&&Date.now()-x.at<3600000?x:null}catch{return null}}
function plan({capital,riskPct,entry,stop,target,allocation}){
 if(![capital,riskPct,entry,stop,target,allocation].every(Number.isFinite)||capital<=0||riskPct<=0||riskPct>10||entry<=0||stop<=0||target<=0||allocation<=0||allocation>100)return {error:'입력값을 확인하세요. 투자금은 양수, 위험허용은 0~10%, 배분은 0~100% 범위입니다.'};
 if(!(stop<entry&&entry<target))return {error:'롱 포지션 기준 손절가 < 진입가 < 목표가 조건을 만족해야 합니다.'};
 // Input decimals are the risk contract. Compare the two exact integer
 // share bounds before converting back to Number for display.
 const parts=[capital,riskPct,entry,stop,allocation].map(value=>{
  const [raw,exponent='0']=String(value).split('e'),[whole,fraction='']=raw.split('.');
  return [BigInt(whole+fraction),Number(exponent)-fraction.length];
 });
 const precision=Math.max(0,...parts.map(([,exp])=>-exp)),scale=10n**BigInt(precision);
 const [c,r,e,s,a]=parts.map(([digits,exp])=>digits*10n**BigInt(precision+exp));
 const riskUnits=c*r/(100n*scale*(e-s)),capitalUnits=c*a/(100n*scale*e);
 const units=Number(riskUnits<capitalUnits?riskUnits:capitalUnits);
 const risk=capital*(riskPct/100),perShare=entry-stop,invested=units*entry,
  loss=units*perShare,gain=units*(target-entry),rr=(target-entry)/perShare;
 if(!Number.isSafeInteger(units)||units<0||![risk,perShare,invested,loss,gain,rr].every(Number.isFinite))
  return {error:'수량을 안전하게 계산할 수 없습니다. 입력 규모를 확인하세요.'};
 return {risk,perShare,units,invested,loss,gain,rr,breakEven:null,unitByRisk:Number(riskUnits),unitByCapital:Number(capitalUnits)};
}
// Pure presentation: only existing scenario prices, never live prices or another fetch.
function priceBand({stop,entry,target1,target2}={},currency){
 const prices=[stop,entry,target1,target2];
 if(!['KRW','USD'].includes(currency)||!prices.every(n=>Number.isFinite(n)&&n>0)||!(stop<entry&&entry<target1&&target1<target2))return null;
 const spans=[entry-stop,target1-entry,target2-target1],total=target2-stop,risk=spans[0];
 const rows=prices.map((price,i)=>({label:['손절','조건 진입','1차 목표','2차 목표'][i],price,pct:(price-entry)/entry*100,r:(price-entry)/risk}));
 const widths=spans.map(n=>n/total*100);
 if(![...widths,...rows.flatMap(r=>[r.pct,r.r])].every(Number.isFinite)||widths.some(n=>n<=0))return null;
 return {currency,rows,widths};
}
function drawPriceBand(scenario,currency){
 const model=priceBand(scenario,currency);if(!model)return null;
 const section=make('section',undefined,'str4-price-band');
 section.dataset.module='strategy-price-band-v1';
 section.setAttribute('aria-label','조건부 가격 구간');
 section.append(make('strong','조건부 가격 구간 · '+currency));
 const strip=make('div',undefined,'str4-price-strip');strip.setAttribute('aria-hidden','true');
 for(let i=0;i<3;i++){
  const segment=make('span',undefined,'str4-price-segment str4-price-segment-'+i);
  segment.setAttribute('style','flex:0 0 '+model.widths[i]+'%');
  strip.append(segment);
 }
 section.append(strip);
 const table=make('table',undefined,'str4-price-table'),thead=make('thead'),header=make('tr');
 for(const label of ['가격 구간','가격','진입 대비','R']){const th=make('th',label);th.setAttribute('scope','col');header.append(th)}
 thead.append(header);table.append(thead);const tbody=make('tbody');
 const signed=(n,d)=>n===0?'0':(n>0?'+':'−')+(Math.abs(n)<Math.pow(10,-d)?'<'+Math.pow(10,-d).toFixed(d):Math.abs(n).toFixed(d));
 for(const row of model.rows){
  const tr=make('tr'),th=make('th',row.label);th.setAttribute('scope','row');
  tr.append(th,make('td',row.price.toLocaleString('ko-KR',{maximumSignificantDigits:16})),make('td',signed(row.pct,2)+'%'),make('td',signed(row.r,2)+'R'));tbody.append(tr);
 }
 table.append(tbody);section.append(table,make('p','구간 길이는 가격 차이에 비례합니다. 목표는 조건부 시나리오이며 실제 시세·예측·주문가격이 아닙니다. 1R은 진입가와 손절가 차이입니다.','str4-muted'));
 return section;
}
function create(){
 const legacy=DashboardPages.legacy({ids:['strategySection'],intro:'기존 규칙 기반 시장 시나리오 · 실제 주문 없음',refresh(){generateScenario()}});
 let candidatesPanel=null;
 // 매매 제안 카드(trade-idea-v1). 이 화면이 이미 받은 분석과 화면 기억의 값만 넘기며, 조회하지 않는다.
 let ideaPanel=null,calcHead=null;
 const ideaInput=()=>{
  const s=readSelection();if(!active||!s)return null;
  if(fresh(latestData,s))return {symbol:s.symbol,analysis:latestData,mode:s.mode,holdings:root.InvestWorkflow.holdings(ctxRef,s,latestData)};
  return {note:activeAnalysis?'일봉을 받는 중이에요. 받으면 매수·손절·매도 가격을 계산해요.':'쓸 수 있는 일봉이 없어 가격을 계산하지 않았어요. 새로고침하면 다시 받아요.'};
 };
 let view,head,output,holdingPanel,conditional,selector=null,unsubscribe=null,requestVersion=0,latestData=null,lastSelectionKey='',inputs={},mode='swing',active=false,ctxRef=null,earningsRedraw=()=>{};
 let compareDisclosure=null,compareHost=null,compareInstance=null,legacyScenario=null;
 // Ephemeral, view-local comparison. Never store account data or fetch on behalf of a pin.
 const candidates=new Map(),CANDIDATE_LIMIT=5;
 let candidatePanel=null,candidateTimer=null,candidateDrawing=false,candidateRevision=0,lastCandidateKey=null;
 const candidateKey=s=>s.symbol+'|'+s.market+'|'+s.period;
 function stopCandidateTimer(){if(candidateTimer!==null)root.clearTimeout(candidateTimer);candidateTimer=null}
 function clearCandidates(){candidates.clear();candidateRevision++;lastCandidateKey=null;stopCandidateTimer();if(candidatePanel)drawCandidates()}
 function drawCandidates(){
  if(!active||!candidatePanel||candidateDrawing)return;
  candidateDrawing=true;stopCandidateTimer();
  try{
   const rows=[],now=Date.now();
   for(const [key,pin] of candidates){
    let cached=null;try{cached=root.InvestWorkflow.retained?.(pin.selection,now)}catch{}
    if(candidates.get(key)!==pin)continue;
    const valid=cached===pin.data&&fresh(cached,pin.selection,now);
    rows.push({key,pin,valid});
   }
   // Revalidate on every notification, but redraw only when a pin or validity changes.
   const key=JSON.stringify([candidateRevision,rows.map(r=>[r.key,r.valid])]);
   const arm=()=>{if(rows.some(r=>r.valid))candidateTimer=root.setTimeout(drawCandidates,Math.max(1,Math.min(30000,...rows.filter(r=>r.valid).map(r=>until(r.pin.data)-now))))};
   if(lastCandidateKey===key){arm();return}
   lastCandidateKey=key;
   candidatePanel.replaceChildren(make('h3','투자후보 비교 · 검증된 기존 일봉'),make('p','스윙 조건 최대 5개 · 같은 시장·관찰기간·기준 거래일·분석 방법끼리 비교합니다. 추가 조회 없이 현재 화면에서 직접 담은 조건만 표시합니다. 종목의 미보유 여부나 우열을 판정하지 않습니다.','str4-muted'));
   if(!rows.length){candidatePanel.append(make('p','종목별 전략에서 비교에 담기를 선택하세요.','str4-muted'));return}
   const groups=new Map();
   for(const row of rows){
    const key=row.valid?row.pin.group:'expired';
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);
   }
   for(const [group,members] of groups){
    const section=make('section',undefined,'str4-field');
    const first=members[0].pin;
    section.append(make('strong',group==='expired'?'만료·변경된 자료':first.groupLabel));
    const grid=make('div',undefined,'str4-candidate-grid');
    for(const {key,pin,valid} of members){
     const card=make('article',undefined,'str4-candidate-card');
     card.append(make('strong',pin.label),make('p',pin.selection.symbol+' · '+pin.selection.period));
     if(valid){
      card.append(make('p','관측 종가 '+fmt(pin.last)+' '+pin.currency),make('p','RSI '+fmt(pin.rsi)+' · MA20 대비 '+(pin.ma20Pct===null?'미확인':fmt(pin.ma20Pct)+'%')));
      for(const scenario of pin.scenarios)card.append(make('p',scenario.name+' · 손절폭 '+fmt(scenario.loss)+'% / 2차 목표 '+fmt(scenario.gain)+'% · '+fmt(scenario.r)+'R'));
      card.append(make('p','기준 '+new Date(pin.observedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST · '+pin.source,'str4-muted'));
     }else card.append(make('p','기존 자료 만료·변경 · 해당 종목을 다시 확인한 후 비교에 담으세요.','str4-muted'));
     card.append(button('비교에서 제거',()=>{candidates.delete(key);candidateRevision++;drawCandidates()}));grid.append(card);
    }
    section.append(grid);candidatePanel.append(section);
   }
   candidatePanel.append(make('p','목표와 위험배수는 기존 조건식에 따른 가정값입니다. 상대강도 기준이 다른 자료를 합산하거나 자동 순위를 산출하지 않습니다.','str4-muted'));
   arm();
  }finally{candidateDrawing=false}
 }
 function pinCandidate(data,selection,cases){
  if(!active||selection.mode!=='swing'||latestData!==data||signature(readSelection())!==signature(selection)||!fresh(data,selection))return;
  let cached;try{cached=root.InvestWorkflow.retained?.(selection)}catch{return}
  const c=data.analysisContext,m=data.metrics;
  const expectedMarket=/^[0-9][0-9A-Z]{5}$/.test(selection.symbol)?'KR':'US';
  if(cached!==data||!c?.tradingDay||!c?.method||c.market!==selection.market||selection.market!==expectedMarket||
    !['5d','20d','60d'].includes(selection.period)||data.currency!==(expectedMarket==='KR'?'KRW':'USD')||
    !Number.isFinite(data.observedAt)||!Number.isFinite(m?.last)||m.last<=0)return;
  const scenarios=cases.map(s=>{const band=priceBand(s,data.currency);return band?{name:s.name,loss:band.rows[0].pct,gain:band.rows[3].pct,r:band.rows[3].r}:null}).filter(Boolean);
  if(!scenarios.length)return;
  const key=candidateKey(selection);
  if(!candidates.has(key)&&candidates.size>=CANDIDATE_LIMIT){drawCandidates();return}
  const ma20Pct=Number.isFinite(m.ma20)&&m.ma20>0?(m.last/m.ma20-1)*100:null;
  candidateRevision++;candidates.set(key,{selection:{...selection},data,label:selection.name||selection.symbol,currency:data.currency,last:m.last,
   rsi:Number.isFinite(m.rsi)&&m.rsi>=0&&m.rsi<=100?m.rsi:null,ma20Pct:Number.isFinite(ma20Pct)?ma20Pct:null,
   scenarios,observedAt:data.observedAt,source:data.source,group:JSON.stringify([c.market,selection.period,c.tradingDay,c.method]),
   groupLabel:[c.market,selection.period,c.tradingDay,'동일 분석 방법'].join(' · ')});
  drawCandidates();
 }
 let readinessPanel=null,viewEpoch=0,lastHolding=null,lastConditional=null,refreshNotice=null,lastPlanKey=null,activeAnalysis=null,expiryTimer=null,expiredSignature=null,latestSignature=null,analysisController=null;
 const proposed=new Map();
 // 보통 5분, 마감 뒤 받은 확정 일봉은 다음 장이 열릴 때까지.
 const until=data=>root.MYInvestDataFreshnessPolicyV1?.analysisUntil?.(data)??data.receivedAt+300000;
 const historical=(data,selection)=>data?.symbol===selection?.symbol&&Number.isFinite(data?.observedAt)?
  make('p','과거 참고자료 · '+new Date(data.observedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+
    ' KST · 종가 '+fmt(data.metrics?.last)+' · 현재 전략 조건값으로 사용하지 않음','str4-resume-prior'):null;
 const fresh=(data,selection,now=Date.now())=>!!selection&&data?.symbol===selection.symbol&&
  Number.isFinite(data.receivedAt)&&data.receivedAt>0&&now>=data.receivedAt&&now<until(data);
 function cancelExpiry(){if(expiryTimer!==null)root.clearTimeout(expiryTimer);expiryTimer=null}
 function clearProposed(){
  for(const [field,value] of proposed){if(inputs[field]?.value===value)inputs[field].value=''}
  proposed.clear();
 }
 function fillProposal(values){
  for(const [field,price] of Object.entries(values)){
   const value=String(price);inputs[field].value=value;proposed.set(field,value);
  }
  calculate();
 }
 function invalidateExpired(){
  if(!active||!latestData||fresh(latestData,readSelection()))return false;
  cancelExpiry();const reference=historical(latestData,readSelection());expiredSignature=signature(readSelection());latestData=null;latestSignature=null;clearProposed();lastConditional=null;
  conditional.replaceChildren(make('p','분석 자료 만료 · 최신 자료를 갱신하기 전에는 이전 판단을 사용하지 않습니다.'),...(reference?[reference]:[]));drawCandidates();ideaPanel?.update();
  syncComparison('unavailable');readinessPanel?.update();calculate();
  return true;
 }
 function armExpiry(data){
  cancelExpiry();
  const version=requestVersion;
  const check=()=>{
   if(!active||version!==requestVersion||latestData!==data)return;
   expiryTimer=null;
   if(!invalidateExpired())expiryTimer=root.setTimeout(check,Math.max(1,until(data)-Date.now()));
  };
  expiryTimer=root.setTimeout(check,Math.max(1,until(data)-Date.now()));
 }
 const signature=selection=>{if(!selection)return '';const {at,from,pick,...inputs}=selection;return JSON.stringify(inputs)};

 const css='.str4{margin-bottom:18px;color:inherit}.str4-nav h3,.str4-origin{flex-basis:100%;margin:0}.str4-older{margin:8px 0}.str4-older>summary{min-height:36px;padding:7px 0;cursor:pointer}.str4 button{cursor:pointer}.str4-nav,.str4-modes{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.str4-nav button,.str4-modes button{border:1px solid #465775;background:#172238;color:#e7eef9;border-radius:7px;padding:8px 12px}.str4-modes button[aria-pressed="true"]{background:#264365;border-color:#72b5ff}.str4-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.str4-field{display:flex;flex-direction:column;gap:5px;min-width:0;padding:10px;border:1px solid #344158;border-radius:9px;background:#172238;color:#e7eef9}.str4-field input{min-width:0;width:100%;box-sizing:border-box;padding:9px;border-radius:6px;border:1px solid #52637c;background:#101a2a;color:#fff}.str4-output{padding:12px;border:1px solid #465775;border-radius:9px;margin-top:12px}.str4-muted{font-size:12px;color:#b6c5d9}.str4-picks{display:flex;gap:6px;margin-top:4px}.str4-picks button{flex:1;min-height:32px;border:1px solid #465775;background:#172238;color:#e7eef9;border-radius:7px;padding:4px 8px}.str4-picks button[aria-pressed="true"]{background:#264365;border-color:#72b5ff}.str4-checks{list-style:none;margin:6px 0;padding:0;display:grid;gap:4px;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))}.str4-checks li{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:6px 10px;border-radius:7px;background:#172238;font-size:13px}.str4-checks li.ok span{color:#8fd19e}.str4-checks li.warn span{color:#ffb0ae}.str4-checks b{font-weight:600}.str4-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.str4-cards div{padding:10px;border-radius:8px;background:#172238;color:#e7eef9}.str4-cards strong{display:block;font-size:17px;margin-top:5px}@media(max-width:550px){.str4-grid,.str4-cards{grid-template-columns:minmax(0,1fr)}}';
 const field=(label,key,initial,step)=>{const wrap=make('label',undefined,'str4-field');wrap.append(make('span',label));const input=make('input');input.type='number';input.min='0';input.step=step;input.inputMode='decimal';input.value=initial;input.addEventListener('input',()=>{proposed.delete(key);calculate()});inputs[key]=input;wrap.append(input);return wrap};
 const num=k=>inputs[k].value.trim()===''?NaN:Number(inputs[k].value);
 // Position calculator memory: the user's own last capital and 1%/2% choice.
 // There is no built-in risk default; the field stays empty until chosen.
 const CALC_KEY='myinvest_position_calc_v1';
 function restoreCalc(){try{const x=JSON.parse(root.localStorage?.getItem(CALC_KEY)||'null');if(x&&Number(x.capital)>0)inputs.capital.value=String(x.capital);if(x&&Number(x.riskPct)>0)inputs.riskPct.value=String(x.riskPct)}catch{}}
 function saveCalc(capital,riskPct){try{if(capital>0&&riskPct>0)root.localStorage?.setItem(CALC_KEY,JSON.stringify({capital,riskPct}))}catch{}}
 let pickButtons=[];
 function riskPicks(){const box=make('div',undefined,'str4-picks');pickButtons=['1','2'].map(v=>{const b=button('계좌 '+v+'%',()=>{inputs.riskPct.value=v;proposed.delete('riskPct');calculate()});b.dataset.risk=v;b.setAttribute('aria-pressed','false');box.append(b);return b});return box}
 function syncPicks(){const v=inputs.riskPct?.value.trim();for(const b of pickButtons)b.setAttribute('aria-pressed',String(Number(v)===Number(b.dataset.risk)))}
 function leaderRules(){const r=root.MYInvestLeaderRadarV1?.RULES;return {maxWeight:Number.isFinite(r?.maxWeight)?r.maxWeight:0.3,maxNames:Number.isFinite(r?.maxNames)?r.maxNames:3}}
 function checkPlan(p,x){const rules=leaderRules(),weight=p.invested/x.capital,stopPct=(x.entry-x.stop)/x.entry*100;
  return [
   {label:'1회 허용 손실',ok:x.riskPct<=2,text:x.riskPct+'%'+(x.riskPct<=2?' · 원칙 1~2% 이내':' · 원칙 1~2% 초과')},
   {label:'종목당 비중',ok:weight<=rules.maxWeight+1e-9,text:(weight*100).toFixed(1)+'%'+(weight<=rules.maxWeight+1e-9?' · '+Math.round(rules.maxWeight*100)+'% 이하':' · '+Math.round(rules.maxWeight*100)+'% 초과')},
   {label:'손절폭',ok:stopPct<=10,text:stopPct.toFixed(1)+'%'+(stopPct<=10?' · 10% 이내':' · 10% 초과, 비중 축소 또는 더 깊은 눌림 대기')},
   {label:'손익비',ok:p.rr>=3-1e-9,text:p.rr.toFixed(2)+':1'+(p.rr>=3-1e-9?' · 3:1 이상':' · 3:1 미만, 목표 대비 손절이 큼')}
  ]}
 function calculate(){if(!active||invalidateExpired())return;renderHolding();
 // The basic risk plan is pure. Do not repeat its exact arithmetic or replace
 // its DOM if the six inputs are unchanged. Holdings have a separate key.
 const parameters={capital:num('capital'),riskPct:num('riskPct'),entry:num('entry'),stop:num('stop'),target:num('target'),allocation:num('allocation')};
 const key=JSON.stringify(parameters);if(lastPlanKey===key)return;lastPlanKey=key;
 output.replaceChildren();syncPicks();if(!Number.isFinite(parameters.riskPct)){output.append(make('p','1회 허용 손실을 고르세요. 계좌의 1% 또는 2% 버튼을 누르거나 직접 입력합니다.'));return}
 const p=plan(parameters);if(p.error){output.append(make('p',p.error));return}
 saveCalc(parameters.capital,parameters.riskPct);
 const cards=make('div',undefined,'str4-cards');for(const [label,value] of [['계획 수량',fmt(p.units)+'주'],['투입 예정금',fmt(p.invested)],['손절 시 예상손실',fmt(p.loss)],['목표 시 예상이익',fmt(p.gain)],['손익비',p.rr.toFixed(2)+':1'],['설정 위험한도',fmt(p.risk)],['계좌 대비 비중',(p.invested/parameters.capital*100).toFixed(1)+'%'],['손절폭',((parameters.entry-parameters.stop)/parameters.entry*100).toFixed(1)+'%']]){const card=make('div');card.append(make('small',label),make('strong',value));cards.append(card)}output.append(cards);
 output.append(make('p',p.units===0?'현재 위험한도 또는 배분금으로 매수 가능한 수량이 없습니다.':'수량 제한: 손실한도 기준 '+fmt(p.unitByRisk)+'주 / 투자금 배분 기준 '+fmt(p.unitByCapital)+'주 중 작은 값 적용','str4-muted'));
 const checks=checkPlan(p,parameters),rules=leaderRules(),cl=make('ul',undefined,'str4-checks');cl.dataset.module='strategy-position-rules';for(const c of checks){const li=make('li',undefined,c.ok?'ok':'warn');li.append(make('span',(c.ok?'✓ ':'! ')+c.label),make('b',c.text));cl.append(li)}
 output.append(make('h4','주도주 원칙 점검'),cl,make('p','스윙은 최대 '+rules.maxNames+'종목까지 보유합니다. 손절폭 10%·손익비 3:1은 참고 기준입니다.','str4-muted'));
 output.append(make('p','계산은 롱 포지션·단일 통화·정수 주식·수수료/세금/슬리피지/갭 하락 제외한 가상 시나리오입니다. 실제 손실은 손절 기준을 초과할 수 있습니다.','str4-muted'));
 }
 function renderHolding(){
  if(!active||!holdingPanel)return;
  const selection=readSelection();
  const found=selection?root.InvestWorkflow.holdingRows?.(ctxRef,selection):null;
  const ready=found?.ready===true,entry=num('entry'),stop=num('stop'),target=num('target');
  const rows=[],excluded=found?.excluded??0;
  if(selection&&ready)for(const {h,a} of found.rows){
   const text=['보유 '+fmt(h.quantity)+'주 · 평균매입가 '+fmt(h.avgPrice)+' '+h.currency];
   if(Number.isFinite(a.returnPct))text.push('계좌 평가 기준 수익률 '+a.returnPct.toFixed(2)+'%');
   if(latestData?.symbol===selection.symbol&&latestData.currency===h.currency&&root.InvestWorkflow.compatible(h,latestData.exchange)||!latestData&&h.market==='domestic'&&h.currency==='KRW'){
    if(Number.isFinite(entry)&&entry>0)text.push('가정 진입가 기준 수익률 '+((entry/h.avgPrice-1)*100).toFixed(2)+'% · 손익 '+fmt((entry-h.avgPrice)*h.quantity)+' '+h.currency);
    if(Number.isFinite(stop)&&stop>0)text.push('손절가 시 매입원가 대비 손익 '+fmt((stop-h.avgPrice)*h.quantity)+' '+h.currency);
    if(Number.isFinite(target)&&target>0)text.push('목표가 시 매입원가 대비 손익 '+fmt((target-h.avgPrice)*h.quantity)+' '+h.currency);
   }
   else text.push('가정 가격 손익 보류 · 동일 거래소·통화의 분석 근거 확인 필요');
   rows.push([(h.broker||'증권사 미확인')+' · '+(h.accountLabel||'계좌명 미확인'),text]);
  }
  const key=JSON.stringify([selection?.symbol,ready,rows,excluded]);
  if(lastHolding===key)return;
  lastHolding=key;holdingPanel.replaceChildren();
  if(!selection){holdingPanel.append(make('p','종목을 선택하면 계좌별 평균매입가를 확인합니다.','str4-muted'));return}
  if(!ready){holdingPanel.append(make('p','계좌별 자료 미수신','str4-muted'));return}
  holdingPanel.append(make('h3','계좌별 보유 전략 · '+selection.symbol));
  for(const [title,text] of rows){const card=make('section',undefined,'str4-field');card.append(make('strong',title),...text.map(line=>make('p',line)));holdingPanel.append(card)}
  if(!rows.length)holdingPanel.append(make('p','검증된 계좌별 보유정보 미확인 · 미보유를 의미하지 않습니다.','str4-muted'));
  if(excluded)holdingPanel.append(make('p','미검증 보유 행 '+excluded+'건은 분석에서 제외했습니다.','str4-muted'));
  holdingPanel.append(make('p','기존 보유 수량과 신규 매수 계획은 별개입니다. 가정 가격은 실제 현재가가 아니며 수수료·세금·환율·갭 위험은 제외됩니다.','str4-muted'));
 }

 function renderHeader(){head.replaceChildren();const s=readSelection();if(s){mode=s.mode==='day'?'day':'swing';head.append(make('h3','선택 종목: '+(s.name||s.symbol)+' ('+s.symbol+')'),make('p',(root.MYInvestTradeIdeaV1?.origin?.(s)||(s.industry?'산업 '+s.industry:s.theme?'테마 '+s.theme:'직접 고른 종목'))+' · '+(s.mode==='day'?'단타':('스윙 '+({'5d':'5일','20d':'20일','60d':'60일'}[s.period]||'20일')+' 관찰')),'str4-muted str4-origin'));const back=button('종목분석 보기',()=>root.MYInvestStockSelection?.open(s.symbol,{...s,peek:false,mode,source:'strategy'}));head.append(back);
 const evidence=root.MYInvestPublicSectorEvidenceV1?.disclosure({market:/^[0-9][0-9A-Z]{5}$/.test(s.symbol)?'KR':'US',
  period:s.mode==='day'?'1d':s.period||'20d',symbol:s.symbol});
 if(evidence)head.append(evidence);
 }else{head.append(make('p','선택된 종목 없음 · 직접 입력한 가격으로도 전략 시나리오를 계산할 수 있습니다.','str4-muted'));head.append(button('섹터·테마에서 종목 선택',()=>root.location.hash='#/sectors'),button('AI 종목분석에서 검색',()=>root.location.hash='#/stocks'))}}
 function conditionalModel(data,selection){return {
  ...root.InvestWorkflow.decisionContext(data,selection,ctxRef),
  cases:root.InvestWorkflow.scenarios(data,selection)
 }}
 function drawConditional(data,selection,model){if(!active||!conditional)return;if(!fresh(data,selection)){invalidateExpired();return}const {judgment,owned,path,cases}=model||conditionalModel(data,selection);
 const name=root.InstrumentNames?.label(selection.symbol,selection.name)||selection.symbol;
 const key=JSON.stringify([signature(selection),name,owned.length>0,judgment,path,cases,data.metrics.last,data.metrics.change,data.currency,data.source,data.observedAt,data.receivedAt]);
 if(lastConditional?.key===key&&lastConditional.data===data){drawCandidates();return;}
 ideaPanel?.update();lastConditional={key,data};conditional.replaceChildren();conditional.append(make('h3',(owned.length?'기존 보유종목 관리':'신규 투자 후보 관찰')+' · '+name),make('p','주도 산업·테마 → 종목 → 전략: '+path.label+' · '+(path.track==='holding'?'보유종목 경로':'신규 후보 경로 (실제 미보유 확정 아님)'), 'str4-muted'),make('p','근거: '+(path.checks.join(' · ')||'검증된 상대강도 없음'),'str4-muted'),make('p','추가 검증: '+(path.warnings.join(' · ')||'연결된 데이터 범위에서 추가 확인 항목 없음'),'str4-muted'),make('p','관측 종가 '+fmt(data.metrics.last)+' '+data.currency+' · 직전 봉 대비 '+fmt(data.metrics.change)+'%'),make('p','현재 판단: '+judgment.label+' · '+judgment.basis),make('p','유리: '+(judgment.favorable.join(' · ')||'확인 자료 없음')),make('p','불리: '+(judgment.unfavorable.join(' · ')||'확인 자료 없음')),make('p','변경 조건: '+judgment.changes.join(' · ')),make('p','출처 '+data.source+' · 기준 '+new Date(data.observedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST · 수신 '+new Date(data.receivedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),'str4-muted'));
 if(!cases.length)conditional.append(make('p',selection.mode==='day'?'일봉만 수신: 돌파·눌림목 관찰 조건은 단타에서 만들지 않습니다. 단타 가격은 위 매매 제안을 보세요.':'자료 부족: 유효한 조건부 진입·손절 구간을 만들 수 없습니다.','str4-muted'));
 // 예전부터 있던 돌파·눌림목 조건은 접어 둔다(위 매매 제안과 계산 방법이 다르다).
 const older=cases.length?make('details',undefined,'str4-older'):null;if(older){older.append(make('summary','돌파·눌림목 관찰 조건(20봉 기준, 위 매매 제안과 계산이 다름)'));conditional.append(older)}
 for(const scenario of cases){const card=make('section',undefined,'str4-field');card.append(make('strong',scenario.name),make('p',scenario.condition));const band=drawPriceBand(scenario,data.currency);if(band)card.append(band);else card.append(make('p','조건 진입 '+fmt(scenario.entry)+' · 손절 '+fmt(scenario.stop)+' · 1차 목표 '+fmt(scenario.target1)+' · 2차 목표 '+fmt(scenario.target2)+' '+data.currency));card.append(make('p','무효 조건: '+scenario.invalid),make('p',scenario.basis,'str4-muted'));card.append(button('이 조건값으로 위험한도 계산',()=>{if(!active||latestData!==data||signature(readSelection())!==signature(selection))return;if(!fresh(data,readSelection())){invalidateExpired();return}fillProposal({entry:scenario.entry,stop:scenario.stop,target:scenario.target2})}));older.append(card)}
 if(owned.length)conditional.append(make('p','보유 관리: 각 계좌 평단을 유지합니다. 추세 유지 시 보유 조건 관찰, 지지 이탈 시 비중 축소/손절 기준 재검토, 목표 도달 시 분할익절 검토. 추가매수·확대는 시장/테마·위험한도 확인 전 확정하지 않습니다.','str4-muted'));else conditional.append(make('p','보유 자료가 없거나 미조회일 수 있습니다. 후보 조건은 실제 매수 권유·주문이 아니며 자금유입·실적·뉴스 검증이 필요합니다.','str4-muted'));
 if(selection.mode==='swing'&&cases.length&&data.analysisContext?.tradingDay&&data.analysisContext?.method){
  const pin=button('비교에 담기 (최대 5개)',()=>pinCandidate(data,selection,cases));conditional.append(pin);
 }
 drawCandidates();
 conditional.append(button('보유종목 관리 보기',()=>{root.location.hash='#/accounts/holdings'}));
 }
 function onKrxCloseReference(){
  const selection=readSelection();drawCandidates();
  // Official source corrections change the benchmark context only.
  // Stock technical bars, analysis computation, account reads and refresh stay untouched.
  if(active&&selection?.market==='KR'&&fresh(latestData,selection))drawConditional(latestData,selection);
 }
 function onScopeClear(){
  analysisController?.abort();requestVersion++;cancelExpiry();
  latestData=latestSignature=lastConditional=lastHolding=lastPlanKey=refreshNotice=null;
  clearProposed();clearCandidates();ideaPanel?.update();
  if(active&&conditional){conditional.replaceChildren(make('p','인증 변경 · 기존 전략 조건값 사용 종료'));syncComparison('unavailable');calculate();readinessPanel?.update();}
 }
 function syncComparison(phase='ready'){
  if(!compareInstance?.updateMarket)return;
  const selection=readSelection();
  if(phase!=='ready'){compareInstance.updateMarket({status:phase,symbol:selection?.symbol,market:selection?.market});return}
  const analysis=fresh(latestData,selection)?latestData:null;
  const scenarios=analysis?root.InvestWorkflow.scenarios(analysis,{...selection,mode:'swing'}):[];
  const projected=root.MYInvestStrategyMarketLinkV1?.project(analysis,selection,{scenarios})||{status:'unavailable',code:'LINK_MODULE_UNAVAILABLE'};
  compareInstance.updateMarket(projected);
 }
 function loadStrategy(force=false,resume=false){
  const selection=readSelection(),key=signature(selection);
  if(!active)return;
  if(activeAnalysis?.key===key&&(!force||activeAnalysis.force))return activeAnalysis.promise;
  const job={key,force,promise:null};
  activeAnalysis=job;
  job.promise=analyzeStrategy(selection,key,force,resume).finally(()=>{if(activeAnalysis===job)activeAnalysis=null;if(active)ideaPanel?.update()});
  return job.promise;
 }
 async function analyzeStrategy(selection,signatureAtStart,force,resume){
  const version=++requestVersion;expiredSignature=null;const prior=latestData;
  refreshNotice?.remove();refreshNotice=null;
  const existingValid=latestSignature===signatureAtStart&&fresh(prior,selection);
  const oldController=analysisController,controller=new AbortController();analysisController=controller;
  cancelExpiry();drawCandidates();ideaPanel?.update();
  if(existingValid){armExpiry(prior);syncComparison();}
  else{latestData=null;latestSignature=null;clearProposed();if(active&&output)calculate();syncComparison('loading');}
  if(!active)return;
  if(!selection){oldController?.abort();lastConditional=null;conditional.replaceChildren(make('p','분석할 종목을 선택하세요. 직접 입력한 계산기는 계속 이용할 수 있습니다.'));readinessPanel?.update();return}
  const key=selection.symbol+':'+selection.mode;
  if(key!==lastSelectionKey){lastSelectionKey=key;for(const field of ['entry','stop','target'])if(inputs[field])inputs[field].value='';calculate()}
  const visible=()=>active&&version===requestVersion&&signature(readSelection())===signatureAtStart;
  const timing=root.MYInvestWebPerformance?.dataStart('strategy',selection.market,selection.mode,
    {period:selection.mode==='day'?1:({'5d':5,'20d':20,'60d':60}[selection.period]||20),existingValid});
  const stamp=stage=>{if(visible()&&timing?.analysisId!=null){
   conditional.dataset.analysisRun=String(timing.analysisId);conditional.dataset.analysisStage=stage;
  }};
  stamp('started');
  const previous=historical(prior,selection);
  const waiting=make('p',existingValid?'최신 자료 확인 중 · 기존 유효 분석 유지':'동일 종목의 검증된 일봉 분석을 준비하는 중…');
  refreshNotice=waiting;
  if(existingValid)conditional.append(waiting);
  else{lastConditional=null;conditional.replaceChildren(waiting,...(resume&&previous?[previous]:[]));}
  const release=root.MYInvestForegroundRead?.()||(()=>{});
  let outcome='failed';
  try{
   const work=root.InvestWorkflow.ensure(selection,force,{signal:controller.signal,onPrior:saved=>{
    if(!visible()||existingValid)return;
    conditional.replaceChildren(waiting,make('p','저장된 완료 일봉 참고 · '+saved.day+' · 종가 '+fmt(saved.last)+' '+saved.currency+
     ' · 공식 마감 확정자료 아님 · 현재 전략 조건값으로 사용하지 않음','str4-resume-prior'));
   }});
   oldController?.abort();
   const data=await work;
   if(!visible())return;
   if(!fresh(data,selection))throw Error('STRATEGY_ANALYSIS_EXPIRED');
   const model=conditionalModel(data,selection),{cases}=model;
   timing?.complete();
   waiting.remove();if(refreshNotice===waiting)refreshNotice=null;
   latestData=data;latestSignature=signatureAtStart;armExpiry(data);syncComparison();drawConditional(data,selection,model);timing?.first();readinessPanel?.update();
   // 계산기 빈칸은 스윙일 때만 매매 제안 값으로 채운다(제안이 없으면 예전처럼 첫 관찰 조건).
   const idea=selection.mode==='day'?null:ideaPanel?.idea(),first=idea?.plan?.steps?.length&&['wait','zone','closed'].includes(idea.state)?root.MYInvestTradeIdeaV1.values(idea):cases.length?{entry:cases[0].entry,stop:cases[0].stop,target:cases[0].target2}:null;
   if(first&&!inputs.entry.value&&!inputs.stop.value&&!inputs.target.value)fillProposal(first)
   renderHolding();outcome='ready';
  }catch{
   if(visible()){
    timing?.complete();
    if(existingValid&&latestData===prior&&fresh(prior,selection)){
     waiting.textContent='갱신 실패 · 이전 유효 분석 유지';return {dataState:'degraded'};
    }
    cancelExpiry();latestData=null;latestSignature=null;clearProposed();calculate();
    syncComparison('error');readinessPanel?.update();
    conditional.replaceChildren(make('p','전략 판단 불가 · 실제 일봉 자료의 수신·식별자·통화를 확인하세요. 이전 종목 조건값은 사용하지 않습니다.'),...(previous?[previous]:[]));
    return {dataState:'degraded'};
   }
  }finally{
   if(analysisController===controller)analysisController=null;
   if(visible()){stamp('final');timing?.finalDom()}
   timing?.end(!visible()?'cancelled':outcome);release();
  }
 }
 function cleanupComparison(){
  try{compareInstance?.destroy?.()}catch{}
  compareInstance=null;
  compareHost?.replaceChildren();
 }
 function toggleComparison(){
  if(!active||!compareDisclosure||!compareHost)return;
  cleanupComparison();
  if(!compareDisclosure.open)return;
  // Pass only the validated public-analysis projection; never account context.
  const panel=root.MYInvestScenarioComparePanelV1;
  if(!panel||typeof panel.mount!=='function'){
   compareHost.append(make('p','이 개발 빌드에는 가상 비교 모듈이 없습니다. 원래 투자전략 계산기를 계속 사용하세요.','str4-muted'));
   return;
  }
  try{
   const instance=panel.mount(compareHost,{linked:true});
   if(!instance?.ok){
    compareHost.replaceChildren(make('p','비교 계산기를 준비하지 못했습니다. 입력 내용은 저장되지 않았습니다.','str4-muted'));
    return;
   }
   compareInstance=instance;syncComparison();
  }catch{
   compareHost.replaceChildren(make('p','비교 계산기 연결 실패 · 기존 투자전략 기능은 계속 사용할 수 있습니다.','str4-muted'));
  }
 }
 function onLegacyScenarioToggle(){if(active&&legacyScenario?.open&&ctxRef)void legacy.refresh(ctxRef,false).catch(()=>{});}
 function mount(container,ctx){const epoch=++viewEpoch;lastHolding=lastConditional=lastCandidateKey=lastPlanKey=refreshNotice=null;active=true;ctxRef=ctx;view=make('section',undefined,'str4');const style=make('style');style.textContent=css+'.str4-candidate-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:8px}.str4-candidate-card{min-width:0;overflow-wrap:anywhere;border:1px solid #465775;border-radius:8px;padding:8px}.str4-candidate-card p{margin:4px 0}.str4-price-band{min-width:0;padding:8px 0}.str4-price-strip{display:flex;overflow:hidden;height:12px;border-radius:4px;background:#52637c;margin:8px 0}.str4-price-segment-0{background:#dc7279}.str4-price-segment-1{background:#74c7a0}.str4-price-segment-2{background:#369b80}.str4-price-table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:12px;font-variant-numeric:tabular-nums}.str4-price-table th,.str4-price-table td{padding:4px 2px;text-align:right;overflow-wrap:anywhere}.str4-price-table th:first-child{text-align:left}.str4-price-table thead{color:#b6c5d9}.str4-compare-disclosure{margin-top:14px;border:1px solid #465775;border-radius:10px;padding:10px;background:#112039;min-width:0}.str4-compare-disclosure>summary{font-size:14px;font-weight:700;cursor:pointer;padding:6px;min-height:32px}.str4-compare-disclosure[open]>summary{margin-bottom:12px}.str4-compare-host{min-width:0;max-width:100%}';view.append(style);const performanceLink=make('a','과거 전략 성과 보기','strategy-performance-link');performanceLink.href='#/performance';const coachLink=make('a','MY AI 투자코치','strategy-performance-link');coachLink.href='#/coach';const briefingLink=make('a','AI 뉴스·투자 브리핑 보기','strategy-performance-link');briefingLink.href='#/news';briefingLink.dataset.briefingNavigation='news';const strategyLinks=make('div',null,'str4-links');strategyLinks.append(performanceLink,coachLink,briefingLink);view.append(strategyLinks);const earningsPanel=make('section',undefined,'str4-output');
  root.addEventListener?.('myinvest:analysis-scope-cleared',onScopeClear);
  root.addEventListener?.('myinvest:krx-close-reference',onKrxCloseReference);
earningsPanel.setAttribute('aria-label','보유·관심종목 실적 발표 위험 점검');
function drawEarningsRisk(){
 earningsPanel.replaceChildren(make('h3','기업 실적 · 향후 21일 이벤트 위험'));
 const svc=root.MYInvestEarningsCalendar,records=svc?.current(),s=readSelection(),selected=s&&valid(s.symbol)?[s.symbol]:[];
 let holdings=[];
 try{const snap=ctxRef?.snapshot();if(Array.isArray(snap?.details)&&Array.isArray(snap?.result?.rows)){holdings=snap.details.filter((h,i)=>h&&!h.draft&&Number.isFinite(h.quantity)&&h.quantity>0&&snap.result.rows[i]?.identity&&!snap.result.rows[i]?.issues?.includes('IDENTITY_UNKNOWN')).map(h=>String(h.code||'').toUpperCase()).filter(valid)}}catch{}
 let watch=[];try{const w=JSON.parse(localStorage.getItem('myinvest_sector_watch_v2')||'[]');watch=Array.isArray(w)?w.filter(valid).slice(0,100):[]}catch{}
 if(records?.status!=='ready'){
  earningsPanel.append(make('p','공식 실적 발표 일정 자료가 연결되지 않았습니다. 날짜가 없다는 이유로 실적 위험이 낮다고 판단하지 마세요.','str4-muted'));return;
 }
 const relevant=svc.matches({holdings,watch,selected});
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
 const part=Object.fromEntries(today.filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
 const start=part.year+'-'+part.month+'-'+part.day, end=new Date(Date.parse(start+'T00:00:00Z')+21*86400000).toISOString().slice(0,10);
 const upcoming=relevant.filter(x=>x.date>=start&&x.date<=end).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,12);
 if(!upcoming.length){earningsPanel.append(make('p','현재 수신된 일정에서 선택·보유·관심종목의 발표 예정일이 확인되지 않았습니다. 발표 미예정 또는 안전을 뜻하지 않습니다.','str4-muted'));return}
 for(const item of upcoming){
  const tag=item.relation==='holding'?'보유':item.relation==='watch'?'관심':'선택';
  const status=item.dateStatus==='confirmed'?'● 확정':'◇ 예상·미확정';
  const risk=svc.assessRisk(item,{mode,now:Date.now()});
  const card=make('p',status+' · '+item.date+' · '+item.symbol+' ('+tag+') · '+item.name+' · '+item.period+' · '+risk.label,'str4-muted');
  const link=make('a','공식 근거 ↗');link.href=item.sourceUrl;link.target='_blank';link.rel='noopener noreferrer';card.append(make('span',' · '),link);earningsPanel.append(card);
 }
 earningsPanel.append(make('p','실적 발표 전후에는 갭·변동성 위험이 커질 수 있습니다. 이 목록은 발표일의 근거 표시이며 실적 수치·주가 반응·매매 신호를 생성하지 않습니다.','str4-muted'));
}
earningsRedraw=drawEarningsRisk;
drawEarningsRisk();
root.MYInvestEarningsCalendar?.refresh().then(()=>{if(active&&view?.isConnected)drawEarningsRisk()}).catch(()=>{});
const eventPanel=make('section',undefined,'str4-output');
eventPanel.setAttribute('aria-label','공식 경제지표 발표 일정 위험 점검');
function showEconomicRisk(){
 eventPanel.replaceChildren();eventPanel.append(make('h3','향후 14일 · 공식 경제 이벤트'));
 const source=root.MYInvestEconomicCalendar,bea=root.MYInvestBeaCalendar,fed=root.MYInvestFomcSchedule,bok=root.MYInvestBokStatsCalendar,bokPolicy=root.MYInvestBokPolicySchedule,snapshot=source?.current(),beaStatus=bea?.current(),bokStatus=bok?.current();
 if(snapshot?.status!=='ready'||beaStatus?.status!=='ready'||bokStatus?.status!=='ready'||root.MYInvestOfficialPolicyCalendar?.current()?.status!=='ready')eventPanel.append(make('p','일부 공식 일정(BLS·BEA·한국은행·FOMC·금통위)이 미연결입니다. 표시되지 않는 발표가 있을 수 있으므로 신규 진입 전 공식 일정을 확인하세요.','str4-muted'));
 const now=Date.now(),upcoming=[...(source?.horizon(14,now)||[]),...(bea?.horizon(14,now)||[]),...(bok?.horizon(14,now)||[])];
 const fedDays=[...new Set([new Date(now).getUTCFullYear(),new Date(now+14*86400000).getUTCFullYear()])];
 const eastern={};for(const p of new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)))if(p.type!=='literal')eastern[p.type]=p.value;
 const currentUSDate=eastern.year+'-'+eastern.month+'-'+eastern.day;
 const futureUSDate=new Date(Date.parse(currentUSDate+'T00:00:00Z')+14*86400000).toISOString().slice(0,10);
 for(const year of fedDays)for(const meeting of [...(fed?.list(year)||[]),...(bokPolicy?.list(year)||[])]){
  // FOMC has a US Eastern date only, not a confirmed statement hour.
  if(meeting.publisher==='BOK'){
   const currentKR={};for(const part of new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)))if(part.type!=='literal')currentKR[part.type]=part.value;
   const kstDay=currentKR.year+'-'+currentKR.month+'-'+currentKR.day;
   const endKST=new Date(Date.parse(kstDay+'T00:00:00Z')+14*86400000).toISOString().slice(0,10);
   if(meeting.date>=kstDay&&meeting.date<=endKST)upcoming.push(meeting);
  }else if(meeting.date>=currentUSDate&&meeting.date<=futureUSDate)upcoming.push(meeting);
 }
 const rows=upcoming.sort((a,b)=>(a.startsAt||a.date).localeCompare(b.startsAt||b.date)).slice(0,8);
 if(!rows.length){eventPanel.append(make('p','연결된 공식 일정에서 향후 14일 이벤트가 확인되지 않았습니다. 각 기관의 미수집 일정은 포함되지 않을 수 있습니다.','str4-muted'));return}
 for(const item of rows){
  const date=item.startsAt?new Date(item.startsAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):item.date+(item.publisher==='BOK'?' (한국 회의일 · 발표시각 미확인)':' (미국 현지 날짜 · 발표시각 미확인)');
  eventPanel.append(make('p',(item.priority==='critical'?'🔴 매우 높음':'🟠 높음')+' · '+date+' · '+item.title+' · 출처 '+item.source));
 }
 eventPanel.append(make('p','발표시간 전후 변동성·갭 위험을 점검하세요. 실제치·예상치 및 시장 반응은 미연결이며 매수·매도 신호를 생성하지 않습니다.','str4-muted'));
}
showEconomicRisk();
Promise.resolve(root.MYInvestEventContext?.refreshAll()).then(()=>{if(active&&epoch===viewEpoch&&view?.isConnected)showEconomicRisk()}).catch(()=>{});
head=make('div',undefined,'str4-nav');view.append(head);renderHeader();const onStrategySelect=selected=>{mode=selected.mode;renderHeader();void loadStrategy()};selector=root.InvestWorkflow.selector({ctx,searchId:'strategyStockSearch',onSelect:onStrategySelect});candidatesPanel?.destroy();candidatesPanel=root.InvestWorkflow.candidates?.({ctx,onSelect:onStrategySelect})||null;ideaPanel?.destroy();ideaPanel=root.MYInvestTradeIdeaV1?.panel?.(document,{input:ideaInput,onUse:values=>{if(!active||invalidateExpired())return;fillProposal(values);calcHead?.scrollIntoView?.({block:'start'})}})||null;conditional=make('section',undefined,'str4-output workflow-conditional');const modes=make('div',undefined,'str4-modes');const checklist=make('div');for(const [value,label] of [['day','단타'],['swing','스윙']]){const b=button(label,()=>{mode=value;const selection=readSelection();if(selection){root.InvestWorkflow.select(selection.symbol,{...selection,mode});void loadStrategy()}for(const x of modes.querySelectorAll('button'))x.setAttribute('aria-pressed',String(x===b));drawChecklist()});b.dataset.mode=value;modes.append(b)}view.append(modes,...(ideaPanel?[ideaPanel.element]:[]),...(candidatesPanel?[candidatesPanel.element]:[]),selector.element,conditional,checklist);candidatePanel=make('section',undefined,'str4-output');candidatePanel.dataset.module='strategy-candidate-comparison-v1';view.append(candidatePanel);drawCandidates();
 function drawChecklist(){earningsRedraw();for(const b of modes.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.mode===mode));checklist.replaceChildren(make('h3',mode==='day'?'단타 진입 전 점검':'스윙 진입 전 점검'));const list=make('ul');(mode==='day'?['시장 방향 및 해당 테마 당일 강도 확인','분봉·VWAP·거래량과 호가 데이터 확인 (현재 미연결)','진입·손절·목표·1회 손실한도 사전 설정','뉴스 급변·갭 리스크 및 유동성 점검']:['시장 국면과 테마 추세의 지속성 확인','일봉 MA20·MA60 및 최근 고저점 점검','실적 발표·주요 뉴스·기관 수급 확인 (현재 미연결)','2~3주 보유 가정 시 갭·오버나이트 위험 반영']).forEach(t=>list.append(make('li',t)));checklist.append(list)}drawChecklist();
 view.append(calcHead=make('h3','매매계획 계산기'),make('p','기본 계산 · 손절폭과 투자금 배분으로 계획 수량을 산출합니다. 비용·갭 위험 및 두 전략의 비교는 하단 정밀 위험예산 비교에서 확인하세요. 모든 금액은 동일 통화(원 또는 달러)를 사용하며 실시간 주문가격이 아닙니다.','str4-muted'));const grid=make('div',undefined,'str4-grid');const riskField=field('1회 허용 손실 (%)','riskPct','','0.1');riskField.append(riskPicks());grid.append(field('계획 자본금','capital','1000000','any'),riskField,field('최대 투자금 배분 (%)','allocation','30','1'),field('가정 진입가','entry','','any'),field('가정 손절가','stop','','any'),field('가정 목표가','target','','any'));view.append(grid);restoreCalc();holdingPanel=make('div',undefined,'str4-output');output=make('div',undefined,'str4-output');output.setAttribute('aria-live','polite');output.dataset.module='strategy-basic-risk-plan';view.append(output,holdingPanel);
 const contextDetails=make('details',undefined,'str4-compare-disclosure');contextDetails.append(make('summary','실적·경제 일정 위험 점검'),earningsPanel,eventPanel);contextDetails.open=true;view.append(contextDetails);
 // Opt-in, offline comparison: do not change existing strategy math or holdings.
 compareDisclosure=make('details',undefined,'str4-compare-disclosure');
 compareDisclosure.setAttribute('data-module','strategy-scenario-compare-v1');
 const summary=make('summary','단타·스윙 위험예산 비교 (공개 일봉 연동)');
 compareDisclosure.dataset.calculationRole='advanced-alternatives';
 compareHost=make('div',undefined,'str4-compare-host');
 compareDisclosure.append(summary,compareHost);
 compareDisclosure.addEventListener('toggle',toggleComparison);
 // The app shell styles every header as a two-column grid. Keep the embedded
 // manual panel's heading in normal flow without changing shell or panel code.
 const comparisonStyle=make('style');
 comparisonStyle.textContent='#pageViewport .str4-compare-host .msc1 header{display:block}';
 view.append(comparisonStyle,compareDisclosure);
 // Opt-in evidence panel reads existing quotes and the data already obtained
 // by loadStrategy(); it does not trigger any market or account requests.
 const integration=root.MYInvestAnalysisIntegrationPanelV1;
 if(typeof integration?.mount==='function'){
  const currentPublic=()=>{
   const s=readSelection(),selection=s?{symbol:s.symbol,market:s.market,mode}:null;
   const now=Date.now();
   const zone=selection?.market==='KR'?'Asia/Seoul':'America/New_York';
   const nowDay=root.MYInvestExchangeSessionProof?.localDay(now,zone);
   let publicEvents=null,holdingRows=[];
   // collect() reads the already-loaded PUBLIC official calendar snapshots;
   // it must not invoke refreshAll, Google personal calendar or network.
   try{
    if(nowDay&&selection&&root.MYInvestEventContext?.collect){
     const end=new Date(Date.parse(nowDay+'T00:00:00Z')+21*86400000).toISOString().slice(0,10);
     publicEvents=root.MYInvestEventContext.collect({from:nowDay,to:end,now});
    }
   }catch{publicEvents=null}
   // Verified account rows remain transient in this one browser call and
   // are reduced to issuer, amount and cost solely for the holding engine.
   try{
    if(fresh(latestData,s,now)&&root.InvestWorkflow?.holdings){
     holdingRows=root.InvestWorkflow.holdings(ctx,s,latestData).map(h=>({
      verified:true,symbol:selection.symbol,market:selection.market,
      currency:h.currency,quantity:h.quantity,avgPrice:h.avgPrice
     }));
    }
   }catch{holdingRows=[]}
   return {selection,analysis:fresh(latestData,s,now)?latestData:null,publicEvents,holdingRows,
    quotes:typeof Q!=='undefined'?Q:null,
    quoteSources:typeof SRC!=='undefined'?SRC:null,
    received:typeof QT!=='undefined'?QT:null,now};
  };
  try{readinessPanel=integration.mount(view,currentPublic)}catch{readinessPanel=null}
 }
 // DashboardShell immediately calls refresh after mount. Only that path
 // starts the initial analysis, so shell and analysis readiness stay aligned.
 legacy.mount(container,ctx);
 const previousView=container.firstElementChild;
 legacyScenario=make('details',undefined,'str4-compare-disclosure');
 legacyScenario.dataset.module='strategy-legacy-market-reference';
 legacyScenario.append(make('summary','기존 규칙 기반 시장 참고자료'),make('p','지수 등락과 정형 문구를 조합한 기존 참고 기능입니다. 검증된 종목별 전략·확정봉 분석·AI 브리핑과 다르며 독립적인 진입 신호가 아닙니다.','str4-muted'));
 if(previousView)legacyScenario.append(previousView);
 legacyScenario.addEventListener('toggle',onLegacyScenarioToggle);
 view.append(legacyScenario);{const how=root.MYInvestMethodNoteV1?.make?.(document,'strategy');if(how)view.append(how)}container.prepend(view);calculate();unsubscribe=ctx.subscribe?.(()=>{if(active&&!invalidateExpired()){renderHolding();ideaPanel?.update();if(latestData&&readSelection())drawConditional(latestData,readSelection())}})}
 return {mount,resume(){
  const selection=readSelection();drawCandidates();
  if(!active||!selection)return;
  if(expiredSignature===signature(selection)||latestData?.symbol===selection.symbol&&!fresh(latestData,selection))return loadStrategy(false,true);
 },refresh:async(ctx,force)=>{const epoch=viewEpoch;if(legacyScenario?.open)await legacy.refresh(ctx,force);if(!active||epoch!==viewEpoch)return;renderHeader();renderHolding();return loadStrategy(force)},unmount(){active=false;ideaPanel?.destroy();ideaPanel=null;candidatesPanel?.destroy();candidatesPanel=null;legacyScenario?.removeEventListener?.('toggle',onLegacyScenarioToggle);legacyScenario=null;stopCandidateTimer();candidates.clear();candidateRevision++;lastCandidateKey=null;candidatePanel=null;root.removeEventListener?.('myinvest:analysis-scope-cleared',onScopeClear);root.removeEventListener?.('myinvest:krx-close-reference',onKrxCloseReference);analysisController?.abort();analysisController=null;latestSignature=null;cancelExpiry();expiredSignature=null;proposed.clear();viewEpoch++;activeAnalysis=null;lastHolding=lastConditional=lastPlanKey=refreshNotice=null;requestVersion++;latestData=null;readinessPanel?.destroy?.();readinessPanel=null;compareDisclosure?.removeEventListener('toggle',toggleComparison);cleanupComparison();compareDisclosure=null;compareHost=null;selector?.destroy();selector=null;unsubscribe?.();unsubscribe=null;view?.remove();view=head=output=holdingPanel=conditional=ctxRef=null;inputs={};earningsRedraw=()=>{};legacy.unmount()},getStatus:()=>({status:active?'ready':'unmounted',mode})};
}
DashboardPages.register('strategy',create);
root.MYInvestStrategyMath=Object.freeze({plan,priceBand});
})(window);
