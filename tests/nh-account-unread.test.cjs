'use strict';
// NH 계좌 하나를 읽지 못했을 때: 합계·하루 기록·소식 목록이 '다 읽었다'고 잘못 알지 않는지. 모두 가짜 자료.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const ROOT=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const Overview=require('../js/account-overview.js');
const source=read('js/market.js');
const h=(code,name,evalAmount)=>({code,name,currency:'KRW',quantity:1,avgPrice:evalAmount,currentPrice:evalAmount,evalAmount,profit:0});
const side=(...holdings)=>({summary:{},partial:false,holdings}),ok=(key,...d)=>({accountKey:key,acctType:'01',domestic:side(...d),overseas:side(),errors:[]});
const down=key=>({accountKey:key,acctType:'01',domestic:null,overseas:null,errors:['국내주식: NH_HTTP','해외주식: NH_HTTP']});
const X=h('000010','가상전자',220),Y=h('000020','가상화학',220);
function screen(){
 const nodes=new Map(),storage=new Map([['invest_session_token','synthetic-session']]);
 const node=id=>nodes.get(id)||nodes.set(id,{textContent:'',innerHTML:'',value:'all',disabled:false}).get(id);
 const c=vm.createContext({console,Date,setInterval:()=>0,setTimeout,clearTimeout,$:id=>['nhAccountCards','nhAccountRows','nhAccountStatus','nhAccountBtn','nhAssetFilter'].includes(id)?node(id):null,
  LS:k=>storage.get(k),hms:()=>'00:00:00',window:{},document:{getElementById:()=>null,querySelectorAll:()=>[]},
  SafeDiagnostics:{message:(x,code)=>String(x?.message||x||code),diagnostic:x=>x},post:async()=>({text:async()=>JSON.stringify({success:true,gatewayVersion:2,accounts:c.reply,updatedAt:''})})});
 const from=source.indexOf('let NH_ACCOUNTS'),to=source.indexOf('// Label says KST');assert.ok(from>0&&to>from);vm.runInContext(source.slice(from,to),c);
 vm.runInContext('renderNHPositionQuotes=()=>{}',c);
 return {node,load:async accounts=>{c.reply=accounts;await c.loadNHAccounts();return JSON.parse(vm.runInContext('JSON.stringify(NH_ACCOUNTS)',c))},ready:()=>vm.runInContext('NH_ACCOUNT_CACHE_READY',c)};
}
const analyze=({holdings})=>{const rows=holdings.map(r=>({identity:'KR:'+r.code,currency:'KRW',valueKrw:r.evalAmount,costKrw:r.evalAmount,profitKrw:0})),v=rows.reduce((a,r)=>a+r.valueKrw,0);return {rows,status:'ok',summary:{valueKrw:v,costKrw:v,profitKrw:0,returnPct:0}}};
const overview=accounts=>Overview.build({accounts,nhLoaded:true,externalLoaded:true,nhFetchedAt:Date.now(),analyze});
const daily=()=>{const c=vm.createContext({console,Date,Intl,setTimeout});c.globalThis=c;vm.runInContext(read('js/asset-daily-v1.js'),c);return c.MYInvestAssetDailyV1};
const news=()=>{const c=vm.createContext({console,Date,Intl,URL,setTimeout});c.globalThis=c;vm.runInContext(read('js/my-stock-news-v1.js'),c);return c.MYInvestMyStockNewsV1};
const plan=(snap,saved)=>{const api=news(),p=api.plan(saved,api.listFrom(snap.combined,{isEtf:()=>false}),snap.complete===true);return Array.from(p.list||saved,x=>x.code)};
const BOTH=['000010','000020'],saved=['000010','000020'].map((code,i)=>({code,name:['가상전자','가상화학'][i],market:'KR',etf:false,names:[['가상전자','가상화학'][i]]}));

