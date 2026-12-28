'use strict';
// 새로고침 때 두 번 오는 enterDashboard가 이미 켜진 화면의 버튼을 다시 잠그지 않는지 본다.
// 실제 js/dev_inspection.js·dev_market.js·dev_accounts.js·app-shell.js와 auth.js의 enterDashboard를 그대로 돌린다. 종목은 지어낸 것이다.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const read=f=>fs.readFileSync(require('node:path').join(__dirname,'../js/'+f),'utf8');
// 필요한 만큼만 흉내 낸 화면: 태그·#아이디·.클래스·[속성]·[속성="값"]·:not()·자손·쉼표만 알아듣는다.
const PART=/^(\*|[a-z][a-z0-9]*)?((?:[#.][\w-]+|\[[^\]]+\]|:not\((?:[^()]|\([^()]*\))*\))*)$/;
const split=(s,on)=>{const out=[''];let d=0,q=false;for(const c of s){if(c==='"')q=!q;if(!q&&'(['.includes(c))d++;if(!q&&')]'.includes(c))d--;if(!q&&!d&&c===on)out.push('');else out[out.length-1]+=c}return out.map(x=>x.trim()).filter(Boolean)};
function one(n,s){const m=PART.exec(s);assert.ok(m,'시험이 모르는 선택자: '+s);if(m[1]&&m[1]!=='*'&&n.tagName!==m[1].toUpperCase())return false;
 for(const t of m[2].match(/[#.][\w-]+|\[[^\]]+\]|:not\((?:[^()]|\([^()]*\))*\)/g)||[]){
  if(t[0]==='#'){if(n.id!==t.slice(1))return false}else if(t[0]==='.'){if(!String(n.className||'').split(' ').includes(t.slice(1)))return false}else if(t[0]==='['){const [,k,v]=/^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(t);if(v===undefined?n.getAttribute(k)===null:n.getAttribute(k)!==v)return false}
  else if(one(n,t.slice(5,-1)))return false}return true}
const hit=(n,s)=>split(s,',').some(x=>{const p=split(x,' ');if(!one(n,p.at(-1)))return false;let i=p.length-2;for(let u=n.parentElement;u&&i>=0;u=u.parentElement)if(one(u,p[i]))i--;return i<0});
class El{
 constructor(tag,doc){this.tagName=tag.toUpperCase();this.ownerDocument=doc;this.children=[];this.parentElement=null;this.style={};this.attrs={};this.listeners={};this.disabled=false;this.hidden=false;this._text='';this.value='';
  this.classList={add(){},remove(){},toggle(){},contains:()=>false};this.dataset=new Proxy({},{set:(t,k,v)=>{t[k]=String(v);this.attrs['data-'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())]=String(v);return true}})}
 get id(){return this.attrs.id||''}set id(v){this.attrs.id=v}get title(){return this.attrs.title||''}set title(v){this.attrs.title=v}
 get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}set textContent(v){this._text=String(v);this.children=[]}
 append(...x){for(const c of x){const n=typeof c==='string'?Object.assign(new El('span',this.ownerDocument),{_text:c}):c;if(n.parentElement)n.parentElement.children=n.parentElement.children.filter(y=>y!==n);n.parentElement=this;this.children.push(n)}}
 appendChild(c){this.append(c);return c}replaceChildren(...x){this._text='';for(const c of this.children)c.parentElement=null;this.children=[];this.append(...x)}remove(){this.parentElement?.replaceChildren(...this.parentElement.children.filter(x=>x!==this))}
 setAttribute(k,v){this.attrs[k]=String(v)}getAttribute(k){return this.attrs[k]??null}removeAttribute(k){delete this.attrs[k]}focus(){}
 addEventListener(t,f){(this.listeners[t]??=[]).push(f)}click(){if(!this.disabled)for(const f of this.listeners.click||[])f({})}
 all(){return this.children.flatMap(c=>[c,...c.all()])}querySelectorAll(s){return this.all().filter(n=>hit(n,s))}querySelector(s){return this.querySelectorAll(s)[0]||null}
 closest(s){for(let n=this;n;n=n.parentElement)if(hit(n,s))return n;return null}
}
const tick=()=>new Promise(r=>setImmediate(r));
function boot({market=true}={}){
 const doc={readyState:'complete',hidden:false,addEventListener(){},removeEventListener(){}};const root=new El('html',doc),body=new El('body',doc);root.append(body);
 const make=(tag,o={},...kids)=>{const n=new El(tag,doc);for(const [k,v] of Object.entries(o))k==='text'?n._text=v:n.setAttribute(k,v);n.append(...kids);return n};
 Object.assign(doc,{body,createElement:t=>new El(t,doc),createElementNS:(_n,t)=>new El(t,doc),getElementById:id=>root.all().find(n=>n.id===id)||null,querySelectorAll:s=>root.querySelectorAll(s),querySelector:s=>root.querySelector(s)});
 const main=make('main',{},make('section',{id:'externalAssetSection'},make('button',{onclick:'importExternalDriveImages()',text:'드라이브'}),make('input',{id:'externalDriveFolder'})),make('section',{id:'strategySection'},make('button',{onclick:'refreshScenario()',text:'시나리오'}),make('button',{id:'legacyOnly',text:'옛 버튼'})));
 const app=make('div',{id:'appContainer'},make('header',{},make('button',{onclick:'openModal()',text:'지수 설정'}),make('div',{id:'sessionTimerBox'},make('button',{onclick:'logout()',text:'로그아웃'})),make('button',{id:'adminBtn',text:'관리'})),main);app.style.display='none';
 body.append(make('div',{id:'authGuard'}),app,make('div',{id:'status'}),...['qi','thS','nst_mk','nst_hd','externalSummaryCards'].map(id=>make('div',{id})));
 let token='가',observer=null;const N=require('../js/my-stock-news-v1.js');globalThis.MYInvestTodayWatchV1??=require('../js/today-watch-v1.js');
 const page=()=>{let view=null,box=null;const store=N.create({now:()=>1,scope:()=>token,post:async()=>({status:'ok',on:false,telegram:true,dart:'ok'})});
  const paint=()=>N.render(box,{store,combined:[],complete:true,isEtf:()=>false,levels:()=>null,sort:'risk',now:1,onSort(){},redraw:paint});
  return {pressed:0,mount(v){view=v;const b=doc.createElement('button');b.textContent='차트 보기';b.addEventListener('click',()=>{this.pressed++});box=doc.createElement('div');box.id='newsCard';view.replaceChildren(b,box);paint()},unmount(){view?.replaceChildren()},resume(){},async refresh(){await store.load();if(box?.parentElement)paint();return {dataState:'ready'}},getStatus:()=>({})}};
 const made=[],config={mode:'relay',devSession:true,publicMarket:market,accountReads:false};
 const context=vm.createContext({console,setTimeout:()=>0,clearTimeout(){},addEventListener(){},removeEventListener(){},dispatchEvent(){},document:doc,location:{},history:{},$:id=>doc.getElementById(id),LS:k=>k==='invest_session_token'?token:null,
  MutationObserver:class{constructor(f){observer=f}observe(){}},MYINVEST_TRANSPORT_CONFIG:config,sessionLeftMs:()=>3600000,
  AppRouter:{routes:['home'],create:({onChange})=>({start:()=>onChange({page:'home',path:'/home'}),go(){},stop(){}})},AppContext:{create:()=>({authenticated:()=>!!token,development:()=>true,publicConnected:()=>true,clear(){},state:()=>({}),emit(){}})},
  DashboardPages:{button:(t,f)=>{const b=new El('button',doc);b.textContent=t;b.addEventListener('click',f);return b},node:(t,x)=>{const n=new El(t,doc);if(x!=null)n.textContent=x;return n},note:x=>Object.assign(new El('p',doc),{_text:x}),setText:(n,t)=>{n.textContent=t},setAttr:(n,k,v)=>n.setAttribute(k,v),create:()=>{const p=page();made.push(p);return p}}});
 vm.runInContext("window=globalThis;for(const k of ['clock','startTimers','manualRefresh','renderCards','renderHoldings','renderNHAccounts','renderExternalAssets','renderThemes','loadExternalMaster','showExternalSaveButton','showExternalHistory','clearAccountState','fillNH','showQ','applyExternalAutoRefresh'])globalThis[k]=()=>{calls[k]=(calls[k]||0)+1};var calls={},EXT_ASSETS=[],NH_STATUS=''",context);
 for(const f of ['dev_market.js','dev_accounts.js','dev_inspection.js','app-shell.js'])vm.runInContext(read(f),context);
 const enter=/function enterDashboard\(isAdmin\)\{[\s\S]*?\n\}/.exec(read('auth.js'))[0];vm.runInContext(enter+";initDashboard=()=>DevelopmentInspection.init()",context);
 const view=()=>doc.getElementById('pageViewport');
 return {context,doc,app,made,config,view,enter:admin=>context.enterDashboard(admin),buttons:()=>view().querySelectorAll('button'),newToken:v=>{token=v},logout(){token=null;app.style.display='none';observer()},login(v){token=v}};
}
test('새로고침: 서버 확인 뒤 두 번째로 들어와도 켜진 화면 버튼은 그대로 눌린다(내 종목 소식 카드 포함)',async()=>{
 const f=boot();f.enter(false);await tick();
 const card=()=>f.doc.getElementById('newsCard');assert.ok(card().textContent.length>0,'소식 카드가 그려짐');
 const extra=f.doc.createElement('button');extra.textContent='1종목 소식 켜기';card().append(extra);
 const before=f.buttons().map(b=>[b.textContent,b.disabled]);assert.ok(before.length>=2);assert.ok(before.every(x=>!x[1]));
 f.enter(true);await tick();
 assert.deepEqual(f.buttons().map(b=>[b.textContent,b.disabled]),before);assert.ok(f.buttons().every(b=>!b.title.startsWith('미검증')));
 f.buttons()[0].click();assert.equal(f.made[0].pressed,1);assert.equal(f.made.length,1,'화면을 새로 만들지 않음');
 assert.equal(f.doc.getElementById('adminBtn').style.display,'none','관리 버튼은 확인 뒤에도 숨김');assert.equal(f.context.calls.renderHoldings,1,'읽은 계좌 칸을 미조회로 되돌리지 않음');
});
test('원래 잠그는 버튼은 처음부터 끝까지 잠겨 있고, 로그아웃 버튼과 지수 설정은 늘 눌린다',async()=>{
 const f=boot(),locked=()=>['legacyOnly','externalDriveFolder'].map(id=>f.doc.getElementById(id).disabled).concat(f.doc.querySelector('button[onclick="importExternalDriveImages()"]').disabled);
 f.enter(false);await tick();assert.deepEqual(locked(),[true,true,true]);f.enter(true);await tick();assert.deepEqual(locked(),[true,true,true]);
 for(const s of ['button[onclick="logout()"]','button[onclick="openModal()"]'])assert.equal(f.doc.querySelector(s).disabled,false);
 const off=boot({market:false});off.enter(false);off.enter(true);assert.equal(off.doc.querySelector('button[onclick="refreshScenario()"]').disabled,true,'공개 시세 연결 전에는 잠김');
});
test('비밀번호를 바꿔 토큰이 바뀌어도 화면이 켜져 있으면 잠그지 않고, 로그아웃 뒤 로그인하면 처음부터 다시 잠근다',async()=>{
 const f=boot();f.enter(false);await tick();f.newToken('나');f.enter(false);await tick();assert.ok(f.buttons().length&&f.buttons().every(b=>!b.disabled));
 f.logout();assert.equal(f.context.DashboardShell.getStatus().page,null);f.doc.getElementById('legacyOnly').disabled=false;
 f.login('다');f.enter(false);await tick();assert.equal(f.doc.getElementById('legacyOnly').disabled,true);assert.equal(f.context.calls.renderHoldings,2);assert.ok(f.buttons().length&&f.buttons().every(b=>!b.disabled));
 f.enter(false);await tick();assert.ok(f.buttons().every(b=>!b.disabled));
});
