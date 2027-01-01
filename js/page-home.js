/* Homepage: concise KST market priorities and verified-observation context.
   No fresh external provider, credential, account write, trade or synthetic quote. */
(function(root){
'use strict';
const {node,orderedCards,setText,setAttr}=DashboardPages;
const css=`.homev4{display:grid;gap:9px}.homev4-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.homev4-title{margin:0;font-size:16px}.homev4-sub{font-size:11px;color:#b6c5d9;margin:0}.homev4-switch{display:flex;gap:5px;flex-wrap:wrap}.homev4 button{cursor:pointer}.homev4-switch button,.homev4-actions button{border:1px solid #465775;color:#e7eef9;background:#172238;border-radius:7px;padding:6px 10px;min-height:34px}.homev4-switch button[aria-pressed="true"]{border-color:#72b5ff;background:#264365}.homev4-main{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.homev4-quote{border:1px solid #35445c;border-radius:9px;background:#172238;padding:10px;min-width:0;display:grid;gap:5px}.homev4-quote dt{font-size:12px;color:#b6c5d9}.homev4-quote dd{font-size:clamp(17px,1.9vw,23px);font-weight:750;letter-spacing:-.3px;margin:0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.homev4-quote .homev4-provenance{font-size:10px;color:#afc1d6;overflow-wrap:anywhere;line-height:1.35}.homev4-percent{font-size:13px;font-weight:750}.homev4-support{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.homev4-support>div{padding:6px 9px;border:1px solid #35445c;border-radius:7px;min-width:0}.homev4-support strong{display:block;font-size:12px}.homev4-support small{display:block;color:#b6c5d9;font-size:10px}.homev4-bottom{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:7px}.homev4-panel{border:1px solid #35445c;background:#172238;padding:11px;border-radius:9px;min-width:0}.homev4-panel h3{font-size:14px;margin:0 0 6px}.homev4-panel p{font-size:12px;margin:4px 0;line-height:1.5}.homev4-panel .homev4-major{font-size:16px;font-weight:750}.homev4-actions{display:flex;gap:5px;flex-wrap:wrap}.homev4-muted{color:#b6c5d9;font-size:11px!important}.homev4-asset{font-size:19px!important;font-weight:750;font-variant-numeric:tabular-nums}.homev4-insight{font-size:12px;line-height:1.45;color:#b6c5d9}.homev4 .market-up{color:#ff7777}.homev4 .market-down{color:#79b8ff}.homev4 .market-flat{color:#e7eef9}.homev4-editor[hidden]{display:none}.homev4-editor{display:grid;gap:8px}.homev4-editor-rows{display:grid;gap:5px;max-height:240px;overflow:auto}.homev4-editrow{display:flex;gap:5px;align-items:center;flex-wrap:wrap;padding:5px;border:1px solid #344158;border-radius:6px}.homev4-editrow span{flex:1;min-width:120px;font-size:12px}.homev4-editor-add{display:flex;gap:5px;flex-wrap:wrap;max-height:145px;overflow:auto}.homev4-editor-actions{display:flex;gap:6px;flex-wrap:wrap}.homev4-editor button{border:1px solid #465775;color:#e7eef9;background:#172238;border-radius:6px;padding:5px 8px;min-height:34px}.homev4-editor button:disabled{opacity:.35;cursor:default}.homev4-editor-note{font-size:11px;color:#b6c5d9}@media(max-width:650px){.homev4-main{grid-template-columns:repeat(2,minmax(0,1fr))}.homev4-bottom{grid-template-columns:1fr}.homev4-quote{padding:8px}.homev4-quote dd{font-size:17px}.homev4-support{grid-template-columns:repeat(3,minmax(0,1fr))}.homev4-support>div{padding:6px}}
.homev4-quote dd{font-variant-numeric:tabular-nums}.homev4-quote[role=button]{cursor:pointer}.homev4-quote[role=button]:hover,.homev4-quote[role=button]:focus-visible{border-color:#72b5ff}.homev4-coverage{margin:0;color:#b6c5d9;font-size:12px;overflow-wrap:anywhere}.homev4-switch button,.homev4-actions button{min-height:44px}.homev4-support>div{overflow-wrap:anywhere}@media(max-width:420px){.homev4-switch{width:100%}.homev4-switch button{flex:1 0 auto}.homev4-support{grid-template-columns:repeat(2,minmax(0,1fr))}.homev4-actions button{flex:1 0 auto}}
.homev4{gap:7px}.homev4-strip{display:flex;flex-wrap:wrap;gap:5px;align-items:center}.homev4-chip{border:1px solid #35445c;background:#131d30;border-radius:999px;padding:3px 9px;font-size:12px;line-height:1.5;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}.homev4-chip b{font-weight:750;margin-right:4px;color:#b6c5d9}.homev4-chip.risk-high{border-color:#b84a4a}.homev4-chip.risk-mid{border-color:#b08a3a}.homev4-coverage.homev4-chip{color:#b6c5d9;font-size:11px}.homev4-layout{display:grid;gap:7px}.homev4-col,.homev4-side{display:grid;gap:6px;min-width:0;align-content:start}.homev4-main{grid-template-columns:repeat(auto-fill,minmax(124px,1fr));gap:6px}.homev4-support{grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:6px}.homev4-quote{grid-template-columns:auto minmax(0,1fr);grid-template-areas:'n n' 'v v' 'p s';gap:1px 6px;padding:6px 8px;align-items:baseline}.homev4-quote dt{grid-area:n;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.homev4-quote .homev4-percent{grid-area:p;font-size:12px;white-space:nowrap}.homev4-quote .homev4-provenance{text-align:right;align-self:center}.homev4-quote dd{grid-area:v;font-size:clamp(15px,1.35vw,19px);line-height:1.25}.homev4-quote .homev4-provenance{grid-area:s;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:10px;line-height:1.3}.homev4-support>div{display:flex;justify-content:space-between;gap:6px;align-items:baseline;padding:4px 8px}.homev4-support strong{display:inline;white-space:nowrap;flex-shrink:0}.homev4-support small{display:inline;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}.homev4-support small{font-size:11px}.homev4-panel{padding:8px 10px}.homev4-panel h3{font-size:13px;margin:0 0 3px}.homev4-panel p{margin:2px 0;line-height:1.4}.homev4-panel .homev4-major{font-size:15px}.homev4-assets h3,.homev4-assets p{display:inline;margin-right:8px}.homev4-asset{font-size:16px!important}@media(max-width:650px){.homev4-main{grid-template-columns:repeat(auto-fill,minmax(112px,1fr))}.homev4-support{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}.homev4-quote{padding:5px 7px}.homev4-quote dd{font-size:16px}}.homev4-heat{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:4px}.homev4-heat button{border:0;border-radius:6px;padding:5px 7px;text-align:left;color:#f3f7fd;min-height:40px;display:grid;gap:1px;min-width:0}.homev4-heat b{font-size:12px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.homev4-heat span{font-size:12px;font-variant-numeric:tabular-nums}.homev4-leaders{display:flex;flex-wrap:wrap;gap:4px;margin-top:5px}.homev4-leaders button{border:1px solid #35445c;background:#131d30;color:#e7eef9;border-radius:999px;padding:3px 9px;font-size:12px;min-height:30px}.homev4-list{list-style:none;margin:2px 0 0;padding:0;display:grid;gap:2px}.homev4-list li{font-size:12px;line-height:1.4;display:flex;gap:6px;min-width:0}.homev4-list li span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.homev4-list .homev4-tag{flex-shrink:0;color:#b6c5d9;font-variant-numeric:tabular-nums}.homev4-list .critical{color:#ffb4b4}.homev4-chip[hidden]{display:none}.homev4-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}.homev4-strip .homev4-switch{margin-left:auto;display:flex;gap:4px;flex-wrap:wrap}@media(min-width:651px){.homev4-strip .homev4-switch button{min-height:30px;padding:3px 10px;font-size:12px}}.homev4-strip .homev4-switch{width:auto}.homev4-strip .homev4-switch button{flex:0 0 auto}@media(max-width:650px){.homev4-strip .homev4-coverage{display:none}.homev4-strip .homev4-switch{margin-left:0}}.homev4-news-list{grid-template-columns:repeat(auto-fill,minmax(360px,1fr));column-gap:14px}.homev4-news-list li{justify-content:space-between}.homev4-news-list a,.homev4-news-list li>span:first-child{color:#e7eef9;text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}.homev4-news-list a:hover{text-decoration:underline}.homev4-news[hidden]{display:none}
.homev4-why summary{cursor:pointer;font-size:12px;color:#b6c5d9;margin:2px 0}
@media(min-width:1000px){.homev4-layout{grid-template-columns:minmax(0,1fr) minmax(300px,30%)}}
@media(max-width:999px){.homev4-col,.homev4-side{display:contents}.homev4-col>*,.homev4-side>*{order:8}.homev4-col>.homev4-main{order:1}.homev4-col>.homev4-muted{order:2}.homev4-col>.homev4-support{order:3}.homev4-side>.homev4-summary{order:4}.homev4-col>.homev4-themes{order:5}.homev4-side>.homev4-agenda{order:6}.homev4-side>.homev4-assets{order:7}.homev4-side>.homev4-actions{order:9}}.homev4-today-hold{margin-top:8px;padding-top:8px;border-top:1px solid #35445c}.homev4-today .tdw-cols{gap:4px 18px}.homev4-today .homev4-agenda-list{display:flex;flex-wrap:wrap;gap:2px 14px}`;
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
  el.append(label,value,change,source);
  // Same detail chart as the global market menu: hand the id over and route there.
  const openDetail=()=>{root.MYInvestMarketChartRequest=model.id;root.location.hash='#/market'};
  el.tabIndex=0;el.setAttribute('role','button');el.setAttribute('title',model.name+' · 확대 차트 열기(글로벌 시장)');
  el.addEventListener('click',openDetail);el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openDetail()}});
  return {node:el,value,change,source};
 }
 function renderCard(card,{id,name,observation:m,expired}){
  if(id==='empty')return;
  if(m.closeReference){
   setText(card.value,num(m.price)+unit(id));setText(card.change,m.delta!=null?pct(m.delta)+(m.closeDay?'':' · 마감'):'장중 시세 미수신 · 공식 마감 참고값');
   const cs='homev4-percent '+(m.delta!=null?dir(m.delta):'neutral');if(card.change.className!==cs)card.change.className=cs;
   const origin=m.origin;
   const full='KRX 공식 마감 · '+m.closeReference.tradingDay+(origin?' · 리비전 '+origin.finalRevision:'')+' · 실시간 아님';setText(card.source,m.closeDay?root.MYInvestMarketQuoteViewV1.sourceLine(m):full);setAttr(card.source,'title',full);return;
  }
  setText(card.value,m.valid?num(m.price)+unit(id):'미수신');
  setText(card.change,m.valid?pct(m.delta):'등락률 미확인');
  const style='homev4-percent '+dir(m.delta??null);
  if(card.change.className!==style)card.change.className=style;
  const full=m.valid&&m.closeDay?m.source+' · '+m.closeDay+' 마감 · 원천 '+time(m.observedAt)+' · 휴장일이라 다시 받지 않음':m.valid?m.source+(m.tradingDay?' · '+m.tradingDay:'')+' · '+(m.observedAt?(m.barTimeOnly?'원본 봉 시각 ':'원천 ')+time(m.observedAt):'원천 관측시각 미제공')+' · '+(m.receivedAt?'수신 '+time(m.receivedAt):'수신시각 미확인')+(!m.savedReference&&(m.stale||expired)?' · 수신 유효시간 지남 또는 미확인':''):'조회된 시세 없음'+(id==='k4'?' · NH 코스닥150 선물 계약/시세 확인 필요':id==='k3'?' · NH/Daum 선물 시세 미수신':'');
  // 보이는 출처 줄은 글로벌 시장 화면과 같은 문구, 자세한 시각은 마우스를 올리면 보인다.
  const line=m.valid&&root.MYInvestMarketQuoteViewV1?.sourceLine?root.MYInvestMarketQuoteViewV1.sourceLine(m):full;
  setText(card.source,line);setAttr(card.source,'title',full);
 }
 function createSupport(model){
  const box=node('div'),label=node('strong',model.name),value=node('small');
  box.append(label,value);return {node:box,value};
 }
 function renderSupport(card,{id,observation:m,expired}){
  const reference=!m.closeDay&&!!(m.closeReference||m.savedReference||m.stale||expired);
  const d=m.delta!=null?' · '+pct(m.delta):'';
  const note=!m.valid?'':m.closeDay?d+' · '+m.closeDay.slice(5)+' 마감':m.closeReference?(d?d+' · 마감':' · 공식 마감 참고값'):m.savedReference||m.kind==='saved'?(d?d+' · 저장 종가':' · 저장 참고값'):reference?(d?d+' · 이전 자료':' · 이전 자료'):' · '+pct(m.delta);
  setText(card.value,m.valid?num(m.price)+unit(id)+note:'미수신');setAttr(card.value,'title',card.value.textContent);
  const style=dir(m.valid?(m.delta??null):null);if(card.value.className!==style)card.value.className=style;
 }
 // One-line market overview: both markets' direction, volatility risk and data state.
 let lastStrip=null;
 const shortDir=j=>j.status==='insufficient'?'판단 보류':(j.status==='last-close'?'종가 기준 ':'')+j.title.replace(/^최근 확인 종가 기준 · /,'').replace('주요 지수 ','');
 const dirTone=j=>j.status==='insufficient'?'market-flat':/상승/.test(j.title)?'market-up':/하락/.test(j.title)?'market-down':'market-flat';
 function renderStrip(view,marketPolicy,now){
  const strip=view.querySelector('.homev4-strip');if(!strip)return;
  const shared=root.MYInvestMarketQuoteViewV1,opts=shared?{observe:id=>shared.observe(id,{now,durableRef}),usable:shared.usable}:{};
  const kr=marketPolicy.marketRegime('KR',Q,SRC,QT,now,opts),us=marketPolicy.marketRegime('US',Q,SRC,QT,now,opts),v=shared?shared.observe('^VIX',{now,durableRef}):marketPolicy.quote('^VIX',Q,SRC,QT,now);
  const recent=v.valid&&(v.timely||(v.observedAt!==null&&now-v.observedAt<=4*86400000));
  const risk=!recent?['미확인','']:v.price>=30?['높음','risk-high']:v.price>=20?['경계','risk-mid']:['낮음',''];
  const key=JSON.stringify([kr.title,kr.basis,us.title,us.basis,risk,recent?v.price:null]);if(key===lastStrip)return;lastStrip=key;
  const set=(cls,label,value,tone,title)=>{const c=view.querySelector('.'+cls);if(!c)return;c.replaceChildren(node('b',label),value);const name='homev4-chip '+cls+(tone?' '+tone:'');if(c.className!==name)c.className=name;setAttr(c,'title',title)};
  set('homev4-krdir','국내',shortDir(kr),dirTone(kr),kr.title+' · '+kr.basis);
  set('homev4-usdir','미국',shortDir(us),dirTone(us),us.title+' · '+us.basis);
  set('homev4-risk','위험',risk[0]+(recent?' · VIX '+v.price.toFixed(1):''),risk[1],'VIX 기준 변동성 위험도 · 20 이상 경계 · 30 이상 높음');
 }
 // ---- shared datasets shown on home (read from the shared layer's caches; no own requests) ----
 let lastThemes=null,lastAgenda=null,lastFlow=null,storedThemes=null,storedThemesAsked=false,themeRead=null,usBusy=false,krBusy=false;
 let lastNews=null;
 function renderNews(view){
  // Reads the shared market-news render (#nl_mk); text only, https links only.
  const box=view.querySelector('.homev4-news'),list=view.querySelector('.homev4-news-list');if(!box||!list)return;
  const pick=id=>[...((typeof document!=='undefined'&&document.getElementById?.(id)?.querySelectorAll?.('.news'))||[])];
  const rows=[...pick('nl_mk').slice(0,6),...pick('nl_hd').slice(0,4)].map(n=>{
   const a=n.querySelector('a'),href=String(a?.getAttribute('href')||'');
   const raw=(n.querySelector('.mini')?.textContent||'').trim(),src=raw.split(' · ')[0],tm=raw.match(/(오전|오후)\s*(\d{1,2}):(\d{2})/);
   const hh=tm?(Number(tm[2])%12)+(tm[1]==='오후'?12:0):null;
   return {t:(a?.textContent||'').trim(),h:/^https:\/\//i.test(href)?href:'',m:src+(tm?' · '+String(hh).padStart(2,'0')+':'+tm[3]:''),full:raw};
  }).filter((r,i,a)=>r.t&&a.findIndex(x=>x.t===r.t)===i);
  const key=JSON.stringify(rows);if(key===lastNews)return;lastNews=key;
  list.replaceChildren(...rows.map(r=>{const li=node('li');const link=node(r.h?'a':'span',r.t);if(r.h){link.href=r.h;link.target='_blank';link.rel='noopener noreferrer'}link.title=r.t+(r.full?' · '+r.full:'');li.append(link,node('span',r.m,'homev4-tag'));return li}));
  box.hidden=!rows.length;
 }
 function needShared(){
  const hub=root.MYInvestDataHub;if(!hub||!active)return;
  const ctx=ctxRef,ids=['themes.day','news.feed','calendar.near',...(effective()==='KR'?['flow.kr']:[])];
  for(const id of ids)hub.need(id).then(v=>{if(id==='themes.day'&&ctxRef===ctx)themeRead=v;if(active&&ctxRef===ctx&&viewRef)render(viewRef,ctxRef)},()=>{});
  // After a reload the sectors menu restores today's theme record from IndexedDB; reuse it here too.
  if(!storedThemesAsked&&!(typeof THM!=='undefined'&&THM.length)){
   storedThemesAsked=true;const session=root.MYInvestDataFreshnessPolicyV1?.observationScope?.('KR',Date.now());
   const read=session&&ctx?.development?.()===true?root.MYInvestFinalPublicSeriesIdbV1?.readKrDay?.('theme',session):null;
   Promise.resolve(read).then(record=>{if(record&&root.MYInvestSectorPublicPreviewV1?.krDayFresh?.(record,session)===true&&Array.isArray(record.rows)){storedThemes=record;if(active&&viewRef)render(viewRef,ctxRef)}}).catch(()=>{});
  }
 }
 // 홈에 보일 테마가 없을 때의 까닭. 조회 상태가 먼저고, 상태가 없으면 공용 조회의 답으로 본다.
 function themeWhy(ctx){
  const kind=typeof THM_STATUS!=='undefined'?THM_STATUS?.kind??null:null;
  if(ctx?.authenticated?.()===false)return 'login';if(kind==='ready')return 'none';if(kind)return kind;
  return themeRead===false?'failed':themeRead==='partial'?'partial':themeRead==='skipped'?null:'loading';
 }
 const hm=t=>{const d=new Date(t);return Number.isFinite(d.getTime())?d.toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false}):'미확인'};
 const heatColor=r=>{const a=Math.min(.85,.2+Math.abs(r)/8);return r>0?'rgba(214,64,64,'+a+')':r<0?'rgba(58,118,214,'+a+')':'rgba(110,120,140,.35)'};
 function renderThemes(view){
  const box=view.querySelector('.homev4-themes');if(!box)return;
  const live=typeof THM!=='undefined'&&Array.isArray(THM)&&THM.length?THM:null,rows=live??storedThemes?.rows??[];
  const list=typeof THM_LIST!=='undefined'?THM_LIST:null,at=live?THM_AT:storedThemes?.received??list?.at??null;
  const key=JSON.stringify([list?.at,list?.total,at,rows.length]);if(key===lastThemes)return;lastThemes=key;
  const meta=box.querySelector('.homev4-themes-meta'),heat=box.querySelector('.homev4-heat'),leaders=box.querySelector('.homev4-leaders');
  const all=Array.isArray(list?.all)&&list.all.length>=24?list.all:null;
  const tiles=all?[...all.slice(0,16),...all.slice(-8)]:list?[...list.top,...list.bottom]:rows.map(t=>({name:t.name,rate:t.rate}));
  heat.replaceChildren(...tiles.map(t=>{const b=node('button');b.type='button';b.style.background=heatColor(t.rate);b.append(node('b',t.name),node('span',pct(t.rate)));setAttr(b,'title',t.name+' '+pct(t.rate)+' · 산업·테마에서 상세');b.addEventListener('click',()=>{root.location.hash='#/sectors'});return b}));
  meta.textContent=!tiles.length?'테마 자료 미수신 · 산업·테마에서 조회':
   (list?'상승 테마 '+list.up+'/'+list.total+' ('+Math.round(list.up/Math.max(1,list.total)*100)+'%) · 하락 '+list.down+' · ':'주도 테마 '+rows.length+'개 · ')+'수신 '+(at?hm(at):'미확인')+' KST · 네이버 · 실시간 아님';
  const seen=new Set(),stocks=[];
  for(const t of rows)for(const r of t.top||[])if(r&&r.code&&!seen.has(r.code)&&Number.isFinite(r.rate)){seen.add(r.code);stocks.push({...r,theme:t.name})}
  stocks.sort((a,b)=>b.rate-a.rate);
  leaders.replaceChildren(...stocks.slice(0,6).map(r=>{const b=node('button',r.name+' '+pct(r.rate));b.type='button';setAttr(b,'title',r.theme+' 주도 종목 · 종목 분석 열기');b.addEventListener('click',()=>root.MYInvestStockSelection?.open(r.code,{name:r.name,theme:r.theme,source:'home'}));return b}));
 }
 function renderAgenda(view){
  const list=view.querySelector('.homev4-agenda-list');if(!list)return;
  let period=null;try{period=root.MYInvestEventContext?.collect({horizonDays:2})??null}catch{period=null}
  const events=(period?.events??[]).slice().sort((a,b)=>(a.priority==='critical'?0:1)-(b.priority==='critical'?0:1)||a.date.localeCompare(b.date)).slice(0,5);
  const key=JSON.stringify([events.map(e=>e.id),period?.incomplete]);if(key===lastAgenda)return;lastAgenda=key;
  const items=events.map(e=>{const li=node('li');li.append(node('span',e.date.slice(5)+(e.startsAt?' '+hm(e.startsAt):''),'homev4-tag'+(e.priority==='critical'?' critical':'')),node('span',e.title+' · '+e.source));setAttr(li,'title',e.title+' · '+e.source+' · 공식 일정 · 매매 신호 아님');return li});
  if(!items.length)items.push(node('li',period?'오늘·내일 수집된 주요 공식 일정 없음':'일정 자료 확인 중'));
  if(period?.incomplete)items.push(node('li','일부 일정 원천 미연결 · 공식 출처 재확인 필요','homev4-muted'));
  list.replaceChildren(...items);
 }
 // 보유 종목은 이미 읽어 둔 계좌 요약만 쓰고(새 조회 없음), 주도주 변화는 30분에 한 번만 서버 저장본을 읽는다.
 function renderToday(view,ctx,snap){
  const api=root.MYInvestTodayWatchV1,hold=view.querySelector('.homev4-today-hold'),low=view.querySelector('.homev4-today-lead');if(!api||!hold||!low)return;
  const shared=api.shared;
  api.render({hold,low},{snap,lead:shared?.state(),levels:code=>root.MYInvestAlertSettingsV1?.shared?.levels(code)??null,
   onPick:r=>root.MYInvestStockSelection?.open(r.code,{name:r.name,source:'home',...(r.market==='US'?{market:'US'}:{})}),onAccounts:()=>{root.location.hash='#/accounts'}});
  shared?.load().then(changed=>{if(changed&&active&&viewRef===view)render(view,ctx)});
  // 안 들어온 배당: 하루 한 번, 화면이 한가할 때만 장부와 견준다. 있을 때만 한 줄이 나온다.
  const div=view.querySelector('.homev4-today-dividend');if(div)root.MYInvestDividendsV1?.homeLine?.(div,snap,{redraw:()=>{if(active&&viewRef===view)renderToday(view,ctx,snapOf(ctx))}});
 }
 // 내 종목 소식: 서버가 모아 둔 것을 5분에 한 번까지만 읽는다. 켜 둔 동안에만 보유 목록(코드·이름)을 맞춘다.
 function renderMyNews(view,ctx,snap){
  const api=root.MYInvestMyStockNewsV1,panel=view.querySelector('.homev4-mynews'),box=view.querySelector('.msn');if(!api?.shared||!panel||!box)return;
  const store=api.shared,isEtf=(code,market)=>market==='US'?(t=>t?t==='ETF':null)(root.InstrumentNames?.lookup(code)?.type):typeof EXT_MASTER!=='undefined'&&EXT_MASTER?.byCode?.has(code)?EXT_MASTER.byCode.get(code).type==='ETF':null;
  const again=()=>{if(active&&viewRef===view)renderMyNews(view,ctx,snapOf(ctx))},storage=()=>{try{return root.localStorage}catch{return null}};
  api.render(box,{store,combined:snap?.combined,complete:snap?.complete===true,isEtf,levels:code=>root.MYInvestAlertSettingsV1?.shared?.levels(code)??null,sort:api.readSort(storage()),now:Date.now(),
   onSort:v=>api.saveSort(storage(),v),onPick:r=>root.MYInvestStockSelection?.open(r.code,{name:r.name,source:'home',...(r.market==='US'?{market:'US'}:{})}),onAccounts:()=>{root.location.hash='#/accounts'},redraw:again});
  panel.hidden=box.hidden===true;
  void store.load().then(changed=>{if(changed)again();const cur=snapOf(ctx);if(active&&viewRef===view&&cur?.combined)return store.sync(api.listFrom(cur.combined,{isEtf}),cur.complete===true).then(done=>{if(done)again();return store.fill()}).then(done=>{if(done)again()})});
 }
 const snapOf=ctx=>{try{return ctx.snapshot()}catch{return null}};
 function renderFlow(view){
  const chip=view.querySelector('.homev4-flow');if(!chip)return;
  const inv=typeof INV!=='undefined'?INV:null,n=v=>typeof nnum==='function'?nnum(v):Number(v);
  const parts=inv?[['외',inv.f],['기',inv.i],['개',inv.p]].map(([k,v])=>[k,n(v)]).filter(([,v])=>Number.isFinite(v)):[];
  const key=JSON.stringify([parts,inv?.d]);if(key===lastFlow)return;lastFlow=key;
  chip.hidden=!parts.length;if(!parts.length)return;
  chip.replaceChildren(node('b','수급'),parts.map(([k,v])=>k+' '+(v>0?'+':'')+num(v,0)).join(' · ')+'억');
  setAttr(chip,'title','KOSPI 투자자별 순매수(억원) · 네이버 · 기준 '+(inv.d||'미확인')+' · 장중 집계 · 실시간 보장 아님');
 }
 // Holdings vs. average price, from the in-memory account snapshot only (never stored).
 function holdingRisk(snap){
  const rows=Array.isArray(snap?.details)?snap.details.filter(r=>r&&!r.draft&&Number.isFinite(r.quantity)&&r.quantity>0&&Number.isFinite(r.avgPrice)&&r.avgPrice>0&&Number.isFinite(r.currentPrice)&&r.currentPrice>0):[];
  if(!rows.length)return null;
  const items=rows.map(r=>({name:String(r.name||r.code||'종목명 미확인').slice(0,24),pnl:(r.currentPrice/r.avgPrice-1)*100})).sort((a,b)=>a.pnl-b.pnl);
  return {count:items.length,losers:items.filter(x=>x.pnl<=-5).length};
 }
 function render(view,ctx){
  if(!view)return;
  savedCloseUnmount?.refresh?.();
  const region=effective(),marketPolicy=policy(),now=Date.now();
  setText(view.querySelector('.homev4-title'),(region==='KR'?'한국장':'미국장')+' 중심 · 핵심 지수');
  setText(view.querySelector('.homev4-sub'),scope==='AUTO'?'한국시간 07:00~20:59 한국 우선 / 21:00~06:59 미국 우선 · 자동 전환':'직접 선택 · 다른 시장은 보조 지표에서 확인');
  for(const b of view.querySelectorAll('.homev4-switch button'))if(b.dataset.region)setAttr(b,'aria-pressed',String(b.dataset.region===scope));
  // 지수 값 고르기는 글로벌 시장 화면과 같은 공용 규칙(MYInvestMarketQuoteViewV1)을 쓴다.
  const shared=root.MYInvestMarketQuoteViewV1;
  const model=([id,name])=>{
   const observation=shared?.observe?shared.observe(id,{now,durableRef}):marketPolicy.quote(id,Q,SRC,QT,now);
   return {id,name,observation,durableShown:!!observation.durableShown,expired:root.MYInvestDataFreshnessPolicyV1?.ageExpired(observation.receivedAt,60000,now)};
  };
  const main=marketPolicy.display(region,preferences).map(model);
  mainCards(main.length?main:[{id:'empty'}],createCard,renderCard);
  const secondary=marketPolicy.SECONDARY[region].filter(([id])=>!preferences[region].includes(id)).map(model);
  supportCards(secondary,createSupport,renderSupport);
  const classify=({observation:m,expired})=>!m.valid?'missing':m.closeDay||m.closeReference||m.savedReference||m.stale||expired?'reference':'current';
  const counts={current:0,reference:0,missing:0};
  for(const cell of main)counts[classify(cell)]++;
  setText(view.querySelector('.homev4-coverage'),'수신 유효 '+counts.current+' · 마감/이전 참고 '+counts.reference+' · 미수신 '+counts.missing);setAttr(view.querySelector('.homev4-coverage'),'title','홈 핵심 지수 수신 상태 · 실시간 보장 아님');
  const rendered=[...main,...secondary];
  for(const cell of rendered)if(cell.durableShown)durableRef?.shown(cell.id);
  if(rendered.some(x=>x.observation?.valid&&!x.observation.stale&&!x.observation.closeReference&&!x.expired))durableRef?.currentShown?.();
  renderStrip(view,marketPolicy,now);
  const judgement=marketPolicy.marketRegime(region,Q,SRC,QT,now,shared?{observe:id=>shared.observe(id,{now,durableRef}),usable:shared.usable}:{}),summary=view.querySelector('.homev4-summary'),summaryKey=JSON.stringify([judgement.title,judgement.basis,judgement.notes]);
  if(summaryKey!==lastSummary){
   lastSummary=summaryKey;
   summary.replaceChildren(node('h3','시장국면 · 관측 기준'),node('p',judgement.title,'homev4-major'),node('p',judgement.basis));
   // Evidence lines fold on narrow screens and stay open on wide ones.
   const why=node('details',null,'homev4-why');why.open=!!root.matchMedia?.('(min-width:1000px)')?.matches;
   why.append(node('summary','근거 '+judgement.notes.length+'개 · 유의사항'));
   for(const note of judgement.notes)why.append(node('p',note));
   why.append(node('p','실제 수신된 지수의 전일 대비 등락으로만 설명합니다. 정규장 실시간 여부·수급·원천 관측시각이 미확인되면 매매 판단으로 사용하지 마세요.','homev4-muted'));
   summary.append(why);
  }
  let snap=null;try{snap=ctx.snapshot()}catch{}
  const complete=snap?.complete===true,subtotal=snap?.knownSubtotal,assetKey=JSON.stringify([complete,Number.isFinite(subtotal)?num(subtotal,0):null]);
  const holdings=holdingRisk(snap);
  if(assetKey+JSON.stringify(holdings)!==lastAssets){
   lastAssets=assetKey+JSON.stringify(holdings);
   const box=view.querySelector('.homev4-assets-sum');
   box.replaceChildren(node('h3','조회 자산'),node('p',Number.isFinite(subtotal)?num(subtotal,0)+'원':'미조회','homev4-asset'),node('p',complete?'조회 범위 내 집계':'부분 조회 · 미조회 계좌/시세 포함 가능','homev4-muted'));
   if(holdings)box.append(node('p','보유 '+holdings.count+'종목 · 평균단가 대비 -5% 이하 '+holdings.losers+'종목','homev4-muted'));
   const chip=view.querySelector('.homev4-assetchip');if(chip)chip.replaceChildren(node('b','자산'),Number.isFinite(subtotal)?num(subtotal,0)+'원'+(complete?'':' (부분)'):'미조회');
  }
  const band=view.querySelector('.homev4-session');if(band)root.MYInvestLeaderRadarV1?.renderSession(band,now);
  const leadSum=view.querySelector('.homev4-leadsum'),radar=root.MYInvestLeaderRadarV1;
  if(leadSum&&radar?.renderHomeSummary){
   const live=typeof THM!=='undefined'&&Array.isArray(THM)&&THM.length?THM:null,themes=live??storedThemes?.rows??[],themeState=themes.length?null:themeWhy(ctx);
   const trend=root.MYInvestMarketTrendV1?.cached?.(region)??[];
   // 오늘의 주도주는 TOP20·투자 전략과 같은 기준(leader-pick-v1)으로 고른다. 미국 시간(또는 미국 선택)에는 미국 목록에서 고르고, 5분 넘으면 다시 받는다.
   const pick=root.MYInvestLeaderPickV1,usSvc=region==='US'?root.MYInvestUsTopV1:null,usv=usSvc?.shared?.peek?.()||null,old=t=>!t||Date.now()-t>5*60000,redraw=()=>{if(active&&viewRef===view)render(view,ctx)};
   const lv=pick?.shared.peek(region==='US'?'US':'KR')||null;
   if(usSvc&&!usBusy&&(old(usv?.receivedAt)||pick&&old(lv?.received))){usBusy=true;usSvc.shared.load().catch(()=>null).then(()=>{redraw();return pick?.shared.us({need:3})}).catch(()=>null).finally(()=>{usBusy=false;redraw()})}
   // 한국은 장중 5분·장 밖 1시간 동안 받아 둔 결과를 그대로 돌려주므로(모듈 안에서 지킴) 그릴 때마다 불러도 서버에 묻지 않는다.
   if(region!=='US'&&pick&&!krBusy){krBusy=true;pick.shared.kr({themes}).catch(()=>null).then(v=>{krBusy=false;if(v&&v!==lv)redraw()})}
   const us=usSvc?{api:usSvc,value:usv,loading:usBusy}:null;
   const key=JSON.stringify([region,live?THM_AT:storedThemes?.received??null,themes.length,themeState,trend.map(x=>[x.id,x.at,x.last]),usv?.receivedAt??null,usBusy,lv&&[lv.received,lv.msg||'',lv.note||'',(lv.leaders||[]).slice(0,3).map(x=>[x.code,x.rate,x.top])]]);
   if(leadSum.dataset.key!==key){leadSum.dataset.key=key;radar.renderHomeSummary(leadSum,{themes,themeState,trend,us,lead:pick?{api:pick,value:lv,loading:region==='US'?usBusy:krBusy}:null,onPick:(r,theme)=>root.MYInvestStockSelection?.open(r.code,{name:r.name,theme,source:'home',...(r.market==='US'?{market:'US'}:{})}),onOpen:()=>{root.location.hash='#/market'},onUs:()=>{root.location.hash='#/leaders'}})}
  }
  renderThemes(view);renderAgenda(view);renderToday(view,ctx,snap);renderMyNews(view,ctx,snap);renderFlow(view);renderNews(view);
  renderEditor(view);
 }
 // 기기별 기본 배치. lanes=열 너비 비율, place=위치(top/bottom/열 번호), order=쌓는 순서.
 // PC는 지수 카드가 빈 칸 없이 한 줄을 채우고(auto-fit), 탭 가로는 한 줄 최대 7장(1280·1440 모두 7열).
 const HOME_LAYOUT_CSS='.homev4.dl-on[data-dl-profile="pc"] .homev4-main{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}.homev4.dl-on[data-dl-profile="pc"] .homev4-support{grid-template-columns:repeat(auto-fit,minmax(190px,1fr))}'+
  '.homev4.dl-on[data-dl-profile="tabL"] .homev4-main{grid-template-columns:repeat(auto-fill,minmax(max(118px,calc((100% - 36px) / 7)),1fr))}';
 const HOME_LAYOUTS={
  // 펼침 기본 배치 = 기기별 배치 도입 전 원래 홈(한 열 전체 폭, 사용자 12/13 지정).
  unfold:{lanes:[1],order:['today','session','leadSum','main','support','summary','themes','assets','mynews','news','krx','actions'],place:{}},
  fold:{lanes:[1],order:['today','main','leadSum','session','summary','themes','support','mynews','news','assets','krx','actions'],place:{}},
  pc:{lanes:[5,2],order:['today','session','leadSum','main','support','themes','mynews','news','summary','assets','krx','actions'],place:{today:'top',session:'top',leadSum:0,main:0,support:0,themes:0,mynews:0,news:0,summary:1,assets:1,krx:1,actions:1}},
  tabL:{lanes:[3,1],order:['today','session','leadSum','main','support','themes','mynews','news','summary','assets','krx','actions'],place:{today:'top',session:'top',leadSum:0,main:0,support:0,themes:0,mynews:0,news:0,summary:1,assets:1,krx:1,actions:1}},
  tabP:{lanes:[1,1],order:['today','session','leadSum','main','support','themes','summary','assets','krx','actions','mynews','news'],place:{today:'top',session:'top',leadSum:'top',main:'top',support:'top',themes:'top',summary:0,assets:0,krx:0,actions:0,mynews:'bottom',news:'bottom'}}
 };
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
   mainCards=orderedCards(main);supportCards=orderedCards(support);lastSummary=null;lastAssets=null;lastStrip=null;lastThemes=null;lastAgenda=null;lastFlow=null;lastNews=null;
   const actions=node('div',null,'homev4-actions');for(const [label,path] of [['시장 상세','market'],['산업·테마','sectors'],['투자전략','strategy']])actions.append(act(label,path));
   const flow=node('span',null,'homev4-chip homev4-flow');flow.hidden=true;
   const themes=node('section',null,'homev4-panel homev4-themes'),today=node('section',null,'homev4-panel homev4-agenda homev4-today tdw');
   themes.append(node('h3','테마 히트맵'),node('p','테마 자료 확인 중','homev4-muted homev4-themes-meta'),node('div',null,'homev4-heat'),node('div',null,'homev4-leaders'));
   // 오늘 볼 것: 일정 → 주도주 변화만 얇게. 손절선 점검은 '조회 자산' 카드 안, 자산 요약 밑(사용자 결정 2026-12-23).
   assets.append(node('div',null,'homev4-assets-sum'),node('div',null,'homev4-today-hold tdw'),node('div',null,'homev4-today-dividend tdw'));
   const plan=node('div'),todayCols=node('div',null,'tdw-cols');plan.append(node('h4','오늘·내일 일정'),node('ul',null,'homev4-list homev4-agenda-list'));
   todayCols.append(plan,node('div',null,'homev4-today-lead'));
   today.append(node('style',root.MYInvestTodayWatchV1?.CSS||''),node('h3','오늘 볼 것'),todayCols);
   const news=node('section',null,'homev4-panel homev4-news');news.hidden=true;news.append(node('h3','주요 뉴스'),node('ul',null,'homev4-list homev4-news-list'));
   const mynews=node('section',null,'homev4-panel homev4-mynews'),mynewsBody=node('div',null,'msn');mynews.hidden=true;mynews.append(node('style',root.MYInvestMyStockNewsV1?.CSS||''),mynewsBody);
   const strip=node('div',null,'homev4-strip');strip.append(...['homev4-krdir','homev4-usdir','homev4-risk'].map(c=>node('span',null,'homev4-chip '+c)),flow,node('span',null,'homev4-chip homev4-assetchip'),node('span','','homev4-chip homev4-coverage'));
   col.append(main,node('p','보조 지표 · 금리·원자재·다른 시장','homev4-muted'),support,themes,mynews,news);side.append(summary,assets,actions);layout.append(col,side);
   titles.className='homev4-sr';strip.append(buttons);const sessionBand=node('div',null,'homev4-session'),leadSum=node('div',null,'homev4-leadsum');view.append(titles,editor,strip,today,sessionBand,leadSum,layout);
   savedCloseUnmount?.();
   savedCloseUnmount=root.MyInvestKrxSavedClosePanel?.mount(side);
   // 기기별 배치(폴드 펼침·접힘, PC, 탭): 블록을 열 묶음으로 옮긴다. 배치 모듈이 없으면 기존 배치 그대로.
   const supportLabel=support.previousElementSibling;
   const dl=root.MYInvestDeviceLayoutV1?.attach('home',{container:view,title:'홈',holders:()=>[layout,col,side],blocks:[
    {id:'today',label:'오늘 볼 것',get:()=>today},{id:'session',label:'시간대 행동 띠',get:()=>sessionBand},{id:'leadSum',label:'주도주 요약',get:()=>leadSum},
    {id:'main',label:'핵심 지수',get:()=>main},{id:'support',label:'보조 지표',get:()=>[supportLabel,support]},{id:'summary',label:'시장 요약',get:()=>summary},
    {id:'themes',label:'테마 히트맵',get:()=>themes},{id:'mynews',label:'내 종목 소식',get:()=>mynews},{id:'news',label:'주요 뉴스',get:()=>news},
    {id:'assets',label:'내 자산',get:()=>assets},{id:'krx',label:'KRX 공식 마감값',get:()=>side.querySelector(':scope>details')},{id:'actions',label:'바로가기',get:()=>actions}],
    defaults:HOME_LAYOUTS,css:HOME_LAYOUT_CSS});
   const dlBtn=dl?.button?.('배치');if(dlBtn)buttons.append(dlBtn);
   viewRef=view;
  },
  refresh:(ctx,force)=>Promise.resolve(ctx.market(force,requested(),{homeOnly:true,homeRegion:effective()})).finally(needShared),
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
  mount(container,ctx){active=true;ctxRef=ctx;storedThemes=null;storedThemesAsked=false;themeRead=null;preferences=saved();editing=false;draft=null;lastEditorKey=null;lastRegion=effective();durableRef=root.MYInvestMarketSavedPanelV1?.mountDurableReference?.('home');legacy.mount(container,ctx);root.addEventListener?.('myinvest:market-lane',showMarketLane);root.addEventListener?.('myinvest:krx-close-reference',showMarketLane);tick()},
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
