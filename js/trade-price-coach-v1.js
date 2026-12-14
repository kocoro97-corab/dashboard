(function(root){
'use strict';
/* 투자코치: 저장 일봉(개발 중계 krxStockSeries)과 체결 원장을 붙여 "가격 흐름 대비 매매"를 본다.
 * - 매수 위치: 그날 고가·저가 사이 어디서 샀는지(고점권=추격), 직전 20봉 고가 돌파 매수인지, 당일 +10% 이상 급등 중 매수인지
 * - 보유 중 흐름: 매수~매도 사이 최대 손실(MAE)·최대 수익(MFE), -7% 손절선을 찍고도 더 들고 간 거래, 크게 올랐다가 작게 판 거래
 * - 매도 후 5영업일: 판 뒤 더 올랐는지(일찍 판 매도) 더 내렸는지(잘 판 매도)
 * - 보유 종목: 남은 매수분 평균가 대비 최근 종가, 손절선(-7%) 근접 경고
 * 국내 종목만, 공개 종목 코드만 서버로 보낸다(수량·금액·계좌는 보내지 않음). 결과는 메모리에만 둔다. 주문 기능 없음.
 * 일봉 기준이라 장중 시각은 모른다(국내 체결 조회에 시각이 없음). 관찰이지 원인 증명이 아니다. */
const RULES=Object.freeze({stop:-7,near:-5,chase:0.8,surge:10,missed:10,after:5,afterMove:5,minN:3,codes:60,days:250});
const KST=9*3600000,CODE=/^KR:(?:KRX:)?([0-9][0-9A-Z]{5})$/;
const kstDay=ms=>new Date(ms+KST).toISOString().slice(0,10);
const num=v=>v===null||v===undefined||v===''?0:Number(v);
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const codeOf=id=>{const m=CODE.exec(id||'');return m?m[1]:null};

// bars: {code:[[day,open,high,low,close,rate,value],...]} (날짜 오름차순)
function analyze(trades,bars){
 const rows=(Array.isArray(trades)?trades:[]).filter(t=>t&&t.currency==='KRW'&&codeOf(t.listingId)&&['BUY','SELL'].includes(t.side)&&Number.isSafeInteger(t.quantity)&&t.quantity>0&&Number.isSafeInteger(t.at))
  // 같은 날은 매수를 먼저 계산한다(시각이 없는 같은 날 단타에서 매도가 먼저 와 짝을 못 찾지 않게).
  .sort((a,b)=>a.at-b.at||(a.side==='BUY'?0:1)-(b.side==='BUY'?0:1)||String(a.id).localeCompare(String(b.id)));
 const idx=new Map();
 for(const [code,list] of Object.entries(bars||{})){if(!Array.isArray(list))continue;const m=new Map();list.forEach((b,i)=>{if(Array.isArray(b)&&typeof b[0]==='string')m.set(b[0],i)});idx.set(code,{list,at:m})}
 const book=new Map(),entries=[],closed=[],after=[];
 for(const t of rows){
  const code=codeOf(t.listingId),day=kstDay(t.at),price=num(t.grossMinor)/t.quantity,s=idx.get(code),i=s?.at.get(day);
  const q=book.get(code)||[];book.set(code,q);
  if(t.side==='BUY'){
   if(s&&i!==undefined&&price>0){const [,,hi,lo,,rate]=s.list[i];const prev=s.list.slice(Math.max(0,i-20),i);
    const pos=hi>lo?Math.min(1,Math.max(0,(price-lo)/(hi-lo))):null,prevHigh=prev.length>=20?Math.max(...prev.map(b=>b[2])):null;
    entries.push({code,day,pos,chase:pos!==null&&pos>=RULES.chase,surge:Number.isFinite(rate)&&rate>=RULES.surge,breakout:prevHigh!==null?price>prevHigh:null})}
   q.push({qty:t.quantity,unit:(num(t.grossMinor)+num(t.feeMinor))/t.quantity,price,day});continue;
  }
  let left=t.quantity;const lots=[];
  while(left>0&&q.length){const l=q[0],m=Math.min(left,l.qty);lots.push({qty:m,unit:l.unit,price:l.price,day:l.day});l.qty-=m;left-=m;if(!l.qty)q.shift()}
  const sold=t.quantity-left;if(!sold||!s)continue;
  const sell=(num(t.grossMinor)-num(t.feeMinor)-num(t.taxMinor))/t.quantity,sellPrice=num(t.grossMinor)/t.quantity;
  const cost=lots.reduce((a,l)=>a+l.qty*l.unit,0)/sold,entry=lots.reduce((a,l)=>a+l.qty*l.price,0)/sold,first=lots[0].day;
  const span=s.list.filter(b=>b[0]>=first&&b[0]<=day);
  if(span.length&&entry>0){
   const lo=Math.min(...span.map(b=>b[3])),hi=Math.max(...span.map(b=>b[2]));
   const mae=(lo/entry-1)*100,mfe=(hi/entry-1)*100,ret=cost>0?(sell/cost-1)*100:0;
   // 손절선을 찍은 날 이후에도 하루 이상 더 들고 갔는지
   const hitDay=span.find(b=>(b[3]/entry-1)*100<=RULES.stop)?.[0]??null;
   closed.push({code,first,day,ret,mae,mfe,held:hitDay!==null&&hitDay<day,missed:mfe>=RULES.missed&&ret<mfe/2});
  }
  if(i!==undefined&&sellPrice>0){const j=i+RULES.after;if(j<s.list.length)after.push({code,day,move:(s.list[j][4]/sellPrice-1)*100})}
 }
 const open=[];
 for(const [code,q] of book){const qty=q.reduce((a,l)=>a+l.qty,0);if(!qty)continue;const s=idx.get(code),last=s?.list[s.list.length-1];
  const avg=q.reduce((a,l)=>a+l.qty*l.unit,0)/qty;open.push({code,avg,last:last?last[4]:null,lastDay:last?last[0]:null,ret:last&&avg>0?(last[4]/avg-1)*100:null})}
 open.sort((a,b)=>(a.ret??0)-(b.ret??0));
 const known=entries.filter(e=>e.pos!==null),brk=entries.filter(e=>e.breakout!==null);
 return {
  entries:{n:entries.length,chase:known.filter(e=>e.chase).length,known:known.length,avgPos:mean(known.map(e=>e.pos)),surge:entries.filter(e=>e.surge).length,breakout:brk.filter(e=>e.breakout).length,brkKnown:brk.length},
  closed:{n:closed.length,mae:mean(closed.map(x=>x.mae)),mfe:mean(closed.map(x=>x.mfe)),ret:mean(closed.map(x=>x.ret)),touched:closed.filter(x=>x.mae<=RULES.stop).length,held:closed.filter(x=>x.held).length,missed:closed.filter(x=>x.missed).length,list:closed},
  after:{n:after.length,up:after.filter(x=>x.move>=RULES.afterMove).length,down:after.filter(x=>x.move<=-RULES.afterMove).length,avg:mean(after.map(x=>x.move))},
  open,codes:[...idx.keys()].length};
}

function flags(a){
 const out=[],e=a.entries,c=a.closed,f=a.after;
 if(e.known>=RULES.minN&&e.chase/e.known>=0.4)out.push({bad:true,text:'추격매수: 매수 '+e.known+'건 중 '+e.chase+'건이 그날 고가 근처(위 20%)에서 체결됐습니다. 갭·급등 종목은 1시간 확인 뒤 눌림에서 분할로 들어가세요.'});
 if(e.surge>=RULES.minN)out.push({bad:false,text:'당일 +'+RULES.surge+'% 이상 급등 중 매수 '+e.surge+'건. 거래대금이 붙은 대장주였는지 점검하세요.'});
 if(e.brkKnown>=RULES.minN)out.push({bad:false,good:e.breakout/e.brkKnown>=0.5,text:'20봉 고가 돌파 매수 '+e.breakout+'/'+e.brkKnown+'건. 주도주 매매는 신고가 돌파 구간에서의 진입이 기본입니다.'});
 if(c.touched>=1&&c.held/c.touched>=0.5)out.push({bad:true,text:'손절 지연: 보유 중 '+RULES.stop+'% 손절선을 찍은 거래 '+c.touched+'건 중 '+c.held+'건은 그날 정리하지 않고 더 들고 갔습니다.'});
 if(c.n>=RULES.minN&&c.missed/c.n>=0.3)out.push({bad:true,text:'익절 이탈: 보유 중 +'+RULES.missed+'% 이상 올랐다가 그 절반도 못 챙기고 판 거래가 '+c.missed+'건입니다. 고점 대비 일정 하락 시 분할 익절 기준을 정하세요.'});
 if(f.n>=RULES.minN&&f.up/f.n>=0.4)out.push({bad:true,text:'이른 매도: 매도 '+f.n+'건 중 '+f.up+'건은 5영업일 뒤 매도가보다 '+RULES.afterMove+'% 이상 더 올랐습니다. 추세가 살아 있으면 일부는 남겨 두세요.'});
 if(f.n>=RULES.minN&&f.down/f.n>=0.4)out.push({bad:false,good:true,text:'매도 '+f.n+'건 중 '+f.down+'건은 5영업일 뒤 '+RULES.afterMove+'% 이상 더 내렸습니다. 매도 타이밍이 좋았습니다.'});
 for(const o of a.open)if(o.ret!==null&&o.ret<=RULES.near)out.push({bad:true,text:'보유 '+o.code+': 평균가 대비 '+o.ret.toFixed(1)+'%('+o.lastDay+' 종가). '+(o.ret<=RULES.stop?'손절선('+RULES.stop+'%)을 넘었습니다.':'손절선('+RULES.stop+'%)에 가깝습니다.')});
 if(!out.some(x=>x.bad)&&(e.known||c.n||f.n))out.push({bad:false,good:true,text:'가격 흐름 기준으로 큰 경고가 없습니다.'});
 return out;
}

const CSS='.tpc{margin:8px 0;border:1px solid #2c3a52;border-radius:10px;padding:9px 11px;min-width:0}.tpc h3{margin:0 0 6px;font-size:14px}.tpc p{margin:4px 0;font-size:12px;color:#9fb1c9;overflow-wrap:anywhere}'+
'.tpc-kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:6px;margin:6px 0}.tpc-kpi div{border:1px solid #2c3a52;border-radius:8px;padding:5px 8px;min-width:0}.tpc-kpi small{display:block;font-size:11px;color:#9fb1c9}.tpc-kpi b{font-size:15px;font-variant-numeric:tabular-nums}.tpc-kpi .bad{border-color:#8a3b3b;background:#2a1719}@media(max-width:480px){.tpc-kpi{grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}.tpc-kpi div{padding:4px 5px}.tpc-kpi b{font-size:13px}}'+
'.tpc-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:8px}@media(max-width:700px){.tpc-body{grid-template-columns:1fr}}'+
'.tpc-pos{position:relative;height:14px;background:linear-gradient(90deg,#1f3b2c,#1b2740 50%,#3b1f22);border-radius:7px;margin:4px 0 2px}.tpc-pos i{position:absolute;top:1px;width:4px;height:12px;margin-left:-2px;background:#e9eef7;border-radius:2px}.tpc-axis{display:flex;justify-content:space-between;font-size:11px;color:#9fb1c9}'+
'.tpc ul{margin:0;padding-left:16px;font-size:12px;display:grid;gap:4px}.tpc li.bad{color:#ffb4b0}.tpc li.good{color:#9be2b8}';
const sgn=v=>v===null?'-':(v>0?'+':'')+v.toFixed(1)+'%';

function render(doc,a){
 const el=(t,c,x)=>{const e=doc.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
 const wrap=el('section','tpc'),style=el('style');style.textContent=CSS;wrap.append(style,el('h3',null,'주가 흐름 대비 내 매매 (국내 · 일봉)'));
 const e=a.entries,c=a.closed,f=a.after;
 if(!e.n&&!c.n&&!a.open.length){wrap.append(el('p',null,'원장의 국내 매매일에 해당하는 저장 일봉이 아직 없습니다. 서버가 KRX 일봉을 쌓으면(최근 1년) 자동으로 계산됩니다.'));return wrap}
 const kpi=el('div','tpc-kpi'),tile=(l,v,bad)=>{const d=el('div',bad?'bad':null);d.append(el('small',null,l),el('b',null,v));kpi.append(d)};
 tile('고점권 매수',e.known?e.chase+'/'+e.known:'-',e.known>=RULES.minN&&e.chase/e.known>=0.4);
 tile('돌파 매수',e.brkKnown?e.breakout+'/'+e.brkKnown:'-');
 tile('최대손실',sgn(c.mae),c.mae!==null&&c.mae<=RULES.stop);
 tile('최대수익',sgn(c.mfe));
 tile('손절후 보유',c.touched?c.held+'/'+c.touched:'-',c.touched>0&&c.held/c.touched>=0.5);
 tile('익절 이탈',c.n?c.missed+'건':'-',c.n>=RULES.minN&&c.missed/c.n>=0.3);
 tile('매도 후 5일',sgn(f.avg),f.n>=RULES.minN&&f.up/f.n>=0.4);
 tile('손절 근접',String(a.open.filter(o=>o.ret!==null&&o.ret<=RULES.near).length)+'종목',a.open.some(o=>o.ret!==null&&o.ret<=RULES.stop));
 wrap.append(kpi);
 const body=el('div','tpc-body'),left=el('div');
 left.append(el('p',null,'매수 위치(그날 저가 0 ~ 고가 100) · 평균 '+(e.avgPos===null?'-':Math.round(e.avgPos*100))));
 const bar=el('div','tpc-pos');if(e.avgPos!==null){const i=el('i');i.style.left=(e.avgPos*100).toFixed(1)+'%';bar.append(i)}
 const axis=el('div','tpc-axis');axis.append(el('span',null,'저가(눌림)'),el('span',null,'고가(추격)'));left.append(bar,axis);
 left.append(el('p',null,'보유 중 흐름: 마감 '+c.n+'건 평균 최대손실 '+sgn(c.mae)+' · 최대수익 '+sgn(c.mfe)+' · 실현 '+sgn(c.ret)));
 if(f.n)left.append(el('p',null,'매도 후 5영업일: '+f.n+'건 중 더 오름 '+f.up+' · 더 내림 '+f.down+' (평균 '+sgn(f.avg)+')'));
 const right=el('div'),ul=el('ul');right.append(el('p',null,'점검 결과'));for(const x of flags(a))ul.append(el('li',x.bad?'bad':x.good?'good':null,x.text));right.append(ul);
 body.append(left,right);wrap.append(body);
 wrap.append(el('p',null,'일봉(KRX 저장분, 최근 1년) 기준 관찰입니다. 국내 체결에는 시각이 없어 장중 진입 타이밍은 고가·저가 사이 위치로만 봅니다. 손절선 '+RULES.stop+'%, 추격 기준 고가 쪽 20%.'));
 return wrap;
}

// 원장 체결 → 국내 종목 일봉을 20종목씩 받아 계산(최근 매매 종목 우선, 최대 60종목).
async function load(trades,{post}={}){
 const fn=post||(typeof extPost==='function'?extPost:root.extPost);
 const recent=new Map();for(const t of Array.isArray(trades)?trades:[]){const c=codeOf(t?.listingId);if(c&&t.currency==='KRW')recent.set(c,Math.max(recent.get(c)||0,t.at||0))}
 const codes=[...recent.entries()].sort((a,b)=>b[1]-a[1]).map(x=>x[0]).slice(0,RULES.codes);
 const bars={};let ok=0,fail=0;
 if(typeof fn!=='function')return {status:'no-transport',bars,codes};
 for(let i=0;i<codes.length;i+=20){
  try{const d=await fn('krxStockSeries',{codes:codes.slice(i,i+20),days:RULES.days});
   if(d?.success===true&&d.series&&typeof d.series==='object'){ok++;for(const [k,v] of Object.entries(d.series))if(Array.isArray(v))bars[k]=v}else fail++}
  catch{fail++}
 }
 return {status:ok?'ok':codes.length?'unavailable':'none',bars,codes,fail};
}

// 코치 패널에 붙이는 섹션: 바로 자리를 잡고 비동기로 채운다.
function section(doc,trades,{post,alive=()=>true}={}){
 const holder=doc.createElement('div'),p=doc.createElement('p');p.textContent='주가 흐름 비교: 저장 일봉 불러오는 중…';p.style.cssText='font-size:12px;color:#9fb1c9;margin:4px 0';holder.append(p);
 load(trades,{post}).then(r=>{
  if(!alive())return;
  if(r.status==='none'){p.textContent='주가 흐름 비교: 원장에 국내 매매가 없습니다.';return}
  if(r.status!=='ok'){p.textContent='주가 흐름 비교: 저장 일봉을 받지 못했습니다(서버에 KRX 일봉이 아직 없거나 로그인 필요).';return}
  holder.replaceChildren(render(doc,analyze(trades,r.bars)));
 }).catch(()=>{p.textContent='주가 흐름 비교를 계산하지 못했습니다.'});
 return holder;
}

const api={RULES,analyze,flags,render,load,section};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestTradePriceCoachV1=Object.freeze(api);
})(globalThis);
