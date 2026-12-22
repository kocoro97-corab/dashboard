'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const store=new Map();
globalThis.localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
const dl=require('../js/device-layout-v1.js');
test('기기 종류 판정: 폴드 접힘·펼침, 탭 가로·세로, PC',()=>{
 assert.equal(dl.detect(344,820),'fold');assert.equal(dl.detect(412,900),'fold');
 assert.equal(dl.detect(690,760),'unfold');assert.equal(dl.detect(829,690),'unfold');
 assert.equal(dl.detect(800,1180),'tabP');assert.equal(dl.detect(800,900),'unfold');
 assert.equal(dl.detect(1280,700),'tabL');assert.equal(dl.detect(1440,1000),'tabL');
 assert.equal(dl.detect(1920,950),'pc');assert.equal(dl.detect(0,0),'pc');
});
test('화면 종류 고정은 이 브라우저 저장소에만 남고 잘못된 값은 자동으로 돌아간다',()=>{
 dl.setOverride('fold');assert.equal(dl.override(),'fold');assert.equal(dl.current(),'fold');
 assert.equal(JSON.parse(store.get('myinvest_device_layout_v1')).override,'fold');
 dl.setOverride('bogus');assert.equal(dl.override(),'auto');
});
test('컨테이너가 없으면 아무것도 바꾸지 않는다',()=>{
 const h=dl.attach('home',{});assert.equal(typeof h.apply,'function');assert.equal(h.button(),null);assert.equal(dl.config('home','pc'),null);
});
test('서버 저장: 꺼져 있으면 요청하지 않고, 켜지면 버전이 같을 때 내용을 다시 받지 않는다',async()=>{
 const calls=[];let server={revision:'',layout:null};
 globalThis.LS=k=>k==='invest_session_token'?'tok':null;
 globalThis.extPost=async(action,extra)=>{calls.push(action);
  if(action==='userLayoutState')return {success:true,revision:server.revision};
  if(action==='userLayoutRead')return {success:true,revision:server.revision,layout:server.layout};
  if(action==='userLayoutSave'){if(extra.confirmReplace!==true||extra.expectedRevision!==(server.revision||'none'))throw Error('다른 기기에서 배치가 먼저 바뀌었습니다.');server={revision:'r'+(calls.length),layout:extra.layout};return {success:true,revision:server.revision}}};
 globalThis.MYINVEST_TRANSPORT_CONFIG={userLayout:false};
 assert.equal(await dl.sync(true),null);assert.deepEqual(calls,[]);
 globalThis.MYINVEST_TRANSPORT_CONFIG={userLayout:true};
 store.set('myinvest_device_layout_v1',JSON.stringify({pages:{home:{fold:{lanes:[1],order:[],place:{},hidden:[]}}},dirty:true}));dl._reset();
 assert.equal(await dl.sync(true),true);assert.deepEqual(calls,['userLayoutState','userLayoutSave']);
 const saved=JSON.parse(store.get('myinvest_device_layout_v1'));assert.equal(saved.serverRev,server.revision);assert.equal(saved.dirty,false);
 calls.length=0;assert.equal(await dl.sync(true),true);assert.deepEqual(calls,['userLayoutState']);
 // 다른 기기에서 바뀐 경우에만 내용을 받아 온다.
 server={revision:'other',layout:{v:1,pages:{market:{pc:{lanes:[2,1],order:[],place:{},hidden:[]}}}}};calls.length=0;
 assert.equal(await dl.sync(true),true);assert.deepEqual(calls,['userLayoutState','userLayoutRead']);
 const after=JSON.parse(store.get('myinvest_device_layout_v1'));assert.deepEqual(Object.keys(after.pages),['market']);assert.equal(after.serverRev,'other');
 // 이 기기에서 방금 한 편집(올리지 못한 것)은 서버의 다른 버전보다 우선한다: 받아 오지 않고 다시 저장.
 const mine={lanes:[1,1],order:[],place:{},hidden:[]};
 store.set('myinvest_device_layout_v1',JSON.stringify({pages:{home:{unfold:mine}},serverRev:'other',dirty:true}));dl._reset();
 server={revision:'third',layout:{v:1,pages:{home:{unfold:{lanes:[3,1],order:[],place:{},hidden:[]}}}}};calls.length=0;
 assert.equal(await dl.sync(true),true);assert.deepEqual(calls,['userLayoutState','userLayoutSave']);
 assert.deepEqual(server.layout.pages,{home:{unfold:mine}});
 // 기본값 복원: 서버 버전이 달라 거절돼도 현재 버전을 확인해 한 번 다시 저장(서버 저장본이 되돌리지 않음).
 server={revision:'fourth',layout:server.layout};calls.length=0;
 dl.resetScope('home',['unfold']);for(let i=0;i<10&&calls.length<3;i++)await new Promise(r=>setTimeout(r,0));
 assert.deepEqual(calls,['userLayoutSave','userLayoutState','userLayoutSave']);assert.deepEqual(server.layout.pages,{});
 assert.equal(JSON.parse(store.get('myinvest_device_layout_v1')).dirty,false);
 delete globalThis.extPost;delete globalThis.LS;delete globalThis.MYINVEST_TRANSPORT_CONFIG;
});
test('저장해 둔 배치에 없는 새 칸은 기본 배치의 앞 칸 뒤에 놓인다',()=>{
 store.set('myinvest_device_layout_v1',JSON.stringify({pages:{fake:{fold:{lanes:[1],order:['c','a'],place:{},hidden:['c']}}}}));dl._reset();
 const doc={querySelector:()=>({}),documentElement:{dataset:{}}},container={ownerDocument:doc,dataset:{},classList:{add(){},remove(){}},style:{removeProperty(){}}};
 const page=dl.attach('fake',{container,blocks:['today','a','b','c'].map(id=>({id,label:id,get:()=>[]})),defaults:{fold:{lanes:[1],order:['today','a','b','c'],place:{}}}});
 const cfg=dl.config('fake','fold');assert.deepEqual(cfg.order,['today','c','a','b']);assert.deepEqual([...cfg.hidden],['c']);
 page.detach();store.delete('myinvest_device_layout_v1');dl._reset();
});
