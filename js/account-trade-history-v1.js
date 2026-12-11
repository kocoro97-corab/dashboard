(function(root){
'use strict';
// Authenticated host supplies read/currentKey/subscribe. No endpoint guessing,
// automatic collection, browser persistence, or order operations.
const amount=(s,c)=>{
 if(s===null)return '미확인';if(typeof s!=='string'||!/^\d{1,20}$/.test(s))throw Error('AMOUNT');
 const n=BigInt(s);return c==='USD'?(n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0'):n.toString();
};
function create({host,context,source=root.MYInvestTradeHistorySourceV1,now=Date.now}){
 let serial=0,key=null,revision,offset=0,next=null,expires=0,timer=null,closed=false;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const title=node('h2','거래내역'),status=node('p','거래내역 연결 상태를 확인하세요.'),body=node('div'),actions=node('div'),refresh=node('button','저장 거래내역 조회'),more=node('button','다음 페이지');
 status.setAttribute('role','status');body.style.overflowX='auto';more.disabled=true;
 const coach=node('a','투자코치 보기');coach.href='#/coach';
 actions.append(refresh,more,coach);host.replaceChildren(title,status,actions,body,node('p','매매단가는 원본 계약 확인 전 미확인입니다. 거래금액을 나누어 체결단가를 만들지 않습니다. CSV·엑셀은 증권사 공식 내역의 열·단위·종목·비용·정정 규칙을 검토한 뒤 연결하며, 현재 자동 저장하지 않습니다.'));
 const current=()=>{const k=context.authenticated()&&typeof source?.read==='function'&&typeof source?.subscribe==='function'&&typeof source?.currentKey==='function'?source.currentKey():null;return typeof k==='string'&&k.length>0&&k.length<=256?k:null;};
 const clear=message=>{serial++;clearTimeout(timer);body.replaceChildren();revision=undefined;offset=0;next=null;expires=0;more.disabled=true;status.textContent=message;};
 function check(){
  const k=current();if(k!==key||!k){key=k;clear(k?'현재 계좌의 저장 거래내역을 조회하세요.':'인증된 거래내역 연결이 없습니다.');}
  if(expires&&expires<=now())clear('표시 유효기간이 지났습니다. 다시 조회하세요.');
  refresh.disabled=!k||typeof source?.read!=='function';return !!k;
 }
 async function load(at=0){
  if(closed||!check()||typeof source?.read!=='function')return;
  const ticket=++serial,k=key;clearTimeout(timer);body.replaceChildren();more.disabled=true;status.textContent='저장 거래내역 조회 중…';
  try{
   const v=await source.read({offset:at,pageSize:25,...(at?{revision}:{})});
   if(closed||ticket!==serial||current()!==k){check();return;}
   if(v?.status!=='ready'){clear(v?.reason==='REVISION_CHANGED'?'거래내역이 변경되었습니다. 첫 페이지부터 다시 조회하세요.':'검증된 거래내역을 읽을 수 없습니다.');return;}
   if(v.schemaVersion!==1||!/^[a-f0-9]{64}$/.test(v.revision)||!Number.isSafeInteger(v.total)||v.total<at||!Array.isArray(v.rows)||v.rows.length!==Math.min(25,v.total-at)||!Number.isSafeInteger(v.asOf)||v.asOf>now()||!Number.isSafeInteger(v.expiresAt)||v.expiresAt<=now()||v.expiresAt>v.asOf+30000||at&&v.revision!==revision||v.nextOffset!==(at+v.rows.length<v.total?at+v.rows.length:null))throw Error('PAGE');
   const table=node('table'),head=node('tr');
   for(const t of ['체결번호','거래시각(KST)','종목','매매','수량','단가','거래금액','수수료','세금','통화'])head.append(node('th',t));table.append(head);
   for(const r of v.rows){
    if(!/^[A-Za-z0-9._:-]{1,128}$/.test(r.id)||!/^[A-Za-z0-9._:-]{1,128}$/.test(r.listingId)||!['BUY','SELL'].includes(r.side)||!['KRW','USD'].includes(r.currency)||!Number.isSafeInteger(r.quantity)||r.quantity<1||!Number.isSafeInteger(r.at)||r.at<0||r.at>v.asOf||r.priceMinor!==null)throw Error('ROW');
    const tr=node('tr');for(const t of [r.id,new Date(r.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),r.listingId,r.side==='BUY'?'매수':'매도',String(r.quantity),'미확인',amount(r.grossMinor,r.currency),amount(r.feeMinor,r.currency),amount(r.taxMinor,r.currency),r.currency])tr.append(node('td',t));table.append(tr);
   }
   body.replaceChildren(table);revision=v.revision;offset=at;next=v.nextOffset;expires=v.expiresAt;more.disabled=next===null;
   status.textContent=v.total===0?'검증된 조회 범위에 체결내역이 없습니다.':'현재 계좌 · 전체 '+v.total+'건 중 '+(offset+1)+'~'+(offset+v.rows.length)+'건 · 정정 반영 원장 기준';
   timer=setTimeout(()=>{if(!closed)clear('표시 유효기간이 지났습니다. 다시 조회하세요.');},Math.max(0,expires-now()));
  }catch{if(!closed&&ticket===serial)clear('거래내역 형식 또는 연결 확인에 실패했습니다.');}
 }
 const first=()=>load(),advance=()=>next===null?undefined:load(next);
 refresh.addEventListener('click',first);more.addEventListener('click',advance);
 const unsubscribe=typeof source?.subscribe==='function'?source.subscribe(check):null;check();
 return Object.freeze({check,destroy(){closed=true;serial++;clearTimeout(timer);if(typeof unsubscribe==='function')unsubscribe();refresh.removeEventListener('click',first);more.removeEventListener('click',advance);body.replaceChildren();}});
}
root.MYInvestAccountTradeHistoryV1=Object.freeze({create});
})(globalThis);
