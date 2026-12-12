(function(root){
'use strict';
/* NH 증권사 체결내역 가져오기 (조회 전용). 서버가 NH 일별 주문체결 조회로 읽은
 * 국내주식 체결을 미리보기로 보여 주고, 사용자가 확인하면 기존 체결 원장 저장
 * 절차(revision 확인 + 두 번 누르기)로 저장한다. 계좌번호는 받지 않으며,
 * 결과는 메모리에만 3분 둔다. 주문 기능 없음. */
const DAY=86400000,MAX_DAYS=31,TTL=180000;
const kstDate=t=>new Date(t+9*3600000).toISOString().slice(0,10);
function range(from,to,now=Date.now()){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(from||'')||!/^\d{4}-\d{2}-\d{2}$/.test(to||''))return '시작일과 종료일을 고르세요.';
 if(from>to)return '시작일이 종료일보다 늦습니다.';
 if(to>kstDate(now))return '종료일은 오늘(KST)까지입니다.';
 if((Date.parse(to)-Date.parse(from))/DAY+1>MAX_DAYS)return '한 번에 최대 31일까지 조회합니다.';
 return null;
}
const money=(s,c)=>{if(!/^\d{1,20}$/.test(s||''))return '미확인';const n=BigInt(s);return c==='USD'?'$'+(n/100n).toLocaleString('en-US')+'.'+String(n%100n).padStart(2,'0'):n.toLocaleString('ko-KR')};
const ERR={AUTH_REQUIRED:'다시 로그인하세요.',NH_EXEC_FORBIDDEN:'증권사 체결 조회는 소유자 계정만 사용할 수 있습니다.',NH_EXEC_RANGE:'조회 기간은 오늘까지 최대 31일입니다.',NH_EXEC_DISABLED:'서버에 체결 조회 기능이 아직 배포되지 않았습니다.'};
function mount(host,{userKey=()=>null,post,ledger=root.MYInvestTradeLedgerV1,now=Date.now}={}){
 const doc=host.ownerDocument,node=(t,x,c)=>{const e=doc.createElement(t);if(x!=null)e.textContent=x;if(c)e.className=c;return e};
 const box=node('section',null,'nhx-box'),style=node('style');
 style.textContent='.nhx-box{margin-top:10px;border:1px solid #2c3a52;border-radius:8px;padding:8px 10px;min-width:0}.nhx-box h3{margin:0 0 4px;font-size:14px}.nhx-box p{margin:4px 0;font-size:12px;overflow-wrap:anywhere}.nhx-row{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:flex-end}.nhx-row label{font-size:12px}.nhx-row input{max-width:100%}.nhx-row button{min-height:40px;font-weight:700}.nhx-table{overflow-x:auto}.nhx-table table{border-collapse:collapse;font-size:12px;min-width:100%}.nhx-table td,.nhx-table th{padding:3px 6px;border-top:1px solid #22304a;white-space:nowrap;text-align:right}.nhx-table td:nth-child(2),.nhx-table th:nth-child(2){text-align:left}';
 const from=node('input'),to=node('input'),go=node('button','증권사 체결내역 조회'),status=node('p','NH투자증권 일반계좌의 국내·해외주식 체결을 증권사에서 직접 조회합니다(조회 전용). 결과를 확인한 뒤 원장에 저장할 수 있습니다.'),table=node('div',null,'nhx-table'),saveBox=node('div');
 from.type=to.type='date';from.setAttribute('aria-label','증권사 조회 시작일');to.setAttribute('aria-label','증권사 조회 종료일');go.type='button';status.setAttribute('role','status');
 const today=kstDate(now());to.value=today;from.value=kstDate(now()-6*DAY);
 const lf=node('label','시작일 '),lt=node('label','종료일 ');lf.append(from);lt.append(to);
 const line=node('div',null,'nhx-row');line.append(lf,lt,go);
 box.append(style,node('h3','증권사 체결내역 가져오기 (NH 국내·해외주식)'),line,status,table,saveBox,node('p','국내는 일별 주문체결 조회라 수수료·세금이 비어 있고, 해외는 일별 거래내역에서 미국 달러 체결과 해외 수수료·세금을 가져옵니다. 소수점 주식과 달러 외 통화는 제외됩니다.'));
 host.append(box);
 let serial=0,closed=false,card=null,timer=null;
 const clear=()=>{card?.destroy();card=null;clearTimeout(timer);table.replaceChildren()};
 async function run(){
  if(closed)return;const bad=range(from.value,to.value,now());if(bad){status.textContent=bad;return}
  const u=userKey();if(!u){status.textContent='로그인이 필요합니다.';return}
  const send=post||(typeof extPost==='function'?extPost:root.extPost);if(typeof send!=='function'){status.textContent='서버 연결 모듈이 없습니다.';return}
  const ticket=++serial;clear();go.disabled=true;status.textContent='증권사 체결 조회 중… (국내는 하루씩 조회해 수십 초 걸릴 수 있습니다)';
  try{
   const v=await send('nhTradeExecutions',{from:from.value,to:to.value});
   if(closed||ticket!==serial||u!==userKey())return;
   if(!v||v.success!==true){status.textContent='조회 실패 · '+(ERR[v?.code]||String(v?.message||'서버가 요청을 처리하지 못했습니다.').slice(0,120));return}
   if(v.schemaVersion!==1||!Array.isArray(v.rows))throw Error('FORMAT');
   const rows=v.rows.filter(r=>r&&typeof r.id==='string'&&/^nh(us)?:/.test(r.id));
   status.textContent=v.from+' ~ '+v.to+' · 계좌 '+v.accounts+'개 · 영업일 '+v.days+'일 · 체결 '+rows.length+'건'+(v.overseas?' (해외 '+v.overseas+'건)':'')+(v.skipped?' · 미체결·취소 '+v.skipped+'건 제외':'')+(v.partial?' · 일부만 조회됨(연속조회 제한)':'')+(Array.isArray(v.notices)&&v.notices.length?' · '+v.notices.slice(0,3).map(String).join(', '):'');
   if(!rows.length)return;
   const t=node('table'),h=node('tr');for(const x of ['일자','종목','매매','수량','평균단가','체결금액'])h.append(node('th',x));t.append(h);
   for(const r of rows.slice(0,200)){const tr=node('tr');for(const x of [r.date?r.date.slice(4,6)+'/'+r.date.slice(6,8):'-',(r.name||'')+' '+r.listingId.replace(/^(KR|US):/,''),r.side==='BUY'?'매수':'매도',String(r.quantity),money(r.priceMinor,r.currency),money(r.grossMinor,r.currency)])tr.append(node('td',x));t.append(tr)}
   table.append(t);if(rows.length>200)table.append(node('p','표에는 앞 200건만 보입니다. 저장은 전체 '+rows.length+'건 대상입니다.'));
   if(ledger?.mountSave){
    const result={items:rows.map(r=>({status:'review-required',errors:[],normalized:r}))},until=now()+TTL;
    card=ledger.mountSave(saveBox,result,{valid:()=>!closed&&ticket===serial&&u===userKey()&&now()<until});
    timer=setTimeout(()=>{if(ticket===serial){clear();status.textContent='조회 결과 표시 시간(3분)이 지났습니다. 다시 조회하세요.'}},TTL);
   }
  }catch{if(!closed&&ticket===serial)status.textContent='증권사 응답 형식을 확인하지 못했습니다.'}
  finally{if(ticket===serial)go.disabled=false}
 }
 go.addEventListener('click',run);
 return {run,destroy(){closed=true;serial++;clear();go.removeEventListener('click',run);box.remove()}};
}
const api=Object.freeze({mount,range,MAX_DAYS});
root.MYInvestNhTradeExecutionsV1=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
