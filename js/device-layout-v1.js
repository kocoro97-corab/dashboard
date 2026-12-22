(function(root){
'use strict';
/* 기기별 화면 배치 관리. 사용자가 쓰는 기기(폴드 접힘·펼침, 갤럭시탭 S7 FE 가로·세로, PC 1920×1080)마다
 * 메뉴 화면의 블록 위치(위 전체 폭·열·아래 전체 폭)·순서·숨김·열 수·열 너비를 따로 둔다.
 * - 화면 종류는 브라우저 안쪽 폭·높이로 정하고, 편집기에서 한 종류로 고정할 수도 있다.
 * - 페이지는 attach(page,{container,blocks,holders,defaults,css})로 블록 목록과 기본 배치를 알려 준다.
 *   배치가 있는 화면 종류에서는 블록 요소를 열(lane) 묶음으로 옮겨 놓는다. 각 열은 위에서 아래로 쌓이므로
 *   옆 블록 높이 때문에 생기는 빈 칸이 없다. 원래 자리는 주석 표시로 기억했다가 배치를 풀 때 되돌린다.
 *   holders(기존 열 묶음)는 다른 모듈이 나중에 붙이는 패널을 담도록 마지막 열 끝에 둔다.
 * - 세부 메뉴(고정 띠)는 블록에서 빼서 화면 맨 위에 그대로 두고, anchor를 주면 그 바로 뒤에 배치 묶음을 넣는다.
 * - 기본 배치가 없는 화면 종류는 기존 반응형 배치를 그대로 쓴다(덧붙이는 방식).
 * - 사용자가 바꾼 배치는 localStorage(myinvest_device_layout_v1)에 저장하고, 서버 저장이 켜진 연결이면 로그인 사용자 본인 배치로
 *   서버(userLayoutSave)에도 저장한다. 화면 종류 고정(override)은 기기마다 다르므로 서버로 보내지 않는다. */
const KEY='myinvest_device_layout_v1';
const PROFILES=Object.freeze([['unfold','폴드 펼침'],['fold','폴드 접힘'],['pc','PC'],['tabL','탭 가로'],['tabP','탭 세로']]);
const LABEL=Object.fromEntries(PROFILES),SHORT={unfold:'펼침',fold:'접힘',pc:'PC',tabL:'탭 가로',tabP:'탭 세로'};
// 폴드 접힘 ≈ 344~412px, 폴드 펼침 ≈ 690~904px(정사각형에 가까움),
// 탭 S7 FE 세로 800×1280, 가로 1280×800, PC 1920×1080(브라우저 안쪽 약 1920×950).
function detect(w,h){
 if(!(w>0))return 'pc';
 if(w<520)return 'fold';
 if(w<1024)return w>=760&&h>w*1.3?'tabP':'unfold';
 if(w<1600)return 'tabL';
 return 'pc';
}
function storage(){try{return root.localStorage}catch{return null}}
function load(){try{const v=JSON.parse(storage()?.getItem(KEY)||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}}
function save(v){try{storage()?.setItem(KEY,JSON.stringify(v));return true}catch{return false}}
let state=load();
const validProfile=id=>PROFILES.some(p=>p[0]===id);
const override=()=>validProfile(state.override)?state.override:'auto';
function current(){const o=override();if(o!=='auto')return o;return detect(root.innerWidth||0,root.innerHeight||0)}
function setOverride(id){state=load();state.override=validProfile(id)?id:'auto';save(state);refreshAll()}

const pages=new Map(),listeners=new Set();let lastProfile=null;
const BASE_CSS='.dl-on{display:grid!important;grid-template-columns:minmax(0,1fr)!important}.dl-root,.dl-top,.dl-bottom,.dl-lane{display:grid;gap:var(--dl-gap,7px);min-width:0;align-content:start}'+
 '.dl-lanes{display:grid;gap:var(--dl-gap,7px);align-items:start;min-width:0}.dl-top:empty,.dl-bottom:empty,.dl-lanes:empty{display:none}.dl-rest{display:grid!important;grid-template-columns:minmax(0,1fr)!important;gap:var(--dl-gap,7px)!important;min-width:0}.dl-rest:empty{display:none!important}[data-dl-hidden="1"]{display:none!important}'+
 '.dl-root.dl-editing{position:relative}.dl-editing .dl-top,.dl-editing .dl-bottom,.dl-editing .dl-lane{display:grid!important;min-height:36px;outline:1px dashed #4b6a94;outline-offset:2px;border-radius:6px}.dl-editing .dl-lanes{display:grid!important}[data-dl-faded="1"]{opacity:.3}'+
 '.dl-box{position:absolute;border:2px dashed #72b5ff;border-radius:8px;pointer-events:none;z-index:7;cursor:grab;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}.dl-box.dl-off{border-color:#6b7a90}.dl-bar{position:absolute;left:4px;top:4px;display:flex;gap:4px;pointer-events:auto;align-items:center}'+
 '.dl-bar button{min-height:34px;min-width:34px;border:1px solid #72b5ff;background:#10233f;color:#e9eef7;border-radius:7px;font-size:12px;padding:2px 8px}.dl-bar .dl-grip{cursor:grab;touch-action:none;font-weight:700}.dl-box.dl-dragging{opacity:.5}'+
 '.dl-mark{position:absolute;height:4px;background:#ffd37a;border-radius:2px;z-index:8;pointer-events:none}.dl-split{position:absolute;width:16px;margin-left:-8px;cursor:col-resize;touch-action:none;z-index:8;display:flex;justify-content:center}.dl-split::after{content:"";width:4px;border-radius:2px;background:#72b5ff;opacity:.8}'+
 '.dl-tip{color:#ffd37a;font-size:11px}.dl-dock{position:fixed;left:50%;transform:translateX(-50%);bottom:12px;z-index:10001;display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:center;max-width:96vw;background:#111a2b;border:1px solid #72b5ff;border-radius:10px;padding:8px 10px;color:#e9eef7;font-size:12px;box-shadow:0 6px 20px rgba(0,0,0,.6)}.dl-dock button{min-height:38px;padding:4px 10px}'+
 '.dl-scope{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;font-size:12px}.dl-scope select{min-height:34px}.dl-scope small{color:#9fb1c9;flex-basis:100%}.dl-scope-boxes{display:flex;flex-wrap:wrap;gap:4px 10px}.dl-scope-boxes[hidden]{display:none}.dl-scope-boxes input{width:18px;height:18px}.dl-dock .dl-scope small{display:none}'+
 '.dl-edit-btn{min-height:34px;font-size:12px}.dl-overlay{position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.7);overflow:auto;padding:12px}'+
 '.dl-dialog{max-width:560px;margin:4vh auto;background:#111a2b;border:1px solid #35445c;border-radius:10px;padding:12px;color:#e9eef7}.dl-dialog h3{margin:0 0 6px;font-size:15px}.dl-dialog p{margin:4px 0;font-size:12px;color:#9fb1c9}'+
 '.dl-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto auto auto;gap:6px;align-items:center;border-top:1px solid #22304a;padding:5px 0;font-size:13px}.dl-row button,.dl-row select{min-height:34px}.dl-row input{width:20px;height:20px}'+
 '.dl-head{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;margin:6px 0;font-size:12px}.dl-head select{min-height:34px}.dl-foot{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;margin-top:8px}.dl-foot button{min-height:40px}';
function ensureStyle(doc){if(doc.querySelector('style[data-module="device-layout"]'))return;const s=doc.createElement('style');s.dataset.module='device-layout';s.textContent=BASE_CSS;doc.head.append(s)}

const WIDTHS={1:[[[1],'한 열']],2:[[[1,1],'균등'],[[2,1],'왼쪽 넓게'],[[3,1],'왼쪽 아주 넓게'],[[1,2],'오른쪽 넓게']],3:[[[1,1,1],'균등'],[[2,1,1],'첫 열 넓게'],[[3,2,2],'첫 열 조금 넓게'],[[1,2,1],'가운데 넓게']],4:[[[1,1,1,1],'균등'],[[2,1,1,1],'첫 열 넓게'],[[3,1,1,1],'첫 열 아주 넓게']]};
const normPlace=(v,n)=>v==='top'||v==='bottom'?v:Math.max(0,Math.min(n-1,Number.isInteger(Number(v))?Number(v):n-1));
// 기본값 + 사용자 수정(이 화면 종류만)을 합친 배치. 둘 다 없으면 null(기존 배치 유지).
function config(page,profile){
 const entry=pages.get(page);if(!entry)return null;
 const base=entry.defaults?.[profile],user=state.pages?.[page]?.[profile];
 if(!base&&!user)return null;
 const src=user||base,ids=entry.blocks.map(b=>b.id);
 let lanes=(Array.isArray(src.lanes)?src.lanes:[1]).map(Number).filter(x=>x>0&&x<=12).slice(0,4);if(!lanes.length)lanes=[1];
 const order=(Array.isArray(src.order)?src.order:[]).filter(id=>ids.includes(id));
 // 저장해 둔 배치에 없는 새 칸은 기본 배치에서 바로 앞에 있던 칸 뒤에 둔다(기본 배치에서 맨 앞이면 맨 앞).
 const baseOrder=(base?.order||[]).filter(id=>ids.includes(id));
 baseOrder.forEach((id,i)=>{if(!order.includes(id))order.splice(i?order.indexOf(baseOrder[i-1])+1:0,0,id)});
 for(const id of ids)if(!order.includes(id))order.push(id);
 const place={};for(const b of entry.blocks)place[b.id]=normPlace(src.place?.[b.id]??base?.place?.[b.id]??b.place??lanes.length-1,lanes.length);
 return {lanes,order,place,hidden:new Set((Array.isArray(src.hidden)?src.hidden:[]).filter(id=>ids.includes(id))),vars:{...(base?.vars||{})},gap:base?.gap};
}
const list=v=>(Array.isArray(v)?v:[v]).filter(x=>x&&x.nodeType===1);
function clear(entry){
 const c=entry.container;
 for(const [el,mark] of entry.moved||[]){if(mark.parentNode){mark.parentNode.insertBefore(el,mark);mark.remove()}}
 entry.moved=new Map();
 for(const el of entry.hiddenEls||[]){delete el.dataset.dlHidden;delete el.dataset.dlFaded}entry.hiddenEls=new Set();
 for(const el of list(entry.holders?.()||[]))el.classList.remove('dl-rest');
 entry.root?.remove();entry.root=null;
 c.classList.remove('dl-on');delete c.dataset.dlProfile;for(const k of entry.varKeys||[])c.style.removeProperty(k);entry.varKeys=[];
}
function move(entry,el,target){
 if(!entry.moved.has(el)){const mark=el.ownerDocument.createComment('dl');el.parentNode?.insertBefore(mark,el);entry.moved.set(el,mark)}
 target.append(el);
}
function apply(page){
 const entry=pages.get(page);if(!entry)return;
 const profile=current(),cfg=entry.preview||config(page,profile);clear(entry);
 const c=entry.container,doc=c.ownerDocument;c.dataset.dlPage=page;
 if(!cfg)return;
 c.classList.add('dl-on');c.dataset.dlProfile=profile;
 const vars={...cfg.vars};if(cfg.gap)vars['--dl-gap']=cfg.gap;entry.varKeys=Object.keys(vars);for(const [k,v] of Object.entries(vars))c.style.setProperty(k,String(v));
 const mk=cls=>{const d=doc.createElement('div');d.className=cls;return d};
 const rootEl=mk('dl-root'),top=mk('dl-top'),lanesEl=mk('dl-lanes'),bottom=mk('dl-bottom');
 lanesEl.style.gridTemplateColumns=cfg.lanes.map(f=>'minmax(0,'+f+'fr)').join(' ');
 const lanes=cfg.lanes.map(()=>mk('dl-lane'));lanesEl.append(...lanes);rootEl.append(top,lanesEl,bottom);
 // 첫 블록 자리(없으면 끝)에 배치 묶음을 넣는다. 고정 요소(제목·편집창)는 그대로 둔다.
 const firstEl=entry.blocks.flatMap(b=>list(b.get()))[0];
 if(entry.anchor?.parentNode===c)entry.anchor.after(rootEl);else if(firstEl&&firstEl.parentNode===c)c.insertBefore(rootEl,firstEl);else{const h=list(entry.holders?.()||[]).find(x=>x.parentNode===c);if(h)c.insertBefore(rootEl,h);else c.append(rootEl)}
 entry.root=rootEl;
 const byId=new Map(entry.blocks.map(b=>[b.id,b]));
 for(const id of cfg.order){
  const b=byId.get(id),els=list(b.get());const p=cfg.place[id],target=p==='top'?top:p==='bottom'?bottom:lanes[p];
  for(const el of els){move(entry,el,target);if(cfg.hidden.has(id)){if(entry.preview)el.dataset.dlFaded='1';else el.dataset.dlHidden='1';entry.hiddenEls.add(el)}}
 }
 // 기존 열 묶음은 남은 요소(다른 모듈 패널)를 담은 채 마지막 열 끝에 둔다.
 const holders=list(entry.holders?.()||[]);
 for(const h of holders){h.classList.add('dl-rest');if(!holders.includes(h.parentNode))move(entry,h,lanes[lanes.length-1])}
}
// 서버 저장(로그인 사용자 본인 배치). 중계가 developmentUserLayout 을 알려 준 경우에만 쓴다.
// 화면 열기·메뉴 이동은 브라우저 저장값으로 바로 그리고, 로그인마다 한 번 버전만 확인해 다를 때만 내려받는다.
const postFn=()=>typeof extPost==='function'?extPost:root.extPost;
function tokenNow(){try{return typeof LS==='function'?LS('invest_session_token'):null}catch{return null}}
function serverReady(){return root.MYINVEST_TRANSPORT_CONFIG?.userLayout===true&&!!tokenNow()&&typeof postFn()==='function'}
let syncedFor=null,syncing=null,lastServer=null;
const userPages=()=>{const p=state.pages;return p&&typeof p==='object'&&!Array.isArray(p)?p:{}};
// 화면 종류별 선택값(예: 글로벌 시장 핵심 지표 목록). 배치와 같은 서버 행에 prefs로 함께 저장한다.
const userPrefs=()=>{const p=state.prefs;return p&&typeof p==='object'&&!Array.isArray(p)?p:{}};
const layoutBody=()=>{const prefs=userPrefs();return Object.keys(prefs).length?{v:1,pages:userPages(),prefs}:{v:1,pages:userPages()}};
function prefsChanged(){try{root.dispatchEvent?.(new root.CustomEvent('myinvest:device-prefs'))}catch{}}
function pref(page,key,profile=current()){const v=userPrefs()[page]?.[profile]?.[key];return Array.isArray(v)?v.slice():null}
function setPref(page,key,list,profile=current()){
 if(!validProfile(profile))return false;state=load();const prefs=userPrefs();
 const byPage=prefs[page]&&typeof prefs[page]==='object'?prefs[page]:(prefs[page]={});
 const byProfile=byPage[profile]&&typeof byPage[profile]==='object'?byPage[profile]:(byPage[profile]={});
 if(list==null)delete byProfile[key];else byProfile[key]=[...list].map(String);
 if(!Object.keys(byProfile).length)delete byPage[profile];if(!Object.keys(byPage).length)delete prefs[page];
 state.prefs=prefs;state.dirty=true;const ok=save(state);prefsChanged();pushAfterEdit();return ok;
}
// 같은 사용자의 여러 기기: 방금 한 편집(완료·기본값)이 가장 최신이므로, 서버 버전이 달라 거절되면
// 서버의 현재 버전을 확인해 한 번만 다시 저장한다(서버 저장본이 편집을 덮어 되돌리지 않게).
async function push(retry=true){
 state=load();let res=null,err=null;try{res=await postFn()('userLayoutSave',{layout:layoutBody(),expectedRevision:state.serverRev||'none',confirmReplace:true})}catch(e){err=e}
 if(res?.success!==true){
  if(retry){const st=await postFn()('userLayoutState',{});if(st?.success===true&&(st.revision||'')!==(state.serverRev||'')){state=load();state.serverRev=st.revision||'';save(state);return push(false)}}
  throw err||Error('LAYOUT_WRITE_FAILED');
 }
 state=load();state.serverRev=res.revision;state.dirty=false;save(state);lastServer={ok:true,at:res.updatedAt||null};return res;
}
function sync(force){
 const tk=tokenNow();if(!serverReady()||(!force&&syncedFor===tk))return Promise.resolve(null);if(syncing)return syncing;
 syncing=(async()=>{try{
  const st=await postFn()('userLayoutState',{});if(st?.success!==true)return null;
  state=load();const local=state.serverRev||'';
  if(st.revision===local||state.dirty&&st.revision){if(state.dirty){if(st.revision!==local){state.serverRev=st.revision;save(state)}await push(false)}}
  else if(!st.revision){if(Object.keys(userPages()).length||Object.keys(userPrefs()).length)await push()}
  else{
   const r=await postFn()('userLayoutRead',{});
   if(r?.success===true&&r.layout?.v===1&&r.layout.pages&&typeof r.layout.pages==='object'){state=load();state.pages=r.layout.pages;state.prefs=r.layout.prefs&&typeof r.layout.prefs==='object'&&!Array.isArray(r.layout.prefs)?r.layout.prefs:{};prefsChanged();state.serverRev=r.revision;state.dirty=false;save(state);for(const p of pages.keys())apply(p);lastServer={ok:true,at:r.updatedAt||null}}
  }
  syncedFor=tk;return true;
 }catch(e){lastServer={ok:false,code:String(e?.message||'')};return false}finally{syncing=null}})();
 return syncing;
}
function pushAfterEdit(){
 if(!serverReady())return;
 push().catch(e=>{lastServer={ok:false,code:String(e?.message||'')};
  // 저장 실패 시 편집은 이 브라우저에 남겨 두고(dirty), 다음 로그인 동기화 때 다시 올린다.
 });
}
if(root.addEventListener)root.addEventListener('myinvest:development-session',()=>{if(tokenNow()!==syncedFor)void sync()});
function serverText(){
 if(!serverReady())return '이 브라우저에만 저장됩니다(서버 저장 미연결).';
 if(lastServer?.ok===false)return '서버 저장 실패 · 이 브라우저에는 저장되어 있습니다.';
 state=load();return state.dirty?'서버 저장 대기 중':'서버와 같은 배치입니다. 다른 기기에서 로그인해도 같은 배치가 나옵니다.';
}
function refreshAll(){const p=current();lastProfile=p;try{root.document.documentElement.dataset.device=p}catch{}for(const page of pages.keys())apply(page);for(const f of [...listeners])try{f(p)}catch{}}
// 화면 종류가 바뀔 때만 다시 배치한다(크기 조절 중 같은 종류면 아무 일도 하지 않음). 회전 직후 바로 맞도록 즉시 처리.
function onResize(){if(current()!==lastProfile)refreshAll()}
if(root.addEventListener){root.addEventListener('resize',onResize);root.addEventListener('orientationchange',onResize)}

function attach(page,opts){
 const noop={apply(){},detach(){},openEditor(){},button:()=>null};
 if(!opts?.container||!Array.isArray(opts.blocks)||!opts.blocks.length)return noop;
 const doc=opts.container.ownerDocument;ensureStyle(doc);
 const prev=pages.get(page);if(prev)clear(prev);
 if(opts.css&&!doc.querySelector('style[data-dl-page-css="'+page+'"]')){const s=doc.createElement('style');s.dataset.dlPageCss=page;s.textContent=opts.css;doc.head.append(s)}
 const entry={...opts,moved:new Map(),hiddenEls:new Set(),root:null,varKeys:[]};pages.set(page,entry);
 if(lastProfile===null){lastProfile=current();try{doc.documentElement.dataset.device=lastProfile}catch{}}
 apply(page);void sync();
 return {apply:()=>apply(page),detach(){if(pages.get(page)===entry){clear(entry);pages.delete(page)}},openEditor:()=>openEditor(page),button:label=>editButton(page,doc,label)};
}

function setUser(page,profile,value){state=load();state.pages=state.pages&&typeof state.pages==='object'&&!Array.isArray(state.pages)?state.pages:{};state.pages[page]=state.pages[page]||{};if(value)state.pages[page][profile]=value;else delete state.pages[page][profile];if(!Object.keys(state.pages[page]).length)delete state.pages[page];state.dirty=true;const ok=save(state);apply(page);pushAfterEdit();return ok}
// 적용 범위 저장: 지금 기기는 전체 값, 다른 기기는 블록 순서·숨김만 넘기고 열 수·너비·위치는 그 기기 값을 유지한다.
function setUserScope(page,profile,value,targets){
 const entry=pages.get(page);if(!entry)return false;
 const list=[...new Set([profile,...(targets||[])])].filter(validProfile);
 const others={};
 for(const t of list){if(t===profile)continue;const base=config(page,t)||{lanes:[1],place:Object.fromEntries(entry.blocks.map(b=>[b.id,0]))};others[t]={lanes:[...base.lanes],order:[...value.order],place:{...base.place},hidden:[...value.hidden]}}
 state=load();state.pages=state.pages&&typeof state.pages==='object'&&!Array.isArray(state.pages)?state.pages:{};state.pages[page]=state.pages[page]||{};
 state.pages[page][profile]=value;for(const [t,v] of Object.entries(others))state.pages[page][t]=v;state.dirty=true;
 const ok=save(state);apply(page);pushAfterEdit();return ok;
}
// 기본값 복원: 고른 기기 화면들의 사용자 배치를 지워 페이지 기본 배치로 되돌린다(복사본을 저장하지 않음).
function resetScope(page,profiles){
 state=load();const map=state.pages?.[page];
 if(map)for(const t of new Set(profiles||[]))delete map[t];
 if(map&&!Object.keys(map).length)delete state.pages[page];
 state.dirty=true;const ok=save(state);apply(page);pushAfterEdit();return ok;
}
function scopePicker(doc,profile){
 const wrap=doc.createElement('div');wrap.className='dl-scope';const sel=doc.createElement('select');sel.setAttribute('aria-label','적용 범위');
 for(const [v,t] of [['one','이 기기 화면만 ('+LABEL[profile]+')'],['pick','기기 선택'],['all','전체 기기']]){const o=doc.createElement('option');o.value=v;o.textContent=t;sel.append(o)}
 const boxes=doc.createElement('span');boxes.className='dl-scope-boxes';boxes.hidden=true;const checks=[];
 for(const [id,l] of PROFILES){if(id===profile)continue;const lab=doc.createElement('label'),c=doc.createElement('input');c.type='checkbox';c.value=id;lab.append(c,' '+l);boxes.append(lab);checks.push(c)}
 sel.addEventListener('change',()=>{boxes.hidden=sel.value!=='pick'});
 const lab=doc.createElement('label');lab.append('적용 범위 ',sel);wrap.append(lab,boxes);
 const note=doc.createElement('small');note.textContent='다른 기기에는 블록 순서·숨김만 적용되고, 열 수·너비는 그 기기 값을 유지합니다.';wrap.append(note);
 return {el:wrap,targets:()=>sel.value==='all'?PROFILES.map(p=>p[0]):sel.value==='pick'?checks.filter(c=>c.checked).map(c=>c.value):[]};
}
function editButton(page,doc,label){
 const b=doc.createElement('button');b.type='button';b.className='dl-edit-btn';
 const paint=()=>{if(!b.isConnected&&b.dataset.painted){listeners.delete(paint);return}b.dataset.painted='1';b.textContent=(label||'배치')+' · '+SHORT[current()];b.title='화면 배치 편집 · 지금 화면: '+LABEL[current()]};
 paint();listeners.add(paint);b.addEventListener('click',()=>startEdit(page));return b;
}

// 화면에서 직접 편집: 블록을 끌어 옮기고(손잡이 ≡), 열 경계선을 끌어 너비를 바꾸고, 눈 버튼으로 숨기고, ↔ 로 전체 폭/열을 바꾼다.
// 터치·마우스 모두 pointer 이벤트로 처리한다. 완료를 눌러야 저장되고, 취소하면 원래 배치로 돌아간다.
function to12(lanes){const sum=lanes.reduce((a,b)=>a+b,0)||1;const out=lanes.map(x=>Math.max(1,Math.round(x/sum*12)));let d=12-out.reduce((a,b)=>a+b,0);for(let i=0;d!==0&&i<48;i++){const k=i%out.length;if(d>0){out[k]++;d--}else if(out[k]>1){out[k]--;d++}}return out}
function startEdit(page){
 const entry=pages.get(page);if(!entry)return;
 // 편집 띠가 사라진(화면이 다시 그려진) 편집 상태는 끝난 것으로 보고 새로 시작한다.
 if(entry.editing){if(entry.editing.dock?.isConnected)return;entry.editing.layer?.remove();entry.editing.ro?.disconnect?.();entry.editing.unpad?.();entry.editing=null;entry.preview=null}
 const doc=entry.container.ownerDocument;
 const profile=current(),base=config(page,profile)||{lanes:[1],order:entry.blocks.map(b=>b.id),place:Object.fromEntries(entry.blocks.map(b=>[b.id,0])),hidden:new Set(),vars:{}};
 const draft={lanes:to12(base.lanes),order:[...base.order],place:{...base.place},hidden:new Set(base.hidden),vars:{...(base.vars||{})},gap:base.gap};
 const ed={profile,draft,layer:null,dock:null,ro:null};entry.editing=ed;
 const label=id=>entry.blocks.find(b=>b.id===id)?.label||id;
 const els=id=>list(entry.blocks.find(b=>b.id===id)?.get?.()||[]);
 function render(){entry.preview={lanes:draft.lanes,order:draft.order,place:draft.place,hidden:draft.hidden,vars:draft.vars,gap:draft.gap};apply(page);decorate()}
 function rel(el,root){const a=el.getBoundingClientRect(),b=root.getBoundingClientRect();return {x:a.left-b.left,y:a.top-b.top,w:a.width,h:a.height,r:a.right-b.left,b:a.bottom-b.top}}
 function blockRect(id,root){const list=els(id).filter(e=>e.getClientRects().length);if(!list.length)return null;const rs=list.map(e=>rel(e,root));const x=Math.min(...rs.map(r=>r.x)),y=Math.min(...rs.map(r=>r.y)),r=Math.max(...rs.map(r=>r.r)),b=Math.max(...rs.map(r=>r.b));return {x,y,w:r-x,h:Math.max(b-y,30)}}
 function containers(root){const out=[];const top=root.querySelector(':scope>.dl-top'),bottom=root.querySelector(':scope>.dl-bottom');if(top)out.push(['top',top]);root.querySelectorAll(':scope>.dl-lanes>.dl-lane').forEach((l,i)=>out.push([i,l]));if(bottom)out.push(['bottom',bottom]);return out}
 // 균형 맞추기: 열에 놓인 블록을 순서대로, (누적 높이 ÷ 열 너비)가 가장 작은 열에 배정한다. 위·아래 전체 폭 블록은 그대로.
 function balance(){
  const root=entry.root;if(!root||draft.lanes.length<2)return;
  const laneEls=[...root.querySelectorAll(':scope>.dl-lanes>.dl-lane')];const total=draft.lanes.reduce((a,b)=>a+b,0),rootW=root.getBoundingClientRect().width||1;
  const items=[];for(const id of draft.order){const p=draft.place[id];if(p==='top'||p==='bottom'||draft.hidden.has(id))continue;const r=blockRect(id,root);if(!r)continue;
   const w=laneEls[Number(p)]?.getBoundingClientRect().width||r.w||1;items.push({id,area:r.h*w})}
  // 큰 블록부터 가장 덜 찬 열에 넣는다(LPT). 열 안의 위아래 순서는 원래 순서를 유지한다.
  items.sort((a,b)=>b.area-a.area);const fill=draft.lanes.map(()=>0);
  for(const it of items){let best=0,score=Infinity;draft.lanes.forEach((f,i)=>{const v=fill[i]+it.area/(rootW*f/total);if(v<score-1){score=v;best=i}});fill[best]+=it.area/(rootW*draft.lanes[best]/total);draft.place[it.id]=best}
 }
 function decorate(){
  if(ed.dragging)return;
  const root=entry.root;if(!root)return;root.classList.add('dl-editing');ed.layer?.remove();
  const layer=doc.createElement('div');layer.className='dl-layer';ed.layer=layer;root.append(layer);
  for(const id of draft.order){
   const r=blockRect(id,root);if(!r)continue;
   const box=doc.createElement('div');box.className='dl-box'+(draft.hidden.has(id)?' dl-off':'');Object.assign(box.style,{left:r.x+'px',top:r.y+'px',width:r.w+'px',height:r.h+'px'});
   const bar=doc.createElement('div');bar.className='dl-bar';
   const grip=doc.createElement('button');grip.type='button';grip.className='dl-grip';grip.textContent='≡ '+label(id);grip.setAttribute('aria-label',label(id)+' 끌어서 옮기기');
   const eye=doc.createElement('button');eye.type='button';eye.textContent=draft.hidden.has(id)?'보이기':'숨기기';eye.setAttribute('aria-label',label(id)+(draft.hidden.has(id)?' 보이기':' 숨기기'));
   const wide=doc.createElement('button');wide.type='button';const p=draft.place[id];wide.textContent=p==='top'||p==='bottom'?'↔ 열로':'↔ 전체 폭';wide.setAttribute('aria-label',label(id)+' 너비 바꾸기');
   eye.addEventListener('click',()=>{draft.hidden.has(id)?draft.hidden.delete(id):draft.hidden.add(id);render()});
   wide.addEventListener('click',()=>{draft.place[id]=p==='top'||p==='bottom'?0:'top';render()});
   grip.addEventListener('pointerdown',e=>dragBlock(e,id,box,grip));
   // 블록 자체도 끌 수 있다: 마우스는 바로, 터치는 0.35초 길게 눌러서(짧게 밀면 화면 스크롤).
   box.style.pointerEvents='auto';
   box.addEventListener('pointerdown',e=>{if(e.target.closest('button')||e.button>0)return;
    if(e.pointerType==='mouse'){dragBlock(e,id,box,box);return}
    const x0=e.clientX,y0=e.clientY;let timer=null;
    const cancel=()=>{clearTimeout(timer);box.removeEventListener('pointermove',early);box.removeEventListener('pointerup',cancel);box.removeEventListener('pointercancel',cancel)};
    const early=ev=>{if(Math.abs(ev.clientX-x0)+Math.abs(ev.clientY-y0)>10)cancel()};
    box.addEventListener('pointermove',early);box.addEventListener('pointerup',cancel);box.addEventListener('pointercancel',cancel);
    timer=setTimeout(()=>{cancel();try{root.navigator?.vibrate?.(15)}catch{}dragBlock({pointerId:e.pointerId,clientX:x0,clientY:y0,preventDefault(){}},id,box,box)},350)});
   bar.append(grip,eye);if(draft.lanes.length>1||p==='top'||p==='bottom')bar.append(wide);box.append(bar);layer.append(box);
  }
  // 열 경계선
  const lanes=[...root.querySelectorAll(':scope>.dl-lanes>.dl-lane')];
  for(let i=0;i<lanes.length-1;i++){const a=rel(lanes[i],root),b=rel(lanes[i+1],root);const sp=doc.createElement('div');sp.className='dl-split';sp.setAttribute('role','separator');sp.setAttribute('aria-label',(i+1)+'열과 '+(i+2)+'열 경계 · 끌어서 너비 조절');
   Object.assign(sp.style,{left:((a.r+b.x)/2)+'px',top:Math.min(a.y,b.y)+'px',height:Math.max(a.h,b.h,60)+'px'});sp.addEventListener('pointerdown',e=>dragSplit(e,i,lanes));layer.append(sp)}
 }
 function dragBlock(e,id,box,grip){
  e.preventDefault();const root=entry.root;try{grip.setPointerCapture(e.pointerId)}catch{}
  ed.dragging=true;box.classList.add('dl-dragging');const mark=doc.createElement('div');mark.className='dl-mark';ed.layer.append(mark);let target=null,last=null,frame=null;
  const win=doc.defaultView;
  // 터치 끌기 중 화면 스크롤 막기 + 화면 위·아래 끝에 가면 자동 스크롤
  const noScroll=ev=>{if(ed.dragging)ev.preventDefault()};doc.addEventListener('touchmove',noScroll,{passive:false});
  const edge=()=>{frame=null;if(!ed.dragging||!last)return;const h=win.innerHeight,y=last.clientY,dock=ed.dock?.getBoundingClientRect().top||h;
   const dy=y<80?-Math.ceil((80-y)/4):y>Math.min(h,dock)-60?Math.ceil((y-(Math.min(h,dock)-60))/4):0;
   if(dy){win.scrollBy(0,dy);move(last,true)}frame=win.requestAnimationFrame(edge)};
  const move=(ev,fromEdge)=>{last=ev;if(!fromEdge&&frame===null)frame=win.requestAnimationFrame(edge);
   const rb=root.getBoundingClientRect(),x=ev.clientX-rb.left,y=ev.clientY-rb.top;let best=null;
   for(const [where,el] of containers(root)){const c=rel(el,root);const inside=x>=c.x-8&&x<=c.x+c.w+8&&y>=c.y-12&&y<=c.y+Math.max(c.h,36)+12;if(!inside)continue;
    const ids=draft.order.filter(k=>k!==id&&String(draft.place[k])===String(where)&&!(blockRect(k,root)===null));let before=null,lineY=c.y+Math.max(c.h,36);
    for(const k of ids){const r=blockRect(k,root);if(r&&y<r.y+r.h/2){before=k;lineY=r.y-3;break}}
    best={where,before,x:c.x,w:c.w,y:lineY}}
   target=best;mark.style.display=best?'block':'none';if(best)Object.assign(mark.style,{left:best.x+'px',width:best.w+'px',top:best.y+'px'});
  };
  const up=()=>{grip.removeEventListener('pointermove',move);grip.removeEventListener('pointerup',up);grip.removeEventListener('pointercancel',up);doc.removeEventListener('touchmove',noScroll);if(frame!==null)win.cancelAnimationFrame(frame);frame=null;ed.dragging=false;mark.remove();box.classList.remove('dl-dragging');
   if(!target){decorate();return}
   draft.place[id]=target.where;draft.order=draft.order.filter(k=>k!==id);
   if(target.before)draft.order.splice(draft.order.indexOf(target.before),0,id);
   else{let at=-1;draft.order.forEach((k,i)=>{if(String(draft.place[k])===String(target.where))at=i});draft.order.splice(at+1,0,id)}
   render()};
  grip.addEventListener('pointermove',move);grip.addEventListener('pointerup',up);grip.addEventListener('pointercancel',up);
 }
 function dragSplit(e,i,lanes){
  e.preventDefault();const sp=e.currentTarget;try{sp.setPointerCapture(e.pointerId)}catch{}ed.dragging=true;
  const left=lanes[i].getBoundingClientRect().left,right=lanes[i+1].getBoundingClientRect().right,pair=draft.lanes[i]+draft.lanes[i+1],grid=lanes[i].parentElement;
  const move=ev=>{const ratio=Math.min(1,Math.max(0,(ev.clientX-left)/Math.max(1,right-left)));const a=Math.min(pair-1,Math.max(1,Math.round(ratio*pair)));draft.lanes[i]=a;draft.lanes[i+1]=pair-a;grid.style.gridTemplateColumns=draft.lanes.map(f=>'minmax(0,'+f+'fr)').join(' ')};
  const up=()=>{sp.removeEventListener('pointermove',move);sp.removeEventListener('pointerup',up);sp.removeEventListener('pointercancel',up);ed.dragging=false;render()};
  sp.addEventListener('pointermove',move);sp.addEventListener('pointerup',up);sp.addEventListener('pointercancel',up);
 }
 function finish(saveIt){
  entry.preview=null;entry.editing=null;ed.layer?.remove();ed.dock?.remove();ed.unpad?.();ed.ro?.disconnect?.();root.removeEventListener?.('resize',onWin);
  entry.root?.classList.remove('dl-editing');
  if(saveIt&&ed.reset&&same(draft,fromDefaults()))resetScope(page,[profile,...dockScope.targets()]);
  else if(saveIt)setUserScope(page,profile,{lanes:draft.lanes,order:draft.order,place:draft.place,hidden:[...draft.hidden]},dockScope.targets());else apply(page);
 }
 const dock=doc.createElement('div');dock.className='dl-dock';dock.setAttribute('role','toolbar');dock.setAttribute('aria-label','배치 편집');ed.dock=dock;
 const info=doc.createElement('span');info.textContent=(entry.title||page)+' · '+LABEL[profile]+' 배치 편집';const tip=doc.createElement('small');tip.className='dl-tip';tip.textContent='블록을 길게 눌러(마우스는 바로) 끌어 옮기기 · 파란 세로선을 끌어 너비 조절 · 완료를 눌러야 저장';info.append(doc.createElement('br'),tip);
 const btn=(t,f)=>{const b=doc.createElement('button');b.type='button';b.textContent=t;b.addEventListener('click',f);return b};
 // 열 수를 바꾸면 블록을 열 높이가 고르게 다시 나눈다(빈 열·한쪽 쏠림 방지).
 const rebalance=()=>{render();for(let k=0;k<3;k++){balance();render()}};
 const minus=btn('열 −',()=>{if(draft.lanes.length<=1)return;const last=draft.lanes.length-1;for(const k of Object.keys(draft.place))if(draft.place[k]===last)draft.place[k]=last-1;draft.lanes=to12(draft.lanes.slice(0,-1));rebalance()});
 const plus=btn('열 +',()=>{if(draft.lanes.length>=4)return;draft.lanes=to12([...draft.lanes,draft.lanes.reduce((a,b)=>a+b,0)/draft.lanes.length]);rebalance()});
 const fit=btn('균형 맞추기',rebalance);fit.title='열마다 높이가 비슷해지도록 블록을 다시 나눕니다';
 function fromDefaults(){const d=entry.defaults?.[profile];const c=d?{lanes:d.lanes,order:d.order,place:d.place||{},hidden:d.hidden||[]}:{lanes:[1],order:[],place:{},hidden:[]};
  const ids=entry.blocks.map(b=>b.id),order=(c.order||[]).filter(x=>ids.includes(x));for(const x of ids)if(!order.includes(x))order.push(x);
  const lanes=to12((c.lanes||[1]).map(Number)),place={};for(const b of entry.blocks)place[b.id]=normPlace(c.place?.[b.id]??b.place??lanes.length-1,lanes.length);
  return {lanes,order,place,hidden:new Set(c.hidden)}}
 const same=(a,b)=>JSON.stringify([a.lanes,a.order,a.order.map(k=>String(a.place[k])),[...a.hidden].sort()])===JSON.stringify([b.lanes,b.order,b.order.map(k=>String(b.place[k])),[...b.hidden].sort()]);
 const dockScope=scopePicker(doc,profile);
 const listBtn=btn('목록 편집',()=>{finish(false);openEditor(page)});listBtn.title='블록 목록에서 위치·숨김·열 너비를 고르는 편집 창';
 dock.append(info,minus,plus,fit,dockScope.el,listBtn,btn('기본값',()=>{const d=fromDefaults();draft.lanes=d.lanes;draft.order=d.order;draft.place=d.place;draft.hidden=d.hidden;ed.reset=true;render()}),
  btn('취소',()=>finish(false)),btn('완료',()=>finish(true)));
 doc.body.append(dock);
 // 아래 고정 편집 띠가 마지막 블록을 가리지 않게 편집 중에는 아래 여백을 띠 높이만큼 준다.
 const padBefore=doc.body.style.paddingBottom;ed.unpad=()=>{doc.body.style.paddingBottom=padBefore};try{doc.body.style.paddingBottom=(Math.ceil(dock.getBoundingClientRect().height)+24)+'px'}catch{}
 const onWin=()=>{if(entry.editing===ed)decorate()};root.addEventListener?.('resize',onWin);
 try{ed.ro=new root.ResizeObserver(()=>{if(entry.editing===ed&&!entry.root?.querySelector('.dl-dragging'))requestAnimationFrame(()=>{if(entry.editing===ed&&ed.layer&&!ed.layer.querySelector('.dl-dragging,.dl-mark'))decorate()})});ed.ro.observe(entry.container)}catch{}
 render();
}
// 편집기: 화면 종류별 열 수·열 너비, 블록마다 보이기·위치·순서(▲▼), 화면 종류 고정.
function openEditor(page){
 const entry=pages.get(page);if(!entry)return;const doc=entry.container.ownerDocument;
 doc.querySelector('.dl-overlay')?.remove();
 let profile=current();
 const overlay=doc.createElement('div');overlay.className='dl-overlay';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','화면 배치 편집');
 const box=doc.createElement('div');box.className='dl-dialog';overlay.append(box);
 const esc=e=>{if(e.key==='Escape')close()},close=()=>{overlay.remove();doc.removeEventListener('keydown',esc)};doc.addEventListener('keydown',esc);
 overlay.addEventListener('click',e=>{if(e.target===overlay)close()});
 const el=(t,x,c)=>{const e=doc.createElement(t);if(x!=null)e.textContent=x;if(c)e.className=c;return e};
 const opt=(sel,value,text)=>{const o=el('option',text);o.value=value;sel.append(o)};
 function draw(){
  const cfg=config(page,profile)||{lanes:[1],order:entry.blocks.map(b=>b.id),place:Object.fromEntries(entry.blocks.map(b=>[b.id,0])),hidden:new Set()};
  const draft={lanes:[...cfg.lanes],order:[...cfg.order],place:{...cfg.place},hidden:[...cfg.hidden]};
  box.replaceChildren();
  const direct=el('button','지금 화면에서 직접 편집 (끌어서 옮기기·너비 조절) · '+LABEL[current()]);direct.type='button';direct.style.minHeight='40px';direct.style.marginBottom='6px';
  direct.addEventListener('click',()=>{close();startEdit(page)});
  box.append(el('h3',(entry.title||page)+' 화면 배치'),direct,el('p','기기 종류마다 따로 저장됩니다. 각 열은 위에서 아래로 쌓입니다.'),el('p',serverText()));
  const head=el('div',null,'dl-head'),pick=el('select'),fix=el('select'),cols=el('select'),widths=el('select');
  for(const [id,l] of PROFILES)opt(pick,id,l+(id===current()?' (지금 화면)':''));pick.value=profile;pick.setAttribute('aria-label','편집할 화면 종류');
  opt(fix,'auto','자동(화면 크기로)');for(const [id,l] of PROFILES)opt(fix,id,l);fix.value=override();fix.setAttribute('aria-label','화면 종류 고정');
  for(let n=1;n<=4;n++)opt(cols,String(n),n+'열');cols.value=String(draft.lanes.length);cols.setAttribute('aria-label','열 수');
  const paintWidths=()=>{widths.replaceChildren();const set=WIDTHS[draft.lanes.length];let hit=-1;set.forEach(([w,l],i)=>{opt(widths,String(i),l);if(w.join()===draft.lanes.join())hit=i});if(hit<0){opt(widths,'cur','지금 값 '+draft.lanes.join(':'));widths.value='cur'}else widths.value=String(hit)};
  widths.setAttribute('aria-label','열 너비');paintWidths();
  const lab=(t,s)=>{const l=el('label',t+' ');l.append(s);return l};head.append(lab('편집 대상',pick),lab('열 수',cols),lab('열 너비',widths),lab('화면 종류',fix));box.append(head);
  pick.addEventListener('change',()=>{profile=pick.value;draw()});
  fix.addEventListener('change',()=>{setOverride(fix.value);profile=current();draw()});
  widths.addEventListener('change',()=>{const w=WIDTHS[draft.lanes.length][Number(widths.value)];if(w)draft.lanes=[...w[0]]});
  const rows=el('div');box.append(rows);
  const paint=()=>{rows.replaceChildren();draft.order.forEach((id,i)=>{const b=entry.blocks.find(x=>x.id===id);if(!b)return;
   const row=el('div',null,'dl-row'),up=el('button','▲'),down=el('button','▼'),show=el('input'),where=el('select');up.type=down.type='button';up.disabled=i===0;down.disabled=i===draft.order.length-1;
   up.setAttribute('aria-label',b.label+' 위로');down.setAttribute('aria-label',b.label+' 아래로');
   show.type='checkbox';show.checked=!draft.hidden.includes(id);show.setAttribute('aria-label',b.label+' 보이기');
   opt(where,'top','위 전체 폭');for(let n=0;n<draft.lanes.length;n++)opt(where,String(n),(n+1)+'열');opt(where,'bottom','아래 전체 폭');
   where.value=String(normPlace(draft.place[id],draft.lanes.length));where.setAttribute('aria-label',b.label+' 위치');
   up.addEventListener('click',()=>{draft.order.splice(i-1,0,draft.order.splice(i,1)[0]);paint()});
   down.addEventListener('click',()=>{draft.order.splice(i+1,0,draft.order.splice(i,1)[0]);paint()});
   show.addEventListener('change',()=>{draft.hidden=show.checked?draft.hidden.filter(x=>x!==id):[...draft.hidden,id]});
   where.addEventListener('change',()=>{draft.place[id]=where.value==='top'||where.value==='bottom'?where.value:Number(where.value)});
   row.append(el('span',b.label),show,where,up,down);rows.append(row)})};
  cols.addEventListener('change',()=>{const n=Number(cols.value);draft.lanes=[...WIDTHS[n][0][0]];for(const id of Object.keys(draft.place))draft.place[id]=normPlace(draft.place[id],n);paintWidths();paint()});
  paint();
  const foot=el('div',null,'dl-foot'),reset=el('button','기본값으로'),ok=el('button','저장'),cancel=el('button','닫기'),note=el('p');reset.type=ok.type=cancel.type='button';note.setAttribute('aria-live','polite');
  const scope=scopePicker(doc,profile);
  reset.addEventListener('click',()=>{resetScope(page,[profile,...scope.targets()]);draw()});
  ok.addEventListener('click',()=>{if(setUserScope(page,profile,{lanes:draft.lanes,order:draft.order,place:draft.place,hidden:draft.hidden},scope.targets()))close();else note.textContent='브라우저 저장 공간에 저장하지 못했습니다.'});
  cancel.addEventListener('click',close);foot.append(reset,cancel,ok);box.append(scope.el,foot,note);
 }
 draw();doc.body.append(overlay);overlay.querySelector('select')?.focus();
}

const api={PROFILES,detect,current,override,setOverride,attach,config,openEditor,startEdit,sync,setUserScope,resetScope,pref,setPref,onChange(f){listeners.add(f);return()=>listeners.delete(f)},_reset(){state=load();pages.clear();lastProfile=null}};
if(typeof module==='object'&&module.exports)module.exports=api;
root.MYInvestDeviceLayoutV1=Object.freeze(api);
})(globalThis);
