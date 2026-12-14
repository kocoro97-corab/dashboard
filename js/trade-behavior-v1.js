(function(root){
'use strict';
/* Behaviour metrics from the saved trade ledger (memory only).
 * FIFO per listing and currency: holding period, late stops, payoff,
 * over-trading, adds below cost. Rules follow the leader-stock style
 * (stop near -7%, payoff >= 1.5, day trades closed the same day). */
const RULES=Object.freeze({lateStop:-7,payoff:1.5,dayTrades:10,addBelow:0.97,minClosed:5});
const BUCKETS=Object.freeze([['day','당일',0,0],['short','1~3일',1,3],['swing','4~10일',4,10],['long','11일 이상',11,Infinity]]);
const kstDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
const days=(a,b)=>Math.round((Date.parse(kstDay(b))-Date.parse(kstDay(a)))/86400000);
const n=v=>v===null||v===undefined||v===''?0:Number(v);
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;

function model(trades,currency){
 const rows=(Array.isArray(trades)?trades:[]).filter(t=>t&&t.currency===currency&&['BUY','SELL'].includes(t.side)&&Number.isSafeInteger(t.quantity)&&t.quantity>0&&Number.isSafeInteger(t.at))
  // 같은 날은 매수를 먼저 계산한다(시각이 없는 같은 날 단타에서 매도가 먼저 와 짝을 못 찾지 않게).
  .sort((a,b)=>a.at-b.at||(a.side==='BUY'?0:1)-(b.side==='BUY'?0:1)||String(a.id).localeCompare(String(b.id)));
 const book=new Map(),closed=[],perDay=new Map();let unmatched=0,addsBelow=0,buys=0;
 for(const t of rows){
  const d=kstDay(t.at);perDay.set(d,(perDay.get(d)||0)+1);
  const q=book.get(t.listingId)||[];book.set(t.listingId,q);
  if(t.side==='BUY'){
   buys++;const unit=(n(t.grossMinor)+n(t.feeMinor))/t.quantity;
   const held=q.reduce((s,l)=>s+l.qty,0);
   if(held>0){const avg=q.reduce((s,l)=>s+l.qty*l.unit,0)/held;if(unit<avg*RULES.addBelow)addsBelow++}
   q.push({qty:t.quantity,unit,at:t.at});continue;
  }
  let left=t.quantity,cost=0,matched=0,first=null;
  while(left>0&&q.length){const l=q[0],m=Math.min(left,l.qty);cost+=m*l.unit;matched+=m;if(first===null)first=l.at;l.qty-=m;left-=m;if(!l.qty)q.shift()}
  if(!matched){unmatched++;continue}
  const proceeds=(n(t.grossMinor)-n(t.feeMinor)-n(t.taxMinor))*matched/t.quantity;
  closed.push({listingId:t.listingId,at:t.at,hold:days(first,t.at),ret:cost>0?(proceeds-cost)/cost*100:0,pnl:proceeds-cost});
 }
 const wins=closed.filter(x=>x.pnl>0),losses=closed.filter(x=>x.pnl<0);
 const avgWin=mean(wins.map(x=>x.ret)),avgLoss=mean(losses.map(x=>x.ret));
 const late=losses.filter(x=>x.ret<=RULES.lateStop),lossSum=losses.reduce((s,x)=>s+x.pnl,0);
 const buckets=BUCKETS.map(([key,label,lo,hi])=>{const g=closed.filter(x=>x.hold>=lo&&x.hold<=hi),w=g.filter(x=>x.pnl>0).length;return {key,label,n:g.length,winRate:g.length?w/g.length:null,avgRet:mean(g.map(x=>x.ret))}});
 const counts=[...perDay.values()];
 const open=[...book.values()].filter(q=>q.some(l=>l.qty>0)).length;
 return {currency,trades:rows.length,buys,closed:closed.length,wins:wins.length,losses:losses.length,
  winRate:closed.length?wins.length/closed.length:null,avgWin,avgLoss,payoff:avgWin!==null&&avgLoss!==null&&avgLoss<0?avgWin/-avgLoss:null,
  holdWin:mean(wins.map(x=>x.hold)),holdLoss:mean(losses.map(x=>x.hold)),buckets,
  late:{n:late.length,share:losses.length?late.length/losses.length:null,lossShare:lossSum<0?late.reduce((s,x)=>s+x.pnl,0)/lossSum:null,worst:losses.length?Math.min(...losses.map(x=>x.ret)):null},
  activity:{days:counts.length,perDay:counts.length?rows.length/counts.length:null,max:counts.length?Math.max(...counts):0,heavy:counts.filter(c=>c>=RULES.dayTrades).length},
  addsBelow,unmatched,open};
}

function flags(m){
 const out=[];if(!m||m.closed<RULES.minClosed)return out;
 if(m.late.share!==null&&m.late.share>=0.3)out.push({bad:true,text:'손절 지연: 손실 매도 '+m.losses+'건 중 '+m.late.n+'건이 '+RULES.lateStop+'% 이하에서 정리됐습니다. 박스 하단 이탈 시 바로 정리하는 기준을 지키세요.'});
 if(m.payoff!==null&&m.payoff<RULES.payoff)out.push({bad:true,text:'손익비 '+m.payoff.toFixed(2)+' (기준 '+RULES.payoff+' 이상). 이익은 짧고 손실은 깁니다. 목표가까지 분할 매도로 끌고 가세요.'});
 if(m.holdWin!==null&&m.holdLoss!==null&&m.holdLoss>m.holdWin*1.5&&m.holdLoss>=1)out.push({bad:true,text:'손실 종목을 평균 '+m.holdLoss.toFixed(1)+'일, 이익 종목은 '+m.holdWin.toFixed(1)+'일 보유했습니다. 손실을 더 오래 들고 있는 습관(처분효과)입니다.'});
 if(m.activity.heavy>0)out.push({bad:true,text:'하루 '+RULES.dayTrades+'회 이상 체결한 날이 '+m.activity.heavy+'일입니다(최대 '+m.activity.max+'회). 주도 테마 대장주에만 집중하세요.'});
 if(m.addsBelow>0)out.push({bad:false,text:'보유 평균가보다 3% 이상 낮게 추가 매수 '+m.addsBelow+'회. 주도주 눌림 분할(−3/−6/−9%) 계획이었는지 점검하세요.'});
 const day=m.buckets.find(b=>b.key==='day'),swing=m.buckets.find(b=>b.key==='swing'||b.key==='short');
 if(day?.n>=3&&swing?.n>=3&&day.avgRet!==null&&swing.avgRet!==null)out.push({bad:false,text:(day.avgRet>swing.avgRet?'당일 단타':'보유 스윙')+' 쪽 평균 수익률이 더 높습니다 (당일 '+day.avgRet.toFixed(1)+'% · '+swing.label+' '+swing.avgRet.toFixed(1)+'%).'});
 if(!out.some(x=>x.bad))out.push({bad:false,good:true,text:'손절·손익비·과매매 기준에서 큰 경고가 없습니다.'});
 return out;
}

const CSS='.tbh{margin:8px 0;border:1px solid #2c3a52;border-radius:10px;padding:9px 11px;min-width:0}.tbh h3{margin:0 0 6px;font-size:14px}.tbh p{margin:4px 0;font-size:12px;color:#9fb1c9;overflow-wrap:anywhere}'+
'.tbh-kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:6px;margin:6px 0}.tbh-kpi div{border:1px solid #2c3a52;border-radius:8px;padding:5px 8px;min-width:0}.tbh-kpi small{display:block;font-size:11px;color:#9fb1c9}.tbh-kpi b{font-size:15px;font-variant-numeric:tabular-nums}.tbh-kpi .bad{border-color:#8a3b3b;background:#2a1719}@media(max-width:480px){.tbh-kpi{grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}.tbh-kpi div{padding:4px 5px}.tbh-kpi b{font-size:13px}}'+
'.tbh-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:8px}@media(max-width:700px){.tbh-body{grid-template-columns:1fr}}'+
'.tbh-hold{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px 8px;align-items:center;font-size:12px}.tbh-hold span,.tbh-hold em{white-space:nowrap;font-style:normal;font-variant-numeric:tabular-nums}.tbh-hold em{color:#9fb1c9;text-align:right}.tbh-bar{height:12px;background:#1b2740;border-radius:6px;overflow:hidden}.tbh-bar i{display:block;height:100%;background:#5d86c4;border-radius:6px}.tbh-bar i.neg{background:#e05a57}.tbh-bar i.pos{background:#2fbf71}'+
'.tbh ul{margin:0;padding-left:16px;font-size:12px;display:grid;gap:4px}.tbh li.bad{color:#ffb4b0}.tbh li.good{color:#9be2b8}.tbh-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}';
const pct=v=>v===null?'-':(v*100).toFixed(0)+'%',sgn=v=>v===null?'-':(v>0?'+':'')+v.toFixed(1)+'%';

function render(doc,m){
 const el=(t,c,x)=>{const e=doc.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
 const wrap=el('section','tbh'),style=el('style');style.textContent=CSS;
 wrap.append(style,el('h3',null,'체결 원장 행동 지표 · '+(m.currency==='USD'?'달러':'원화')));
 if(m.closed<RULES.minClosed){wrap.append(el('p',null,'매도로 마감된 거래가 '+m.closed+'건이라 행동 지표를 판단하기 어렵습니다(최소 '+RULES.minClosed+'건). 체결 '+m.trades+'건 · 보유 중 '+m.open+'종목'));return wrap}
 const kpi=el('div','tbh-kpi');
 const tile=(label,value,bad)=>{const d=el('div',bad?'bad':null);d.append(el('small',null,label),el('b',null,value));kpi.append(d)};
 tile('마감 거래',m.closed+'건');tile('승률',pct(m.winRate),m.winRate!==null&&m.winRate<0.4);
 tile('손익비',m.payoff===null?'-':m.payoff.toFixed(2),m.payoff!==null&&m.payoff<RULES.payoff);
 tile('평균 이익',sgn(m.avgWin));tile('평균 손실',sgn(m.avgLoss),m.avgLoss!==null&&m.avgLoss<=RULES.lateStop);
 tile('손절 지연',m.late.n+'건',m.late.share!==null&&m.late.share>=0.3);
 tile('하루 체결',m.activity.perDay===null?'-':m.activity.perDay.toFixed(1)+'회',m.activity.heavy>0);
 tile('물타기',m.addsBelow+'회');
 wrap.append(kpi);
 const body=el('div','tbh-body'),hold=el('div');hold.append(el('p',null,'보유기간별 승률과 평균 수익률'));
 const grid=el('div','tbh-hold');const peak=Math.max(1,...m.buckets.map(b=>b.n));
 for(const b of m.buckets){const bar=el('div','tbh-bar'),i=el('i',b.avgRet===null?null:b.avgRet>=0?'pos':'neg');i.style.width=(b.n/peak*100).toFixed(1)+'%';bar.append(i);
  grid.append(el('span',null,b.label+' '+b.n+'건'),bar,el('em',null,b.n?pct(b.winRate)+' · '+sgn(b.avgRet):'-'))}
 hold.append(grid,el('p',null,'막대 길이는 건수, 색은 평균 수익률(초록 이익·빨강 손실). 보유 '+m.open+'종목은 미마감이라 제외합니다.'));
 const list=el('div'),ul=el('ul');list.append(el('p',null,'점검 결과'));
 for(const f of flags(m))ul.append(el('li',f.bad?'bad':f.good?'good':null,f.text));list.append(ul);
 body.append(hold,list);wrap.append(body);
 wrap.append(el('p',null,'원장 FIFO 기준이며 수수료·세금을 반영합니다. 원장에 매수 기록이 없는 매도 '+m.unmatched+'건은 제외합니다. 증권사 공식 손익과 다를 수 있습니다.'));
 return wrap;
}

// Coach panel: loads only on click, renders per currency, keeps nothing after unmount.
function panel(doc,ctx){
 const el=(t,c,x)=>{const e=doc.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
 const box=el('section','tbh'),style=el('style'),row=el('div','tbh-row'),button=el('button',null,'원장 행동 분석'),status=el('p'),out=el('div');style.textContent=CSS;button.type='button';status.setAttribute('role','status');
 const ledger=root.MYInvestTradeLedgerV1;
 status.textContent=ledger?'계좌 > 거래내역에서 저장한 체결 원장으로 보유기간·손절 지연·손익비·과매매를 점검합니다.':'체결 원장 모듈이 없습니다.';
 button.disabled=!ledger;row.append(button);box.append(style,el('h3',null,'내 매매 습관 (체결 원장)'),row,status,out);
 let serial=0;
 button.addEventListener('click',async()=>{
  if(!ledger)return;if(ctx?.authenticated&&ctx.authenticated()!==true){status.textContent='로그인이 필요합니다.';return}
  const ticket=++serial;button.disabled=true;status.textContent='원장 불러오는 중…';out.replaceChildren();
  try{
   const v=await ledger.trades();if(ticket!==serial||!box.isConnected)return;
   if(!v.trades.length){status.textContent='저장된 체결 원장이 없습니다. 계좌 > 거래내역에서 공식 파일을 검토해 저장하세요.';return}
   status.textContent='원장 '+v.total+'건'+(v.truncated?' 중 최근 '+v.trades.length+'건':'')+' 분석 · 화면을 떠나면 지워집니다.';
   for(const c of ['KRW','USD']){const m=model(v.trades,c);if(m.trades)out.append(render(doc,m))}
   // 국내 매매는 저장 일봉과 붙여 가격 흐름 대비 매매를 본다(js/trade-price-coach-v1.js).
   if(root.MYInvestTradePriceCoachV1&&v.trades.some(t=>t?.currency==='KRW'))out.append(root.MYInvestTradePriceCoachV1.section(doc,v.trades,{alive:()=>ticket===serial&&box.isConnected}));
  }catch(e){if(ticket===serial)status.textContent='원장 조회 실패 · '+String(e?.message||'').slice(0,100)}
  finally{if(ticket===serial)button.disabled=false}
 });
 return box;
}

root.MYInvestTradeBehaviorV1=Object.freeze({RULES,model,flags,render,panel});
})(globalThis);
