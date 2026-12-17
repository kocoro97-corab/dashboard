'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const candidate=fs.readFileSync(path.join(__dirname,'../js/page-accounts.js'),'utf8');
function harness(src=candidate){
  let report,view,page,options,ctx,reads=0,created=0,replacements=0,rows=[],synthetic=0,development=true,readAllowed=true,portfolio=null;
  class Element{
    constructor(tag='div',text,cls){this.className=cls||'';this.classList={add:c=>{this.className+=' '+c}};this.tagName=tag;this.textContent=text??'';this.children=[];this.style={};this.dataset={};this.attrs={};if(tag!=='report'&&tag!=='view')created++}
    append(...shape){this.children.push(...shape)}
    replaceChildren(...shape){if(this===report)replacements++;this.children=shape}
    setAttribute(key,value){this.attrs[key]=value}
    removeAttribute(key){delete this.attrs[key]}
    addEventListener(){}
    querySelector(q){if(this===view&&q==='.account-report')return report;if(this===report&&q==='.account-breakdown')return this.children.find(x=>x.className.split(' ').includes('account-breakdown'))||null;return null}
    querySelectorAll(){return []}
  }
  const element=()=>new Element('view');
  view=element();report=new Element('report');
  const ids=new Map(['externalAccountType','nhAccountSection','externalAssetSection','nhAccountCards','externalSummaryCards'].map(k=>[k,element()]));
  const fakeDocument={getElementById:key=>ids.get(key),createElement:tag=>new Element(tag)};
  const window={MYINVEST_TRANSPORT_CONFIG:{},ExternalAccountUI:{mount(){},selectorChanged(){},closeImport(){}}};
  const dashboard={node:(...xs)=>new Element(...xs),note:x=>new Element('p',x),button(){},register(name,factory){page=factory()},legacy(def){options=def;return {mount(_container,current){def.update(view,current)},unmount(){}}}};
  vm.runInNewContext(src,{window,ExternalAccountUI:window.ExternalAccountUI,document:fakeDocument,DashboardPages:dashboard,nf:n=>String(n),Node:Element,EXT_AUTO_TIMER:null,NH_ACCOUNT_UPDATED:null,EXT_ASSETS:[],applyExternalAutoRefresh(){},stopExternalAutoRefresh(){}});
  const current={
    snapshot(){reads++;if(portfolio)return portfolio;return {details:rows.map(x=>({...x})),testRows:Array.from({length:synthetic}),result:{}}},development:()=>development,accountReads:()=>readAllowed
  };
  ctx=current;page.setRoute({tab:'special'});
  const texts=el=>[el.textContent,...el.children.flatMap(texts)].filter(v=>v!=='');
  const count=()=>({snapshots:reads,nodes:created,reportClears:replacements});
  const update=()=>options.update(view,ctx);
  return {page,ctx,report,window,update,count,texts:()=>texts(report),setPortfolio(v){portfolio=v},setRows(v){rows=v},setSynthetic(v){synthetic=v},setReads(v){readAllowed=v}};
}
function item({accountType='ISA',name='합성A',accountLabel=accountType,currentPrice=33,...extra}={}){
  return {broker:'합성증권',accountType,name,accountLabel,quantity:3,avgPrice:22,currentPrice,source:'수동',draft:false,quoteSource:'합성',observedAt:'2026-11-27T04:00:00Z',...extra};
}
function subtract(after,before){return Object.fromEntries(Object.keys(after).map(key=>[key,after[key]-before[key]]))}
test('unchanged special view leaves the same DOM and builds one snapshot per notification',()=>{
  const h=harness();h.setRows([item(),item({accountType:'PENSION',name:'합성B'}),item({accountType:'IRP',name:'합성C'})]);
  h.update();const children=h.report.children,names=h.texts(),before=h.count();
  assert.equal(before.snapshots,1);assert.equal(before.reportClears,1);
  for(let i=0;i<8;i++)h.update();
  assert.equal(h.report.children,children);
  assert.deepEqual(h.texts(),names);
  assert.deepEqual(subtract(h.count(),before),{snapshots:8,nodes:0,reportClears:0});
});
test('logout clears retained private report DOM while same-auth remount keeps its reuse contract',()=>{
 const h=harness();h.setRows([item()]);h.ctx.authenticated=()=>true;h.update();const before=h.count().reportClears;
 h.page.unmount();h.page.mount(null,h.ctx);assert.equal(h.count().reportClears,before);
 h.ctx.authenticated=()=>false;h.page.unmount();assert.equal(h.texts().length,0);
});
test('displayed holdings, source/status flags, route changes invalidate; unchanged remount and unrelated balances do not',()=>{
  const h=harness();h.setRows([item()]);h.update();
  h.setRows([item(),item({accountType:'GENERAL',name:'일반 자료'})]);h.update();
  assert.equal(h.count().reportClears,1);
  h.setRows([item({currentPrice:47,draft:true,accountLabel:'합성변경'})]);h.update();
  assert.equal(h.count().reportClears,2);
  assert.ok(h.texts().includes('47')&&h.texts().includes('수동 · 임시')&&h.texts().includes('합성변경'));
  h.setSynthetic(1);h.update();assert.equal(h.count().reportClears,3);
  assert.match(h.texts().join('\n'),/합성 저장 검증자료 1행/);
  h.setReads(false);h.update();assert.equal(h.count().reportClears,4);
  assert.match(h.texts().join('\n'),/현재 중계는 계좌관리 모드로 시작되지 않았습니다/);
  h.page.setRoute({tab:'nh'});h.update();
  h.page.setRoute({tab:'special'});h.update();assert.equal(h.count().reportClears,6);
  h.page.unmount();h.page.mount(null,h.ctx);assert.equal(h.count().reportClears,6);
});
if(process.env.MYINVEST_ACCOUNT_RENDER_BASELINE)test('compare exact baseline A/B using identical fixture',()=>{
  const run=src=>{
    const h=harness(src);h.setRows([item(),item({accountType:'PENSION',name:'합성B'}),item({accountType:'IRP',name:'합성C'})]);
    h.update();const first=h.count(),text=h.texts();
    for(let i=0;i<8;i++)h.update();
    const warm=subtract(h.count(),first);
    h.setRows([item({currentPrice:47,draft:true,accountLabel:'합성변경'})]);h.update();
    return {first,warm,text,corrected:h.texts()};
  };
  const baseline=run(fs.readFileSync(process.env.MYINVEST_ACCOUNT_RENDER_BASELINE,'utf8')),optimized=run(candidate);
  assert.deepEqual(optimized.text,baseline.text);assert.deepEqual(optimized.corrected,baseline.corrected);
  assert.equal(baseline.warm.snapshots,32);assert.equal(baseline.warm.reportClears,8);assert.ok(baseline.warm.nodes>0);
  assert.deepEqual(optimized.warm,{snapshots:8,nodes:0,reportClears:0});
  console.log(JSON.stringify({baseline:{first:baseline.first,warm:baseline.warm},optimized:{first:optimized.first,warm:optimized.warm},unchangedDisplay:true,correctedDisplayEqual:true,externalRequests:0}));
});

