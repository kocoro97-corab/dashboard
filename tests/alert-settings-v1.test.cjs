'use strict';
// 텔레그램 연결 확인: 원인별 안내(비밀값 없음·형식·1분 제한·텔레그램 거절), 토큰 값은 다루지 않음.
const test=require('node:test'),assert=require('node:assert/strict');
const A=require('../js/alert-settings-v1.js');
test('연결 확인 결과를 원인별로 안내한다',()=>{
 assert.match(A.testText({sent:true}),/보냈습니다/);
 assert.match(A.testText({sent:false,reason:'token-missing'}),/TELEGRAM_BOT_TOKEN/);
 assert.match(A.testText({sent:false,reason:'chat-format'}),/숫자만/);
 assert.match(A.testText({sent:false,reason:'busy'}),/1분/);
 assert.match(A.testText({sent:false,reason:'telegram',tgDesc:'Bad Request: chat not found',tgHttp:400}),/봇에게 먼저/);
 assert.match(A.testText({sent:false,reason:'telegram',tgDesc:'Unauthorized',tgHttp:401}),/토큰이 틀렸/);
 assert.match(A.testText({success:false}),/아직 모르거나/);
});
test('저장소 문제는 원인 문구로',()=>{
  const {testText}=require('../js/alert-settings-v1.js');
  assert.match(testText({sent:false,reason:'store-limit'}),/한도/);
  assert.match(testText({sent:false,reason:'store-error'}),/D1/);
});
test('여러 종목 한 번에: 기존 규칙 켜짐 여부 유지, 새 것을 앞에, 저장 한 번, 실패하면 되돌림',async()=>{
 const A=require('../js/alert-settings-v1.js'),store=new Map(),storage=()=>({getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)}),sent=[];
 store.set('myinvest_alert_opts_v1',JSON.stringify({watch:false,hold:false,manual:[{code:'900010',name:'가',target:1,stop:null,move:false,surge:true},{code:'900020',name:'나',target:5,stop:null}]}));
 let fail=false;const s=A.create({storage,post:async(a,b)=>{sent.push(b);if(fail)throw Object.assign(Error('x'),{code:'RELAY_UPSTREAM'});return {rules:b.rules,cfg:b.cfg,telegram:true}}});
 const r=await s.setLevelsMany([{code:'900010',name:'가',stop:900,target:1200},{code:'bad',stop:1,target:2},{code:'900030',name:'다',stop:90,target:null}]);
 assert.deepEqual(r,{ok:true,count:2,dropped:0});assert.equal(sent.length,1,'저장 한 번');
 assert.deepEqual(sent[0].rules.map(x=>[x.code,x.stop,x.target,x.move]),[['900010',900,1200,false],['900030',90,null,true],['900020',null,5,true]]);
 fail=true;const before=store.get('myinvest_alert_opts_v1');
 const f=await s.setLevelsMany([{code:'900040',name:'라',stop:1,target:2}]);assert.equal(f.ok,false);assert.equal(store.get('myinvest_alert_opts_v1'),before,'실패하면 기기 저장도 되돌림');
 assert.equal((await s.setLevelsMany([])).ok,false);
});
