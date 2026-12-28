'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const T=require('../js/top20-period-v1.js');
const F=['code','name','venue','close','rate','value','mcap','ret','mret','pr','ma5','ma20','ma60','ma120','h20p','h60p','h250','l250','v20','v5','v5p','upv20','dnv20','n'];
const r=o=>F.map(k=>o[k]??null);
test('기간 후보: 선정 이유를 짧게',()=>{
 const d={fields:F,rows:[r({code:'005930',name:'삼성전자',close:110,ma5:100,ret:0.12,v5:30,v5p:10,h20p:105,value:5e11,rate:2})]};
 const [x]=T.periodRows(d,'5d');assert.deepEqual(x.why,['5일 +12.0%','5일선 위','거래대금 직전 5일의 3.0배','20일 고점 돌파']);
 const [y]=T.periodRows({fields:F,rows:[r({code:'000660',close:850,h250:1000,l250:500,ret:0.5,pr:0.95})]},'60d');
 assert.deepEqual(y.why,['60일 +50.0% · 상위 6%','20·60·120일선 정배열','52주 고점의 85%','저점 대비 +70.0%']);
 assert.equal(T.periodRows({fields:F,rows:[r({code:'bad'})]},'5d').length,0);
});
test('단타 후보: 거래대금 배수(시간 환산)·상승률·고가 근처·테마 대장, 우선주·스팩 제외',()=>{
 const DF=['code','name','venue','price','rate','value','hi','t','v20','h20p','mcap','prevClose','ma5','ma20'];
 const row=o=>DF.map(k=>o[k]??null);
 const d={fields:DF,rows:[
  row({code:'000010',name:'급등',price:1000,rate:8,value:4e10,hi:1010,v20:2e10,mcap:5e11}),   // 반나절 4e10 / (2e10*0.5)=4배
  row({code:'000020',name:'약함',price:1000,rate:3,value:9e10,hi:1000,v20:2e10,mcap:5e11}),
  row({code:'000030',name:'고가에서밀림',price:900,rate:6,value:9e10,hi:1000,v20:2e10,mcap:5e11}),
  row({code:'000035',name:'급등우',price:1000,rate:9,value:9e10,hi:1000,v20:2e10,mcap:5e11}),
  row({code:'000040',name:'테마종목',v20:1e10,mcap:5e11})]};
 const themes=[{name:'로봇',rows:[{code:'000040',name:'테마종목',price:500,rate:12,val:3e10},{code:'000010',price:1000,rate:8,val:1e10}]}];
 const out=T.dayRows(d,themes,T.DEFAULTS,{elapsed:0.5,amountWon:r=>r?.val??null});
 assert.deepEqual(out.map(x=>x.code),['000040','000010']);
 assert.match(out[0].why.join('|'),/테마 대장: 로봇/);assert.match(out[0].why.join('|'),/고가 확인 불가/);
 assert.match(out[1].why[0],/4\.0배/);
});
test('기준 숫자: 범위 밖 값은 기본값',()=>{
 const st={getItem:()=>JSON.stringify({tab:'etf',period:'20d',criteria:{near:99,dayMult:4}})};
 const p=T.loadPrefs(st);assert.equal(p.tab,'etf');assert.equal(p.period,'20d');assert.equal(p.criteria.near,3);assert.equal(p.criteria.dayMult,4);
});
test('ETF 행: 레버리지·인버스 표시, 수익률·지수 대비·순자산·괴리율 이유',()=>{
 const T=require('../js/top20-period-v1.js');
 const rows=T.etfRows({rows:[{code:'122630',name:'KODEX 레버리지',kind:'lev',close:21000,rate:2.1,value:9e11,net:2e12,gap:0.12,ret:6.5,excess:3.2,netGrowth:1.5},{code:'bad',name:'x'}]},'5d');
 assert.equal(rows.length,1);assert.deepEqual(rows[0].why,['레버리지','5일 +6.5%','KODEX 200 대비 +3.2%','순자산 +1.5%','순자산 2.00조','괴리율 +0.12%']);
 assert.equal(T.loadPrefs({getItem:()=>JSON.stringify({tab:'etf',sort:'excess',criteria:{maxGap:50}})}).criteria.maxGap,1,'범위 밖 기준은 기본값');
});
test('잠깐 실패는 오래 붙들지 않고 두 번까지 스스로 다시 조회, 고정 사유는 다시 조회하지 않음',async()=>{
 const real={document:globalThis.document,setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout},timers=[];
 const mk=()=>({dataset:{},style:{},childNodes:[],append(...x){this.childNodes.push(...x)},prepend(...x){this.childNodes.unshift(...x)},replaceChildren(...x){this.childNodes=[...x]},remove(){},setAttribute(){},addEventListener(k,f){this['on'+k]=f},querySelector:()=>null,querySelectorAll:()=>[]});
 const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve()};
 const text=n=>String(n.textContent||'')+(n.childNodes||[]).map(text).join('|');
 try{
  globalThis.document={hidden:false,createElement:mk,querySelector:()=>null,getElementById:()=>null,head:mk()};
  globalThis.setTimeout=(f,ms)=>{timers.push({f,ms});return timers.length};globalThis.clearTimeout=()=>{};
  let n=0,code='RELAY_BUSY';const p=T.create({},{now:()=>1e12,storage:()=>null,post:async a=>{if(a==='krxPeriodTop'||a==='krxDayTop'){n++;throw Object.assign(Error('x'),{diagnostic:{code}})}return {success:false}}});
  const root=mk(),host=p.mount(root);await settle();
  assert.equal(n,1);assert.match(text(host),/서버가 붐벼 불러오지 못했습니다 · 30초 뒤/);assert.equal(timers.length,1);assert.equal(timers[0].ms,30000);
  timers[0].f();await settle();assert.equal(n,2);timers[1].f();await settle();assert.equal(n,3);assert.equal(timers.length,2,'자동 재조회는 두 번까지');
  assert.match(text(host),/아래 버튼으로/);assert.match(text(host),/다시 조회/);
  code='KRX_EMPTY';await p.refresh(true);await settle();assert.equal(timers.length,2);p.unmount();
 }finally{Object.assign(globalThis,real);if(real.document===undefined)delete globalThis.document}
});
test('ETF 순자산이 그날 값이 아니면 며칠 값인지 알리고, 예전 중계 응답에는 아무 말도 붙이지 않는다',()=>{
 const n=T.etfNetNote,d={day:'2026-12-24',base:'2026-12-17'};
 assert.equal(n(d,'ret'),'');assert.equal(n({...d,netDay:d.day,netBase:d.base},'netGrowth'),'');
 assert.equal(n({...d,netDay:'2026-12-23',netBase:d.base},'ret'),' · 12/24 KRX 순자산이 비어 12/23 값을 썼습니다');
 assert.match(n({...d,netDay:d.day,netBase:'2026-12-16'},'netGrowth'),/^ · 순자산 증가는 12\/16 대비$/);
 assert.match(n({...d,netDay:'2026-12-17',netBase:null},'netGrowth'),/계산하지 못했습니다/);assert.match(n({...d,netDay:null,netBase:null},'ret'),/받지 못했습니다/);
 assert.ok(T.etfRows({rows:[{code:'122630',name:'가상ETF',ret:1,net:null,gap:0}]},'5d')[0].why.includes('순자산 확인 못 함'));
});
