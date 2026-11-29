'use strict';
const {createSavedGateway}=require('../server/market-saved-gateway-v1.cjs');
const endpoint='https://staging.example/api/market-saved-v1',origin='https://pages.example';
function gateway(storage,now,input,over={}){return createSavedGateway({storage,now,endpoint,origin,authenticate:async token=>token==='session'?'subject':null,resolveScope:async()=>({input,validUntil:now()+600000}),authorizeView:async()=>true,...over});}
function request(dataset,market='KR',extra={},over={}){return new Request(endpoint,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action:'marketSavedV1',token:'session',dataset,market,...extra}),...over});}
module.exports={gateway,request,endpoint,origin};
