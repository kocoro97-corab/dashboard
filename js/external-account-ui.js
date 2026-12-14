/* Account catalog adapter. Existing OCR/store/recovery handlers remain authoritative. */
(function(root){
  'use strict';
  const types={ISA:'ISA',PENSION:'연금저축',IRP:'IRP',GENERAL:'일반'},choiceKey='myinvest_external_broker_choices_v1';
  let accounts=[],brokers=[],revision=null,capability=false,scope=null,loadJob=null,epoch=0,selected='',editing=null,editingBroker=null,pending=null,storeUpdatedAt=null;
  const node=(tag,text)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;return el};
  const status=text=>{const el=$('externalCatalogStatus');if(el)el.textContent=text};
  function ensure(){const token=LS('invest_session_token');if(scope!==token){accounts=[];brokers=[];revision=null;capability=false;loadJob=null;selected='';scope=token;storeUpdatedAt=null;editing=null;editingBroker=null;pending=null;epoch++}return token}
  const capable=()=>{ensure();return capability};
  function choices(){let local=[];try{local=JSON.parse(localStorage.getItem(choiceKey)||'[]')}catch{}return [...new Set([...brokers,...(Array.isArray(local)?local:[])].filter(x=>typeof x==='string'&&x.length<=30))].sort((a,b)=>a.localeCompare(b,'ko'))}
  function list(){ensure();const result=accounts.map(x=>({...x}));for(const row of EXT_ASSETS){const id=row.accountId||'legacy-'+row.accountType;if(!result.some(x=>x.id===id))result.push({id,broker:'',accountName:(types[row.accountType]||'외부')+' 미분류 계좌',accountType:row.accountType,updatedAt:null,recovered:true})}return result.sort((a,b)=>(a.broker||'증권사 미지정').localeCompare(b.broker||'증권사 미지정','ko')||a.accountName.localeCompare(b.accountName,'ko'))}
  function label(row){const account=list().find(x=>x.id===(row.accountId||'legacy-'+row.accountType));return account?(account.broker||'증권사 미지정')+' · '+account.accountName:types[row.accountType]||'외부계좌'}
  async function load(isCurrent=()=>true){ensure();if(!capability)return;if(loadJob)return loadJob;const current=epoch;
    loadJob=(async()=>{try{const data=await extPost('externalAccounts');if(current!==epoch||!isCurrent())return false;if(!Array.isArray(data.accounts)||!Array.isArray(data.brokers)||data.partial===true)throw Error('EXTERNAL_CATALOG_CONTRACT');accounts=data.accounts;brokers=data.brokers;revision=data.revision;render();status('계좌 목록 조회됨 · 기존 보유종목과 저장 이력 유지');return true}catch{if(current===epoch&&isCurrent())status('계좌 목록 조회 실패 · 기존 자료는 유지됩니다. 연결 상태를 확인하세요.');return false}finally{if(current===epoch)loadJob=null}})();return loadJob;
  }
  async function observe(data,isCurrent=()=>true){ensure();if(!isCurrent())return false;storeUpdatedAt=data.updatedAt||null;capability=data.externalAccountCatalogVersion===1;if(capability)return load(isCurrent);revision=null;render();status('기존 보유종목은 사용 가능합니다. 개별 외부계좌 저장에는 격리 GAS 호환 업데이트가 필요합니다.');return true}
  async function save(next,nextBrokers,message,{confirmed=false}={}){
    ensure();if(!capability||!revision){status('개별 계좌 저장을 지원하는 격리 GAS 업데이트와 목록 조회가 필요합니다.');return false}
    if(!confirmed&&!confirm(message+'\n보유종목은 자동으로 변경하지 않습니다.'))return false;
    const current=epoch;
    try{const clean=next.map(x=>({id:x.id,broker:x.broker,accountName:x.accountName,accountType:x.accountType}));const data=await extPost('saveExternalAccounts',{accounts:clean,brokers:nextBrokers,expectedRevision:revision,confirmReplace:true});if(current!==epoch)return false;accounts=data.accounts;brokers=data.brokers;revision=data.revision;renderExternalAssets();status('계좌 목록 저장 완료');return true}catch(error){if(current===epoch)status('계좌 목록 저장 실패 · '+SafeDiagnostics.message(error));return false}
  }
  function clean(value,max){const text=String(value||'').normalize('NFKC').trim();if(!text||text.length>max||/^[=+@-]/.test(text)||/\d{10,}/.test(text))throw Error('별칭과 증권사명만 입력하세요. 계좌번호 전체는 입력하지 마세요.');return text}
  async function addBroker(value){try{const name=clean(value,30);if((capable()?brokers:choices()).some(x=>x.toLocaleLowerCase()===name.toLocaleLowerCase())){status('이미 등록된 증권사입니다.');return}if(capable()){await save(list(),[...brokers,name],'증권사 '+name+' 추가')}else{const values=choices();if(values.length>=30)throw Error('증권사는 최대 30개까지 등록할 수 있습니다.');localStorage.setItem(choiceKey,JSON.stringify([...values,name]));render();status('증권사명을 이 브라우저에 추가했습니다. 계좌별 저장은 GAS 업데이트 후 가능합니다.')}}catch(error){status(error.message)}}
  async function removeBroker(name){if(list().some(x=>x.broker===name)){status('이 증권사를 사용하는 계좌가 있습니다. 계좌의 증권사를 먼저 수정하세요.');return}if(capable()){if(await save(list(),brokers.filter(x=>x!==name),'증권사 '+name+' 삭제')){try{localStorage.setItem(choiceKey,JSON.stringify(choices().filter(x=>x!==name)))}catch{}}}else if(confirm(name+' 증권사 이름만 목록에서 삭제할까요?')){localStorage.setItem(choiceKey,JSON.stringify(choices().filter(x=>x!==name)));render()}}
  function openForm(account){editing=account?.id||null;$('externalAccountForm').hidden=false;$('externalAccountBroker').value=account?.broker||$('externalBrokerNameInput')?.value||'';$('externalAccountAlias').value=account?.accountName||'';$('externalAccountKind').value=account?.accountType||'GENERAL';$('externalAccountKind').disabled=!!account;$('externalAccountAlias').focus()}
  async function submitAccount(event){event.preventDefault();try{
    const broker=clean($('externalAccountBroker').value,30),name=clean($('externalAccountAlias').value,60),type=$('externalAccountKind').value;
    if(!editing&&type==='GENERAL'&&isNh(broker)){status(NH_GENERAL_NOTE);return}
    const next=list();if(next.some(x=>x.id!==editing&&x.broker===broker&&x.accountName===name)){status('같은 증권사에 동일한 계좌 별칭이 있습니다.');return}
    const id=editing||'ext-'+crypto.randomUUID(),old=next.findIndex(x=>x.id===id),row={id,broker,accountName:name,accountType:type};if(old>=0)next[old]=row;else next.push(row);
    if(await save(next,[...new Set([...brokers,broker])],editing?'외부계좌 정보 수정':'외부계좌 추가')){selected=id;$('externalAccountForm').hidden=true;$('externalAccountType').value=type==='GENERAL'?'BROKER':type;if($('externalBrokerNameInput'))$('externalBrokerNameInput').value=broker;selectorChanged()}
  }catch(error){status(error.message)}}
  async function removeAccount(account){const count=EXT_ASSETS.filter(x=>(x.accountId||'legacy-'+x.accountType)===account.id).length;if(count){status('보유종목 '+count+'개가 있습니다. 종목을 먼저 이동하거나 삭제 후 검토·저장한 다음 계좌를 삭제하세요.');return}await save(list().filter(x=>x.id!==account.id),brokers,'외부계좌 '+account.accountName+' 삭제')}
  // NH 일반계좌는 자동으로 받아오므로 외부계좌로 따로 만들지 않는다(보유종목이 두 번 잡힘). ISA·연금저축·IRP는 직접 등록한다.
  const NH_GENERAL_NOTE='NH 일반계좌는 자동으로 받아와요. ISA·연금저축·IRP만 따로 추가하세요.';
  const isNh=broker=>/NH|나무|엔에이치|농협/i.test(String(broker||''));
  // 통합 등록 화면의 '계좌 추가': 증권사·종류·이름을 받아 바로 저장한다(버튼을 직접 누른 것이 확인이므로 확인창 없음).
  // 같은 증권사는 표기가 달라도 하나로 본다(NH·NH투자증권·나무, 토스·토스증권). 계좌 이름은 띄어쓰기·대소문자를 무시한다.
  const brokerKey=v=>isNh(v)?'NH':/토스|toss/i.test(String(v||''))?'TOSS':String(v||'').replace(/\s+/g,'').replace(/증권$/,'').toUpperCase();
  const nameKey=v=>String(v||'').normalize('NFKC').replace(/\s+/g,'').toUpperCase();
  async function addAccount({broker,accountName,accountType,allowSameType=false}={}){
    ensure();
    const b=clean(broker,30),n=clean(accountName,60);
    if(!Object.hasOwn(types,accountType))throw Error('계좌 종류를 고르세요.');
    if(accountType==='GENERAL'&&isNh(b))throw Error(NH_GENERAL_NOTE);
    if(!capability||!revision)throw Error('계좌를 추가하려면 계좌 목록을 먼저 불러와야 해요. 잠시 뒤 다시 시도해 주세요.');
    const next=list(),same=next.find(x=>brokerKey(x.broker)===brokerKey(b)&&nameKey(x.accountName)===nameKey(n));
    if(same){if(same.accountType!==accountType)throw Error('같은 이름의 다른 종류 계좌가 있어요. 이름을 바꿔 주세요.');selected=same.id;return {...same,existed:true}}
    const sibling=next.find(x=>x.broker&&brokerKey(x.broker)===brokerKey(b)&&x.accountType===accountType);
    if(sibling&&!allowSameType)throw Object.assign(Error('같은 증권사에 '+(types[accountType]||accountType)+' 계좌('+sibling.accountName+')가 이미 있어요.'),{code:'SAME_TYPE_EXISTS',account:{...sibling}});
    const row={id:'ext-'+crypto.randomUUID(),broker:b,accountName:n,accountType};next.push(row);
    if(!await save(next,[...new Set([...brokers,b])],'외부계좌 추가',{confirmed:true}))throw Error('계좌를 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    selected=row.id;return {...row};
  }
  function selection(){ensure();const type=$('externalAccountType')?.value==='BROKER'?'GENERAL':$('externalAccountType')?.value||'ISA';return list().find(x=>x.id===selected&&x.accountType===type)||{id:'legacy-'+type,broker:'',accountType:type,accountName:types[type]+' 미분류 계좌'}}
  function inputType(){return pending?.accountType||selection().accountType}
  function attach(rows){const target=pending||selection();if(target.accountType==='GENERAL'&&target.id==='legacy-GENERAL'&&rows.some(x=>x.source!=='synthetic-test'&&!x.accountId))throw Error('먼저 외부계좌를 추가하고 입력할 계좌를 선택하세요.');return rows.map(row=>{if(row.accountId||row.source==='synthetic-test'||!capable())return {...row};return {...row,accountType:target.accountType,accountId:target.id}})}
  function selectorChanged(){
    const type=$('externalAccountType');if(!type)return;const general=type.value==='BROKER',wrap=$('externalBrokerSelectWrap');if(wrap)wrap.hidden=!general;
    for(const id of ['externalBrokerNames','externalAccountBrokerNames']){const el=$(id);if(el){el.replaceChildren();for(const name of choices()){const option=node('option');option.value=name;el.append(option)}}}
    const select=$('externalTargetAccount');if(!select)return;const values=list().filter(x=>x.accountType===(general?'GENERAL':type.value));select.replaceChildren();
    const fallback=node('option','계좌 선택 또는 기존 미분류 자료');fallback.value='';select.append(fallback);for(const account of values){const option=node('option',(account.broker||'증권사 미지정')+' · '+account.accountName);option.value=account.id;select.append(option)}
    select.value=values.some(x=>x.id===selected)?selected:'';if(!select.value)selected='';
    for(const id of ['externalUploadBtn','externalManualAddBtn'])if($(id))$(id).disabled=false;
  }
  // 통합 등록 화면: 창을 열지 않고 입력 대상 계좌만 정한다.
  function setTarget(id){ensure();const account=list().find(x=>x.id===id);if(!account)return null;selected=account.id;const type=$('externalAccountType');if(type)type.value=account.accountType==='GENERAL'?'BROKER':account.accountType;if($('externalBrokerNameInput'))$('externalBrokerNameInput').value=account.broker||'';selectorChanged();return account}
  function choose(account){selected=account.id;$('externalAccountType').value=account.accountType==='GENERAL'?'BROKER':account.accountType;if($('externalBrokerNameInput'))$('externalBrokerNameInput').value=account.broker;selectorChanged();openImport()}
  function table(headers){const wrap=node('div'),el=node('table'),thead=node('thead'),head=node('tr'),body=node('tbody');wrap.className='tw';for(const label of headers)head.append(node('th',label));thead.append(head);el.append(thead,body);wrap.append(el);return {wrap,body}}
  function control(text,action){const el=node('button',text);el.type='button';el.dataset.shellControl='true';el.onclick=action;return el}
  let lastRender=null;
  function render(){
    const body=$('externalAccountCatalogRows'),brokerBody=$('externalBrokerCatalogRows');
    if(!body||!brokerBody)return;
    const ownership=new Map();for(const row of EXT_ASSETS){const key=row.accountId||'legacy-'+row.accountType;ownership.set(key,(ownership.get(key)||0)+1)}
    const accounts=list(),brokerNames=choices(),key=JSON.stringify([accounts.map(x=>[x.id,x.broker,x.accountName,x.accountType,x.updatedAt,ownership.get(x.id)||0]),brokerNames]);
    if(lastRender?.key===key&&lastRender.first===body.firstChild&&lastRender.brokerFirst===brokerBody.firstChild)return;
    body.replaceChildren();
    for(const account of accounts){const tr=node('tr'),count=ownership.get(account.id)||0;for(const text of [account.broker||'증권사 미지정',account.accountName,types[account.accountType]||account.accountType,count,account.updatedAt||'미확인'])tr.append(node('td',text));const actions=node('td');actions.append(control('자료 입력',()=>choose(account)),control('수정',()=>openForm(account)),control('삭제',()=>void removeAccount(account)));tr.append(actions);body.append(tr)}
    brokerBody.replaceChildren();for(const name of brokerNames){const tr=node('tr'),actions=node('td');actions.append(control('수정',()=>{editingBroker=name;$('externalBrokerEdit').value=name;$('externalBrokerEdit').focus()}),control('삭제',()=>void removeBroker(name)));tr.append(node('td',name),actions);brokerBody.append(tr)}
    lastRender={key,first:body.firstChild,brokerFirst:brokerBody.firstChild};
    selectorChanged();
  }
  function openImport(){const dialog=$('externalImportDialog');if(!dialog)return;dialog.hidden=false;selectorChanged();dialog.querySelector('button')?.focus()}
  function closeImport(){const dialog=$('externalImportDialog');if(dialog)dialog.hidden=true;$('externalOpenImport')?.focus()}
  function moveHolding(index,id){const account=list().find(x=>x.id===id),before=EXT_ASSETS[index];if(!account||!before||!capable())return;const next={...before,accountId:id,accountType:account.accountType};if(EXT_ASSETS.some((x,i)=>i!==index&&ExternalCore.key(x)===ExternalCore.key(next))){status('대상 계좌에 같은 종목이 있습니다. 중복 종목을 먼저 검토하세요.');renderExternalAssets();return}extCheckpoint();EXT_ASSETS[index]=next;renderExternalAssets();showExternalSaveButton()}
  function accountControl(row,index){if(!capable())return extEsc(label(row));return '<select aria-label="종목 계좌 변경" onchange="ExternalAccountUI.moveHolding('+index+',this.value)">'+list().map(x=>'<option value="'+extEsc(x.id)+'"'+(x.id===(row.accountId||'legacy-'+row.accountType)?' selected':'')+'>'+extEsc((x.broker||'증권사 미지정')+' · '+x.accountName)+'</option>').join('')+'</select>'}
  function mount(){
    if(!$('externalAccountManager')){
      const root=node('section'),heading=node('h2','외부계좌 관리');root.id='externalAccountManager';root.dataset.shellControl='true';const add=control('+ 외부계좌 추가',()=>openForm());root.append(heading,add);
      const form=node('form');form.id='externalAccountForm';form.hidden=true;form.className='shell-form';
      for(const [id,title,max] of [['externalAccountBroker','증권사',30],['externalAccountAlias','계좌 별칭 (계좌번호 제외)',60]]){const label=node('label',title),input=node('input');input.id=id;input.maxLength=max;input.required=true;if(id==='externalAccountBroker'){input.setAttribute('list','externalAccountBrokerNames');const names=node('datalist');names.id='externalAccountBrokerNames';label.append(names)}label.append(input);form.append(label)}
      const label=node('label','계좌 유형'),kind=node('select');kind.id='externalAccountKind';for(const [key,name] of Object.entries(types)){const option=node('option',name);option.value=key;kind.append(option)}label.append(kind);form.append(label);const submit=control('계좌 정보 저장',()=>{});submit.type='submit';form.append(submit,control('취소',()=>{form.hidden=true}));form.onsubmit=submitAccount;root.append(form);
      const statusNode=node('p');statusNode.id='externalCatalogStatus';statusNode.setAttribute('role','status');root.append(statusNode);
      const accountsTable=table(['증권사','계좌명','유형','보유종목 수','최근 수정','관리']);accountsTable.body.id='externalAccountCatalogRows';root.append(accountsTable.wrap);
      const brokerForm=node('form');brokerForm.className='shell-form';const input=node('input');input.id='externalBrokerEdit';input.maxLength=30;input.placeholder='증권사명';const save=control('증권사 추가·수정',()=>{});save.type='submit';brokerForm.append(input,save);brokerForm.onsubmit=async event=>{event.preventDefault();if(editingBroker){try{const name=clean(input.value,30);if(choices().includes(name)&&name!==editingBroker){status('이미 등록된 증권사입니다.');return}if(await saveCatalogBrokerRename(editingBroker,name)){editingBroker=null;input.value=''}}catch(error){status(error.message)}}else await addBroker(input.value)};root.append(node('h3','증권사 목록'),brokerForm);
      const brokerTable=table(['증권사','관리']);brokerTable.body.id='externalBrokerCatalogRows';root.append(brokerTable.wrap);$('externalAssetSection').prepend(root);
      const targetLabel=node('label','자료를 입력할 계좌'),select=node('select');select.id='externalTargetAccount';select.onchange=()=>{selected=select.value};targetLabel.append(select);$('externalAccountType').parentElement.after(targetLabel);targetLabel.after(control('새 계좌 등록',()=>{closeImport();openForm()}));
      const dialog=$('externalImportDialog');dialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();closeImport()}if(event.key==='Tab'){const focusable=[...dialog.querySelectorAll('button,input,select')].filter(el=>!el.disabled&&el.getClientRects().length);if(!focusable.length)return;const first=focusable[0],last=focusable.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}}});
      const original=window.processExternalUploads;window.processExternalUploads=async()=>{if(pending)return;const target=selection(),run=epoch;pending=target;try{await original()}finally{if(run===epoch&&pending===target)pending=null}};
      render();
    }
  }
  async function saveCatalogBrokerRename(old,name){if(!capable()){const next=choices().map(x=>x===old?name:x);localStorage.setItem(choiceKey,JSON.stringify(next));render();return true}const saved=await save(list().map(x=>x.broker===old?{...x,broker:name}:x),[...new Set([...brokers.filter(x=>x!==old),name])],'증권사 '+old+' → '+name+' 수정');if(saved){try{localStorage.setItem(choiceKey,JSON.stringify([...new Set(choices().map(x=>x===old?name:x))]))}catch{}}return saved}
  function clear(){lastRender=null;accounts=[];brokers=[];revision=null;capability=false;scope=null;selected='';editing=null;editingBroker=null;pending=null;loadJob=null;storeUpdatedAt=null;epoch++;for(const id of ['externalAccountBroker','externalAccountAlias','externalBrokerEdit','externalBrokerNameInput','externalManualName','externalManualCode','externalManualQty','externalManualAvg','externalImageFiles'])if($(id))$(id).value='';for(const id of ['externalAccountCatalogRows','externalBrokerCatalogRows','externalTargetAccount','externalAccountBrokerNames','externalBrokerNames'])$(id)?.replaceChildren();if($('externalImportDialog'))$('externalImportDialog').hidden=true;if($('externalAccountForm'))$('externalAccountForm').hidden=true}
  root.ExternalAccountUI=Object.freeze({mount,setTarget,addAccount,types:()=>({...types}),isNh,openForm:account=>openForm(account),render,observe,load,capable,list,label,choices,addBroker,removeBroker,selectorChanged,selection,inputType,attach,openImport,closeImport,moveHolding,accountControl,clear,updatedAt:()=>storeUpdatedAt});
})(window);
