// Average-price response map and add-on calculator for the holdings tab.
// Inputs are the authenticated in-memory account snapshot only: nothing is stored,
// sent or shared, and no order can be placed. Outputs are rule-based reference
// levels around the user's own average price, never buy/sell instructions.
(function(root){
 'use strict';
 const finite=v=>typeof v==='number'&&Number.isFinite(v);
 const DEFAULTS=Object.freeze({stopPct:7,targetPct:15});
 function positions(details){
  const map=new Map();
  for(const r of Array.isArray(details)?details:[]){
   if(!r||r.draft||!finite(r.quantity)||r.quantity<=0||!finite(r.avgPrice)||r.avgPrice<=0)continue;
   const code=String(r.code||'').trim().toUpperCase(),currency=String(r.currency||'');
   if(!code||!/^[A-Z]{3}$/.test(currency))continue;
   const key=code+'|'+currency,prev=map.get(key);
   const current=finite(r.currentPrice)&&r.currentPrice>0?r.currentPrice:null;
   if(!prev)map.set(key,{code,name:String(r.name||code).slice(0,40),currency,quantity:r.quantity,cost:r.quantity*r.avgPrice,current,accounts:1});
   else{prev.quantity+=r.quantity;prev.cost+=r.quantity*r.avgPrice;prev.accounts++;if(prev.current===null)prev.current=current}
  }
  return [...map.values()].map(p=>({...p,avgPrice:p.cost/p.quantity}));
 }
 function levels(avg,stopPct=DEFAULTS.stopPct,targetPct=DEFAULTS.targetPct){
  if(!finite(avg)||avg<=0||!finite(stopPct)||!finite(targetPct)||stopPct<=0||stopPct>=100||targetPct<=0)return null;
  return {stop:avg*(1-stopPct/100),avg,target:avg*(1+targetPct/100)};
 }
 function assess(current,lv){
  if(!lv||!finite(current)||current<=0)return {state:'unknown',text:'현재가 미확인 · 위치 판단 보류'};
  const pnl=(current/lv.avg-1)*100,toStop=(current/lv.stop-1)*100,toTarget=(lv.target/current-1)*100;
  if(current<=lv.stop)return {state:'stop',pnl,text:'손절 기준선 도달·이탈 · 보유 근거 재점검 대상'};
  if(current>=lv.target)return {state:'target',pnl,text:'목표 구간 도달 · 분할 이익 실현 여부 점검'};
  if(current<lv.avg)return {state:'below',pnl,text:'평단 아래 '+Math.abs(pnl).toFixed(2)+'% · 손절 기준선까지 '+toStop.toFixed(2)+'%'};
  return {state:'above',pnl,text:'평단 위 '+pnl.toFixed(2)+'% · 목표 구간까지 '+toTarget.toFixed(2)+'%'};
 }
 function addOn(pos,addQty,addPrice){
  if(!pos||!finite(addQty)||addQty<=0||!finite(addPrice)||addPrice<=0)return null;
  const quantity=pos.quantity+addQty,cost=pos.quantity*pos.avgPrice+addQty*addPrice,avgPrice=cost/quantity;
  return {quantity,avgPrice,avgChangePct:(avgPrice/pos.avgPrice-1)*100,exposureChangePct:addQty/pos.quantity*100,addCost:addQty*addPrice};
 }
 // Scale for the bar: stop..target widened to include the current price.
 function scale(lv,current){
  const lo=Math.min(lv.stop,finite(current)?current:lv.stop)*0.98,hi=Math.max(lv.target,finite(current)?current:lv.target)*1.02;
  return v=>Math.max(0,Math.min(100,(v-lo)/(hi-lo)*100));
 }
 const fmt=(v,ccy)=>finite(v)?v.toLocaleString('ko-KR',{maximumFractionDigits:ccy==='KRW'?0:2}):'미확인';
 function render(target,snap){
  if(!target||typeof target.append!=='function')return null;
  const doc=target.ownerDocument||root.document,el=(t,txt,c)=>{const n=doc.createElement(t);if(txt!=null)n.textContent=txt;if(c)n.className=c;return n};
  const list=positions(snap?.details);
  const box=el('section',null,'apc');box.setAttribute('aria-label','평균단가 대응 지도');
  const style=el('style');style.textContent='.apc{margin:8px 0;padding:8px 10px;border:1px solid #35445c;border-radius:9px;background:#131d30}.apc h3{margin:0 0 4px;font-size:14px}.apc-ctl{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:12px;margin:4px 0}.apc-ctl input{width:64px}.apc-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:6px}.apc-item{border:1px solid #2c3a52;border-radius:7px;padding:6px 8px;min-width:0}.apc-item header{display:flex;justify-content:space-between;gap:6px;font-size:12px}.apc-item header b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.apc-bar{position:relative;height:14px;margin:10px 0 14px;border-radius:7px;background:linear-gradient(90deg,#3d6aa8 0,#2a3a55 50%,#a3474f 100%)}.apc-bar i{position:absolute;top:-4px;width:2px;height:22px;background:#e7eef9}.apc-bar i.stop{background:#8ab8ff}.apc-bar i.target{background:#ff8a8a}.apc-bar i::after{content:attr(data-l);position:absolute;top:22px;left:-12px;font-size:10px;font-style:normal;color:#b6c5d9;white-space:nowrap}.apc-bar b{position:absolute;top:-3px;width:12px;height:20px;margin-left:-6px;border-radius:4px;background:#ffd37a;box-shadow:0 0 0 2px #131d30}.apc-state{font-size:12px}.apc-state.stop{color:#8ab8ff}.apc-state.target{color:#ff8a8a}.apc-calc{margin-top:8px;font-size:12px}.apc-calc select,.apc-calc input{margin:2px 4px}.apc-note{color:#b6c5d9;font-size:11px}';
  box.append(style,el('h3','평균단가 대응 지도'));
  if(!list.length){box.append(el('p','평균단가가 확인된 보유종목이 없습니다 · 미조회는 미보유를 뜻하지 않습니다.','apc-note'));target.append(box);return box}
  let stopPct=DEFAULTS.stopPct,targetPct=DEFAULTS.targetPct;
  const ctl=el('div',null,'apc-ctl'),stopIn=el('input'),targetIn=el('input');
  for(const [input,value,label] of [[stopIn,stopPct,'손절 기준 −%'],[targetIn,targetPct,'목표 구간 +%']]){input.type='number';input.min='1';input.max='90';input.step='0.5';input.value=String(value);input.setAttribute('aria-label',label);const l=el('label',label+' ');l.append(input);ctl.append(l)}
  ctl.append(el('span','평단 기준 · 이 화면에서만 사용 · 저장 안 함','apc-note'));
  const grid=el('div',null,'apc-list');
  function draw(){
   const s=Number(stopIn.value),t=Number(targetIn.value);if(finite(s)&&s>0&&s<90)stopPct=s;if(finite(t)&&t>0&&t<500)targetPct=t;
   const rows=list.map(p=>{const lv=levels(p.avgPrice,stopPct,targetPct);return {p,lv,a:assess(p.current,lv)}})
    .sort((x,y)=>({stop:0,below:1,target:2,above:3,unknown:4}[x.a.state]-{stop:0,below:1,target:2,above:3,unknown:4}[y.a.state])||(x.a.pnl??0)-(y.a.pnl??0));
   grid.replaceChildren(...rows.map(({p,lv,a})=>{
    const item=el('article',null,'apc-item'),head=el('header');
    head.append(el('b',p.name+(p.accounts>1?' · '+p.accounts+'계좌':'')),el('span',fmt(p.quantity,'KRW')+'주 · 평단 '+fmt(p.avgPrice,p.currency)+' · 현재 '+fmt(p.current,p.currency)+' '+p.currency));
    const bar=el('div',null,'apc-bar'),x=scale(lv,p.current);
    for(const [cls,v,l] of [['stop',lv.stop,'손절 '+fmt(lv.stop,p.currency)],['avg',lv.avg,'평단'],['target',lv.target,'목표 '+fmt(lv.target,p.currency)]]){const m=el('i',null,cls);m.style.left=x(v)+'%';m.dataset.l=l;bar.append(m)}
    if(finite(p.current)){const dot=el('b');dot.style.left=x(p.current)+'%';dot.title='현재가 '+fmt(p.current,p.currency);bar.append(dot)}
    item.append(head,bar,el('p',(finite(a.pnl)?(a.pnl>0?'+':'')+a.pnl.toFixed(2)+'% · ':'')+a.text,'apc-state '+a.state));
    return item}));
  }
  stopIn.addEventListener('input',()=>{draw();calcDraw()});targetIn.addEventListener('input',()=>{draw();calcDraw()});
  // Add-on calculator: new average price and exposure change before any decision.
  const calc=el('details',null,'apc-calc'),pick=el('select'),qty=el('input'),price=el('input'),out=el('p');
  calc.append(el('summary','추가매수 시 평균단가 계산'));
  list.forEach((p,i)=>{const o=el('option',p.name+' ('+p.currency+')');o.value=String(i);pick.append(o)});
  qty.type='number';qty.min='1';qty.step='1';qty.placeholder='추가 수량';qty.setAttribute('aria-label','추가 수량');
  price.type='number';price.min='0';price.step='any';price.placeholder='매수 가정 가격';price.setAttribute('aria-label','매수 가정 가격');
  function calcDraw(){
   const p=list[Number(pick.value)||0];if(!price.value&&finite(p?.current))price.placeholder='현재가 '+fmt(p.current,p.currency);
   const r=addOn(p,Number(qty.value),Number(price.value)||p?.current);
   if(!r){out.textContent='추가 수량과 가격을 입력하면 새 평균단가를 계산합니다.';return}
   const lv=levels(r.avgPrice,stopPct,targetPct);
   out.textContent='새 평균단가 '+fmt(r.avgPrice,p.currency)+' ('+(r.avgChangePct>0?'+':'')+r.avgChangePct.toFixed(2)+'%) · 보유수량 '+fmt(r.quantity,'KRW')+'주 (+'+r.exposureChangePct.toFixed(1)+'%) · 추가 금액 '+fmt(r.addCost,p.currency)+' '+p.currency+' · 새 손절 기준 '+fmt(lv?.stop,p.currency)+' · 노출이 커지는 만큼 손실 한도도 함께 점검하세요.';
  }
  for(const n of [pick,qty,price])n.addEventListener('input',calcDraw);
  calc.append(pick,qty,price,out);
  box.append(ctl,grid,calc,el('p','규칙 기반 참고 수준입니다 · 평단 대비 고정 비율로 계산하며 매수·매도 지시가 아닙니다 · 주문 기능 없음 · 계좌 자료는 로그인 세션 메모리에서만 계산합니다.','apc-note'));
  draw();calcDraw();target.append(box);return box;
 }
 root.MYInvestAvgPriceCoachV1=Object.freeze({DEFAULTS,positions,levels,assess,addOn,render});
})(typeof window!=='undefined'?window:globalThis);
