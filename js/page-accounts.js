(function(){
  'use strict';const {node,note,button}=DashboardPages;
  // 일반계좌 조회 증권사 선택: NH(사용 가능) · 토스(집 PC 토스 중계 연결 시). 선택은 이 브라우저에만 기억한다.
  const BROKER_PICK_KEY='myinvest_account_broker_v1';
  function accountBrokerPicker(section){
    if(!section||typeof section.querySelector!=='function'||typeof section.prepend!=='function'||typeof document.createElement!=='function')return;
    if(section.querySelector('.acct-broker'))return applyBroker(section);
    const bar=document.createElement('div');bar.className='acct-broker';bar.style.cssText='display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;margin:0 0 6px';
    const label=document.createElement('label');label.textContent='조회 증권사 ';label.style.fontSize='12px';
    const sel=document.createElement('select');sel.id='accountBrokerPick';sel.setAttribute('aria-label','조회 증권사');
    for(const [v,t] of [['NH','NH투자증권(나무)'],['TOSS','토스증권']]){const o=document.createElement('option');o.value=v;o.textContent=t;sel.append(o)}
    try{const v=localStorage.getItem(BROKER_PICK_KEY);if(v==='TOSS'||v==='NH')sel.value=v}catch{}
    const note=document.createElement('p');note.className='mini acct-broker-note';note.setAttribute('role','status');
    sel.addEventListener('change',()=>{try{localStorage.setItem(BROKER_PICK_KEY,sel.value)}catch{}applyBroker(section)});
    label.append(sel);bar.append(label,note);section.prepend(bar);applyBroker(section);
  }
  function applyBroker(section){
    const sel=section?.querySelector('#accountBrokerPick'),note=section?.querySelector('.acct-broker-note');if(!sel)return;
    const toss=sel.value==='TOSS',local=window.MYInvestTossLocalV1;
    for(const el of section.children)if(!el.classList.contains('acct-broker')&&!el.classList.contains('acct-toss'))el.style.display=toss?'none':'';
    // 토스: 집 PC 중계 연결 패널(보유종목은 화면에만). 다른 기기에서는 저장된 거래내역 안내만.
    let host=section.querySelector('.acct-toss');
    if(toss&&local?.mountPanel&&!host){host=document.createElement('div');host.className='acct-toss';section.querySelector('.acct-broker')?.after?.(host);if(host.isConnected!==false)section._tossPanel=local.mountPanel(host)}
    if(host)host.style.display=toss?'':'none';
    note.textContent=toss&&!local?'토스증권 연결 모듈을 불러오지 못했습니다.':'';
    note.hidden=!note.textContent;
  }
  // 내 계좌관리 메뉴 5개. 예전 주소(nh·special·ocr·analysis)도 그대로 열리고, 가장 가까운 메뉴가 선택된 것으로 표시된다.
  const tabs=[['overview','한눈에'],['holdings','보유종목'],['trades','매매내역'],['register','등록'],['settings','⚙ 설정']];
  const tabGroup=Object.freeze({nh:'holdings',special:'holdings',ocr:'register',analysis:'overview'});
  const HOLD_CHIPS=Object.freeze([['all','전체'],['nh','NH 일반'],['ISA','ISA'],['PENSION','연금'],['IRP','IRP'],['other','다른 증권사']]);
  const HOLD_CSS=`.hv{display:grid;gap:10px;min-width:0}.hv h2{margin:0}.hv-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.hv-chips{display:flex;flex-wrap:wrap;gap:6px}.hv-chips button{border-radius:999px;padding:5px 11px;min-height:34px}.hv-chips button[aria-pressed=true]{background:#203e5e;border-color:#4aa3ff;font-weight:700}
.hv-sum{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.hv-sum div{border:1px solid #2c3a52;border-radius:8px;padding:7px 9px;min-width:0}.hv-sum small{display:block;font-size:11px;color:#9fb0c8}.hv-sum strong{display:block;font-size:15px;overflow-wrap:anywhere}
.hv-sub{font-size:12px;color:#9fb0c8;overflow-wrap:anywhere}.hv-up{color:#ff8a8a}.hv-down{color:#7fb6ff}.hv-msg{margin:0;font-size:12px;overflow-wrap:anywhere}
@media(max-width:420px){.hv-sum{grid-template-columns:1fr 1fr}.hv-sum div:last-child{grid-column:1/-1}}`;
  const brokerStorageKey='myinvest_external_broker_choices_v1';
  function brokerChoices(){try{const values=JSON.parse(localStorage.getItem(brokerStorageKey)||'[]');return Array.isArray(values)?values.filter(v=>typeof v==='string'&&v.length<=30).slice(0,30):[]}catch{return []}}
  function refreshBrokerChoices(){
    if(window.ExternalAccountUI){ExternalAccountUI.selectorChanged();return}
    const type=document.getElementById('externalAccountType'),wrap=document.getElementById('externalBrokerSelectWrap'),input=document.getElementById('externalBrokerNameInput'),list=document.getElementById('externalBrokerNames');
    if(!type||!wrap||!input||!list)return;
    const isBroker=type.value==='BROKER';wrap.hidden=!isBroker;
    list.replaceChildren();for(const name of brokerChoices()){const option=document.createElement('option');option.value=name;list.append(option)}
    const upload=document.getElementById('externalUploadBtn');if(upload)upload.disabled=isBroker;
    const manual=document.getElementById('externalManualAddBtn');if(manual)manual.disabled=isBroker;
    const info=document.getElementById('externalOcrProgress');
    if(isBroker&&info)info.textContent='증권사명을 직접 입력하고 추가할 수 있습니다. 현재 목록은 이 브라우저에 저장됩니다. 다른 증권사의 OCR·GAS 보유종목 저장은 저장 규격 확장 후 지원합니다.';
  }
  window.addExternalBrokerChoice=function(){
    if(window.ExternalAccountUI&&ExternalAccountUI.capable())return ExternalAccountUI.addBroker(document.getElementById('externalBrokerNameInput')?.value);
    const input=document.getElementById('externalBrokerNameInput');if(!input)return;
    const value=input.value.trim();if(!value||value.length>30||/^[=+@-]/.test(value)){window.alert('증권사 이름을 1~30자로 입력하세요.');input.focus();return}
    const choices=brokerChoices();if(choices.includes(value)){window.alert('이미 등록된 증권사입니다.');return}
    if(choices.length>=30){window.alert('최대 30개까지 등록할 수 있습니다.');return}
    try{localStorage.setItem(brokerStorageKey,JSON.stringify([...choices,value]))}catch{window.alert('이 브라우저에 증권사명을 저장할 수 없습니다.');return}
    document.getElementById('externalAccountType').value='BROKER';refreshBrokerChoices();input.value=value;
  };
  window.removeExternalBrokerChoice=function(){
    if(window.ExternalAccountUI&&ExternalAccountUI.capable())return ExternalAccountUI.removeBroker(document.getElementById('externalBrokerNameInput')?.value.trim());
    const input=document.getElementById('externalBrokerNameInput'),name=input&&input.value.trim();
    if(!name||!brokerChoices().includes(name)){window.alert('등록된 증권사명을 입력하거나 목록에서 선택하세요.');return}
    if(!window.confirm(name+' 증권사를 선택 목록에서 삭제할까요? 보유종목 저장자료는 삭제하지 않습니다.'))return;
    try{localStorage.setItem(brokerStorageKey,JSON.stringify(brokerChoices().filter(x=>x!==name)))}catch{window.alert('증권사 목록을 변경할 수 없습니다.');return}
    input.value='';refreshBrokerChoices();
  };
  function initBrokerSelector(){
    const type=document.getElementById('externalAccountType');if(!type||type.dataset.brokerReady)return;
    type.dataset.brokerReady='true';type.addEventListener('change',refreshBrokerChoices);refreshBrokerChoices();
  }
  function format(v){return Number.isFinite(v)?nf(v):'—'}
  function displayName(row,verified){const record=window.InstrumentNames?.lookup(row.code),id=row.instrumentId||row.identity||'',exchange={XNAS:'NASDAQ',XNYS:'NYSE',ARCX:'ARCA',XASE:'AMEX',BATS:'BATS'}[String(id).split(':')[1]];return verified&&row.market==='overseas'&&row.currency==='USD'&&record&&exchange===record.exchange?window.InstrumentNames.node(row.code,row.name):row.name}
  function presentCell(value){const cell=node('td');if(value instanceof Node)cell.append(value);else cell.textContent=value==null?'':value;return cell}
  function scrollTable(label){
    const wrap=node('div',null,'tw account-table-scroll'),table=node('table',null,'account-row-table');
    wrap.setAttribute('role','region');wrap.setAttribute('aria-label',label);wrap.tabIndex=0;
    return {wrap,table};
  }
  // ISO 시각을 한국 시각 'M/D HH:MM'으로 보여 준다(읽을 수 없으면 원문 그대로).
  function kstTime(iso){const t=Date.parse(iso);if(!Number.isFinite(t))return String(iso);const d=new Date(t+9*3600000),z=n=>String(n).padStart(2,'0');return (d.getUTCMonth()+1)+'/'+d.getUTCDate()+' '+z(d.getUTCHours())+':'+z(d.getUTCMinutes())}
  function combinedTable(target,snap){
    const section=node('section',null,'card');section.append(node('h2','동일 종목 통합 수량·평균매입가'),note('검증된 식별자·시장·통화가 같은 종목만 통합합니다. 평균매입가는 수량 가중평균입니다. 해외 식별자가 미확인인 행은 합치지 않습니다.'));
    const {wrap,table}=scrollTable('동일 종목 통합 보유 표'),head=node('tr');for(const title of ['종목','코드','시장','통화','계좌 수','통합 수량','통합 평단가','현재가','평가금액(KRW)','평가손익(KRW)','수익률(%)','확인 상태'])head.append(node('th',title));const thead=node('thead');thead.append(head);table.append(thead);const body=node('tbody');
    for(const row of snap.combined){const tr=node('tr');for(const value of [displayName(row,row.verified),row.code||'미확인',row.market==='domestic'?'국내':'해외',row.currency||'미확인',row.accountCount,format(row.quantity),format(row.avgPrice),format(row.currentPrice),format(row.valueKrw),format(row.profitKrw),format(row.returnPct),(row.verified?'식별자 확인':'식별자 미확인 · 별도 행')+(row.partial?' · 일부 시세 미확인':'')+(row.draft?' · 임시':'')+(row.observedAt?' · 관측 '+kstTime(row.observedAt):row.priceBasis==='received'&&row.priceAt?' · 조회 '+kstTime(row.priceAt)+' 기준(관측시각 미제공)':' · 시세 관측시각 미확인')+(row.priceSource?' · '+row.priceSource:'')])tr.append(presentCell(value));body.append(tr)}
    table.append(body);wrap.append(table);section.append(wrap);if(!snap.combined.length)section.append(note(snap.status==='empty'?'조회된 계좌 범위에 보유종목이 없습니다.':'미조회 · 보유종목이 없다는 뜻이 아닙니다.'));target.append(section);
  }
  // Projection only. Preserve combined identity/market/currency boundaries, never derive KRW P/L from current FX.
  function profitContribution(snap){
    const combined=Array.isArray(snap?.combined)?snap.combined:[];
    const included=combined.filter(row=>row?.verified===true&&typeof row.identity==='string'&&row.identity&&row.draft!==true&&row.partial!==true&&
      ['domestic','overseas'].includes(row.market)&&typeof row.currency==='string'&&/^[A-Z]{3}$/.test(row.currency)&&Number.isFinite(row.profitKrw)&&Number.isFinite(row.valueKrw)&&row.valueKrw>=0);
    const gains=included.reduce((sum,row)=>sum+Math.max(0,row.profitKrw),0),losses=included.reduce((sum,row)=>sum+Math.min(0,row.profitKrw),0),absolute=gains-losses;
    if(![gains,losses,absolute].every(Number.isFinite))return {rows:[],included:0,excluded:combined.length,absolute:null,gains:null,losses:null,partial:true};
    const rows=included.map(row=>({label:(row.name||row.code||row.identity)+' · '+(row.code||row.identity)+' / '+row.currency,
      profitKrw:row.profitKrw,share:absolute>0?Math.abs(row.profitKrw)/absolute:null})).sort((a,b)=>Math.abs(b.profitKrw)-Math.abs(a.profitKrw)||a.label.localeCompare(b.label,'ko'));
    return {rows,included:rows.length,excluded:combined.length-rows.length,absolute,gains,losses,partial:snap?.complete!==true||snap?.draft===true||rows.length!==combined.length};
  }
  function renderProfitContribution(snap){
    const model=profitContribution(snap),box=node('section',null,'pv-panel');
    box.dataset.module='portfolio-profit-contribution-v1';box.append(node('h3','종목별 평가손익 기여도'));
    box.append(node('p',(model.partial?'부분 자료 · ':'조회된 보유종목 범위 · ')+'검증된 통합종목 '+model.included+'개 / 제외 '+model.excluded+'개 · 임시·식별자·평가액·손익 미확인 자료 제외','pv-muted'));
    if(!model.rows.length){box.append(node('p','확인된 종목별 평가손익 없음 · 미보유 또는 손익 0을 의미하지 않습니다.','pv-muted'));return box}
    box.append(node('p','확인 이익 합계 '+format(model.gains)+'원 / 손실 합계 '+format(model.losses)+'원','pv-muted'));
    for(const row of model.rows.slice(0,12)){
      const item=node('div',null,'pv-bar-row'),label=node('div',null,'pv-bar-label');
      label.append(node('span',row.label),node('span',(row.profitKrw>0?'+':'')+format(row.profitKrw)+'원'));
      item.append(label,node('p',row.share===null?'기여 비중 미산출 · 모든 확인 손익이 0원':'절대손익 비중 '+(row.share*100).toFixed(1)+'%','pv-muted'));
      const track=node('div',null,'pv-contrib-track'),fill=node('span',null,'pv-contrib-fill'+(row.profitKrw<0?' negative':''));
      track.setAttribute('aria-hidden','true');fill.style.width=(row.share===null?0:row.share*50)+'%';
      if(row.profitKrw<0)fill.style.right='50%';else fill.style.left='50%';
      track.append(fill);item.append(track);box.append(item);
    }
    if(model.rows.length>12)box.append(node('p','절대손익 상위 12개 표시 · 전체 확인 종목 '+model.included+'개를 분모에 포함','pv-muted'));
    box.append(node('p','비중 분모는 확인된 이익과 손실의 절대값 합계입니다. 순손익 기여율·실현손익·기간 수익률이 아니며, 현금·예수금 및 미조회 자산을 포함하지 않습니다.','pv-muted'));
    return box;
  }
  window.MYInvestPortfolioProfitContributionV1=Object.freeze({project:profitContribution});
  // One display-only label index shared by the charts and detailed tables.
  // Preserve the first matching account label, including an empty label.
  function accountLabelIndex(details){
    const labels=new Map();
    for(const row of details||[])if(!labels.has(row.accountKey))labels.set(row.accountKey,row.accountLabel);
    return labels;
  }
  // 종목별 표(집중도 등)는 종목 식별자(KR:코드)로 묶이므로 계좌 이름표가 아니라 종목명 이름표를 쓴다.
  function instrumentLabelIndex(combined){
    const labels=new Map();
    for(const row of combined||[]){if(!row||typeof row.identity!=='string'||!row.identity||labels.has(row.identity))continue;const name=typeof row.name==='string'?row.name.trim():'';labels.set(row.identity,name||row.code||row.identity)}
    return labels;
  }
  // Read-only portfolio visuals: use calculated KRW values, never recompute FX or account cost basis.
  // 넓은 표를 감싸는 가로 스크롤 틀: 키보드로도 옆으로 밀 수 있게 초점을 받고 이름을 붙인다.
  function scrollRegion(label){const w=node('div',null,'tw');w.tabIndex=0;w.setAttribute('role','region');w.setAttribute('aria-label',label+', 옆으로 밀어 더 보기');return w}
  function portfolioVisuals(target,snap,labels){
    const result=snap.result||{},summary=result.summary||{};
    const section=node('section',null,'card');section.classList.add('portfolio-visuals');
    const style=node('style');style.textContent=`
      .portfolio-visuals{min-width:0}.pv-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:12px 0 18px}
      .pv-kpi{border:1px solid #40516a;border-radius:10px;padding:12px;min-width:0;background:#172238;color:#e7eef9}
      .pv-kpi small{display:block;color:#bdcadc;font-size:12px}.pv-kpi strong{display:block;font-size:clamp(15px,1.8vw,23px);overflow-wrap:anywhere;margin-top:5px}
      .pv-panels{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.pv-panel{border:1px solid #40516a;border-radius:10px;padding:13px;min-width:0}
      .pv-panel h3{margin:0 0 12px}.pv-bar-row{margin:10px 0}.pv-bar-label{display:flex;justify-content:space-between;gap:10px;font-size:13px;overflow-wrap:anywhere}
      .pv-track{height:12px;background:#344158;border-radius:20px;overflow:hidden;margin-top:5px}.pv-fill{height:100%;background:#69a7e9}
      .pv-contrib-track{height:12px;position:relative;border-radius:4px;background:#344158;overflow:hidden}.pv-contrib-track:after{content:'';position:absolute;left:50%;top:0;bottom:0;border-left:1px solid #b6c5d9}.pv-contrib-fill{position:absolute;top:0;bottom:0;background:#67c6a4}.pv-contrib-fill.negative{background:#e58b8b}.pv-fill.negative{background:#e58b8b}.pv-donut{width:150px;height:150px;border-radius:50%;margin:10px auto;position:relative}
      .pv-donut:after{content:'';position:absolute;inset:27px;border-radius:50%;background:#172238}.pv-legend{font-size:12px;display:grid;gap:5px}
      .pv-legend-item{display:flex;align-items:center;gap:7px;overflow-wrap:anywhere}.pv-dot{width:10px;height:10px;flex:none;border-radius:3px}
      .pv-muted{font-size:12px;color:#b6c5d9}.pv-warning{margin:10px 0}
      @media(max-width:900px){.pv-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.pv-panels{grid-template-columns:1fr}}
      @media(max-width:390px){.pv-kpis{grid-template-columns:1fr 1fr}.pv-kpi{padding:9px}.pv-donut{width:125px;height:125px}.pv-donut:after{inset:24px}}
    `;section.append(style,node('h2','포트폴리오 한눈에 보기'));
    const kpis=node('div',null,'pv-kpis');
    const entries=[['확인된 보유종목 평가액',snap.knownSubtotal,'원'],['조회자료 매입금액',summary.costKrw,'원'],['평가손익',summary.profitKrw,'원'],['평가수익률',summary.returnPct,'%']];
    for(const [label,value,unit] of entries){const card=node('div',null,'pv-kpi');card.append(node('small',label),node('strong',Number.isFinite(value)?format(value)+unit:'미확인'));kpis.append(card)}section.append(kpis);
    const warning=node('p',(snap.complete?'조회된 계좌 범위 기준':'부분 합계 · 미조회 계좌 또는 시세 누락')+(snap.draft?' · 임시 검토자료 포함':'')+' · 현금·예수금 제외 · 실현손익·과거 추이 미연결','pv-muted pv-warning');section.append(warning);
    try{window.MYInvestPortfolioRiskV1?.render(section,snap,{format})}catch{}
    const panels=node('div',null,'pv-panels');
    const colors=['#69a7e9','#67c6a4','#e7bd70','#bb9de6','#e58b8b','#84c8d8','#a9bc7b'];
    function rowsFor(list){return(Array.isArray(list)?list:[]).filter(x=>x&&Number.isFinite(x.valueKrw)&&x.valueKrw>0)}
    const names=instrumentLabelIndex(snap.combined);
    function labelFor(x,map=labels){if(x.key===null||x.key===undefined)return '미확인';return map.get(x.key)||String(x.key)}
    function panel(title,list,mode,map=labels){const label=x=>labelFor(x,map);const box=node('section',null,'pv-panel');box.append(node('h3',title));const rows=(mode==='profit'?(Array.isArray(list)?list:[]).filter(x=>x&&Number.isFinite(x.profitKrw)).slice().sort((a,b)=>Math.abs(b.profitKrw)-Math.abs(a.profitKrw)):rowsFor(list).slice().sort((a,b)=>b.valueKrw-a.valueKrw));if(!rows.length){box.append(node('p','확인된 평가액 없음 · 미보유를 뜻하지 않습니다.','pv-muted'));return box}
      const sum=rows.reduce((a,x)=>a+x.valueKrw,0);
      if(mode==='donut'){const donut=node('div',null,'pv-donut');donut.setAttribute('role','img');donut.setAttribute('aria-label',title+' · '+rows.map(x=>label(x)+' '+(x.valueKrw/sum*100).toFixed(1)+'%').join(', '));let pos=0;const stops=rows.map((x,i)=>{const from=pos;pos+=x.valueKrw/sum*100;return colors[i%colors.length]+' '+from.toFixed(3)+'% '+pos.toFixed(3)+'%'});donut.style.background='conic-gradient('+stops.join(',')+')';box.append(donut);const legend=node('div',null,'pv-legend');rows.forEach((x,i)=>{const item=node('div',null,'pv-legend-item'),dot=node('span',null,'pv-dot');dot.style.background=colors[i%colors.length];item.append(dot,node('span',label(x)+' · '+(x.valueKrw/sum*100).toFixed(1)+'%'));legend.append(item)});box.append(legend)}
      else{const max=Math.max(...rows.map(x=>mode==='profit'?Math.abs(x.profitKrw):x.valueKrw));rows.slice(0,12).forEach(x=>{const item=node('div',null,'pv-bar-row'),line=node('div',null,'pv-bar-label');const val=mode==='profit'?x.profitKrw:x.valueKrw;line.append(node('span',label(x)),node('span',Number.isFinite(val)?format(val)+'원':'미확인'));item.append(line);const track=node('div',null,'pv-track'),fill=node('div',null,'pv-fill'+(Number.isFinite(val)&&val<0?' negative':''));fill.style.width=(Number.isFinite(val)&&max>0?Math.min(100,Math.abs(val)/max*100):0)+'%';track.append(fill);item.append(track);box.append(item)});if(rows.length>12)box.append(node('p','상위 12개 표시 · 나머지 '+(rows.length-12)+'개 생략 · 전체 '+rows.length+'개 기준','pv-muted'))}
      return box}
    panels.append(panel('계좌별 평가액 비중',result.accounts,'donut'),panel('국내·해외 구성',snap.byMarket,'donut'),panel('계좌별 평가손익',result.accounts,'profit'),panel('종목별 평가액 집중도',result.exposures,'value',names),renderProfitContribution(snap));section.append(panels);
    const risk=result.risk||{};section.append(node('p',risk.unknownExposure?'식별자 미확인 종목이 있어 집중도 확정 불가':risk.incomplete?'조회 범위가 불완전하여 집중도는 부분 자료 기준':risk.concentrated?.length?'단일 종목 25% 이상 집중 경고':'집중도는 조회된 평가액 기준이며 미연결 자산은 제외','pv-muted'));
    {const how=window.MYInvestMethodNoteV1?.make?.(document,'accountsOverview');if(how)section.append(how)}
    section.append(node('p','표 아래의 원본 계좌별 자료와 평단가는 변경하지 않습니다. 그래프의 비중은 확인된 양의 원화 평가액만을 분모로 계산합니다. 환율 기준시각이 없으면 확인할 수 없습니다.','pv-muted'));
    target.append(section);
  }
  // 한눈에 맨 위: 자산 증감 요약(원금 투입·실현 매매손익·현금 수익·지금 평가손익). 다시 그릴 때 이전 것을 정리한다.
  let flowView=null;
  function renderFlowSummary(target,snap){
    flowView?.destroy?.();flowView=null;const CL=window.MYInvestCashLedgerV1;if(!CL?.mountSummary)return;
    const host=node('div');target.append(host);
    const accountsList=Array.isArray(snap.result?.accounts)?snap.result.accounts:[];
    flowView=CL.mountSummary(host,{unrealized:()=>new Map(accountsList.filter(x=>x&&x.key!=null).map(x=>[x.key,x.profitKrw]))});
  }
  // 한눈에: 하루 1회 평가액 기록 그래프. 계산이 끝날 때마다 조건이 맞으면 오늘 값을 저장한다(완성된 날만, 하루 몇 번 이하).
  let assetView=null;
  function renderAssetHistory(target){
    assetView?.destroy?.();assetView=null;const AD=window.MYInvestAssetDailyV1;if(!AD?.mount)return;
    const host=node('div');target.append(host);assetView=AD.mount(host);
  }
  function renderReport(target,snap,tab){
    const result=snap.result;target.replaceChildren();if(tab!=='overview'&&tab!=='analysis'){flowView?.destroy?.();flowView=null;assetView?.destroy?.();assetView=null}
    try{window.MYInvestAssetDailyV1?.record?.(snap)}catch{}
    if(snap.testRows.length)target.append(note('합성 저장 검증자료 '+snap.testRows.length+'행은 실제 자산 합계·통합 수량·손익에서 제외했습니다.'));
    if(tab==='overview'||tab==='analysis'){
      const labels=accountLabelIndex(snap.details),names=instrumentLabelIndex(snap.combined);
      try{renderFlowSummary(target,snap)}catch{}
      try{renderAssetHistory(target)}catch{}
      portfolioVisuals(target,snap,labels);
      target.append(note((snap.complete?'조회된 계좌 범위의 합계':'부분 합계 · 미조회 계좌/누락 시세 제외')+(snap.draft?' · 외부계좌 임시 검토값 포함':'')));
      const breakdown=node('details',null,'card account-breakdown');
      breakdown.open=tab==='analysis';
      breakdown.append(node('summary','세부 평가금액·계좌·통화·종목별 표'));
      const summary=scrollRegion('평가 요약 표'),summaryTable=node('table',null,'keep-rows'),summaryHead=node('tr'),summaryBody=node('tr');
      for(const [title,value] of [['확인된 평가금액(KRW)',snap.knownSubtotal],['조회자료 매입금액(KRW)',result.summary.costKrw],['조회자료 평가손익(KRW)',result.summary.profitKrw],['수익률(%)',result.summary.returnPct]]){summaryHead.append(node('th',title));summaryBody.append(node('td',format(value)))}const summaryThead=node('thead'),summaryTbody=node('tbody');summaryThead.append(summaryHead);summaryTbody.append(summaryBody);summaryTable.append(summaryThead,summaryTbody);summary.append(summaryTable);breakdown.append(summary);
      target.append(note('NH 마지막 조회: '+(NH_ACCOUNT_UPDATED||'미조회')+' · 외부계좌 저장자료: '+(snap.externalLoaded?'조회됨':'미조회')+' · 서로 다른 통화의 금액을 임의 환산하지 않습니다.'));
      target.append(note('보유종목 평가 기준입니다. 예수금·현금과 미연결 계좌를 포함한 전체 순자산으로 간주하지 않습니다.'));
      for(const [title,list,map] of [['계좌별 비중·평가손익',result.accounts,labels],['국내·해외 비중',snap.byMarket,labels],['보유 통화별 원화 평가액',result.byCurrency,labels],['종목별 집중도·평가손익',result.exposures,names]]){
        const section=node('section',null,'card');section.append(node('h2',title));if(!list.length)section.append(note('미조회'));
        if(list.length){const wrap=scrollRegion(title+' 표'),table=node('table',null,'keep-rows'),thead=node('thead'),head=node('tr');for(const h of ['구분','평가금액(KRW)','평가손익(KRW)','비중(%)'])head.append(node('th',h));thead.append(head);table.append(thead);const tbody=node('tbody');for(const row of list){const label=row.key===null?'미확인':map.get(row.key)||row.key;const tr=node('tr');for(const value of [label,format(row.valueKrw),format(row.profitKrw),row.weight===null?'미확인':format(row.weight*100)])tr.append(presentCell(value));tbody.append(tr)}table.append(tbody);wrap.append(table);section.append(wrap)}breakdown.append(section);
      }
      target.append(breakdown);
      target.append(note(result.risk.unknownExposure?'종목 집중 위험: 식별자 미확인 종목이 있어 확정할 수 없습니다.':result.risk.incomplete?'종목 집중 위험: 조회 범위가 불완전합니다.':result.risk.concentrated.length?'종목 집중 위험: 확인된 평가액의 25% 이상을 차지하는 종목이 있습니다.':'조회된 범위에서 25% 이상 단일 종목 집중 없음'));
      target.append(note('실현손익·현금 수익은 저장된 매매·입출금 기록으로 계산해요(이동평균 원가). 자산 추이는 계좌를 모두 조회한 평일의 평가액으로 그려요(같은 날은 마지막 값).'));
    }else if(tab==='holdings'){
      combinedTable(target,snap);
      window.MYInvestAvgPriceCoachV1?.render(target,snap);
      target.append(note('계좌별 원본 상세입니다. 동일 종목의 통합 노출은 자산·손익 분석에서 확인합니다. 평가금액·평가손익은 원화, 평균매입가·현재가는 거래 통화 기준입니다.'));
      const {wrap,table}=scrollTable('계좌별 원본 보유종목 표'),head=node('tr');for(const h of ['증권사','계좌명','계좌 유형','종목','종목코드','시장','통화','수량','평균매입가','현재가','평가금액(KRW)','평가손익(KRW)','수익률','자료 출처','최근 갱신'])head.append(node('th',h));const thead=node('thead');thead.append(head);table.append(thead);const body=node('tbody');let previousAccount=null;
      snap.details.map((row,i)=>({row,analysis:result.rows[i]})).sort((a,b)=>(a.row.broker||'').localeCompare(b.row.broker||'','ko')||(a.row.accountLabel||'').localeCompare(b.row.accountLabel||'','ko')||a.row.accountKey.localeCompare(b.row.accountKey)||(a.row.name||'').localeCompare(b.row.name||'','ko')).forEach(({row,analysis})=>{const groupKey=row.broker+'|'+row.accountKey;if(groupKey!==previousAccount){const group=node('tr'),cell=node('th',(row.broker||'증권사 미지정')+' · '+row.accountLabel);cell.colSpan=15;cell.scope='rowgroup';group.append(cell);body.append(group);previousAccount=groupKey}const tr=node('tr');for(const value of [row.broker||'증권사 미지정',row.accountLabel,({GENERAL:'일반',ISA:'ISA',PENSION:'연금저축',IRP:'IRP'})[row.accountType]||row.accountType,displayName(row,!!analysis.identity),row.code||'미확인',row.market==='domestic'?'국내':'해외',row.currency,format(row.quantity),format(row.avgPrice),format(row.currentPrice),format(analysis.valueKrw),format(analysis.profitKrw),format(analysis.returnPct),row.source+(row.draft?' · 임시':''),row.observedAt||row.receivedAt&&'수신 '+row.receivedAt||row.storedAt&&'저장 '+row.storedAt||'미확인'])tr.append(presentCell(value));body.append(tr)});
      table.append(body);wrap.append(table);target.append(wrap);if(!snap.details.length)target.append(note('미조회 · 보유종목이 없다는 뜻이 아닙니다.'));
    }
  }
  // 보유종목 메뉴: 모든 계좌를 한 목록(카드)으로 보고, 계좌 칩으로 거른다. 표 대신 카드라 접은 폴드 화면에서도 가로로 밀리지 않는다.
  function holdingKind(row){if(row.source==='NH')return 'nh';if(['ISA','PENSION','IRP'].includes(row.accountType))return row.accountType;return 'other'}
  function signed(v){return Number.isFinite(v)?(v>0?'+':'')+format(v):'—'}
  function toneOf(v){return Number.isFinite(v)&&v!==0?(v>0?'hv-up':'hv-down'):''}
  function renderHoldingsView(target,snap,state,{onChange,onRefresh}){
    const result=snap.result||{},analysis=Array.isArray(result.rows)?result.rows:[];
    target.replaceChildren();const box=node('section',null,'card hv'),style=node('style');style.textContent=HOLD_CSS;box.append(style);
    const head=node('div',null,'hv-row'),refresh=node('button','새로고침');refresh.type='button';refresh.addEventListener('click',onRefresh);
    const modeBtn=node('button',state.mode==='combined'?'계좌별로 보기':'같은 종목 합쳐 보기');modeBtn.type='button';modeBtn.addEventListener('click',()=>onChange({mode:state.mode==='combined'?'account':'combined'}));
    const add=node('a','+ 등록하기');add.href='#/accounts/register';head.append(refresh,modeBtn,add);box.append(node('h2','보유종목'),head);
    if(snap.testRows?.length)box.append(node('p','합성 저장 검증자료 '+snap.testRows.length+'행은 합계에서 뺐어요.','hv-msg'));
    let items;
    if(state.mode==='combined'){
      items=(snap.combined||[]).map(row=>({key:'c|'+(row.code||row.name||''),name:displayName(row,row.verified),qty:row.quantity,avg:row.avgPrice,price:row.currentPrice,cur:row.currency&&row.currency!=='KRW'?row.currency:null,value:row.valueKrw,profit:row.profitKrw,ret:row.returnPct,group:'전체 계좌 합산',extra:row.accountCount>1?row.accountCount+'개 계좌에 나눠 있어요':'',warn:!row.verified?'종목 확인 필요':row.partial?'일부 시세 미확인':'',retKey:row.code?'KR:'+row.code:null,code:row.code,peek:{code:row.code,market:row.market,identity:row.identity,currency:row.currency,country:row.country}}));
    }else{
      const chips=node('div',null,'hv-chips');
      for(const [key,title] of HOLD_CHIPS){const b=node('button',title);b.type='button';b.setAttribute('aria-pressed',String(state.filter===key));b.addEventListener('click',()=>onChange({filter:key}));chips.append(b)}
      box.append(chips);
      items=(snap.details||[]).map((row,i)=>({row,a:analysis[i]||{}})).filter(({row})=>state.filter==='all'||holdingKind(row)===state.filter)
        .sort((x,y)=>(x.row.broker||'').localeCompare(y.row.broker||'','ko')||(x.row.accountLabel||'').localeCompare(y.row.accountLabel||'','ko'))
        .map(({row,a})=>({key:'a|'+(row.accountKey||'')+'|'+(row.code||row.name||''),name:displayName(row,!!a.identity),qty:row.quantity,avg:row.avgPrice,price:row.currentPrice,cur:row.currency&&row.currency!=='KRW'?row.currency:null,value:a.valueKrw,profit:a.profitKrw,ret:a.returnPct,group:(row.broker||'증권사 미지정')+' · '+(row.accountLabel||''),extra:'',code:row.market==='domestic'?row.code:null,peek:{code:row.code,market:row.market,identity:a.identity,currency:row.currency,country:row.country},warn:row.draft?'저장 전 임시 자료':!row.code&&row.match?.status==='proposal'?'종목코드 없음 · 등록에서 「코드 붙이기」를 누르면 시세가 붙어요':!row.code?'종목코드 확인 필요':!Number.isFinite(row.currentPrice)?'시세 받는 중':'',retKey:row.code&&window.MYInvestCashLedgerV1?.bookOfAccountKey?(window.MYInvestCashLedgerV1.bookOfAccountKey(row.accountKey)||'unknown')+'|KR:'+row.code:null}));
    }
    // 종목별 총수익 = 평가손익 + 실현 매매손익 + 배당·분배금(저장된 기록이 있을 때만). 줄을 누르면 보인다.
    const CL=window.MYInvestCashLedgerV1,returns=CL?.current?.()?.returns||null;
    if(returns)for(const x of items){
      const r=returns.get(x.retKey);if(!r||(!Math.round(r.realized)&&!Math.round(r.income)))continue;
      const total=(Number.isFinite(x.profit)?x.profit:0)+r.realized+r.income;
      x.total='총수익 '+signed(total)+'원 · 실현 '+signed(r.realized)+' · 배당 '+format(r.income)+(r.unknownSells?' · 매수 기록 없는 매도 '+r.unknownSells+'건 제외':'');
    }
    const sum=(k,list=items)=>list.reduce((t,x)=>Number.isFinite(x[k])?t+x[k]:t,0),value=sum('value'),profit=sum('profit'),cost=value-profit,missing=items.filter(x=>!Number.isFinite(x.value)).length;
    const sumBox=node('div',null,'hv-sum');
    for(const [label,text,tone] of [['평가금액',format(value)+'원',''],['평가손익',signed(profit)+'원',toneOf(profit)],['수익률',cost>0?(profit/cost*100).toFixed(2)+'%':'—',toneOf(profit)]]){const c=node('div'),strong=node('strong',text,tone);c.append(node('small',label),strong);sumBox.append(c)}
    box.append(sumBox,node('p',items.length+'종목'+(missing?' · 시세를 확인하지 못한 '+missing+'종목은 합계에서 빠졌어요':'')+(snap.complete===false?' · 일부 계좌를 아직 못 불러왔어요':''),'hv-msg'));
    // 정렬: 평가금액·손익률·비중(같은 단추를 다시 누르면 오름·내림이 바뀐다). 비중은 그 계좌(합쳐 보기면 전체) 안에서의 몫.
    const sorts=node('div',null,'hv-chips');sorts.setAttribute('aria-label','정렬');
    for(const [key,title] of [['value','평가금액'],['ret','손익률'],['share','비중']]){const on=state.sort===key,b=node('button',title+(on?(state.asc?' ↑':' ↓'):''));b.type='button';b.setAttribute('aria-pressed',String(on));b.addEventListener('click',()=>onChange({sort:key,asc:on?!state.asc:false,pages:{}}));sorts.append(b)}
    box.append(sorts);
    const L=window.MYInvestAccountListV1,groups=new Map();
    for(const x of items){const g=groups.get(x.group)||[];g.push(x);groups.set(x.group,g)}
    const pct=v=>Number.isFinite(v)?(v>0?'+':'')+Number(v).toFixed(2)+'%':'—',price=(v,cur)=>Number.isFinite(v)?format(v)+(cur?' '+cur:''):'—';
    const cols=[{key:'name',label:'종목',line:1,name:true,width:'minmax(6.5em,1.7fr)'},{key:'value',label:'평가금액',line:1,num:true,width:'minmax(0,1.15fr)'},{key:'ret',label:'손익률',line:1,num:true,width:'minmax(0,.85fr)'},
      {key:'qty',label:'수량',short:'수량',line:2,num:true},{key:'avg',label:'평균단가',short:'평단',line:2,num:true,width:'minmax(0,1.05fr)'},{key:'price',label:'현재가',short:'현재',line:2,num:true,width:'minmax(0,1.05fr)'},{key:'today',label:'오늘',short:'오늘',line:2,num:true,width:'minmax(0,.85fr)'},{key:'share',label:'비중',short:'비중',line:2,num:true,width:'minmax(0,.7fr)'}];
    const PAGE=20,wrapGroups=node('div',null,'al-groups');
    for(const [name,list] of groups){
      const gv=sum('value',list),gp=sum('profit',list);for(const x of list)x.share=gv>0&&Number.isFinite(x.value)?x.value/gv*100:null;
      const keyOf=x=>state.sort==='ret'?x.ret:state.sort==='share'?x.share:x.value;
      list.sort((x,y)=>{const a=keyOf(x),b=keyOf(y),fa=Number.isFinite(a),fb=Number.isFinite(b);if(fa!==fb)return fa?-1:1;return fa&&a!==b?(state.asc?a-b:b-a):String(x.key).localeCompare(String(y.key))});
      const panel=node('section',null,'al-panel'),h=node('h3');h.append(node('span',name),node('small',list.length+'종목 · '+format(gv)+'원 · '+signed(gp)));panel.append(h);
      if(!L){panel.append(node('p','목록 모듈을 불러오지 못했어요.','hv-msg'));wrapGroups.append(panel);continue}
      const {page,pages}=L.clampPage(state.pages?.[name]||1,list.length,PAGE);
      const rows=list.slice((page-1)*PAGE,page*PAGE).map(x=>{
        // 국내·미국 종목은 이름을 누르면 차트 미리보기(국내: 서버 저장 일봉·5분 기록, 미국: 종목 분석과 같은 일봉)를 연다.
        // 미국 여부는 위험표와 같은 판단(검증된 US 식별자 또는 증권사가 준 국가)을 쓴다. 줄의 나머지를 누르면 상세가 펼쳐진다.
        const R=window.MYInvestPortfolioRiskV1,code=R?.peekCode?R.peekCode(x.peek||{}):/^[0-9][0-9A-Z]{5}$/.test(String(x.code||''))?String(x.code):null,label=node(code?'button':'span',null,code?'al-link':null);
        // 오늘 등락률: 이미 받아 둔 값만(새 조회 없음). 모르면 —, 해외 종목은 까닭을 줄 상세와 목록 아래에 적는다.
        let today=null,why=null;try{today=R?.todayOf?R.todayOf(x.peek||{}):null;why=R?.todayWhy?.(x.peek||{})||null}catch{}
        if(code){label.type='button';label.setAttribute('data-stock',code+'|'+(typeof x.name==='string'?x.name:code));label.title='눌러서 차트 보기'}
        if(x.name&&typeof x.name==='object'&&x.name.nodeType)label.append(x.name);else label.textContent=x.name==null?'':String(x.name);
        if(x.warn)label.append(node('span',x.warn,'al-tag warn'));
        const detail=[x.total,x.extra,Number.isFinite(x.profit)?'평가손익 '+signed(x.profit)+'원':'',why?'오늘 등락률: '+why:''].filter(Boolean).join(' · ');
        return {cells:{name:label,value:format(x.value),ret:pct(x.ret),qty:format(x.qty),avg:price(x.avg,x.cur),price:price(x.price,x.cur),today:R?.todayText?R.todayText(today):'—',share:Number.isFinite(x.share)?x.share.toFixed(1)+'%':'—'},
          tones:{ret:toneOf(x.profit).replace('hv-','al-'),today:today?toneOf(today.rate).replace('hv-','al-'):''},detail,open:!!state.open?.[x.key],onToggle:on=>{state.open=state.open||{};if(on)state.open[x.key]=true;else delete state.open[x.key]}};
      });
      panel.append(L.table(cols,rows,{label:name+' 보유종목',className:'al-wide8'}),L.pager(page,pages,p=>onChange({pages:{...(state.pages||{}),[name]:p}}),{label:name}));
      wrapGroups.append(panel);
    }
    if(!items.length)box.append(node('p',snap.status==='empty'||snap.complete?'이 조건에 맞는 보유종목이 없어요.':'아직 보유종목을 불러오지 못했어요. 새로고침을 눌러 보세요.','hv-msg'));
    else box.append(wrapGroups);
    try{for(const text of window.MYInvestPortfolioRiskV1?.todayNotes?.(items.map(x=>({name:typeof x.name==='string'?x.name:x.peek?.code,row:x.peek||{}})))||[])box.append(node('p',text,'hv-msg'))}catch{}
    if(returns&&items.some(x=>x.total))box.append(node('p','실현손익·배당을 더한 총수익은 종목 줄을 누르면 보여요.','hv-msg'));
    {const how=window.MYInvestMethodNoteV1?.make?.(document,'accountsHoldings');if(how)box.append(how)}
    const more=node('p',null,'hv-msg'),nhLink=node('a','NH 일반계좌 원본 화면'),spLink=node('a','ISA·연금·IRP 원본 표');nhLink.href='#/accounts/nh';spLink.href='#/accounts/special';more.append(nhLink,node('span',' · '),spLink);box.append(more);
    target.append(box);
    try{window.MYInvestAvgPriceCoachV1?.render(target,snap)}catch{}
  }
  // 설정 메뉴: 계좌·증권사 목록, 자동 갱신, 시세 실패 진단. 기존 외부계좌 영역에서 이 세 부분만 보이게 한다(요소를 옮기지 않아 기존 기능이 그대로 동작).
  function settingsMode(on){
    const ext=document.getElementById('externalAssetSection');if(!ext||!ext.classList)return;
    const keep=[document.getElementById('externalAccountManager'),document.getElementById('externalAutoRefresh')?.closest?.('.hr')?.parentElement?.closest?.('.hr')||document.getElementById('externalAutoRefresh')?.closest?.('.hr'),document.getElementById('externalQuoteDiagnostics')?.closest?.('details')].filter(Boolean);
    const autoNote=keep[1]?.nextElementSibling;if(autoNote)keep.push(autoNote);
    for(const el of keep)el.classList[on?'add':'remove']('acct-keep');
    ext.classList[on?'add':'remove']('acct-settings');
    if(on&&!document.getElementById('acctSettingsStyle')){const st=document.createElement('style');st.id='acctSettingsStyle';st.textContent='#externalAssetSection.acct-settings>*:not(.acct-keep){display:none!important}#externalAssetSection.acct-settings details.acct-keep[open]{max-height:none}';document.head?.append(st)}
  }
  const specialKinds=Object.freeze([['ISA','ISA'],['PENSION','연금저축'],['IRP','IRP']]);
  const specialColumns=Object.freeze(['증권사','계좌명','종목','수량','평단가(KRW)','현재가(KRW)','출처','시세 출처','시세 관측시각']);
  function specialReportInput(ctx,developmentNote){
    const snap=ctx.snapshot(),groups={ISA:[],PENSION:[],IRP:[]};
    for(const row of snap.details){
      if(!Object.hasOwn(groups,row.accountType))continue;
      groups[row.accountType].push([row.broker||'증권사 미지정',row.accountLabel,row.name,format(row.quantity),format(row.avgPrice),format(row.currentPrice),row.source+(row.draft?' · 임시':''),row.quoteSource||'미확인',row.observedAt||'미확인']);
    }
    return {groups,testCount:snap.testRows.length,developmentNote};
  }
  function sameSpecialReport(next,prior){
    return prior!==null&&next.testCount===prior.testCount&&next.developmentNote===prior.developmentNote&&
      specialKinds.every(([key])=>{
        const a=next.groups[key],b=prior.groups[key];
        return a.length===b.length&&a.every((row,i)=>row.every((value,j)=>Object.is(value,b[i][j])));
      });
  }
  function renderSpecialReport(target,input){
    target.replaceChildren();
    if(input.testCount)target.append(note('합성 저장 검증자료 '+input.testCount+'행은 실제 자산 합계·통합 수량·손익에서 제외했습니다.'));
    target.append(note('ISA·연금저축·IRP는 기존 OCR·수동 입력 자료를 사용합니다. 확인한 NH 공식 공개 문서에서 특수계좌 지원 범위·상품 코드는 미확인, 실제 직접 조회는 미검증입니다. 일반계좌 코드를 임의 적용하지 않습니다. 수정·저장·복구는 외부계좌 메뉴에서 기존 절차로 진행합니다.'));
    for(const [kind,label] of specialKinds){
      const section=node('section',null,'card');section.append(node('h2',label));
      const rows=input.groups[kind];
      if(rows.length){
        const {wrap,table}=scrollTable(label+' 보유종목 표'),thead=node('thead'),header=node('tr'),tbody=node('tbody');
        for(const title of specialColumns)header.append(node('th',title));
        thead.append(header);
        for(const row of rows){const tr=node('tr');for(const value of row)tr.append(presentCell(value));tbody.append(tr)}
        table.append(thead,tbody);wrap.append(table);section.append(wrap);
      }else section.append(note('저장자료 미조회 또는 해당 구분 자료 없음'));
      target.append(section);
    }
    if(input.developmentNote)target.append(note(input.developmentNote));
  }
  function getDevelopmentNote(ctx){
    if(!ctx.development())return null;
    return ctx.accountReads()?'기존 인증된 계좌 경로입니다. '+(window.MYINVEST_TRANSPORT_CONFIG?.externalStore?'OCR·수동 입력 자료는 저장 전 검토 후 저장·복구할 수 있습니다. 이전 버전은 복구 이력으로 유지합니다.':window.MYINVEST_TRANSPORT_CONFIG?.externalTestStore?'선택한 합성 테스트 모드에서는 고정 합성자료만 저장·복구합니다.':'현재 중계는 조회 모드입니다. 저장·복구는 계좌관리 옵션으로 연결하세요.'):'현재 중계는 계좌관리 모드로 시작되지 않았습니다. 계좌관리 옵션으로 연결한 뒤 이용하세요.';
  }
  // 계좌 API 연결 진단: 검증·진단 화면(개발) 또는 설정 화면(운영)에서 관리한다. 내 계좌관리 화면에서는 뺐다.
  function mountAccountConnectionCheck(host){
    if(!host)return null;const dev=()=>window.MYINVEST_TRANSPORT_CONFIG?.devSession===true;
    const diagnostic=node('section',null,'card'),connection=node('p','계좌 API 연결 상태는 아래 버튼으로 확인할 수 있습니다.','mini');connection.id='accountConnectionStatus';connection.setAttribute('role','status');
        const actions=node('div',null,'hr');actions.dataset.shellControl='true';
        actions.append(button('계좌 연결 상태 확인',async()=>{
          const session=LS('invest_session_token');if(!session){connection.textContent='로그인이 필요합니다.';return}connection.textContent='기존 인증·GAS 연결 확인 중…';
          try{
            const auth=await post({action:'sessionInfo',token:session}),identity=await auth.json();
            if(session!==LS('invest_session_token'))return;
            if(!auth.ok||identity.success!==true||identity.mustChangePassword){connection.textContent='인증 만료 또는 재인증 필요 · 다시 로그인하세요.';return}
            const response=await post({action:'appVersion'}),metadata=await response.json();if(session!==LS('invest_session_token'))return;
            if(!response.ok||metadata.success!==true||metadata.gatewayVersion!==2||metadata.storeEngine!=='account-store-v2'){connection.textContent='GAS V2 식별 확인 실패 · 기존 연결 설정을 확인하세요.';return}
            connection.textContent='로그인 유효 · NH 관리자 권한 '+(identity.isAdmin?'확인':'없음')+' · GAS V2 연결 확인 · '+(dev()?(metadata.developmentAccountReads===true?'격리 계좌 읽기 허용 · '+(metadata.developmentExternalStore===true?'검토 후 계좌자료 저장·복구 사용':metadata.developmentExternalTestStore===true?'합성 테스트자료 저장·복구만 허용':'현재 연결은 저장·복구 미허용'):'현재 중계에서 계좌 기능을 제공하지 않습니다. 계좌관리 옵션으로 중계를 시작하세요.'):'기존 계좌 조회·저장 경로 사용 · 실제 조회와 저장 결과는 각 기능에서 확인하세요.')+' · 이 진단은 실제 계좌를 조회하거나 저장하지 않습니다.';
          }catch{if(session===LS('invest_session_token'))connection.textContent='연결 진단 실패 · 인증·중계·GAS 통신 상태를 확인하세요.'}
        }));
        const loadTest=button('합성 저장 검증자료 불러오기',async()=>{
          const session=LS('invest_session_token');if(!session||window.MYINVEST_TRANSPORT_CONFIG?.externalTestStore!==true){connection.textContent='현재 연결은 합성자료 저장 검증을 허용하지 않습니다.';return}
          try{
            const response=await fetch('data/account-test-holdings.json',{cache:'no-store'});if(!response.ok)throw Error();const rows=await response.json();if(session!==LS('invest_session_token'))return;
            const canonical=x=>JSON.stringify([x.accountType,x.code,x.name,x.quantity,x.avgPrice,x.source]),allowed=new Set(rows.map(canonical));
            if(!EXT_SAVED_REV||[...EXT_ASSETS,...EXT_SAVED_ROWS].some(row=>!allowed.has(canonical(row)))){connection.textContent='기존 저장자료 또는 임시자료가 승인된 합성 검증자료와 다릅니다. 기존 자료를 변경하지 않았습니다.';return}
            if(extImport(rows)){renderExternalAssets();showExternalSaveButton()}connection.textContent='합성 테스트자료만 임시 목록에 준비했습니다. 외부계좌 메뉴에서 검토 후 저장하세요. 실제 OCR 자료 저장은 이 검증 권한에 포함되지 않습니다.';
          }catch{if(session===LS('invest_session_token'))connection.textContent='합성 검증자료를 준비하지 못했습니다. 기존 자료는 변경하지 않았습니다.'}
        });loadTest.id='loadAccountTestData';actions.append(loadTest);diagnostic.append(node('h2','계좌 API 연결 진단'),actions,connection);
    const testOn=window.MYINVEST_TRANSPORT_CONFIG?.externalTestStore===true;loadTest.disabled=!testOn;loadTest.hidden=!testOn;
    host.append(diagnostic);return diagnostic;
  }
  window.MYInvestAccountConnectionCheckV1=Object.freeze({mount:mountAccountConnectionCheck});
  DashboardPages.register('accounts',()=>{
    // held: 마지막으로 그린 보유 종목 코드(공용 현재가 알림 거르기용). quiet: 시세만 다시 계산 중.
    let held=null,quiet=false;const codesOf=snap=>{
      // 미국으로 확인된 종목의 코드만 시세 채우기에 넘긴다(수량·평단은 넘기지 않음).
      try{const R=window.MYInvestPortfolioRiskV1,H=window.MYInvestHoldingQuotesV1?.shared;if(R?.peekCode&&H?.holdUs)H.holdUs((snap?.combined||[]).filter(r=>r?.market==='overseas').map(r=>R.peekCode(r)).filter(Boolean))}catch{}
      return new Set((snap?.combined||[]).map(r=>r?.code).filter(Boolean))};
    let tab='overview',route=null,priorSpecial=null,lastReport=null,lastPortfolioTab=null,tradeView=null,registerView=null,activeContext=null,reportRoot=null,coachEl=null,progressEl=null;
    const holdState={filter:'all',mode:'account',sort:'value',asc:false,pages:{},open:{}};
    const page=DashboardPages.legacy({
      build(view,ctx,attach){
        const nav=node('nav',null,'account-nav');nav.setAttribute('aria-label','계좌관리 하위 메뉴');nav.dataset.shellControl='true';for(const [key,title] of tabs){const link=node('a',title);link.href='#/accounts/'+key;link.dataset.accountTab=key;nav.append(link)}
        const progress=node('p','계좌 불러오는 중…','mini');progress.id='accountFetchProgress';progress.setAttribute('role','status');const coachNav=node('section',null,'card');coachEl=coachNav;progressEl=progress;
        coachNav.dataset.module='account-trade-review-link';
        const coachLink=node('a','거래 패턴·실현손익·보유종목 투자코치');coachLink.href='#/coach/holding';
        const performanceLink=node('a','실현손익·투자성과');performanceLink.href='#/coach/performance';const habitsLink=node('a','매매습관');habitsLink.href='#/coach/habits';coachNav.append(coachLink,node('span',' · '),performanceLink,node('span',' · '),habitsLink,note('투자코치는 저장된 매매내역으로 분석해요. 지금 보이는 평가손익과는 따로 계산돼요.'));
        view.append(nav,progress,coachNav,node('div',null,'account-report'));attach('nhAccountSection');attach('externalAssetSection');
      },
      refresh:async(ctx,force)=>{
        const progress=document.getElementById('accountFetchProgress');
        if(progress)progress.textContent=ctx.accountReads()?'계좌 불러오는 중…':'지금 연결에서는 계좌를 불러올 수 없어요.';
        if(!ctx.accountReads())return;
        const timing=globalThis.MYInvestWebPerformance?.dataStart?.('accounts','ANY','general');
        try{
          await ctx.accounts(force,()=>timing?.first());
          timing?.end('ready');
          if(progress)progress.textContent='계좌를 불러왔어요.';
        }catch(error){
          timing?.end('failed');
          if(progress)progress.textContent='일부 계좌를 불러오지 못했어요. 보이는 값은 이전 자료일 수 있어요.';
          throw error;
        }
      },
      update(view,ctx){
        tab=route?.tab||'overview';const navTab=tabGroup[tab]||tab;for(const link of view.querySelectorAll('[data-account-tab]')){if(link.dataset.accountTab===navTab)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current')}
        if(coachEl)coachEl.hidden=!(tab==='overview'||tab==='analysis');if(progressEl)progressEl.hidden=tab==='register'||tab==='settings';
        if(window.ExternalAccountUI)ExternalAccountUI.mount();
        initBrokerSelector();const nh=document.getElementById('nhAccountSection'),ext=document.getElementById('externalAssetSection');nh.hidden=tab!=='nh';if(tab==='nh')try{accountBrokerPicker(nh)}catch{}ext.hidden=tab!=='ocr'&&tab!=='settings';try{settingsMode(tab==='settings')}catch{}document.getElementById('nhAccountCards').hidden=true;document.getElementById('externalSummaryCards').hidden=true;
        const report=view.querySelector('.account-report'),developmentNote=getDevelopmentNote(ctx);activeContext=ctx;reportRoot=report;
        const testButton=view.querySelector('#loadAccountTestData');if(testButton){testButton.disabled=window.MYINVEST_TRANSPORT_CONFIG?.externalTestStore!==true;testButton.hidden=window.MYINVEST_TRANSPORT_CONFIG?.externalTestStore!==true}
        if(tab!=='trades'&&tradeView){tradeView.destroy();tradeView=null;}
        if(tab!=='register'&&registerView){registerView.destroy();registerView=null;}
        if(tab==='trades'){
          lastReport=null;priorSpecial=null;lastPortfolioTab=null;
          const TV=window.MYInvestAccountTradesViewV1||null;
          if(!tradeView&&TV)tradeView=TV.create({host:report,context:ctx});
          if(tradeView)tradeView.check();else report.replaceChildren(note('매매내역 화면을 불러오지 못했어요.'));
          return;
        }
        if(tab==='register'){
          lastReport=null;priorSpecial=null;lastPortfolioTab=null;
          if(!registerView&&window.MYInvestAccountRegisterV1)registerView=window.MYInvestAccountRegisterV1.create({host:report,context:ctx});
          if(registerView)registerView.check();else report.replaceChildren(note('등록 화면을 불러오지 못했어요.'));
          return;
        }
        if(tab==='settings'){
          lastReport=null;priorSpecial=null;lastPortfolioTab=null;
          if(report.dataset?.view!=='settings'){
            report.replaceChildren(node('h2','설정'),note('계좌·증권사 목록 관리, 현재가 자동 갱신, 시세를 못 가져온 이유 확인은 아래에서 할 수 있어요. 계좌번호는 저장하지 않아요.'));
            if(report.dataset)report.dataset.view='settings';
          }
          return;
        }
        if(report.dataset)delete report.dataset.view;
        if(tab==='holdings'){
          lastPortfolioTab=null;priorSpecial=null;
          // 시세만 다시 계산할 때(quiet)는 장부를 다시 받지 않는다.
          const CL=window.MYInvestCashLedgerV1;if(!quiet)try{CL?.ensure?.(()=>{lastReport=null;ctx.emit?.()})}catch{}
          const snap=ctx.snapshot();held=codesOf(snap);const key=JSON.stringify(['holdings',{...holdState,open:null},NH_ACCOUNT_UPDATED,CL?.stamp?.()||'',snap]);
          if(lastReport!==key){
            const draw=current=>{renderHoldingsView(report,current,holdState,handlers);if(developmentNote)report.append(note(developmentNote));lastReport=JSON.stringify(['holdings',{...holdState,open:null},NH_ACCOUNT_UPDATED,CL?.stamp?.()||'',current])};
            const handlers={onChange(next){Object.assign(holdState,next);draw(ctx.snapshot())},onRefresh:async()=>{
              if(progressEl)progressEl.textContent='새로고침 중…';
              try{await ctx.accounts(true);if(typeof refreshExternalPrices==='function')await refreshExternalPrices(true)}catch{}
              if(progressEl)progressEl.textContent='';ctx.emit?.();
            }};
            draw(snap);
          }
          return;
        }
        if(tab==='special'){
          lastReport=null;lastPortfolioTab=null;
          // Only keep the last mounted display projection, not source account data.
          const input=specialReportInput(ctx,developmentNote);
          if(!sameSpecialReport(input,priorSpecial)){priorSpecial=null;renderSpecialReport(report,input);priorSpecial=input}
        }else{
          priorSpecial=null;
          // NH and OCR own their legacy sections; no portfolio calculation is
          // needed to show either tab. Keep only one previous projection.
          const snap=(tab==='nh'||tab==='ocr')?null:ctx.snapshot();if(snap)held=codesOf(snap);
          const testCount=snap?snap.testRows.length:EXT_ASSETS.filter(row=>row.source==='synthetic-test').length;
          const portfolioTab=tab==='overview'||tab==='analysis';
          const key=JSON.stringify([portfolioTab?'portfolio':tab,developmentNote,testCount,snap&&NH_ACCOUNT_UPDATED,snap]);
          if(lastReport!==key){
            // 다시 그려도 위험표를 옆으로 민 위치는 그대로 둔다.
            // 같은 탭에서 다시 그릴 때는 사용자가 연 '세부 표' 펼침 상태도 그대로 둔다.
            const scrolled=report.querySelector?.('.prk-scroll')?.scrollLeft||0,wasOpen=portfolioTab&&lastPortfolioTab===tab?report.querySelector?.('.account-breakdown')?.open:undefined;
            if(snap){renderReport(report,snap,tab);if(scrolled){const sc=report.querySelector?.('.prk-scroll');if(sc)sc.scrollLeft=scrolled}if(typeof wasOpen==='boolean'){const b=report.querySelector?.('.account-breakdown');if(b)b.open=wasOpen}}
            else{
              report.replaceChildren();
              if(testCount)report.append(note('합성 저장 검증자료 '+testCount+'행은 실제 자산 합계·통합 수량·손익에서 제외했습니다.'));
            }
            if(developmentNote)report.append(note(developmentNote));
            lastReport=key;
          }
          // Overview and analysis share one report. Only the disclosure changes
          // on explicit tab navigation; repeated data notifications preserve it.
          if(portfolioTab&&lastPortfolioTab!==tab){
            const breakdown=report.querySelector?.('.account-breakdown');
            if(breakdown)breakdown.open=tab==='analysis';
          }
          lastPortfolioTab=portfolioTab?tab:null;
        }
      }
    });
    // 다른 화면이나 늦게 끝난 조회가 공용 현재가(quote hub)에 보유 종목 값을 새로 넣으면 한눈에·보유종목을 다시 계산한다.
    // 조회는 하지 않고, 계좌 화면이 열려 있고 보일 때만, 1.5초 안의 변경은 한 번에 처리한다.
    // 받은 시각 기준 시세는 시간이 지나면 빠지므로(장중 5분) 1분마다 한 번 다시 계산해 표와 판정을 맞춘다.
    let hubTimer=0;
    const liveTab=()=>!!activeContext&&!['register','trades','settings','ocr','nh'].includes(tab)&&globalThis.document?.hidden!==true;
    // 입력 칸에 초점이 있으면(평단 코치 등) 다시 그리지 않고 잠시 뒤에 다시 본다.
    const typing=()=>{const a=globalThis.document?.activeElement;return !!a&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName||'')};
    const recompute=()=>{if(!liveTab())return;if(typing()){if(!hubTimer)hubTimer=globalThis.setTimeout?.(()=>{hubTimer=0;recompute()},5000)||0;return}quiet=true;try{activeContext.emit?.()}catch{}finally{quiet=false}};
    window.addEventListener?.('myinvest:quote-hub',e=>{
      if(!liveTab()||hubTimer)return;
      const keys=e?.detail?.keys;
      if(Array.isArray(keys)&&held&&!keys.some(k=>held.has(k)))return;
      hubTimer=globalThis.setTimeout?.(()=>{hubTimer=0;recompute()},1500)||0;
    });
    if(typeof globalThis.setInterval==='function')globalThis.setInterval(recompute,60000);
    window.addEventListener?.('myinvest:holding-quotes',()=>{if(activeContext&&!['register','trades','settings','ocr','nh'].includes(tab)){lastReport=null;try{activeContext.emit?.()}catch{}}});
    return {...page,resume(ctx){if(tab==='ocr')renderExternalAssets();else ctx.emit();return ctx.resumeAccount()},setRoute(next){route=next},mount(container,ctx){page.mount(container,ctx);try{window.MYInvestHoldingQuotesV1?.shared?.fill?.()}catch{}if(tab==='ocr')renderExternalAssets();applyExternalAutoRefresh()},unmount(){flowView?.destroy?.();flowView=null;const loggedOut=typeof activeContext?.authenticated==='function'&&!activeContext.authenticated();if(tradeView||registerView||loggedOut){lastReport=null;priorSpecial=null;lastPortfolioTab=null;}if(tradeView){tradeView.destroy();tradeView=null;}if(registerView){registerView.destroy();registerView=null;}try{settingsMode(false)}catch{}if(loggedOut)reportRoot?.replaceChildren();activeContext=null;stopExternalAutoRefresh();if(window.ExternalAccountUI)ExternalAccountUI.closeImport();page.unmount()}};
  });
})();
