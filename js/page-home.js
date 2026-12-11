/* Homepage: concise KST market priorities and verified-observation context.
   No fresh external provider, credential, account write, trade or synthetic quote. */
(function(root){
'use strict';
const {node,orderedCards,setText,setAttr}=DashboardPages;
const css=`.homev4{display:grid;gap:9px}.homev4-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.homev4-title{margin:0;font-size:16px}.homev4-sub{font-size:11px;color:#b6c5d9;margin:0}.homev4-switch{display:flex;gap:5px;flex-wrap:wrap}.homev4 button{cursor:pointer}.homev4-switch button,.homev4-actions button{border:1px solid #465775;color:#e7eef9;background:#172238;border-radius:7px;padding:6px 10px;min-height:34px}.homev4-switch button[aria-pressed="true"]{border-color:#72b5ff;background:#264365}.homev4-main{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.homev4-quote{border:1px solid #35445c;border-radius:9px;background:#172238;padding:10px;min-width:0;display:grid;gap:5px}.homev4-quote dt{font-size:12px;color:#b6c5d9}.homev4-quote dd{font-size:clamp(17px,1.9vw,23px);font-weight:750;letter-spacing:-.3px;margin:0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.homev4-quote .homev4-provenance{font-size:10px;color:#afc1d6;overflow-wrap:anywhere;line-height:1.35}.homev4-percent{font-size:13px;font-weight:750}.homev4-support{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.homev4-support>div{padding:6px 9px;border:1px solid #35445c;border-radius:7px;min-width:0}.homev4-support strong{display:block;font-size:12px}.homev4-support small{display:block;color:#b6c5d9;font-size:10px}.homev4-bottom{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:7px}.homev4-panel{border:1px solid #35445c;background:#172238;padding:11px;border-radius:9px;min-width:0}.homev4-panel h3{font-size:14px;margin:0 0 6px}.homev4-panel p{font-size:12px;margin:4px 0;line-height:1.5}.homev4-panel .homev4-major{font-size:16px;font-weight:750}.homev4-actions{display:flex;gap:5px;flex-wrap:wrap}.homev4-muted{color:#b6c5d9;font-size:11px!important}.homev4-asset{font-size:19px!important;font-weight:750;font-variant-numeric:tabular-nums}.homev4-insight{font-size:12px;line-height:1.45;color:#b6c5d9}.homev4 .market-up{color:#ff7777}.homev4 .market-down{color:#79b8ff}.homev4 .market-flat{color:#e7eef9}.homev4-editor[hidden]{display:none}.homev4-editor{display:grid;gap:8px}.homev4-editor-rows{display:grid;gap:5px;max-height:240px;overflow:auto}.homev4-editrow{display:flex;gap:5px;align-items:center;flex-wrap:wrap;padding:5px;border:1px solid #344158;border-radius:6px}.homev4-editrow span{flex:1;min-width:120px;font-size:12px}.homev4-editor-add{display:flex;gap:5px;flex-wrap:wrap;max-height:145px;overflow:auto}.homev4-editor-actions{display:flex;gap:6px;flex-wrap:wrap}.homev4-editor button{border:1px solid #465775;color:#e7eef9;background:#172238;border-radius:6px;padding:5px 8px;min-height:34px}.homev4-editor button:disabled{opacity:.35;cursor:default}.homev4-editor-note{font-size:11px;color:#b6c5d9}@media(max-width:650px){.homev4-main{grid-template-columns:repeat(2,minmax(0,1fr))}.homev4-bottom{grid-template-columns:1fr}.homev4-quote{padding:8px}.homev4-quote dd{font-size:17px}.homev4-support{grid-template-columns:repeat(3,minmax(0,1fr))}.homev4-support>div{padding:6px}}
.homev4-quote dd{font-variant-numeric:tabular-nums}.homev4-coverage{margin:0;color:#b6c5d9;font-size:12px;overflow-wrap:anywhere}.homev4-switch button,.homev4-actions button{min-height:44px}.homev4-support>div{overflow-wrap:anywhere}@media(max-width:420px){.homev4-switch{width:100%}.homev4-switch button{flex:1 0 auto}.homev4-support{grid-template-columns:repeat(2,minmax(0,1fr))}.homev4-actions button{flex:1 0 auto}}
.homev4{gap:7px}.homev4-strip{display:flex;flex-wrap:wrap;gap:5px;align-items:center}.homev4-chip{border:1px solid #35445c;background:#131d30;border-radius:999px;padding:3px 9px;font-size:12px;line-height:1.5;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}.homev4-chip b{font-weight:750;margin-right:4px;color:#b6c5d9}.homev4-chip.risk-high{border-color:#b84a4a}.homev4-chip.risk-mid{border-color:#b08a3a}.homev4-coverage.homev4-chip{color:#b6c5d9;font-size:11px}.homev4-layout{display:grid;gap:7px}.homev4-col,.homev4-side{display:grid;gap:6px;min-width:0;align-content:start}.homev4-main{grid-template-columns:repeat(auto-fill,minmax(124px,1fr));gap:6px}.homev4-support{grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:6px}.homev4-quote{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:'n n' 'v v' 'p s';gap:1px 6px;padding:6px 8px;align-items:baseline}.homev4-quote dt{grid-area:n;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.homev4-quote .homev4-percent{grid-area:p;font-size:12px;white-space:nowrap}.homev4-quote .homev4-provenance{text-align:right;align-self:center}.homev4-quote dd{grid-area:v;font-size:clamp(15px,1.35vw,19px);line-height:1.25}.homev4-quote .homev4-provenance{grid-area:s;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:10px;line-height:1.3}.homev4-support>div{display:flex;justify-content:space-between;gap:6px;align-items:baseline;padding:4px 8px}.homev4-support strong{display:inline;white-space:nowrap;flex-shrink:0}.homev4-support small{display:inline;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}.homev4-support small{font-size:11px}.homev4-panel{padding:8px 10px}.homev4-panel h3{font-size:13px;margin:0 0 3px}.homev4-panel p{margin:2px 0;line-height:1.4}.homev4-panel .homev4-major{font-size:15px}.homev4-assets h3,.homev4-assets p{display:inline;margin-right:8px}.homev4-asset{font-size:16px!important}@media(max-width:650px){.homev4-main{grid-template-columns:repeat(auto-fill,minmax(112px,1fr))}.homev4-support{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}.homev4-quote{padding:5px 7px}.homev4-quote dd{font-size:16px}}@media(min-width:1000px){.homev4-layout{grid-template-columns:minmax(0,1fr) minmax(300px,30%)}}`;
// Reuse formatters on every quote card paint; the locale and options are fixed.
let kstFormat=null;
const numberFormats=new Map();
const time=t=>{const date=new Date(t);return (Number.isNaN(date.getTime())?date.toLocaleString('ko-KR'):(kstFormat??=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})).format(date))+' KST'};
const num=(v,d=2)=>{if(!Number.isFinite(v))return '미수신';if(d!==0&&d!==2)return v.toLocaleString('ko-KR',{maximumFractionDigits:d});if(!numberFormats.has(d))numberFormats.set(d,new Intl.NumberFormat('ko-KR',{maximumFractionDigits:d}));return numberFormats.get(d).format(v)};
const pct=v=>!Number.isFinite(v)?'등락률 미확인':(v>0?'+':'')+v.toFixed(2)+'%';
const dir=v=>v===null?'market-flat':v>0?'market-up':v<0?'market-down':'market-flat';
const unit=id=>id==='KRW=X'?' 원':id==='^TNX'?' %':'';
const act=(label,path)=>{const b=node('button',label);b.type='button';b.addEventListener('click',()=>{root.location.hash='#/'+path});return b};
DashboardPages.register('home',()=>{
 let scope='AUTO',timer=null,active=false,viewRef=null,ctxRef=null,lastRegion=null,preferences=null,editing=false,draft=null;
 const policy=()=>root.HomeMarketPolicy;
 function saved(){
  try{const raw=localStorage.getItem(policy().STORAGE_KEY);return policy().selections(raw===null?null:JSON.parse(raw))}
  catch{return policy().selections(null)}
 }
 function persist(value){
  try{localStorage.setItem(policy().STORAGE_KEY,JSON.stringify(policy().selections(value)));return true}
  catch{return false}
 }
 function editButton(label,fn){const b=node('button',label);b.type='button';b.addEventListener('click',fn);return b}
 let lastEditorKey=null,mainCards,supportCards,lastSummary=null,lastAssets=null;
 function renderEditor(view){
  const panel=view.querySelector('.homev4-editor');if(!panel)return;
  panel.hidden=!editing;
  if(!editing||!draft){lastEditorKey=null;return}
  const region=effective(),key=region+':'+JSON.stringify(draft[region]);
  if(lastEditorKey===key)return;
  lastEditorKey=key;
  const items=policy().display(region,draft),rows=view.querySelector('.homev4-editor-rows'),add=view.querySelector('.homev4-editor-add');
  view.querySelector('.homev4-editor-title').textContent=(region==='KR'?'한국장':'미국장')+' 홈 지수 편집 · '+items.length+'개';
  rows.replaceChildren();add.replaceChildren();
  items.forEach(([id,name],index)=>{
   const row=node('div',null,'homev4-editrow');row.append(node('span',(index+1)+'. '+name));
   for(const [action,label] of [['up','▲'],['down','▼'],['remove','제외']]){
    const b=editButton(label,()=>{draft=policy().editSelection(draft,region,action,id);renderEditor(view)});
    b.setAttribute('aria-label',name+' '+label);b.disabled=(action==='up'&&index===0)||(action==='down'&&index===items.length-1);row.append(b)
   }
   rows.append(row);
  });
  for(const [id,name] of policy().CATALOG){
   if(draft[region].includes(id))continue;
   const b=editButton('+ '+name,()=>{draft=policy().editSelection(draft,region,'add',id);renderEditor(view)});
   b.setAttribute('aria-label',name+' 추가');add.append(b);
  }
  if(!items.length)rows.append(node('p','선택한 지수가 없습니다. 아래에서 추가하세요.','homev4-editor-note'));
  if(!add.children.length)add.append(node('p','추가할 수 있는 지수가 없습니다.','homev4-editor-note'));
  view.querySelector('.homev4-editor-status').textContent='';
 }

 const effective=()=>scope==='AUTO'?root.HomeMarketPolicy.regionAt(new Date()):scope;
 function createCard(model){
  if(model.id==='empty')return {node:node('p','표시할 지수가 없습니다. 지수 편집에서 추가하세요.','homev4-muted')};
  const el=node('dl',null,'homev4-quote'),label=node('dt',model.name),value=node('dd'),change=node('div',null,'homev4-percent'),source=node('small',null,'homev4-provenance');
  el.append(label,value,change,source);return {node:el,value,change,source};
 }
 function renderCard(card,{id,name,observation:m,expired}){
  if(id==='empty')return;
  if(m.closeReference){
   setText(card.value,num(m.price)+unit(id));setText(card.change,'장중 시세 미수신 · 공식 마감 참고값');
   if(card.change.className!=='homev4-percent neutral')card.change.className='homev4-percent neutral';
   const origin=m.origin;
   const full='KRX 공식 마감 · '+m.closeReference.tradingDay+(origin?' · 리비전 '+origin.finalRevision:'')+' · 실시간 아님';setText(card.source,full);setAttr(card.source,'title',full);return;
  }
  setText(card.value,m.valid?num(m.price)+unit(id):'미수신');
  setText(card.change,m.valid?pct(m.delta):'등락률 미확인');
  const style='homev4-percent '+dir(m.delta??null);
  if(card.change.className!==style)card.change.className=style;
  const full=m.valid?m.source+(m.tradingDay?' · '+m.tradingDay:'')+' · '+(m.observedAt?(m.barTimeOnly?'원본 봉 시각 ':'원천 ')+time(m.observedAt):'원천 관측시각 미제공')+' · '+(m.receivedAt?'수신 '+time(m.receivedAt):'수신시각 미확인')+(!m.savedReference&&(m.stale||expired)?' · 수신 유효시간 지남 또는 미확인':''):'조회된 시세 없음'+(id==='k4'?' · NH 코스닥150 선물 계약/시세 확인 필요':id==='k3'?' · NH/Daum 선물 시세 미수신':'');
  setText(card.source,full);setAttr(card.source,'title',full);
 }
 function createSupport(model){
  const box=node('div'),label=node('strong',model.name),value=node('small');
  box.append(label,value);return {node:box,value};
 }
 function renderSupport(card,{id,observation:m,expired}){
  const reference=!!(m.closeReference||m.savedReference||m.stale||expired);
  const note=!m.valid?'':m.closeReference?' · 공식 마감 참고값':m.savedReference?' · 저장 참고값':reference?' · 이전 자료':' · '+pct(m.delta);
  setText(card.value,m.valid?num(m.price)+unit(id)+note:'미수신');setAttr(card.value,'title',card.value.textContent);
  const style=dir(m.valid&&!reference?(m.delta??null):null);if(card.value.className!==style)card.value.className=style;
 }
 // One-line market overview: both markets' direction, volatility risk and data state.
 let lastStrip=null;
 const shortDir=j=>j.status==='insufficient'?'판단 보류':(j.status==='last-close'?'종가 기준 ':'')+j.title.replace(/^최근 확인 종가 기준 · /,'').replace('주요 지수 ','');
 const dirTone=j=>j.status==='insufficient'?'market-flat':/상승/.test(j.title)?'market-up':/하락/.test(j.title)?'market-down':'market-flat';
 function renderStrip(view,marketPolicy,now){
  const strip=view.querySelector('.homev4-strip');if(!strip)return;
  const kr=marketPolicy.marketRegime('KR',Q,SRC,QT,now),us=marketPolicy.marketRegime('US',Q,SRC,QT,now),v=marketPolicy.quote('^VIX',Q,SRC,QT,now);
  const recent=v.valid&&(v.timely||(v.observedAt!==null&&now-v.observedAt<=4*86400000));
  const risk=!recent?['미확인','']:v.price>=30?['높음','risk-high']:v.price>=20?['경계','risk-mid']:['낮음',''];
  const key=JSON.stringify([kr.title,kr.basis,us.title,us.basis,risk,recent?v.price:null]);if(key===lastStrip)return;lastStrip=key;
  const set=(cls,label,value,tone,title)=>{const c=view.querySelector('.'+cls);if(!c)return;c.replaceChildren(node('b',label),value);const name='homev4-chip '+cls+(tone?' '+tone:'');if(c.className!==name)c.className=name;setAttr(c,'title',title)};
  set('homev4-krdir','국내',shortDir(kr),dirTone(kr),kr.title+' · '+kr.basis);
  set('homev4-usdir','미국',shortDir(us),dirTone(us),us.title+' · '+us.basis);
  set('homev4-risk','위험',risk[0]+(recent?' · VIX '+v.price.toFixed(1):''),risk[1],'VIX 기준 변동성 위험도 · 20 이상 경계 · 30 이상 높음');
 }
 function render(view,ctx){
  if(!view)return;
  savedCloseUnmount?.refresh?.();
  const region=effective(),marketPolicy=policy(),now=Date.now();
  setText(view.querySelector('.homev4-title'),(region==='KR'?'한국장':'미국장')+' 중심 · 핵심 지수');
  setText(view.querySelector('.homev4-sub'),scope==='AUTO'?'한국시간 07:00~20:59 한국 우선 / 21:00~06:59 미국 우선 · 자동 전환':'직접 선택 · 다른 시장은 보조 지표에서 확인');
  for(const b of view.querySelectorAll('.homev4-switch button'))if(b.dataset.region)setAttr(b,'aria-pressed',String(b.dataset.region===scope));
  const model=([id,name])=>{
   const fresh=marketPolicy.quote(id,Q,SRC,QT,now);
   const previous=!fresh.valid&&(id==='k3'||id==='k4')&&typeof previousNhFutureForDisplay==='function'?previousNhFutureForDisplay(id,now):null;
   const close=(!fresh.valid||fresh.stale)&&['^KS11','^KQ11'].includes(id)?(root.MyInvestKrxSavedClosePanel?.latestDatedCloseForDisplay??root.MyInvestKrxSavedClosePanel?.latestCloseForDisplay)?.(id):null;
   const archived=(!fresh.valid||fresh.stale)?(root.MYInvestMarketSavedPanelV1?.savedQuoteForDisplay??root.MYInvestMarketSavedPanelV1?.priorIndexForDisplay)?.(id):null;
   const disk=(!fresh.valid||fresh.stale)&&!close&&!archived?durableRef?.get(id):null;
   const base=archived??disk;
   const saved=base&&(!fresh.valid||!fresh.observedAt||base.observedAt>=fresh.observedAt)?base:null;
   const observation=close?{valid:true,price:close.price,delta:null,closeReference:close,origin:root.InvestWorkflow?.marketOrigin?.(id)}:previous?{...previous,valid:true,delta:null,source:previous.referenceOnly?previous.source+' · '+previous.contractCode+' · 만기 '+previous.expiry+' · 이전 자료(실시간 아님)':'NH · 마지막 정상값',stale:true}:saved??fresh;
   return {id,name,observation,durableShown:!!disk&&observation===disk,expired:root.MYInvestDataFreshnessPolicyV1?.ageExpired(observation.receivedAt,60000,now)};
  };
  const main=marketPolicy.display(region,preferences).map(model);
  mainCards(main.length?main:[{id:'empty'}],createCard,renderCard);
  const secondary=marketPolicy.SECONDARY[region].filter(([id])=>!preferences[region].includes(id)).map(model);
  supportCards(secondary,createSupport,renderSupport);
  const classify=({observation:m,expired})=>!m.valid?'missing':m.closeReference||m.savedReference||m.stale||expired?'reference':'current';
  const counts={current:0,reference:0,missing:0};
  for(const cell of main)counts[classify(cell)]++;
  setText(view.querySelector('.homev4-coverage'),'수신 유효 '+counts.current+' · 마감/이전 참고 '+counts.reference+' · 미수신 '+counts.missing);setAttr(view.querySelector('.homev4-coverage'),'title','홈 핵심 지수 수신 상태 · 실시간 보장 아님');
  const rendered=[...main,...secondary];
  for(const cell of rendered)if(cell.durableShown)durableRef?.shown(cell.id);
  if(rendered.some(x=>x.observation?.valid&&!x.observation.stale&&!x.observation.closeReference&&!x.expired))durableRef?.currentShown?.();
  renderStrip(view,marketPolicy,now);
  const judgement=marketPolicy.marketRegime(region,Q,SRC,QT,now),summary=view.querySelector('.homev4-summary'),summaryKey=JSON.stringify([judgement.title,judgement.basis,judgement.notes]);
  if(summaryKey!==lastSummary){
   lastSummary=summaryKey;
   summary.replaceChildren(node('h3','시장국면 · 관측 기준'),node('p',judgement.title,'homev4-major'),node('p',judgement.basis));
   for(const note of judgement.notes)summary.append(node('p',note));
   summary.append(node('p','실제 수신된 지수의 전일 대비 등락으로만 설명합니다. 정규장 실시간 여부·수급·원천 관측시각이 미확인되면 매매 판단으로 사용하지 마세요.','homev4-muted'));
  }
  let snap=null;try{snap=ctx.snapshot()}catch{}
  const complete=snap?.complete===true,subtotal=snap?.knownSubtotal,assetKey=JSON.stringify([complete,Number.isFinite(subtotal)?num(subtotal,0):null]);
  if(assetKey!==lastAssets){
   lastAssets=assetKey;
   view.querySelector('.homev4-assets').replaceChildren(node('h3','조회 자산'),node('p',Number.isFinite(subtotal)?num(subtotal,0)+'원':'미조회','homev4-asset'),node('p',complete?'조회 범위 내 집계':'부분 조회 · 미조회 계좌/시세 포함 가능','homev4-muted'));
   const chip=view.querySelector('.homev4-assetchip');if(chip)chip.replaceChildren(node('b','자산'),Number.isFinite(subtotal)?num(subtotal,0)+'원'+(complete?'':' (부분)'):'미조회');
  }
  renderEditor(view);
 }
 const legacy=DashboardPages.legacy({
  build(view){
   view.classList.add('homev4');const style=node('style',css);view.append(style);
   const top=node('div',null,'homev4-top'),titles=node('div'),buttons=node('div',null,'homev4-switch');
   titles.append(node('h2','한국장 중심 · 핵심 지수','homev4-title'),node('p',null,'homev4-sub'));
   for(const [id,label] of [['AUTO','자동'],['KR','한국'],['US','미국']]){
    const b=node('button',label);b.type='button';b.dataset.region=id;b.addEventListener('click',()=>{
     if(!active||scope===id)return;
     const before=requestKey();scope=id;lastRegion=effective();
     render(view,ctxRef);refreshChanged(before);
    });buttons.append(b);
   }
   buttons.append(editButton('지수 편집',()=>{editing=!editing;draft=editing?policy().selections(preferences):null;renderEditor(view)}));
   top.append(titles,buttons);
   const editor=node('section',null,'homev4-panel homev4-editor');editor.hidden=true;
   editor.append(node('h3','홈 지수 편집','homev4-editor-title'),node('p','현재 선택한 시장의 홈 화면 전용 설정입니다. ▲▼ 순서를 바꾸거나 제외·추가할 수 있습니다. 시장 상세 화면 설정은 변경하지 않습니다.','homev4-editor-note'));
   editor.append(node('div',null,'homev4-editor-rows'),node('p','추가 가능한 지수','homev4-editor-note'),node('div',null,'homev4-editor-add'));
   const footer=node('div',null,'homev4-editor-actions'),status=node('p',null,'homev4-editor-status homev4-editor-note');
   footer.append(editButton('기본값 복원',()=>{draft[effective()]=policy().MAIN[effective()].map(([id])=>id);renderEditor(view)}),
    editButton('저장',()=>{if(!persist(draft)){status.textContent='설정을 저장할 수 없습니다. 브라우저 저장 공간을 확인하세요.';return}const before=requestKey();preferences=policy().selections(draft);editing=false;draft=null;render(view,ctxRef);refreshChanged(before)}),
    editButton('취소',()=>{editing=false;draft=null;renderEditor(view)}));
   editor.append(footer,status);
   const main=node('div',null,'homev4-main'),support=node('div',null,'homev4-support'),layout=node('div',null,'homev4-layout'),col=node('div',null,'homev4-col'),side=node('div',null,'homev4-side'),summary=node('section',null,'homev4-panel homev4-summary'),assets=node('section',null,'homev4-panel homev4-assets');
   mainCards=orderedCards(main);supportCards=orderedCards(support);lastSummary=null;lastAssets=null;lastStrip=null;
   const actions=node('div',null,'homev4-actions');for(const [label,path] of [['시장 상세','market'],['산업·테마','sectors'],['투자전략','strategy']])actions.append(act(label,path));
   const strip=node('div',null,'homev4-strip');strip.append(...['homev4-krdir','homev4-usdir','homev4-risk'].map(c=>node('span',null,'homev4-chip '+c)),node('span',null,'homev4-chip homev4-assetchip'),node('span','','homev4-chip homev4-coverage'));
   col.append(main,node('p','보조 지표 · 다른 시장의 최근 수신값','homev4-muted'),support);side.append(summary,assets,actions);layout.append(col,side);
   view.append(top,editor,strip,layout);
   savedCloseUnmount?.();
   savedCloseUnmount=root.MyInvestKrxSavedClosePanel?.mount(col);
   viewRef=view;
  },
  refresh:(ctx,force)=>ctx.market(force,requested(),{homeOnly:true,homeRegion:effective()}),
  update(view,ctx){ctxRef=ctx;render(view,ctx)}
 });
 let savedCloseUnmount,durableRef;
 function requested(){
  const c=root.MYINVEST_TRANSPORT_CONFIG;
  // Match the existing NH display boundary: dev capability plus a verified
  // live session. The Worker still validates scope, symbol and contract.
  const publicFutures=c?.devSession===true&&c.persistentRelay===true&&c.publicMarket===true&&c.publicFutures===true&&
    root.DevelopmentSession?.getStatus?.()?.state==='VERIFIED'&&(typeof sessionLeftMs!=='function'||sessionLeftMs()>0);
  return policy().requestIds(effective(),preferences,{publicFutures});
 }
 // A layout-only change must not restart the market queue. Normal foreground
 // refresh and expiry checks remain in the existing transport.
 const requestKey=()=>JSON.stringify([...new Set(requested())].sort());
 function refreshChanged(before){if(active&&before!==requestKey())void legacy.refresh(ctxRef,false).catch(()=>{})}
 function tick(){if(!active)return;const delay=60000-Date.now()%60000+50;timer=setTimeout(()=>{if(active){const region=effective(),changed=scope==='AUTO'&&region!==lastRegion;lastRegion=region;render(viewRef,ctxRef);if(changed)void legacy.refresh(ctxRef,false).catch(()=>{});tick()}},delay)}
 let lanePaint=null;
 function showMarketLane(){
  if(!active||lanePaint)return;
  const ticket={};
  lanePaint=ticket;
  Promise.resolve().then(()=>{
   if(lanePaint!==ticket)return;
   lanePaint=null;
   if(active&&viewRef&&ctxRef)render(viewRef,ctxRef);
  });
 }
 return {
  mount(container,ctx){active=true;ctxRef=ctx;preferences=saved();editing=false;draft=null;lastEditorKey=null;lastRegion=effective();durableRef=root.MYInvestMarketSavedPanelV1?.mountDurableReference?.('home');legacy.mount(container,ctx);root.addEventListener?.('myinvest:market-lane',showMarketLane);root.addEventListener?.('myinvest:krx-close-reference',showMarketLane);tick()},
  refresh:(ctx,force)=>legacy.refresh(ctx,force),
  resume(ctx){
   if(!active)return;
   render(viewRef,ctx);
   const ids=requested();
   return ctx.resumeMarket(ids).then(()=>{if(active&&ctxRef===ctx)render(viewRef,ctx)});
  },
  unmount(){durableRef?.destroy();durableRef=null;savedCloseUnmount?.();savedCloseUnmount=null;active=false;lanePaint=null;root.removeEventListener?.('myinvest:market-lane',showMarketLane);root.removeEventListener?.('myinvest:krx-close-reference',showMarketLane);if(timer!==null){clearTimeout(timer);timer=null}ctxRef=null;editing=false;draft=null;preferences=null;lastEditorKey=null;legacy.unmount()},
  getStatus:()=>({...legacy.getStatus(),market:effective(),scope})
 };
});
})(window);
