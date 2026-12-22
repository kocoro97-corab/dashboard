(function(root){
'use strict';
// 개발 게시본에서만(스크립트 주소에 dev= 값이 있을 때) 바뀐 파일만 다시 받는 저장 기능(asset-cache-sw.js)을 켠다.
// 원본·운영 화면에는 dev= 값이 없어 아무것도 하지 않는다. 등록에 실패해도 화면은 평소처럼 열린다.
const DEV=/[?&]dev=[0-9a-f]{12}(?:&|$)/;
function assets(doc){
 const out=[];for(const n of doc?.querySelectorAll?.('script[src*="dev="],link[rel="stylesheet"][href*="dev="]')||[]){const u=n.src||n.href;if(typeof u==='string'&&DEV.test(u))out.push(u)}
 return [...new Set(out)];
}
async function start({doc=root.document,nav=root.navigator,own=null}={}){
 if(!DEV.test(own||'')||!nav?.serviceWorker?.register)return 'off';
 try{
  const first=!nav.serviceWorker.controller;
  await nav.serviceWorker.register('asset-cache-sw.js',{scope:'./'});
  const ready=await nav.serviceWorker.ready;
  if(first)ready.active?.postMessage({type:'myinvest-warm-assets',urls:assets(doc)});
  return first?'installed':'active';
 }catch{return 'failed'}
}
const api={start,assets};
if(typeof module==='object'&&module.exports)module.exports=api;
else{
 const own=root.document?.currentScript?.src||'';root.MYInvestAssetCacheV1=api;
 // 첫 화면과 자리를 다투지 않게 다 뜬 뒤 한가할 때 켠다.
 const go=()=>{const run=()=>{void start({own}).then(s=>{api.state=s})};root.requestIdleCallback?root.requestIdleCallback(run,{timeout:8000}):root.setTimeout(run,3000)};
 if(DEV.test(own)){if(root.document.readyState==='complete')go();else root.addEventListener('load',go,{once:true})}
}
})(typeof globalThis!=='undefined'?globalThis:this);
