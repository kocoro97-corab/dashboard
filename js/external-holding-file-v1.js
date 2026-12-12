(function(root){
'use strict';
/* 외부계좌(ISA·연금·IRP·다른 증권사) 입력 창에 "잔고 파일 업로드"를 덧붙인다.
 * 증권사 잔고 파일(CSV·XLSX, 예: NH 나무 잔고)을 js/broker-trade-file-v1.js로 읽어 국내 보유종목 후보를 만들고,
 * 기존 extImport 절차(추가·변경·중복을 보여 주고 확인 → 되돌리기 지점 저장)로 임시 목록에 넣는다.
 * 실제 저장은 기존 "인식자료 저장" 버튼이 한다. 파일은 브라우저 안에서만 읽고 보내지 않는다. */
const doc=root.document;
function mount(){
 const after=doc?.getElementById('externalUploadBtn');if(!after||doc.getElementById('externalHoldingFile'))return;
 const label=doc.createElement('label'),input=doc.createElement('input'),button=doc.createElement('button');
 label.append('잔고 파일 업로드(CSV·XLSX, ISA·연금·IRP·다른 증권사)',doc.createElement('br'),input);input.type='file';input.id='externalHoldingFile';input.accept='.csv,.tsv,.xlsx,.xls,.htm,.html';input.style.maxWidth='100%';
 button.type='button';button.id='externalHoldingFileBtn';button.textContent='잔고 파일 반영';
 after.after(label,button);
 button.addEventListener('click',async()=>{
  const progress=doc.getElementById('externalOcrProgress'),say=t=>{if(progress)progress.textContent=t};
  const B=root.MYInvestBrokerTradeFileV1,file=input.files?.[0];
  if(!B||typeof root.extImport!=='function'){say('잔고 파일 기능을 불러오지 못했습니다.');return}
  if(!file){say('잔고 파일을 고르세요.');return}
  button.disabled=true;
  try{
   const r=await B.readRows(new Uint8Array(await file.arrayBuffer()),file.name),{holdings,stats}=B.convertHoldings(r.rows);
   if(stats.missing.length){say('잔고 파일에서 '+stats.missing.map(k=>({name:'종목',qty:'잔고수량',avg:'매입가·매입금액'})[k]).join('·')+' 열을 찾지 못했습니다.');return}
   if(!holdings.length){say('국내 보유종목을 찾지 못했습니다.'+(stats.foreign?' 해외 '+stats.foreign+'개는 아직 지원하지 않습니다.':''));return}
   const type=root.ExternalAccountUI?.inputType?root.ExternalAccountUI.inputType():(doc.getElementById('externalAccountType')?.value==='BROKER'?'GENERAL':doc.getElementById('externalAccountType')?.value);
   // NH 일반계좌 잔고는 계좌 연결(API)로 들어오므로 여기에 또 넣으면 통합보유종목에 두 번 잡힌다.
   if(type==='GENERAL'&&root.confirm&&!root.confirm('다른 증권사 계좌로 올립니다. NH 일반종합계좌 잔고는 계좌 연결로 자동 반영되니, 그 잔고 파일이면 취소하세요. 계속할까요?'))return;
   const rows=holdings.map(h=>({accountType:type,code:h.code,name:h.name,quantity:h.quantity,avgPrice:h.avgPrice,source:'file'}));
   root.ExternalCore?.validate?.(rows);
   if(!root.extImport(rows))return;
   if(typeof root.extResolveCodes==='function')root.extResolveCodes();
   if(typeof root.renderExternalAssets==='function')root.renderExternalAssets();
   if(typeof root.showExternalSaveButton==='function')root.showExternalSaveButton();
   say(r.encoding+' 잔고 파일 · 국내 '+holdings.length+'종목 후보'+(stats.merged?'(현금·대여 등 '+stats.merged+'줄 합침)':'')+(stats.foreign?' · 해외 '+stats.foreign+'줄 제외':'')+(stats.bad?' · 형식 오류 '+stats.bad+'줄':'')+'. 표에서 수량·평균매입가를 확인한 뒤 "인식자료 저장"을 누르세요.');
  }catch(e){say('잔고 파일 읽기 실패 · '+(B.MESSAGES[e?.code||e?.message]||String(e?.message||'').slice(0,120)))}
  finally{button.disabled=false;input.value=''}
 });
}
if(doc){if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',mount);else mount()}
root.MYInvestExternalHoldingFileV1=Object.freeze({mount});
})(globalThis);
