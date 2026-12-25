(function(root){
'use strict';
let headerTools=null,lastCompact=null,lastNavLink=null,lastNavWidth=0;
const done=new WeakSet();
let lastViewportWidth=null,lastTop=null,lastFooter=null;
function enhance(viewport,contentChanged){
 const compact=innerWidth<=1000;if(headerTools&&lastCompact!==compact){headerTools.open=!compact;lastCompact=compact}
 const width=viewport.clientWidth, widthChanged=width!==lastViewportWidth;
 const breakpointChanged=lastViewportWidth===null||(width<600)!==(lastViewportWidth<600);
 lastViewportWidth=width;
 const top=Math.ceil(viewport.getBoundingClientRect().top+(root.scrollY||document.documentElement?.scrollTop||0)),footer=Math.ceil(document.getElementById('devBanner')?.getBoundingClientRect().height||0);
 if(top!==lastTop){viewport.style.setProperty('--dense-viewport-top',top+'px');lastTop=top}
 if(footer!==lastFooter){viewport.style.setProperty('--dense-footer-height',footer+'px');lastFooter=footer}
 const nav=document.getElementById('dashboardNav'),selected=nav?.querySelector('[aria-current="page"]');
 if(selected&&(lastNavLink!==selected||lastNavWidth!==nav.clientWidth)){
  lastNavLink=selected;lastNavWidth=nav.clientWidth;
  if(nav.scrollWidth>lastNavWidth){
   const area=nav.getBoundingClientRect(),link=selected.getBoundingClientRect();
   if(link.left<area.left)nav.scrollLeft+=link.left-area.left;
   else if(link.right>area.right)nav.scrollLeft+=link.right-area.right;
  }
 }
 // Explicit account tables (and tables marked keep-rows) keep native rows, which also avoids decorating
 // every financial cell on unrelated resize, status or layout notifications.
 if(contentChanged||breakpointChanged)for(const table of viewport.querySelectorAll('table:not(.account-row-table):not(.keep-rows)')){const heads=[...table.querySelectorAll('thead th')].map(x=>x.textContent);const fallback=heads.length?heads:[...table.querySelectorAll('tr:first-child th')].map(x=>x.textContent);if(!fallback.length)continue;const editable=!!table.querySelector('input,select,textarea');table.classList.toggle('dense-stacked',!editable&&(fallback.length>8||width<600&&fallback.length>3));for(const tr of table.querySelectorAll('tr'))for(const [i,cell] of [...tr.children].entries()){if(cell.tagName!=='TD')continue;cell.dataset.columnLabel=fallback[i]||'';const text=cell.textContent.trim();const numeric=/^[+−\-]?[\d,.$%₩\s]+$/.test(text)&&/\d/.test(text);cell.classList.toggle('dense-number',numeric);cell.classList.toggle('dense-wide',text.length>38||numeric&&text.length>13)}}
 if(contentChanged||widthChanged)for(const value of viewport.querySelectorAll('.pv-kpi strong,.summary-grid dd')){const card=value.parentElement;value.style.fontSize='';card.style.gridColumn='';if(value.scrollWidth>value.clientWidth+1){card.style.gridColumn='1/-1';if(value.scrollWidth>value.clientWidth+1){const size=parseFloat(getComputedStyle(value).fontSize);value.style.fontSize=Math.max(12,Math.floor(size*value.clientWidth/value.scrollWidth))+'px'}}}
 const selectors=['.sva>p.sva-muted','.str4>p.str4-muted','.nev5>p.nev5-muted','.miv-market>p.mini','.account-report>.page-note','.page-content>.page-note'];
 if(contentChanged)for(const el of viewport.querySelectorAll(selectors.join(','))){if(done.has(el)||el.closest('details')||el.id||el.querySelector('button,input,a'))continue;const text=el.textContent;if(text.length<55||/오류|실패|미조회|부분 합계|저장 전|미연결|미구현|미확인|손실|불완전|합성|차단/.test(text))continue;done.add(el);const box=document.createElement('details'),summary=document.createElement('summary');box.className='dense-details';summary.textContent='출처·분석 범위 및 참고';el.replaceWith(box);box.append(summary,el)}
}
// 떠 있는 창(좁은 화면의 메뉴, 설정·진단·회원승인 창) 닫기.
// - 메뉴 안의 단추를 누르면 메뉴를 먼저 닫는다(메뉴가 새로 뜬 창을 가리지 않게).
// - 메뉴 바깥을 누르거나 창의 어두운 바깥을 누르면 닫는다.
// - 휴대폰 뒤로가기는 페이지를 떠나지 않고 맨 위 창 하나를 닫는다(같은 주소로 기록 한 칸만 쌓는다).
function setupLayers(tools){
 const compact=()=>innerWidth<=1000,menuOpen=()=>tools.open&&compact();
 const CLOSE={mo:'closeModal',dg:'closeDg',adminMo:'closeAdminModal'};
 const modals=()=>[...document.querySelectorAll('.mo.on')];
 const closeModalEl=m=>{const f=root[CLOSE[m.id]];if(typeof f==='function'){try{f();return}catch{}}m.classList.remove('on')};
 const anyOpen=()=>menuOpen()||modals().length>0;
 let armed=false,armedHref='',skipPop=false;
 function arm(){if(armed||!anyOpen()||!root.history?.pushState)return;try{history.pushState({...(history.state&&typeof history.state==='object'?history.state:{}),myinvestLayer:true},'',location.href);armed=true;armedHref=location.href}catch{}}
 function settle(){
  if(anyOpen()){arm();return}
  if(!armed)return;armed=false;
  // 단추로 닫았을 때 쌓아 둔 기록 한 칸을 걷는다. 그 사이 다른 화면으로 옮겼으면 건드리지 않는다.
  if(location.href===armedHref&&history.state?.myinvestLayer){skipPop=true;history.back()}
 }
 root.addEventListener('popstate',()=>{
  if(skipPop){skipPop=false;return}
  if(!armed)return;armed=false;
  const open=modals();
  if(open.length)closeModalEl(open[open.length-1]);else if(menuOpen())tools.open=false;
  setTimeout(settle,0);
 });
 tools.addEventListener('toggle',()=>setTimeout(settle,0));
 tools.querySelector('.dense-header-panel')?.addEventListener('click',e=>{if(compact()&&e.target?.closest?.('button'))tools.open=false});
 const outside=root.MYInvestOutsideCloseV1;
 if(outside)outside.watch({inside:tools,isOpen:menuOpen,close:()=>{tools.open=false}});
 else document.addEventListener('pointerdown',e=>{if(menuOpen()&&!tools.contains(e.target))tools.open=false},true);
 for(const m of document.querySelectorAll('.mo')){
  new MutationObserver(()=>setTimeout(settle,0)).observe(m,{attributes:true,attributeFilter:['class']});
  if(m.id!=='dg')m.addEventListener('click',e=>{if(e.target===m)closeModalEl(m)});
 }
}
function start(){const app=document.getElementById('appContainer'),header=app?.querySelector('header'),session=document.getElementById('sessionTimerBox');if(header&&session){const brand=header.firstElementChild,controls=header.querySelector('.hr');for(const button of session.querySelectorAll('button'))controls.append(button);brand.append(session);const tools=document.createElement('details'),summary=document.createElement('summary'),panel=document.createElement('div');tools.className='dense-header-tools';summary.textContent='메뉴';panel.className='dense-header-panel';tools.append(summary,panel);panel.append(controls);const status=document.getElementById('status');if(status)panel.append(status);header.append(tools);headerTools=tools;lastCompact=innerWidth<=1000;tools.open=!lastCompact;setupLayers(tools)}// The instrument directory is not required for the initial dashboard paint.
 // Schedule it as background read-only enrichment; pages that need it can still call load() immediately.
 // The 1.4 MB directory is unnecessary on the signed-out screen.
 // Queue once per signed-in state, after the UI is ready; search can load immediately on demand.
 let namesScheduled=false,namesTask=null,namesGeneration=0;
 const clearNames=()=>{
   namesGeneration++;namesScheduled=false;
   namesTask?.cancel?.(namesTask.id);namesTask=null;
 };
 const scheduleNames=()=>{
   if(app?.style.display!=='block'||namesScheduled)return;
   namesScheduled=true;const generation=++namesGeneration;
   const loadNames=()=>{
     // Some hosts have no idle cancellation, and a callback can race with
     // a logout followed by another sign-in. Do not let it touch that session.
     if(generation!==namesGeneration)return;
     namesTask=null;
     if(app.style.display==='block')void root.InstrumentNames?.load();
     else clearNames();
   };
   if(typeof root.requestIdleCallback==='function'){
     namesTask={id:root.requestIdleCallback(loadNames,{timeout:4000}),cancel:root.cancelIdleCallback?.bind(root)};
   }else namesTask={id:root.setTimeout(loadNames,1200),cancel:root.clearTimeout?.bind(root)};
 };
 if(!app)return;
 const viewport=document.getElementById('pageViewport');
 let layout=null;
 function attachLayout(){
  if(!viewport||layout)return;
  let frame=null,dirty=false;
  const run={stop};layout=run;
  function queue(contentChanged){
   if(layout!==run||app.style.display!=='block')return;
   dirty||=contentChanged;
   if(frame!==null)return;
   frame=requestAnimationFrame(()=>{
    if(layout!==run)return;
    frame=null;
    if(app.style.display!=='block')return;
    const content=dirty;dirty=false;enhance(viewport,content);
   });
  }
  const geometry=()=>queue(false);
  const content=new MutationObserver(records=>{
   if(records.some(r=>r.type==='childList'||r.type==='characterData'))queue(true);
  });
  content.observe(viewport,{childList:true,characterData:true,subtree:true});
  const resize=typeof ResizeObserver==='function'?new ResizeObserver(geometry):null;
  for(const el of [header,...app.querySelectorAll('.dashboard-nav,.shell-heading,.shell-meta')])if(el)resize?.observe(el);
  root.addEventListener('resize',geometry);
  root.addEventListener('myinvest:read-status',geometry);
  root.visualViewport?.addEventListener('resize',geometry);
  function stop(){
   layout=null;
   if(frame!==null)root.cancelAnimationFrame?.(frame);
   frame=null;
   content.disconnect();
   resize?.disconnect();
   root.removeEventListener('resize',geometry);
   root.removeEventListener('myinvest:read-status',geometry);
   root.visualViewport?.removeEventListener('resize',geometry);
   lastViewportWidth=lastTop=lastFooter=null;lastNavLink=null;lastNavWidth=0;
  }
  queue(true);
 }
 const sync=()=>{
  if(app.style.display==='block'){scheduleNames();attachLayout()}
  else{clearNames();layout?.stop()}
 };
 const authViewObserver=new MutationObserver(sync);
 authViewObserver.observe(app,{attributes:true,attributeFilter:['style']});
 sync();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})(window);
