/* Public, observation-only view; deliberately not an input to any strategy engine. */
(function(root){
'use strict';
const records=new Map(), revisions=new Map();
let analysisRevision=0;
const periods=new Set(['1d','5d','20d','60d']);
const policy=typeof module==='object'&&module.exports?require('./data-freshness-policy-v1.js'):root.MYInvestDataFreshnessPolicyV1;
const ttl=()=>policy?.TTL_MS??{};
const nowOK=x=>Number.isSafeInteger(x)&&x>0;
const category=period=>period==='1d'?'industryDay':'swing'+parseInt(period,10);
const marketKey=(market,group,period)=>market+'|'+group+'|'+period;
const symbol=id=>typeof id==='string'&&/^[A-Z0-9^][A-Z0-9.\-=^]{0,31}$/.test(id);
const name=text=>typeof text==='string'&&text.length>0&&text.length<=100&&!/[\x00-\x1f]/.test(text);
const sameBucket=(market,session,at)=>typeof session==='string'&&policy?.observationScope(market,at)===session;
const version=id=>revisions.get(id)??0;
function repaint(doc=root.document){
 for(const panel of doc?.querySelectorAll?.('.miv-public-sector-evidence[open]')||[])
  panel.dispatchEvent(new Event('myinvest-evidence-update'));
}
function block(scope){
 if(root.MYINVEST_TRANSPORT_CONFIG?.devSession===true)void root.MYInvestFinalPublicSeriesIdbV1?.invalidateSectorEvidence(scope).catch(()=>{});
}
function advance(id){
 if(!symbol(id))return false;
 revisions.set(id,version(id)+1);
 for(const [k,r] of records)if(Object.hasOwn(r.inputVersions,id))
  records.set(k,Object.freeze({...r,state:'source-changed'}));
 block({market:/\.(KS|KQ)$|^\^K[QS]11$/.test(id)?'KR':'US',symbol:id});repaint();return true;
}
function sourceScopeChanged(market,group){
 let changed=false;
 for(const [k,r] of records)if(r.market===market&&r.group===group){
  records.set(k,Object.freeze({...r,state:'source-changed'}));changed=true;
 }
 block({market,group});if(changed)repaint();
}
function fail({market,group,period}={}){
 const k=marketKey(market,group,period),r=records.get(k);
 block({market,group,period});
 if(!r)return false;
 records.set(k,Object.freeze({...r,state:'analysis-failed'}));repaint();return true;
}
function publish(value,now=Date.now()){
 try{
  const {market,group,period,formula,observedAt,inputsReceivedAt,analysisAt,rows,session,benchmark,inputVersions}=value;
  if(value.status!=='ready'||!['KR','US'].includes(market)||!['industry','theme'].includes(group)||
   benchmark!==(market==='KR'?'^KS11':'SPY')||!periods.has(period)||formula!=='sector-relative-close-v2'||!nowOK(now)||
   ![observedAt,inputsReceivedAt,analysisAt].every(nowOK)||observedAt>analysisAt||
   inputsReceivedAt>analysisAt||analysisAt>now||now-inputsReceivedAt>=(ttl().sectorHistory??0)||
   !sameBucket(market,session,now)||!Array.isArray(rows)||rows.length<1||rows.length>32)return false;
  if(!inputVersions||typeof inputVersions!=='object'||Array.isArray(inputVersions))return false;
  const pairs=Object.entries(inputVersions);
  if(pairs.length<2||pairs.length>128||!Object.hasOwn(inputVersions,benchmark)||
     pairs.some(([id,v])=>!symbol(id)||!Number.isSafeInteger(v)||v!==version(id)))return false;
  const safe=[];
  for(const r of rows){
   if(!name(r?.name)||!Number.isFinite(r.change)||!Number.isFinite(r.relative)||
    !Array.isArray(r.members)||!r.members.length||r.members.length>128||
    new Set(r.members).size!==r.members.length||!r.members.every(id=>symbol(id)&&
     (Object.hasOwn(inputVersions,id)||(market==='KR'&&(Object.hasOwn(inputVersions,id+'.KS')||Object.hasOwn(inputVersions,id+'.KQ'))))))return false;
   safe.push(Object.freeze({name:r.name,change:r.change,relative:r.relative,members:Object.freeze([...r.members])}));
  }
  const k=marketKey(market,group,period),prior=records.get(k);
  if(prior&&(prior.inputsReceivedAt>inputsReceivedAt||prior.analysisAt>analysisAt))return false;
  records.set(k,Object.freeze({kind:'ordinary-app-validated',market,group,period,formula,observedAt,inputsReceivedAt,
   analysisAt,session,benchmark,analysisRevision:++analysisRevision,state:'ready',
   inputVersions:Object.freeze(Object.fromEntries(pairs)),rows:Object.freeze(safe)}));repaint();return true;
 }catch{return false}
}
function read({market,period,symbol:id,includeStale=false}={},now=Date.now()){
 if(!['KR','US'].includes(market)||!periods.has(period)||id!=null&&!symbol(id)||!nowOK(now))return [];
 return ['industry','theme'].flatMap(group=>{
  const r=records.get(marketKey(market,group,period));
  if(!r||now<r.analysisAt)return [];
  const expired=now-r.analysisAt>=(ttl()[category(period)]??0)||
     now-r.inputsReceivedAt>=(ttl().sectorHistory??0)||!sameBucket(market,r.session,now);
  const state=r.state==='ready'&&expired?'expired':r.state;
  if(state!=='ready'&&(!includeStale||now-r.analysisAt>=86400000))return [];
  const rows=id?r.rows.filter(x=>x.members.includes(id)):r.rows;
  return rows.length?[Object.freeze({...r,state,rows:Object.freeze(state==='ready'?rows.slice(0,4):[])})]:[];
 });
}
async function restore(selection){
 if(root.MYINVEST_TRANSPORT_CONFIG?.devSession!==true||
   root.DashboardShell?.getStatus()?.authenticated!==true||!root.MYInvestFinalPublicSeriesIdbV1?.readSectorEvidence)return false;
 const {market,period}=selection;
 if(!['KR','US'].includes(market)||!periods.has(period))return false;
 let loaded=false;
 for(const group of ['industry','theme']){
  if(records.has(marketKey(market,group,period)))continue;
  const r=await root.MYInvestFinalPublicSeriesIdbV1.readSectorEvidence({market,group,period});
  if(!r||root.DashboardShell?.getStatus()?.authenticated!==true||records.has(marketKey(market,group,period)))continue;
  if(Object.keys(r.inputVersions||{}).some(id=>version(id)!==0))continue;
  const initial=Object.fromEntries(Object.keys(r.inputVersions||{}).map(id=>[id,0]));
  if(publish({...r,inputVersions:initial}))loaded=true;
 }
 return loaded;
}
function disclosure(selection,doc=root.document){
 const make=(tag,content)=>{const n=doc.createElement(tag);n.textContent=content;return n};
 const panel=make('details','');panel.className='miv-public-sector-evidence';
 panel.append(make('summary','산업·테마 관측 근거'));
 let expiry=null;
 function show(){
  if(expiry!==null)clearTimeout(expiry);
  expiry=null;
  const existing=panel.querySelector('div');existing?.remove();
  const body=make('div','');
  const records=read({...selection,includeStale:true});
  body.append(make('p','공개 시장 관측자료 · 확정 마감 또는 매수 신호 아님 · 기존 판단 및 산식에 미반영'));
  if(!records.length)body.append(make('p','해당 시장·기간의 유효한 산업·테마 결과가 없습니다.'));
  for(const r of records){
   const time=x=>new Date(x).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
   if(r.state!=='ready'){body.append(make('p','이전 분석 근거 · 최신 미확인 · '+time(r.observedAt)+' KST'));continue}
   body.append(make('p',r.market+' · '+r.period+' · '+(r.group==='theme'?'테마':'산업')+
    ' · 관측 '+time(r.observedAt)+' · 원본 수신 '+time(r.inputsReceivedAt)+' KST · '+r.formula));
   for(const row of r.rows)body.append(make('p',row.name+' · '+row.change.toFixed(2)+'% · 지수 대비 '+
     row.relative.toFixed(2)+'%p ('+r.benchmark+') · 표본 '+row.members.length+'개: '+row.members.slice(0,12).join(', ')+(row.members.length>12?' 등':'')));
  }
  panel.append(body);
  const next=Math.min(...records.filter(r=>r.state==='ready').map(r=>Math.min(
   r.inputsReceivedAt+(ttl().sectorHistory??0),r.analysisAt+(ttl()[category(r.period)]??0))));
  if(Number.isFinite(next))expiry=setTimeout(()=>{if(panel.open&&panel.isConnected)show()},Math.max(20,next-Date.now()+5));
 }
 panel.addEventListener('myinvest-evidence-update',()=>{if(panel.open)show()});
 panel.addEventListener('toggle',()=>{if(panel.open){show();void restore(selection).then(changed=>{if(changed&&panel.open&&panel.isConnected)show()}).catch(()=>{})}else{if(expiry!==null)clearTimeout(expiry);expiry=null;panel.querySelector('div')?.remove()}});
 return panel;
}
const api=Object.freeze({publish,read,disclosure,restore,version,advance,fail,sourceScopeChanged,repaint,clear(){records.clear();revisions.clear();analysisRevision=0;repaint()}});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestPublicSectorEvidenceV1=api;
})(globalThis);
