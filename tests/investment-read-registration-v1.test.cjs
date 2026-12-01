'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {prepareInvestmentReadRegistration:prepare}=require('../server/investment-read-registration-v1.cjs');
const {create}=require('../js/investment-read-dev-binding-v1.js');
const endpoint='https://private.example.test/api/investment-read-v1',origin='https://dashboard.example.test';
test('registration is off by default and cannot replace missing authority with a fixture',()=>{
 a.equal(prepare(),null);
 a.equal(prepare({enabled:false,authority:{resolveSession(){throw Error('must not resolve');}}}),null);
 a.throws(()=>prepare({enabled:true,endpoint,origin}),/REGISTRATION_CONFIG/);
});
test('route and shared scheduler retain separate entry points to the same existing runtime',async()=>{
 const start=Date.now(),scope={owner:'fixture-o',account:'fixture-a',generation:'fixture-g',expiresAt:start+10000};
 let verdict=true, reads=0,ticks=0;
 const runtime={async read(id){reads++;a.equal(id,'fixture-session');return {status:'unavailable'};},
  async tick(){ticks++;return {status:'idle'};}};
 const binding=prepare({enabled:true,endpoint,origin,coachRefresh:runtime,coachGapMs:60000,now:()=>start,
  authority:{async resolveSession(id){return id==='fixture-session'?scope:null;},async authorize(s){a.deepEqual(s,scope);return verdict;}},
  performance:{authenticate:async()=>null,authorizeView:async()=>false,resolveStudy:async()=>null,attestManifest:async()=>false,attestResult:async()=>false}
 });
 a.deepEqual(binding.route.methods,['OPTIONS','POST']);
 a.equal(binding.route.path,'/api/investment-read-v1');
 const req=token=>new Request(endpoint,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action:'personalCoachV1',token})});
 a.equal((await binding.route.handle(req('missing'))).status,401);
 verdict=false;a.equal((await binding.route.handle(req('fixture-session'))).status,403);
 verdict=true;const r=await binding.route.handle(req('fixture-session'));a.equal(r.status,200);a.match(r.headers.get('cache-control'),/no-store/);
 a.deepEqual([reads,ticks],[1,0]);
 await binding.personalCoach.tick({});a.deepEqual([reads,ticks],[1,1]);
});
test('client binding performs no automatic or public-route reads, forwards only the selected report',async()=>{
 let session=null;const calls=[];
 const binding=create({currentSession:()=>session,request:async(action)=>{calls.push(action);return {success:false};}});
 a.equal(binding.performance.getSnapshot(),null);
 a.equal(await binding.refresh('coach'),false);
 session='fixture-generation';
 a.equal(await binding.refresh('news'),false);
 a.deepEqual(calls,[]);
 await binding.refresh('performance');await binding.refresh('coach');
 a.deepEqual(calls,['strategyPerformanceV1','personalCoachV1']);
 binding.clear();a.equal(binding.performance.getSnapshot(),null);a.equal(binding.coach.getSnapshot(),null);
});
test('registered development route accepts only the existing bearer transport when selected',async()=>{
 const endpoint='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api/investment-read-v1',origin='https://kocoro97-corab.github.io';
 const token='a'.repeat(64),start=Date.now(),scope={owner:'fixture-o',account:'fixture-a',generation:'fixture-g',expiresAt:start+10000};
 let reads=0,ticks=0;
 const binding=prepare({enabled:true,endpoint,origin,authTransport:'relay-bearer',coachGapMs:60000,now:()=>start,
  authority:{async resolveSession(id){return id===token?scope:null},async authorize(){return true}},
  coachRefresh:{async read(id){a.equal(id,token);reads++;return {status:'unavailable'}},async tick(){ticks++}},
  performance:{authenticate:async()=>null,authorizeView:async()=>false,resolveStudy:async()=>null,attestManifest:async()=>false,attestResult:async()=>false}});
 const req=(body,headers={})=>new Request(endpoint,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
 a.equal((await binding.route.handle(req({action:'personalCoachV1',token}))).status,400);
 a.equal((await binding.route.handle(req({action:'personalCoachV1'},{Authorization:'Bearer '+token,'X-MyInvest-Dev-Client':'dashboard-v2-dev'}))).status,200);
 a.deepEqual([reads,ticks],[1,0]);
});