test('한 계좌를 통째로 읽지 못하면 오류와 함께 남겨, 합계는 일부로 보이고 하루 기록과 소식 목록은 바꾸지 않는다',async()=>{
 const s=screen(),list=await s.load([ok('a',X),down('b')]),snap=overview(list);
 assert.equal(list.length,2);assert.equal(list[1].errors.length,2);assert.equal(s.ready(),false);
 assert.equal(snap.complete,false);assert.equal(snap.status,'partial');assert.equal(snap.knownSubtotal,220);assert.ok(snap.byMarket.every(x=>x.weight===null),'일부만 읽은 비중은 확정하지 않음');
 assert.equal(daily().toSnapshot(snap),null,'줄어든 값을 하루 기록으로 남기지 않음');assert.deepEqual(plan(snap,saved),BOTH,'소식 목록에서 빼지 않음');
 assert.match(s.node('nhAccountStatus').textContent,/일반계좌 1개 .*다 읽지 못한 계좌 1개/);assert.match(s.node('nhAccountCards').innerHTML,/일반계좌 조회 안내/);assert.doesNotMatch(s.node('nhAccountStatus').textContent,/조회 실패/);
});
test('국내만 못 읽은 계좌, 오류 글 없이 비어 온 계좌, 일부 쪽만 온 계좌도 일부만 읽음으로 본다',async()=>{
 for(const b of [{...ok('b'),domestic:null,errors:['국내주식: NH_HTTP']},{...ok('b'),domestic:null},{...ok('b'),domestic:{...side(),partial:true},errors:['국내주식: NH_INCOMPLETE']},{accountKey:'b'}]){
  const snap=overview(await screen().load([ok('a',X),b]));assert.equal(snap.complete,false);assert.equal(daily().toSnapshot(snap),null);assert.deepEqual(plan(snap,saved),BOTH);
 }
});
test('모든 계좌를 못 읽으면 보유가 없다고 하지 않고, 저장된 소식 목록도 그대로 둔다',async()=>{
 const s=screen(),list=await s.load([down('a'),down('b')]),snap=overview(list);
 assert.equal(list.length,2);assert.equal(snap.status,'unqueried');assert.equal(snap.knownSubtotal,null);assert.deepEqual(plan(snap,saved),BOTH);assert.equal(daily().toSnapshot(snap),null);
 assert.doesNotMatch(s.node('nhAccountRows').innerHTML,/조회된 일반계좌가 없습니다/);assert.match(s.node('nhAccountRows').innerHTML,/읽지 못한 계좌/);
});
test('정상으로 비어 있는 계좌는 예전처럼 빼고, 다 읽은 것으로 본다',async()=>{
 const s=screen(),list=await s.load([ok('a',X),ok('b')]),snap=overview(list);
 assert.equal(list.length,1);assert.equal(snap.complete,true);assert.equal(s.ready(),true);assert.equal(daily().toSnapshot(snap,Date.parse('2026-12-28T07:00:00Z')).valueKrw,'220');assert.doesNotMatch(s.node('nhAccountStatus').textContent,/다 읽지 못한/);
 const none=overview(await screen().load([ok('a')]));assert.equal(none.status,'empty');assert.equal(none.knownSubtotal,0);
});
test('한 계좌의 종목을 정말 모두 팔았으면 합계와 소식 목록에서 빠진다',async()=>{
 const s=screen();assert.equal(overview(await s.load([ok('a',X),ok('b',Y)])).knownSubtotal,440);
 const snap=overview(await s.load([ok('a',X),ok('b')]));assert.equal(snap.complete,true);assert.equal(snap.knownSubtotal,220);assert.deepEqual(plan(snap,saved),['000010']);
});
test('같은 화면에서 먼저 읽은 값이 있으면 그 값을 유지하되 일부만 읽음으로 두고, 다시 읽히면 풀린다',async()=>{
 const s=screen();await s.load([ok('a',X),ok('b',Y)]);const snap=overview(await s.load([ok('a',X),down('b')]));
 assert.equal(snap.knownSubtotal,440);assert.equal(snap.complete,false);assert.match(s.node('nhAccountStatus').textContent,/일반계좌 2개 .*다 읽지 못한 계좌 1개.*일부 이전 조회값 유지/);
 assert.equal(overview(await s.load([ok('a',X),ok('b',Y)])).complete,true);
});
