const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {adapt}=require('../js/stock-setup-adapter.js');
const {project}=require('../js/strategy-market-link-v1.js');
test('KR alphanumeric selection stays domestic and rejects malformed code',()=>{
 const store=new Map(),sessionStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 const window={addEventListener(){},dispatchEvent(){}};
 vm.runInNewContext(fs.readFileSync('js/invest-workflow.js','utf8'),{window,sessionStorage,Event:class{},LS:()=>null});
 const w=window.InvestWorkflow;
 for(const code of ['005930','0130D0','0130d0']){
  const selected=w.select(code,{source:'industry',mode:'swing'});
  assert.equal(selected.symbol,code.toUpperCase());
  assert.equal(selected.market,'KR');
  assert.equal(w.current().market,'KR');
 }
 assert.equal(w.select('01-3D0'),null);
 assert.equal(w.select('AAPL').market,'US');
});
test('technical and strategy adapters retain market and currency guards',()=>{
 const symbol='0130D0',analysis={symbol,currency:'KRW',exchange:'KSC'};
 assert.equal(adapt(analysis,{symbol,market:'KR',verifiedSource:true}).reason,'거래소 기준 일자·일봉 개수 미확인');
 assert.equal(adapt(analysis,{symbol,market:'US',verifiedSource:true}).status,'unavailable');
 assert.equal(project({...analysis,provider:symbol+'.KS'},{symbol,market:'KR'}).code,'SOURCE_MISSING');
 assert.equal(project({...analysis,provider:symbol+'.KS'},{symbol,market:'US'}).code,'INVALID_SELECTION');
 assert.equal(project({...analysis,provider:symbol+'.KQ'},{symbol,market:'KR'}).code,'PROVIDER_EXCHANGE_MISMATCH');
});
test('direct search finds KR alphanumeric codes typed in either case',async()=>{
 const store=new Map(),sessionStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 const window={addEventListener(){},dispatchEvent(){}};
 const EXT_MASTER={byCode:new Map([['0007C0',{code:'0007C0',name:'아크릴',market:'KOSDAQ',type:'STOCK'}],['005930',{code:'005930',name:'삼성전자',market:'KOSPI',type:'STOCK'}]])};
 vm.runInNewContext(fs.readFileSync('js/invest-workflow.js','utf8'),{window,sessionStorage,Event:class{},LS:()=>null,EXT_MASTER});
 for(const query of ['0007C0','0007c0','7C0','아크릴']){
  const found=await window.InvestWorkflow.search(query);
  assert.equal(JSON.stringify(found.map(r=>[r.symbol,r.market])),JSON.stringify([['0007C0','KR']]),query);
 }
 assert.equal((await window.InvestWorkflow.search('005930'))[0].symbol,'005930');
});
