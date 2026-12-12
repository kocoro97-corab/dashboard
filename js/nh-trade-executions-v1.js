(function(root){
'use strict';
/* NH 증권사 체결내역 가져오기 (조회 전용). 서버가 NH 일별 주문체결 조회로 읽은
 * 국내주식 체결을 미리보기로 보여 주고, 사용자가 확인하면 기존 체결 원장 저장
 * 절차(revision 확인 + 두 번 누르기)로 저장한다. 계좌번호는 받지 않으며,
 * 결과는 메모리에만 3분 둔다. 주문 기능 없음. */
const DAY=86400000,MAX_DAYS=31,MAX_TOTAL_DAYS=1096,TTL=180000;
const kstDate=t=>new Date(t+9*3600000).toISOString().slice(0,10);
const utcDate=t=>new Date(t).toISOString().slice(0,10);
function range(from,to,now=Date.now()){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(from||'')||!/^\d{4}-\d{2}-\d{2}$/.test(to||''))return '시작일과 종료일을 고르세요.';
 if(from>to)return '시작일이 종료일보다 늦습니다.';
 if(to>kstDate(now))return '종료일은 오늘(KST)까지입니다.';
 if((Date.parse(to)-Date.parse(from))/DAY+1>MAX_TOTAL_DAYS)return '한 번에 최대 3년(1,096일)까지 조회합니다.';
 return null;
}
// Long ranges are split into server-sized pieces (31 days each), oldest first.
function chunks(from,to){
 const out=[];let a=Date.parse(from+'T00:00:00Z');const end=Date.parse(to+'T00:00:00Z');
 while(a<=end){const b=Math.min(end,a+(MAX_DAYS-1)*DAY);out.push({from:utcDate(a),to:utcDate(b)});a=b+DAY}
 return out;
}
const money=(s,c)=>{if(!/^\d{1,20}$/.test(s||''))return '미확인';const n=BigInt(s);return c==='USD'?'$'+(n/100n).toLocaleString('en-US')+'.'+String(n%100n).padStart(2,'0'):n.toLocaleString('ko-KR')};
const ERR={AUTH_REQUIRED:'다시 로그인하세요.',NH_EXEC_FORBIDDEN:'증권사 체결 조회는 소유자 계정만 사용할 수 있습니다.',NH_EXEC_RANGE:'조회 기간은 오늘까지 최대 31일입니다.',NH_EXEC_DISABLED:'서버에 체결 조회 기능이 아직 배포되지 않았습니다.'};
// 체결 id 접두어로 증권사를 구분한다(원장 형식은 그대로).
const brokerOf=id=>/^nh(us|f|i)?:/.test(id||'')?'NH':/^toss:/.test(id||'')?'토스':'파일';
function mount(host,{userKey=()=>null,post,ledger=root.MYInvestTradeLedgerV1,now=Date.now,onRange=null}={}){
 const doc=host.ownerDocument,node=(t,x,c)=>{const e=doc.createElement(t);if(x!=null)e.textContent=x;if(c)e.className=c;return e};
 const box=node('section',null,'nhx-box'),style=node('style');
 style.textContent='.nhx-box{margin-top:10px;border:1px solid #2c3a52;border-radius:8px;padding:8px 10px;min-width:0}.nhx-box h3{margin:0 0 4px;font-size:14px}.nhx-box p{margin:4px 0;font-size:12px;overflow-wrap:anywhere}.nhx-row{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:flex-end}.nhx-row label{font-size:12px}.nhx-row input{max-width:100%}.nhx-row button{min-height:40px;font-weight:700}.nhx-quick button[aria-pressed=true]{background:#1f6feb;color:#fff;border-color:#1f6feb}.nhx-row button.warn{border-color:#c98a2b}.nhx-quick{display:flex;flex-wrap:wrap;gap:4px}.nhx-quick button{min-height:32px;font-size:12px;font-weight:400}.nhx-auto{display:flex;gap:4px;align-items:center}.nhx-table{overflow:auto;max-height:360px;overscroll-behavior:contain}.nhx-table table{border-collapse:collapse;font-size:12px;min-width:100%}.nhx-table td,.nhx-table th{padding:3px 6px;border-top:1px solid #22304a;white-space:nowrap;text-align:right}.nhx-table td:nth-child(2),.nhx-table th:nth-child(2){text-align:left}';
 const from=node('input'),to=node('input'),go=node('button','증권사 체결내역 조회'),stop=node('button','중지'),auto=node('input'),status=node('p','NH투자증권 일반계좌의 국내·해외주식 체결을 증권사에서 직접 조회합니다(조회 전용). 31일보다 긴 기간은 31일씩 나눠 차례로 조회합니다.'),progress=node('p'),table=node('div',null,'nhx-table'),saveBox=node('div');
 from.type=to.type='date';from.setAttribute('aria-label','증권사 조회 시작일');to.setAttribute('aria-label','증권사 조회 종료일');go.type=stop.type='button';stop.hidden=true;status.setAttribute('role','status');progress.setAttribute('aria-live','polite');
 auto.type='checkbox';auto.checked=true;auto.setAttribute('aria-label','구간마다 원장에 자동 저장');
 // 증권사 선택: NH(사용 가능), 토스(토스 허용 IP로 등록된 집 PC에서 토스 중계를 켜 둔 경우만, js/toss-local-v1.js).
 const broker=node('select');broker.setAttribute('aria-label','증권사');
 for(const [v,t] of [['NH','NH투자증권'],['TOSS','토스증권']]){const o=node('option',t);o.value=v;broker.append(o)}
 const tossLocal=()=>root.MYInvestTossLocalV1,tossReady=()=>tossLocal()?.state()==='ready';
 const TOSS_OFF='토스증권은 허용 IP로 등록된 집 PC에서 토스 중계를 켜 둔 경우에만 조회됩니다. 연결 설정은 계좌 › 일반계좌 › 조회 증권사 토스증권에서 합니다. 저장된 토스 거래내역은 아래 원장에서 어디서나 볼 수 있습니다.';
 const BROKER={NH:{action:'nhTradeExecutions',id:/^nh(us)?:/,note:'NH투자증권 일반계좌의 국내·해외주식 체결을 증권사에서 직접 조회합니다(조회 전용). 31일보다 긴 기간은 31일씩 나눠 차례로 조회합니다.'},
  TOSS:{action:'tossTradeExecutions',id:/^toss:/,note:'토스증권 계좌의 결제 완료된 매수·매도 내역을 조회합니다(조회 전용, 결제일 기준 기간). 매매일은 결제일에서 거꾸로 계산한 추정값입니다.'}};
 const today=kstDate(now());to.value=today;from.value=kstDate(now()-6*DAY);
 const lb=node('label','증권사 ');lb.append(broker);
 const lf=node('label','시작일 '),lt=node('label','종료일 '),la=node('label',null,'nhx-auto');lf.append(from);lt.append(to);la.append(auto,doc.createTextNode('구간마다 원장에 자동 저장'));
 const quick=node('div',null,'nhx-quick');
 // 기간 버튼: 이 상자의 시작일·종료일을 채우고 눌린 버튼을 표시하며, 위 원장 조회 기간에도 같은 기간을 넣는다(onRange).
 const presets=[];
 const mark=()=>{for(const [b,d] of presets){const on=from.value===kstDate(now()-(d-1)*DAY)&&to.value===kstDate(now());b.setAttribute('aria-pressed',on?'true':'false')}};
 for(const [label,days] of [['1주',7],['1개월',30],['3개월',91],['6개월',182],['1년',365],['3년',1096]]){const b=node('button',label);b.type='button';b.setAttribute('aria-pressed','false');b.addEventListener('click',()=>{to.value=kstDate(now());from.value=kstDate(now()-(days-1)*DAY);disarm();if(typeof onRange==='function')onRange(from.value,to.value)});presets.push([b,days]);quick.append(b)}
 const line=node('div',null,'nhx-row');line.append(lb,lf,lt,quick,la,go,stop);
 box.append(style,node('h3','증권사 체결내역 가져오기'),line,status,progress,table,saveBox,node('p','국내는 일별 주문체결 조회라 수수료·세금이 비어 있고, 해외는 일별 거래내역에서 미국 달러 체결과 해외 수수료·세금을 가져옵니다. 소수점 주식과 달러 외 통화는 제외됩니다. 이미 저장된 체결은 건너뛰고, 잘못 저장하면 아래 업로드 기록에서 구간별로 되돌릴 수 있습니다.'));
 host.append(box);
 let serial=0,closed=false,card=null,timer=null,armed=false,running=false;
 const clear=()=>{card?.destroy();card=null;clearTimeout(timer);table.replaceChildren();progress.textContent=''};
 const label=()=>{const pieces=range(from.value,to.value,now())?0:chunks(from.value,to.value).length;return pieces>1?'증권사 체결내역 조회 ('+pieces+'구간)':'증권사 체결내역 조회'};
 function disarm(){mark();if(running)return;armed=false;go.classList.remove('warn');go.textContent=label();
  const b=broker.value,off=b==='TOSS'&&!tossReady();go.disabled=off;
  status.textContent=off?TOSS_OFF:BROKER[b].note}
 for(const el of [from,to,auto,broker])el.addEventListener('change',disarm);
 broker.addEventListener('change',()=>{if(broker.value==='TOSS')tossLocal()?.probe?.()});
 const unsub=tossLocal()?.subscribe?.(()=>disarm())||(()=>{});
 function render(rows){
  const t=node('table'),h=node('tr');for(const x of ['증권사','일자','종목','매매','수량','평균단가','체결금액'])h.append(node('th',x));t.append(h);
  for(const r of rows.slice(-200).reverse()){const tr=node('tr');for(const x of [brokerOf(r.id),r.date?r.date.slice(0,4)+'/'+r.date.slice(4,6)+'/'+r.date.slice(6,8):'-',(r.name||'')+' '+r.listingId.replace(/^(KR|US):/,''),r.side==='BUY'?'매수':'매도',String(r.quantity),money(r.priceMinor,r.currency),money(r.grossMinor,r.currency)])tr.append(node('td',x));t.append(tr)}
  table.replaceChildren(t);if(rows.length>200)table.append(node('p','표에는 최근 200건만 보입니다. 전체 '+rows.length+'건.'));
 }
 async function run(){
  if(closed||running)return;const bad=range(from.value,to.value,now());if(bad){status.textContent=bad;return}
  const u=userKey();if(!u){status.textContent='로그인이 필요합니다.';return}
  const isToss=broker.value==='TOSS',send=isToss?(_,args)=>tossLocal().tradeExecutions(args):post||(typeof extPost==='function'?extPost:root.extPost);if(typeof send!=='function'){status.textContent='서버 연결 모듈이 없습니다.';return}
  const b=BROKER[broker.value];if(isToss&&!tossReady()){disarm();return}
  const parts=chunks(from.value,to.value),save=auto.checked&&!!ledger?.save;
  // Automatic saving writes to the server ledger: ask once for the whole run.
  if(save&&!armed){armed=true;go.classList.add('warn');go.textContent='조회·저장 시작 확인 ('+parts.length+'구간)';status.textContent=from.value+' ~ '+to.value+'을 '+parts.length+'구간으로 나눠 조회하고 구간마다 원장에 저장합니다. 맞으면 한 번 더 누르세요.';return}
  armed=false;go.classList.remove('warn');
  const ticket=++serial;clear();running=true;go.disabled=true;stop.hidden=false;stop.disabled=false;
  const all=[],seen=new Set();let added=0,skipped=0,conflicts=[],excluded=0,overseas=0,partial=false,done=0;const notices=new Set();
  const live=()=>!closed&&ticket===serial&&u===userKey();
  try{
   for(const part of parts){
    if(!live())return;
    status.textContent='조회 중 '+(done+1)+'/'+parts.length+'구간 · '+part.from+' ~ '+part.to+(save?' · 저장 추가 '+added+'건':'')+(isToss?'':' · 국내는 하루씩 조회해 구간마다 수십 초 걸립니다');
    const v=await send(b.action,{from:part.from,to:part.to});
    if(!live())return;
    if(!v||v.success!==true){status.textContent=(done?done+'구간까지 완료 후 ':'')+'조회 실패 ('+part.from+' ~ '+part.to+') · '+(ERR[v?.code]||String(v?.message||'서버가 요청을 처리하지 못했습니다.').slice(0,120));break}
    if(v.schemaVersion!==1||!Array.isArray(v.rows))throw Error('FORMAT');
    const rows=v.rows.filter(r=>r&&typeof r.id==='string'&&b.id.test(r.id)&&!seen.has(r.id));rows.forEach(r=>seen.add(r.id));
    excluded+=Number(v.skipped)||0;overseas+=Number(v.overseas)||0;partial=partial||!!v.partial;if(Array.isArray(v.notices))v.notices.slice(0,3).forEach(x=>notices.add(String(x)));
    if(save&&rows.length){
     const r=await ledger.save(rows.map(({name,date,...x})=>x));
     if(!live())return;added+=r.added;skipped+=r.skipped+(r.crossSkipped||0);if(r.conflicts?.length)conflicts.push(...r.conflicts);
    }
    all.push(...rows);done++;
    progress.textContent='완료 '+done+'/'+parts.length+'구간 · 체결 '+all.length+'건'+(overseas?' (해외 '+overseas+'건)':'')+(save?' · 원장 추가 '+added+'건 · 이미 있음 '+skipped+'건':'');
    if(all.length)render(all);
    if(stop.disabled&&done<parts.length){status.textContent=done+'/'+parts.length+'구간에서 중지했습니다. 마지막 완료 구간 '+part.from+' ~ '+part.to+'.';break}
   }
   if(done===parts.length)status.textContent=from.value+' ~ '+to.value+' 조회 완료 · '+parts.length+'구간 · 체결 '+all.length+'건'+(save?' · 원장 추가 '+added+'건, 이미 있던 '+skipped+'건 건너뜀(파일로 올린 같은 거래 포함)':'')+(conflicts.length?' · 파일로 올린 거래와 수량이 달라 저장하지 않은 묶음 '+conflicts.length+'개('+conflicts.slice(0,3).map(c=>c.day+' '+c.listingId.replace(/^(KR|US):/,'')+' '+c.qty+'주/기존 '+c.existingQty+'주').join(', ')+') 확인 필요':'')+(excluded?' · 미체결·취소 등 '+excluded+'건 제외':'')+(partial?' · 일부 날짜는 연속조회 제한으로 덜 받았을 수 있음':'')+(notices.size?' · '+[...notices].slice(0,3).join(', '):'');
   if(!save&&all.length&&ledger?.mountSave){
    const result={items:all.map(r=>({status:'review-required',errors:[],normalized:r}))},until=now()+TTL;
    card=ledger.mountSave(saveBox,result,{valid:()=>live()&&now()<until});
    timer=setTimeout(()=>{if(ticket===serial){clear();status.textContent='조회 결과 표시 시간(3분)이 지났습니다. 다시 조회하세요.'}},TTL);
   }
  }catch(e){if(live())status.textContent=(done?done+'구간까지 완료 후 ':'')+(e&&/LEDGER|원장|저장/.test(String(e.message))?'원장 저장 실패 · '+String(e.message).slice(0,100):'증권사 응답 형식을 확인하지 못했습니다.')}
  finally{if(ticket===serial){running=false;go.disabled=false;stop.hidden=true;go.textContent=label()}}
 }
 const halt=()=>{stop.disabled=true;status.textContent='현재 구간을 마치면 멈춥니다…'};
 go.addEventListener('click',run);stop.addEventListener('click',halt);
 return {run,destroy(){unsub();closed=true;serial++;clear();go.removeEventListener('click',run);stop.removeEventListener('click',halt);box.remove()}};
}
const api=Object.freeze({mount,range,chunks,brokerOf,MAX_DAYS,MAX_TOTAL_DAYS});
root.MYInvestNhTradeExecutionsV1=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