test('overview and analysis reuse one portfolio report; data changes rebuild and tab changes adjust details',()=>{
 const h=harness(),snap={details:[],combined:[],testRows:[],complete:true,draft:false,externalLoaded:true,knownSubtotal:0,byMarket:[],result:{summary:{costKrw:0,profitKrw:0,returnPct:null},accounts:[],byCurrency:[],exposures:[],risk:{unknownExposure:false,incomplete:false,concentrated:[]}}};
 h.setPortfolio(snap);h.page.setRoute({tab:'overview'});h.update();
 const before=h.count(),children=h.report.children,details=h.report.querySelector('.account-breakdown');
 assert.equal(details.open,false);
 h.page.setRoute({tab:'analysis'});h.update();assert.equal(details.open,true);assert.equal(h.report.children,children);
 details.open=false;h.update();assert.equal(details.open,false);
 h.page.setRoute({tab:'overview'});h.update();assert.equal(h.report.children,children);
 assert.deepEqual(subtract(h.count(),before),{snapshots:3,nodes:0,reportClears:0});
 h.setPortfolio({...snap,complete:false});h.update();assert.equal(h.count().reportClears,before.reportClears+1);assert.notEqual(h.report.children,children);
});

test('종목별 집중도 그래프와 세부 표는 종목 코드 대신 종목명을 보여 준다',()=>{
 const h=harness();
 const combined=[{identity:'KR:900010',code:'900010',name:'합성종목가',market:'domestic',currency:'KRW',valueKrw:700,verified:true},{identity:'KR:900020',code:'900020',name:'',market:'domestic',currency:'KRW',valueKrw:300,verified:true}];
 const exposures=[{key:'KR:900010',valueKrw:700,profitKrw:50,weight:.7},{key:'KR:900020',valueKrw:300,profitKrw:-10,weight:.3}];
 const accounts=[{key:'ext-synthetic-a',valueKrw:1000,profitKrw:40,weight:1}];
 const snap={details:[{accountKey:'ext-synthetic-a',accountLabel:'합성계좌'}],combined,testRows:[],complete:true,draft:false,externalLoaded:true,knownSubtotal:1000,byMarket:[],result:{summary:{costKrw:960,profitKrw:40,returnPct:4},accounts,byCurrency:[],exposures,risk:{unknownExposure:false,incomplete:false,concentrated:[]}}};
 h.setPortfolio(snap);h.page.setRoute({tab:'analysis'});h.update();
 const text=h.texts();
 assert.ok(text.includes('합성종목가'),'종목명이 보여야 함');
 assert.ok(!text.includes('KR:900010'),'종목 식별자가 이름 대신 보이면 안 됨');
 assert.ok(text.includes('900020'),'이름이 비면 종목 코드로 표시');
 assert.ok(text.includes('합성계좌'),'계좌 그래프는 계좌 이름 그대로');
});
