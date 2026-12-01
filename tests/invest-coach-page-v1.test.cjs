'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../js/page-invest-coach-v1.js'),'utf8');
const css=fs.readFileSync(path.join(__dirname,'../css/invest-coach-v1.css'),'utf8');
const at=Date.parse('2026-11-27T17:00:00Z');
class Node{
 constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.handlers={};this.value='';this.disabled=false;this._text='';}
 get textContent(){return [this._text,...this.children.map(n=>n.textContent)].join(' ')}
 set textContent(t){this._text=String(t);this.replaceChildren()}
 setAttribute(k,v){this.attrs[k]=String(v)}
 append(...items){for(const c of items){c.parent=this;this.children.push(c)}}
 replaceChildren(...items){for(const c of this.children)c.parent=null;this.children=[];this.append(...items)}
 remove(){if(this.parent){const p=this.parent;this.parent=null;p.children=p.children.filter(c=>c!==this)}}
 all(fn){return this.children.flatMap(c=>[...(fn(c)?[c]:[]),...c.all(fn)])}
 addEventListener(n,fn){(this.handlers[n]??=[]).push(fn)}
 fire(n){for(const f of this.handlers[n]??[])f();}
 focus(){this.focused=true;}
 set innerHTML(_){throw Error('Coach uses text nodes only.')}
}
const stat=(currency,netMinor,key='전체')=>({dimension:'all',key,currency,n:4,wins:3,winRate:.75,weightedReturn:.0125,payoff:2,netMinor});
const hold=(label,currency)=>({listingId:currency==='KRW'?'KR:KRX:000001':'US:XNAS:MOCKQ',label,currency,weight:.53,industry:'합성 산업',industryWeight:.62,theme:'합성 테마',historyN:4,historyReturn:.045,
 conditions:[{label:'조건 확인',text:'신호가 아니라 맥락 점검'}],evidence:[{kind:'공용 기술자료',asOf:at-2000,ref:'public-fixture'}]});
