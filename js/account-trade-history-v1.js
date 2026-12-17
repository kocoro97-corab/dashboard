(function(root){
'use strict';
// Authenticated host supplies read/currentKey/subscribe. No endpoint guessing,
// automatic collection, browser persistence, or order operations.
const amount=(s,c)=>{
 if(s===null)return '미확인';if(typeof s!=='string'||!/^\d{1,20}$/.test(s))throw Error('AMOUNT');
 const n=BigInt(s);return c==='USD'?(n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0'):n.toString();
};
function create({host,context,source=root.MYInvestTradeHistorySourceV1,now=Date.now}){
 let serial=0,key=null,revision,offset=0,next=null,expires=0,timer=null,closed=false,lastUserKey,previewSerial=0,previewTimer=null,previewTable=null,previewBytes=null,previewExpires=0;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const scrollBox=t=>{const w=document.createElement('div');w.className='tw account-table-scroll';w.tabIndex=0;w.setAttribute('role','region');w.setAttribute('aria-label','거래내역 표, 옆으로 밀어 더 보기');w.append(t);return w;};
 const title=node('h2','거래내역'),status=node('p','거래내역 연결 상태를 확인하세요.'),body=node('div'),actions=node('div'),refresh=node('button','저장 거래내역 조회'),more=node('button','다음 페이지');
 status.setAttribute('role','status');body.style.overflowX='auto';more.disabled=true;
 const coach=node('a','투자코치 보기');coach.href='#/coach';
 const filters=node('fieldset'),legend=node('legend','조회 필터 · 날짜는 KST 기준');filters.style.minWidth='0';filters.append(legend);
 const input=(type,label)=>{const wrap=node('label',label+' '),el=node('input');el.type=type;el.setAttribute('aria-label',label);wrap.append(el);filters.append(wrap);return el;};
 const choose=(label,options)=>{const wrap=node('label',label+' '),el=node('select');el.setAttribute('aria-label',label);for(const [v,t] of options){const o=node('option',t);o.value=v;el.append(o);}wrap.append(el);filters.append(wrap);return el;};
 const from=input('date','조회 시작일'),to=input('date','조회 종료일'),side=choose('매매 구분',[['ANY','전체'],['BUY','매수'],['SELL','매도']]),market=choose('시장 구분',[['ANY','전체'],['KR','국내'],['US','해외']]),listing=input('text','정확한 종목 식별자');listing.maxLength=128;
 // Query button sits to the right of the period/type filters (wraps below on narrow screens).
 const bar=node('div');bar.style.cssText='display:flex;flex-wrap:wrap;align-items:flex-end;gap:6px 10px;min-width:0';filters.style.cssText+='flex:1 1 420px;display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;margin:0';refresh.style.cssText='flex:0 0 auto;min-height:40px;font-weight:700';bar.append(filters,refresh);
 actions.append(more,coach);host.replaceChildren(title,status,bar,actions,body,node('p','체결단가는 원본 계약 확인 전 미확인입니다. 거래금액을 나누어 체결단가를 만들지 않습니다. 체결 원장과 계좌 평가손익·모의/백테스트 성과는 구분합니다.'));
 const preview=node('section'),fileInput=node('input'),previewStatus=node('p','공식 거래내역 파일을 계좌와 출처를 확인한 뒤 검토하세요. 원천 미검증 자료는 저장·분석하지 않습니다.'),mappingBox=node('div'),previewBody=node('div'),reviewButton=node('button','파일 검증·미리보기'),sheet=node('select'),unit=node('select'),buy=node('input'),sell=node('input');
 previewBody.style.overflowX='auto';fileInput.type='file';fileInput.accept='.csv,.tsv,.xlsx';fileInput.setAttribute('aria-label','공식 거래내역 파일');sheet.setAttribute('aria-label','엑셀 시트');sheet.hidden=true;
 fileInput.style.maxWidth='100%';for(const el of [buy,sell,unit,sheet])el.style.maxWidth='100%';
 for(const [v,t] of [['','금액 단위 선택'],['major','원·달러 단위'],['minor','원·센트 최소단위']]){const o=node('option',t);o.value=v;unit.append(o);}unit.setAttribute('aria-label','입력 금액 단위');
 buy.value='BUY';buy.setAttribute('aria-label','파일 매수 표시값');sell.value='SELL';sell.setAttribute('aria-label','파일 매도 표시값');reviewButton.disabled=true;
 // 증권사 원본 파일(NH 등) 읽기와 계좌 구분: js/broker-trade-file-v1.js. 파일에 계좌 정보가 없어 사용자가 고른다.
 const BF=root.MYInvestBrokerTradeFileV1,format=node('select'),account=node('select');let brokerRows=null;
 for(const [v,t] of [['broker','증권사 원본 파일(NH 등)'],['standard','표준 형식(열 직접 연결)']]){const o=node('option',t);o.value=v;format.append(o)}
 if(!BF)format.value='standard',format.disabled=true;format.setAttribute('aria-label','파일 형식');format.style.maxWidth='100%';
 for(const [v,t] of (BF?.ACCOUNTS||[['gen','일반종합']])){const o=node('option',t);o.value=v;account.append(o)}account.setAttribute('aria-label','계좌 구분');account.style.maxWidth='100%';
 const pick=node('div');pick.style.cssText='display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;margin:4px 0';
 const lfmt=node('label','파일 형식 '),lacc=node('label','계좌 구분 ');lfmt.append(format);lacc.append(account);pick.append(lfmt,lacc);
 fileInput.accept='.csv,.tsv,.xlsx,.xls,.htm,.html';
 // 매매목록 캡처 이미지(js/trade-image-v1.js): 브라우저 안에서 글자 인식 → 같은 검토·저장 절차.
 const TI=root.MYInvestTradeImageV1,imgInput=node('input'),imgButton=node('button','캡처 인식');imgInput.type='file';imgInput.accept='image/*';imgInput.multiple=true;imgInput.setAttribute('aria-label','매매목록 캡처 이미지');imgInput.style.maxWidth='100%';imgButton.type='button';
 const limg=node('label','매매목록 캡처 이미지 ');limg.append(imgInput);if(TI)pick.append(limg,imgButton);
 preview.append(node('h3','공식 CSV·엑셀 검토'),pick,previewStatus,fileInput,sheet,unit,node('label','매수 표시값 '),buy,node('label','매도 표시값 '),sell,mappingBox,reviewButton,previewBody);const nhBox=node('div');host.append(nhBox,preview);
 const ledger=root.MYInvestTradeLedgerV1,saveBox=node('div'),ledgerBox=node('div');preview.append(saveBox);host.append(ledgerBox);
 const ledgerPanel=ledger&&source===ledger.source?ledger.mountPanel(ledgerBox,{enabled:()=>!!current()}):null;
 // Broker-side inquiry (NH domestic executions) sits above the file import; same save flow.
 const nhPanel=ledger&&source===ledger.source&&root.MYInvestNhTradeExecutionsV1?root.MYInvestNhTradeExecutionsV1.mount(nhBox,{userKey:()=>userKey(),ledger,onRange:(a,b)=>{from.value=a;to.value=b;clear('증권사 조회 기간과 같은 기간으로 맞췄습니다. 저장 거래내역 조회를 누르면 이 기간의 원장을 봅니다.')}}):null;let saveCard=null;
 const userKey=()=>{try{return context.authenticated()?(typeof LS==='function'?LS('invest_session_token'):source?.currentKey?.()??null):null;}catch{return null;}};
 const clearPreview=()=>{brokerRows=null;mappingBox.hidden=false;saveCard?.destroy();saveCard=null;previewSerial++;clearTimeout(previewTimer);previewTable=null;previewBytes=null;previewExpires=0;fileInput.value='';mappingBox.replaceChildren();previewBody.replaceChildren();sheet.replaceChildren();sheet.hidden=true;unit.value='';buy.value='BUY';sell.value='SELL';reviewButton.disabled=true;previewStatus.textContent='공식 파일 검토본 없음 · 원천·계좌·기초잔고 확인 전 저장 및 성과 분석 금지';};
 const current=()=>{const k=context.authenticated()&&typeof source?.read==='function'&&typeof source?.subscribe==='function'&&typeof source?.currentKey==='function'?source.currentKey():null;return typeof k==='string'&&k.length>0&&k.length<=256?k:null;};
 const clear=message=>{serial++;clearTimeout(timer);body.replaceChildren();revision=undefined;offset=0;next=null;expires=0;more.disabled=true;status.textContent=message;};
 function check(){
  const k=current(),u=userKey();if(k!==key||lastUserKey!==u||!u){key=k;lastUserKey=u;clear(k?'현재 계좌의 저장 거래내역을 조회하세요.':'인증된 거래내역 연결이 없습니다.');clearPreview();from.value='';to.value='';listing.value='';side.value='ANY';market.value='ANY';}
  if(previewExpires&&previewExpires<=now())clearPreview();
  if(expires&&expires<=now())clear('표시 유효기간이 지났습니다. 다시 조회하세요.');
  refresh.disabled=!k||typeof source?.read!=='function';fileInput.disabled=!u||!root.MYInvestOfficialTradeFileV1;return !!k;
 }
 async function load(at=0){
  if(closed||!check()||typeof source?.read!=='function')return;
  const ticket=++serial,k=key;clearTimeout(timer);body.replaceChildren();more.disabled=true;status.textContent='저장 거래내역 조회 중…';
  try{
   const query={from:from.value?Date.parse(from.value+'T00:00:00+09:00'):0,to:to.value?Date.parse(to.value+'T00:00:00+09:00')+86400000:8640000000000000,side:side.value,market:market.value,listingId:listing.value.trim()};
   const v=await source.read({offset:at,pageSize:25,filters:query,...(at?{revision}:{})});
   if(closed||ticket!==serial||current()!==k){check();return;}
   if(v?.status!=='ready'){clear(v?.reason==='REVISION_CHANGED'?'거래내역이 변경되었습니다. 첫 페이지부터 다시 조회하세요.':'검증된 거래내역을 읽을 수 없습니다.');return;}
   if(v.schemaVersion!==1||!/^[a-f0-9]{64}$/.test(v.revision)||!Number.isSafeInteger(v.total)||v.total<at||!Array.isArray(v.rows)||v.rows.length!==Math.min(25,v.total-at)||!Number.isSafeInteger(v.asOf)||v.asOf>now()||!Number.isSafeInteger(v.expiresAt)||v.expiresAt<=now()||v.expiresAt>v.asOf+30000||at&&v.revision!==revision||v.nextOffset!==(at+v.rows.length<v.total?at+v.rows.length:null))throw Error('PAGE');
   // 머리글은 thead에 둔다: 화면이 좁아 표를 카드로 바꿀 때 머리글 줄이 카드 하나로 보이지 않게.
   // 열이 많아도 카드로 바꾸지 않고 한 줄씩 두고, 화면보다 넓으면 옆으로 밀어 본다(keep-rows + 가로 스크롤 틀).
   const table=node('table'),thead=node('thead'),tbody=node('tbody'),head=node('tr'),cols=['증권사','계좌','체결번호','거래시각(KST)','종목','매매','수량','단가','거래금액','수수료','세금','통화'];
   table.className='keep-rows';for(const t of cols)head.append(node('th',t));thead.append(head);table.append(thead,tbody);
   for(const r of v.rows){
    if(!/^[A-Za-z0-9._:-]{1,128}$/.test(r.id)||!/^[A-Za-z0-9._:-]{1,128}$/.test(r.listingId)||!['BUY','SELL'].includes(r.side)||!['KRW','USD'].includes(r.currency)||!Number.isSafeInteger(r.quantity)||r.quantity<1||!Number.isSafeInteger(r.at)||r.at<0||r.at>v.asOf||r.priceMinor!==null)throw Error('ROW');
    const tr=node('tr');for(const t of [/^nh(us|f|i)?:/.test(r.id)?(/^nhi:/.test(r.id)?'NH 이미지':/^nhf:/.test(r.id)?'NH 파일':'NH 조회'):/^toss:/.test(r.id)?'토스':'파일',BF?.accountOf(r.id)||'-',r.id,new Date(r.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),r.listingId,r.side==='BUY'?'매수':'매도',String(r.quantity),'미확인',amount(r.grossMinor,r.currency),amount(r.feeMinor,r.currency),amount(r.taxMinor,r.currency),r.currency])tr.append(node('td',t));tbody.append(tr);
   }
   // 해당 기간에 저장된 체결이 없으면 빈 표 대신 안내만.
   if(v.total===0)body.replaceChildren(node('p','이 기간에 원장에 저장된 체결이 없습니다. 위 "증권사 체결내역 가져오기"에서 증권사로 조회해 저장하거나 공식 거래내역 파일을 올리면 여기에 보입니다.'));else body.replaceChildren(scrollBox(table));revision=v.revision;offset=at;next=v.nextOffset;expires=v.expiresAt;more.disabled=next===null;
   status.textContent=v.total===0?'검증된 조회 범위에 체결내역이 없습니다.':'현재 계좌 · 전체 '+v.total+'건 중 '+(offset+1)+'~'+(offset+v.rows.length)+'건 · 정정 반영 원장 기준';
   timer=setTimeout(()=>{if(!closed)clear('표시 유효기간이 지났습니다. 다시 조회하세요.');},Math.max(0,expires-now()));
  }catch{if(!closed&&ticket===serial)clear('거래내역 형식 또는 연결 확인에 실패했습니다.');}
 }
 const first=()=>load(),advance=()=>next===null?undefined:load(next);
 refresh.addEventListener('click',first);more.addEventListener('click',advance);
 const resetFilters=()=>clear('필터가 바뀌었습니다. 첫 페이지부터 조회하세요.');for(const el of [from,to,side,market,listing])el.addEventListener('change',resetFilters);
 function mappings(){mappingBox.replaceChildren();for(const field of root.MYInvestOfficialTradeFileV1.fields){const label=node('label',field+' '),select=node('select');label.style.display='block';select.style.maxWidth='100%';select.dataset.field=field;select.setAttribute('aria-label','열 '+field);const empty=node('option','미지정');empty.value='';select.append(empty);for(const header of previewTable.headers){const o=node('option',header);o.value=header;select.append(o);}if(previewTable.headers.includes(field))select.value=field;label.append(select);mappingBox.append(label);}reviewButton.disabled=false;}
 async function applyBroker(encoding){
  if(!brokerRows)return;previewBody.replaceChildren();saveCard?.destroy();saveCard=null;
  // 해외 종목(ISIN)이 있으면 미국 ISIN→티커 표를 받아 NH 체결 조회와 같은 US:티커로 맞춘다.
  const rowsAt=brokerRows,usMap=BF.hasForeignCode(rowsAt)?await BF.loadUsMap():null;if(rowsAt!==brokerRows)return;
  const {table,stats}=BF.convert(rowsAt,{account:account.value,now:now(),usMap});
  if(!table){previewTable=null;reviewButton.disabled=true;mappingBox.replaceChildren();previewStatus.textContent='열 이름 줄('+stats.headerRow+'번째 줄)에서 '+stats.missing.map(k=>BF.FIELD_LABEL[k]||k).join('·')+' 열을 찾지 못했습니다. 찾은 열: '+stats.headers.join(', ').slice(0,300);return}
  previewTable=table;unit.value='major';buy.value='BUY';sell.value='SELL';mappings();mappingBox.hidden=true;
  previewStatus.textContent=(encoding?encoding+' · ':'')+'계좌 '+account.selectedOptions[0].textContent+' · 매매 '+stats.trades+'건 인식(국내 '+stats.kr+' · 미국 '+stats.us+')'+(stats.unmapped?' · 티커 미확인 '+stats.unmapped+'(ISIN으로 저장)':'')+(stats.nonTrade?' · 입출금 등 제외 '+stats.nonTrade:'')+(stats.cancel?' · 취소·정정 제외 '+stats.cancel:'')+(stats.foreign?' · 미국 외 해외 제외 '+stats.foreign:'')+(stats.noCode?' · 종목코드 없음 '+stats.noCode:'')+(stats.bad?' · 형식 오류 '+stats.bad:'')+(stats.trades?'. "파일 검증·미리보기"를 누르세요.':'. 이 파일에는 주식 매수·매도 행이 없습니다.');
  previewExpires=now()+180000;clearTimeout(previewTimer);previewTimer=setTimeout(clearPreview,180000);
 }
 imgButton.addEventListener('click',async()=>{
  const files=[...(imgInput.files||[])].slice(0,10);if(!files.length){previewStatus.textContent='매매목록 캡처 이미지를 고르세요.';return}
  clearPreview();if(!userKey())return;const ticket=++previewSerial,u=userKey(),k=current();imgButton.disabled=true;previewStatus.textContent='이미지 인식 준비 중…';
  try{
   const text=await TI.recognize(files,{progress:(i,n,p)=>{if(ticket===previewSerial)previewStatus.textContent='이미지 인식 중 '+(i+1)+'/'+n+' · '+Math.round(p*100)+'%'}});
   const m=await TI.master();if(closed||ticket!==previewSerial||u!==userKey()||k!==current())return;
   const {table,stats}=TI.parse(text,{account:account.value,master:m,now:now()});
   if(!table.rows.length){previewStatus.textContent='캡처에서 매수·매도 체결을 찾지 못했습니다'+(stats.skipped.length?' (확인 불가 '+stats.skipped.length+'줄: '+[...new Set(stats.skipped.map(x=>x.reason))].join(', ')+')':'')+'. 날짜·종목·수량·금액이 보이게 다시 캡처해 주세요.';return}
   previewTable=table;unit.value='major';buy.value='BUY';sell.value='SELL';mappings();mappingBox.hidden=true;
   previewStatus.textContent='이미지 '+files.length+'장 · 계좌 '+account.selectedOptions[0].textContent+' · 매매 '+stats.trades+'건 인식'+(stats.skipped.length?' · 확인 불가 '+stats.skipped.length+'줄':'')+(m?'':' · 종목 마스터 없음(6자리 코드만 인식)')+'. 인식 오류가 있을 수 있으니 "파일 검증·미리보기"에서 한 줄씩 확인하세요.';
   previewExpires=now()+180000;clearTimeout(previewTimer);previewTimer=setTimeout(clearPreview,180000);
  }catch(e){if(ticket===previewSerial)previewStatus.textContent='이미지 인식 실패 · '+String(e?.message||'').slice(0,120)}
  finally{imgButton.disabled=false;imgInput.value=''}
 });
 account.addEventListener('change',()=>{if(brokerRows&&format.value==='broker')applyBroker('').catch(e=>{previewStatus.textContent=BF.MESSAGES[e?.code||e?.message]||'파일을 다시 읽지 못했습니다.'})});
 format.addEventListener('change',()=>clearPreview());
 async function prepareFile(file){
  clearPreview();if(!file||!userKey()||!root.MYInvestOfficialTradeFileV1)return;
  const ticket=++previewSerial,u=userKey(),k=current();previewStatus.textContent='파일 형식 확인 중…';
  try{
   if(file.size>root.MYInvestOfficialTradeFileV1.MAX_BYTES)throw Error('FILE_LIMIT');
   if(format.value==='broker'&&BF){
    const bytes=new Uint8Array(await file.arrayBuffer()),r=await BF.readRows(bytes,file.name);
    if(closed||ticket!==previewSerial||u!==userKey()||k!==current())return;
    brokerRows=r.rows;previewBytes=r.sheetNames?bytes:null;
    if(r.sheetNames&&r.sheetNames.length>1){for(const [i,name] of r.sheetNames.entries()){const o=node('option',name);o.value=String(i);sheet.append(o)}sheet.hidden=false}
    await applyBroker(r.encoding);return;
   }
   const bytes=new Uint8Array(await file.arrayBuffer());let table;
   if(/\.xlsx$/i.test(file.name))table=await root.MYInvestOfficialTradeFileV1.xlsx(bytes);
   else if(/\.(csv|tsv)$/i.test(file.name))table=root.MYInvestOfficialTradeFileV1.csv(new TextDecoder('utf-8',{fatal:true}).decode(bytes),/\.tsv$/i.test(file.name)?'\t':',');
   else throw Error('FILE_TYPE');
   if(closed||ticket!==previewSerial||u!==userKey()||k!==current())return;
   previewTable=table;previewBytes=table.sheetNames?bytes:null;
   if(table.sheetNames){for(const [i,name] of table.sheetNames.entries()){const o=node('option',name);o.value=String(i);sheet.append(o);}sheet.hidden=false;}
   mappings();previewStatus.textContent='사용자 파일 '+table.rows.length+'행 · 열/금액 단위/계좌/원본을 검토하세요. 저장·분석은 비활성입니다.';
   previewExpires=now()+30000;previewTimer=setTimeout(clearPreview,30000);
  }catch(e){if(!closed&&ticket===previewSerial){clearPreview();previewStatus.textContent=BF?.MESSAGES[e?.code||e?.message]||(format.value==='broker'?'파일 읽기 실패 · 증권사에서 내려받은 거래내역(CSV·XLSX·HTML형 XLS)인지 확인하세요.':'파일 읽기 실패 · UTF-8 CSV/TSV 또는 수식·매크로 없는 제한 크기의 XLSX를 확인하세요.');}}
 }
 const selected=()=>prepareFile(fileInput.files?.[0]);fileInput.addEventListener('change',selected);
 const changeSheet=async()=>{if(!previewBytes)return;const ticket=++previewSerial,u=userKey(),k=current();try{if(brokerRows&&format.value==='broker'){const r=await BF.readRows(previewBytes,'x.xlsx',{sheetIndex:Number(sheet.value)});if(closed||ticket!==previewSerial||u!==userKey()||k!==current())return;brokerRows=r.rows;await applyBroker('');return}const table=await root.MYInvestOfficialTradeFileV1.xlsx(previewBytes,{sheetIndex:Number(sheet.value)});if(closed||ticket!==previewSerial||u!==userKey()||k!==current())return;previewTable=table;previewBody.replaceChildren();mappings();}catch{clearPreview();}};sheet.addEventListener('change',changeSheet);
 const reviewFile=()=>{
  if(!previewTable||!userKey())return;
  try{
   const mapping={};for(const s of mappingBox.querySelectorAll('select'))if(s.value)mapping[s.dataset.field]=s.value;
   const result=root.MYInvestOfficialTradeFileV1.review(previewTable,{mapping,moneyUnit:unit.value,buyValue:buy.value,sellValue:sell.value});
   previewBody.replaceChildren();previewStatus.textContent='검토본 '+result.total+'행 / 형식 오류 '+result.invalid+'행 · 원천·계좌·종목마스터 미검증 · 저장 및 실제/모의 성과 분석 금지';
   const table=node('table');for(const item of result.items.slice(0,25)){const row=node('tr');for(const v of [String(item.row),item.raw.id,item.raw.at,item.raw.listingId,item.raw.side,item.raw.quantity,item.raw.priceMinor,item.raw.grossMinor,item.raw.feeMinor,item.raw.taxMinor,item.raw.correctionId,item.errors.join(', ')||'형식 검토 통과 · 원천 미검증'])row.append(node('td',v));table.append(row);}table.className='keep-rows';previewBody.append(scrollBox(table));
   if(ledger&&source===ledger.source){const u=userKey(),ticket=previewSerial;previewExpires=now()+180000;clearTimeout(previewTimer);previewTimer=setTimeout(clearPreview,180000);previewStatus.textContent='검토본 '+result.total+'행 / 형식 오류 '+result.invalid+'행 · 계좌·기간 확인 후 아래에서 원장에 저장할 수 있습니다(3분 안).';saveCard?.destroy();saveCard=ledger.mountSave(saveBox,result,{valid:()=>!closed&&ticket===previewSerial&&u===userKey()&&previewExpires>now()});}
  }catch{previewBody.replaceChildren();previewStatus.textContent='필수 열 매핑과 금액 단위·매수/매도 표시값을 확인하세요.';}
 };reviewButton.addEventListener('click',reviewFile);
 const unsubscribe=typeof source?.subscribe==='function'?source.subscribe(check):null;check();
 return Object.freeze({check,destroy(){ledgerPanel?.destroy();nhPanel?.destroy();closed=true;serial++;clearTimeout(timer);clearPreview();if(typeof unsubscribe==='function')unsubscribe();refresh.removeEventListener('click',first);more.removeEventListener('click',advance);for(const el of [from,to,side,market,listing])el.removeEventListener('change',resetFilters);fileInput.removeEventListener('change',selected);sheet.removeEventListener('change',changeSheet);reviewButton.removeEventListener('click',reviewFile);host.replaceChildren();}});
}
root.MYInvestAccountTradeHistoryV1=Object.freeze({create});
})(globalThis);