const comparison=(override={})=>({label:'백테스트 비교',currency:'USD',actualN:3,modelN:3,matchedN:3,actualMean:.03,modelMean:.02,delta:.01,reason:'동일 조건만 비교',...override});
function snap(overrides={}){
 return {schemaVersion:1,status:'ready',source:'synthetic',asOf:at-1000,expiresAt:at+12000,
 report:{periods:[
  {kind:'range',label:'전체기간',from:'2026-10-01',to:'2026-11-27',stats:[stat('KRW',81234),stat('USD',12345)]},
  {kind:'week',label:'마지막 주',from:'2026-11-23',to:'2026-11-27',stats:[stat('USD',4321)]},
  {kind:'month',label:'11월',from:'2026-11-01',to:'2026-11-27',stats:[stat('KRW',10000,'11월집계')]}
 ],habits:[{id:'stop',label:'손절점검',observed:1,eligible:3,unknown:2,interpretation:'근거 범위 제한'}],
 holdings:[hold('국내 합성종목','KRW'),hold('미국 합성종목','USD')],comparisons:[comparison()],
 warnings:['비교 한계','근거 제한']},...overrides};
}
function harness(initial,{subscribed=false,authenticated=true}={}){
 let data=initial,auth=authenticated,now=at,s=0,reads=0,factory;
 const host=new Node('div'),timers=new Map(),listeners=new Set();
 const context=vm.createContext({Date:class extends Date{static now(){return now}},
  document:{createElement:t=>new Node(t),getElementById:id=>host.all(n=>n.id===id)[0]},
  DashboardPages:{register(name,f){a.equal(name,'coach');factory=f;}},
  fetch(){throw Error('External fetch prohibited.')},
  get localStorage(){throw Error('Local storage prohibited.')},get sessionStorage(){throw Error('Session storage prohibited.')},
  setTimeout(fn,ms){timers.set(++s,{fn,at:now+ms});return s},clearTimeout:id=>timers.delete(id)
 });
 vm.runInContext(src,context);
 const page=factory();page.mount(host,{authenticated:()=>auth});
 function source(dataFn=()=>data){return {
  getSnapshot(){reads++;if(dataFn() instanceof Error)throw dataFn();return dataFn()},
  ...(subscribed?{subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)}}:{})
 }}
 const provide=(value=source())=>{context.MYInvestCoachSourceV1=value;};
 return {page,host,context,source,provide,timers,listeners,reads:()=>reads,auth(v){auth=v},
  set(v,{emit=false}={}){data=v;if(emit)for(const cb of [...listeners])cb();},
  advance(by){now+=by;for(const [key,t] of [...timers])if(t.at<=now){timers.delete(key);t.fn();}},
  get out(){return host.textContent},
  find(n){return host.all(x=>x.name===n)[0]},
  choose(n,v){const x=this.find(n);x.value=v;x.fire('change');}
 };
}
test('coach route accepts no bound source without fictitious values or expiry work',()=>{
 const h=harness(null);a.equal(h.page.refresh().dataState,'unavailable');
 a.match(h.out,/연결된 코칭 집계 자료가 없습니다/);
 a.doesNotMatch(h.out,/가중 수익률|합성종목/);a.equal(h.reads(),0);a.equal(h.timers.size,0);
});
test('synthetic records are clearly labeled; money and holdings remain separated by currency',()=>{
 const h=harness(snap());h.provide();a.equal(h.page.refresh().dataState,'ready');
 a.match(h.out,/합성 검증용 자료 · 실제 투자 성과 아님/);
 a.match(h.out,/원화 \(KRW\).*81,234.*달러 \(USD\).*123\.45/);
 a.match(h.out,/75\.00%/);a.match(h.out,/과거 표본 수/);a.match(h.out,/실제 \/ 모형 \/ 매칭 표본/);
 a.match(h.out,/1%p/);a.match(h.out,/판정 불가 2/);
 h.choose('currency','USD');
 a.doesNotMatch(h.out,/81,234|국내 합성종목/);a.match(h.out,/123\.45|미국 합성종목/);
});
test('weekly and monthly selection preserve date scope without rolling up currencies by guess',()=>{
 const h=harness(snap());h.provide();h.page.refresh();
 h.choose('kind','week');a.match(h.out,/마지막 주.*2026-11-23.*43\.21/);a.doesNotMatch(h.out,/81,234/);
 h.choose('kind','month');a.match(h.out,/11월집계.*10,000/);a.doesNotMatch(h.out,/43\.21/);
});
test('incomparable summaries suppress means and delta instead of implying a matched comparison',()=>{
 const r=snap();r.report.comparisons=[
  comparison({actualN:4,modelN:4,matchedN:2,delta:.01,reason:'불완전한 매칭'}),
  comparison({label:'잘못된 산식',delta:.03,actualMean:.03,modelMean:.02})
 ];
 const h=harness(r);h.provide();h.page.refresh();
 a.match(h.out,/불완전한 매칭/);a.doesNotMatch(h.out,/1%p|3%p/);
 a.match(h.out,/실제 평균 미확인.*모형 평균 미확인.*수익률 차이 미확인/);
});
test('subscriber handles same-metadata change or withdrawal immediately; logout unbinds and erases DOM',()=>{
 const r=snap();const h=harness(r,{subscribed:true});h.provide();h.page.refresh();
 a.equal(h.listeners.size,1);a.equal(h.timers.size,1);
 const changed=snap({source:'actual'});changed.report.holdings=[hold('바뀐 표시','USD')];
 h.set(changed,{emit:true});a.match(h.out,/바뀐 표시/);a.doesNotMatch(h.out,/미국 합성종목/);
 h.set(null,{emit:true});a.doesNotMatch(h.out,/바뀐 표시/);a.equal(h.page.getStatus().status,'unavailable');a.equal(h.timers.size,0);
 h.set(r,{emit:true});a.equal(h.page.getStatus().status,'ready');
 h.page.unmount();a.equal(h.host.children.length,0);a.equal(h.listeners.size,0);a.equal(h.timers.size,0);
});
test('replacement, source error, expiry and unauthenticated sessions display no previous cohort',()=>{
 const h=harness(snap(),{subscribed:true});h.provide();h.page.refresh();
 h.provide(h.source(()=>null));h.choose('currency','USD');a.doesNotMatch(h.out,/합성종목/);a.equal(h.listeners.size,1);
 h.provide();h.page.refresh();h.advance(12000);a.match(h.out,/표시 기간이 지났습니다/);a.doesNotMatch(h.out,/합성종목/);
 h.set(new Error('SYNTHETIC PRIVATE FAILURE'));h.page.refresh();a.match(h.out,/확인하지 못했습니다/);a.doesNotMatch(h.out,/PRIVATE FAILURE/);
 const before=h.reads();h.auth(false);h.page.refresh();a.equal(h.reads(),before);a.match(h.out,/로그인 세션/);a.equal(h.listeners.size,0);
});
test('only documented fields reach DOM; future evidence and corrupted stats are rejected',()=>{
 const r=snap();r.report.warnings=['<svg>표시용 문자열</svg>'];r.report.secret='MUST_NOT_PRINT';r.report.holdings[0].privateAccountNumber='MUST_NOT_PRINT';
 const h=harness(r);h.provide();h.page.refresh();
 a.match(h.out,/<svg>표시용 문자열<\/svg>/);a.equal(h.host.all(n=>n.tag==='svg').length,0);a.doesNotMatch(h.out,/MUST_NOT_PRINT/);
 r.report.holdings[0].evidence[0].asOf=at+1;h.page.refresh();a.equal(h.page.getStatus().status,'error');a.doesNotMatch(h.out,/국내 합성종목/);
 const bad=snap();bad.report.periods[0].stats[0].winRate=.95;h.set(bad);h.page.refresh();a.equal(h.page.getStatus().status,'error');
});
test('long sections are paged with focus and mobile CSS guards',()=>{
 const r=snap();r.report.periods[0].stats=Array.from({length:55},(_,i)=>stat('KRW',i,'집계'+String(i).padStart(2,'0')));
 const h=harness(r);h.provide();h.page.refresh();
 a.match(h.out,/집계23/);a.doesNotMatch(h.out,/집계24/);
 const next=h.host.all(x=>x.tag==='button'&&x._text==='다음')[0];next.fire('click');
 a.match(h.out,/집계24/);a.doesNotMatch(h.out,/집계00/);
 a.equal(h.host.all(n=>n.id==='coach-filter-status')[0].focused,true);
 a.match(css,/@media\(max-width:550px\)/);a.match(css,/min-height:44px/);
});
