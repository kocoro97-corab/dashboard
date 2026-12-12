/* 토스증권 집 PC 조회 연결 (조회 전용).
 * 토스 Open API는 등록된 허용 IP(집 공인 IP)에서만 응답하므로, 집 PC에서 relay/toss-readonly/server.mjs를
 * 127.0.0.1로 띄우고 같은 PC의 이 화면이 직접 부른다. 다른 기기에서는 연결되지 않고, 원장에 저장한 거래내역만 보인다.
 * 이 PC에만 저장: 중계 주소와 공유 키(localStorage). 토스 Client Secret은 화면에 절대 들어오지 않는다.
 * 보유종목·계좌 응답은 화면 메모리에만 두고 저장하지 않는다. */
(function(root){
'use strict';
const KEY='myinvest_toss_local_v1';
const DEFAULT_URL='http://127.0.0.1:8787';
const PROBE_MS=1500,READ_MS=60000,MAX_PAGES=50;
const ERR={TOSS_IP_NOT_ALLOWED:'토스가 이 PC의 IP를 허용하지 않았습니다. 토스 Open API 설정의 허용 IP가 지금 집 인터넷 IP와 같은지 확인하세요.',
 TOSS_CLIENT_REJECTED:'토스가 Client ID·Secret을 거부했습니다. 중계 설정 파일을 확인하세요.',TOSS_RATE_LIMITED:'토스 호출 한도에 걸렸습니다. 잠시 뒤 다시 시도하세요.',
 TOSS_TOKEN_EXPIRED:'토스 인증이 만료돼 다시 받는 중입니다. 다시 시도하세요.',RELAY_AUTH:'공유 키가 중계 설정과 다릅니다. 이 PC의 연결 설정을 확인하세요.',
 RELAY_STALE:'PC 시계가 맞지 않습니다. 시간 자동 맞춤을 켜세요.',RELAY_ORIGIN:'중계가 이 화면 주소를 허용하지 않습니다(ALLOW_ORIGINS 확인).',
 RELAY_OFF:'토스 중계에 연결되지 않았습니다. 토스는 집 PC에서 중계 프로그램을 켜 둔 경우에만 조회됩니다.'};
let state='unknown',probing=null;const subs=new Set();
const store=()=>{try{return root.localStorage||null}catch{return null}};
function config(){
 try{const v=JSON.parse(store()?.getItem(KEY)||'null');if(v&&typeof v.url==='string'&&typeof v.key==='string')return v}catch{}
 return {url:DEFAULT_URL,key:''};
}
function validUrl(u){try{const x=new URL(u);return (x.protocol==='http:'&&['127.0.0.1','localhost'].includes(x.hostname))||x.protocol==='https:'}catch{return false}}
function setConfig({url,key}){
 url=String(url||DEFAULT_URL).trim().replace(/\/+$/,'');key=String(key||'').trim();
 if(!validUrl(url))throw Error('주소는 http://127.0.0.1:포트 또는 https:// 주소여야 합니다.');
 if(key.length<32)throw Error('공유 키는 32자 이상이어야 합니다.');
 store()?.setItem(KEY,JSON.stringify({url,key}));state='unknown';emit();
}
function forget(){try{store()?.removeItem(KEY)}catch{}state='unknown';emit()}
function emit(){for(const f of subs)try{f(state)}catch{}}
function subscribe(f){subs.add(f);return ()=>subs.delete(f)}
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
async function sign(key,ts,body){
 const c=root.crypto?.subtle;if(!c)throw Object.assign(Error('NO_CRYPTO'),{code:'NO_CRYPTO'});
 const k=await c.importKey('raw',new TextEncoder().encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await c.sign('HMAC',k,new TextEncoder().encode(String(ts)+'\n'+body)));
}
const fail=code=>Object.assign(Error(ERR[code]||code),{code});
// 크롬 로컬 네트워크 접근(LNA): https 화면이 127.0.0.1을 부르려면 targetAddressSpace:'loopback'과 사용자 허용이 필요하다.
const isLoop=u=>{try{return ['127.0.0.1','localhost','[::1]'].includes(new URL(u).hostname)}catch{return false}};
const net=u=>isLoop(u)?{targetAddressSpace:'loopback'}:{};
// 허용 여부: granted면 화면을 열 때 자동 확인, 아니면 버튼(사용자 동작)으로 확인해 크롬이 허용 창을 띄우게 한다.
async function permission(){
 const {url}=config();if(!isLoop(url))return 'granted';
 try{return (await root.navigator.permissions.query({name:'loopback-network'})).state}catch{return 'prompt'}
}
async function probe(){
 if(probing)return probing;
 const {url,key}=config();
 probing=(async()=>{
  if(!key){state='unset';return state}
  try{const r=await fetch(url+'/healthz',{...net(url),signal:AbortSignal.timeout(PROBE_MS),cache:'no-store'});const j=await r.json();state=r.ok&&j?.service==='toss-readonly'?'ready':'off'}
  catch{state='off'}
  return state;
 })().finally(()=>{probing=null;emit()});
 return probing;
}
async function read(op,args={}){
 const {url,key}=config();if(!key)throw fail('RELAY_OFF');
 const body=JSON.stringify({op,args}),ts=Date.now();
 let r;try{r=await fetch(url+'/v1/read',{...net(url),method:'POST',headers:{'Content-Type':'application/json','X-MyInvest-Ts':String(ts),'X-MyInvest-Sig':await sign(key,ts,body)},body,cache:'no-store',signal:AbortSignal.timeout(READ_MS)})}
 catch{state='off';emit();throw fail('RELAY_OFF')}
 let j=null;try{j=await r.json()}catch{}
 if(!j||j.ok!==true)throw fail(j?.code||'TOSS_UPSTREAM');
 if(state!=='ready'){state='ready';emit()}
 return j.data;
}
// 결제일에서 매매일 추정: 국내 T+2, 미국 T+1 영업일(주말만 제외, 공휴일은 반영 못함).
function tradeDay(settle,market){
 const d=new Date(settle+'T00:00:00Z');let n=market==='US'?1:2;
 while(n>0){d.setUTCDate(d.getUTCDate()-1);const w=d.getUTCDay();if(w!==0&&w!==6)n--}
 return d.toISOString().slice(0,10);
}
function fnv(s){let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h.toString(36)}
const minor=(v,cur)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<0)return null;const m=cur==='USD'?Math.round(v*100):Math.round(v);return cur==='USD'&&Math.abs(m-v*100)>1e-6?null:m};
// 토스 거래 행 → 원장 행. 결제 완료된 국내·미국 주식 매수·매도만. 토스는 거래 번호가 없어 내용으로 고정 키를 만든다.
function toLedgerRows(list,now=Date.now()){
 const out=[],count=new Map();let skipped=0;
 for(const t of Array.isArray(list)?list:[]){
  const cur=t?.currency,mk=t?.market,sym=String(t?.symbol||'');
  const ok=t&&t.settled===true&&(t.type==='BUY'||t.type==='SELL')&&((mk==='KR'&&cur==='KRW'&&/^[0-9][0-9A-Z]{5}$/.test(sym))||(mk==='US'&&cur==='USD'&&/^[A-Z][A-Z0-9.\-]{0,14}$/.test(sym)))
   &&Number.isSafeInteger(t.quantity)&&t.quantity>0&&/^\d{4}-\d\d-\d\d$/.test(t.settlementDate||'');
  const gross=ok?minor(t.amount,cur):null;
  if(!ok||!gross){skipped++;continue}
  const base=[t.settlementDate,t.at||'',sym,t.type,t.quantity,t.amount].join('|'),n=(count.get(base)||0)+1;count.set(base,n);
  const day=tradeDay(t.settlementDate,mk),[y,m,d]=day.split('-').map(Number);
  const at=Math.min(now,mk==='US'?Date.UTC(y,m-1,d,12):Date.UTC(y,m-1,d,6,30));
  const price=minor(t.price,cur),fee=minor(t.commission,cur),tax=minor(t.tax,cur);
  out.push({id:'toss:'+t.settlementDate.replace(/-/g,'')+':'+fnv(base)+':'+n,at,listingId:(mk==='US'?'US:':'KR:')+sym,currency:cur,side:t.type,quantity:t.quantity,
   priceMinor:price?String(price):null,grossMinor:String(gross),feeMinor:fee!==null?String(fee):null,taxMinor:tax!==null?String(tax):null,name:'',date:day.replace(/-/g,'')});
 }
 return {rows:out,skipped};
}
// 체결 가져오기 화면용: {from,to}(YYYY-MM-DD) → NH 조회와 같은 모양의 결과.
async function tradeExecutions({from,to}){
 try{
  const accounts=await read('accounts');let all=[],partial=false,unsettled=0;
  for(const a of accounts||[]){
   let cursor,pages=0;
   do{const r=await read('transactions',{account:a.accountSeq,from,to,limit:100,...(cursor?{cursor}:{})});
    for(const t of r?.rows||[])if(t.settled===false)unsettled++;all=all.concat(r?.rows||[]);cursor=r?.nextCursor||null;pages++}
   while(cursor&&pages<MAX_PAGES);
   if(cursor)partial=true;
  }
  const {rows,skipped}=toLedgerRows(all);
  return {success:true,schemaVersion:1,rows,skipped,partial,notices:unsettled?['미결제 '+unsettled+'건은 결제 후 저장됩니다']:[]};
 }catch(e){return {success:false,code:e.code||'TOSS_UPSTREAM',message:e.message}}
}
const fmt=(v,cur)=>typeof v!=='number'?'-':cur==='USD'?'$'+v.toLocaleString('en-US',{maximumFractionDigits:2}):Math.round(v).toLocaleString('ko-KR');
// 계좌 화면용 토스 패널: 연결 설정(이 PC에만) + 보유종목 조회(메모리에만).
function mountPanel(host){
 const doc=root.document,el=(t,txt,cls)=>{const n=doc.createElement(t);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n};
 const box=el('div',null,'toss-local');box.style.cssText='display:grid;gap:6px';
 const status=el('p','',`mini`);status.setAttribute('role','status');
 const row=el('div');row.style.cssText='display:flex;flex-wrap:wrap;gap:6px;align-items:center';
 const load=el('button','토스 보유종목 조회','btn'),connect=el('button','토스 중계 연결','btn'),setup=el('button','이 PC 연결 설정','btn ghost');row.append(connect,load,setup);
 const form=el('div');form.style.cssText='display:none;flex-wrap:wrap;gap:6px;align-items:center';const showForm=v=>{form.style.display=v?'flex':'none'};
 const url=el('input');url.placeholder=DEFAULT_URL;url.setAttribute('aria-label','중계 주소');url.style.minWidth='0';url.style.flex='1 1 180px';
 const key=el('input');key.type='password';key.autocomplete='off';key.placeholder='공유 키(RELAY_SHARED_KEY)';key.setAttribute('aria-label','공유 키');key.style.minWidth='0';key.style.flex='1 1 180px';
 const saveBtn=el('button','저장','btn'),forgetBtn=el('button','이 PC에서 지우기','btn ghost');form.append(url,key,saveBtn,forgetBtn);
 const table=el('div');table.style.overflowX='auto';
 const css=el('style','.toss-local p{margin:2px 0;font-size:12px;overflow-wrap:anywhere}.toss-local table{border-collapse:collapse;font-size:12px;min-width:100%}.toss-local th,.toss-local td{padding:3px 6px;border-top:1px solid #22304a;white-space:nowrap;text-align:right}.toss-local th:nth-child(-n+3),.toss-local td:nth-child(-n+3){text-align:left}');
 box.append(css,status,row,form,table);host.replaceChildren(box);
 const paint=()=>{const s=state;
  status.textContent=s==='ready'?'토스 중계 연결됨(이 PC). 조회 결과는 화면에만 표시하고 저장하지 않습니다. 거래내역은 거래내역 메뉴에서 원장에 저장할 수 있습니다.'
   :s==='unset'?'토스는 허용 IP로 등록된 집 PC에서만 조회됩니다. 집 PC라면 "이 PC 연결 설정"에서 중계 주소와 공유 키를 저장하세요.'
   :s==='off'?'이 기기에서는 토스 중계에 연결되지 않습니다. 토스는 집 PC에서 중계를 켜 둔 경우에만 조회되며, 저장된 토스 거래내역은 거래내역 메뉴에서 볼 수 있습니다.':'토스 중계 연결 확인 중…';
  load.disabled=s!=='ready';load.hidden=s!=='ready';connect.hidden=s==='ready'||s==='unset'};
 const off=subscribe(paint);paint();
 // 이미 허용한 PC면 바로 확인. 처음이면 '토스 중계 연결'을 누를 때 크롬이 로컬 네트워크 허용을 묻는다.
 permission().then(p=>{if(p==='granted'&&config().key)probe();else if(!config().key){state='unset';emit()}else{status.textContent='집 PC라면 "토스 중계 연결"을 누르세요. 크롬이 로컬 네트워크 접근 허용을 물으면 허용을 누르면 됩니다.'}});
 connect.addEventListener('click',()=>{status.textContent='토스 중계 연결 확인 중…';probe()});
 setup.addEventListener('click',()=>{showForm(form.style.display==='none');const c=config();url.value=c.url;key.value=''});
 saveBtn.addEventListener('click',()=>{try{setConfig({url:url.value||DEFAULT_URL,key:key.value});key.value='';showForm(false);probe()}catch(e){status.textContent=e.message}});
 forgetBtn.addEventListener('click',()=>{forget();key.value='';showForm(false);table.replaceChildren();probe()});
 load.addEventListener('click',async()=>{
  load.disabled=true;status.textContent='토스 보유종목 조회 중…';
  try{const accounts=await read('accounts');const t=el('table'),h=el('tr');
   for(const x of ['증권사','계좌','종목','수량','평균가','현재가','평가손익'])h.append(el('th',x));t.append(h);let n=0;
   for(const a of accounts||[]){const items=await read('holdings',{account:a.accountSeq});
    for(const x of items||[]){n++;const tr=el('tr'),pl=typeof x.price==='number'&&typeof x.avg==='number'&&typeof x.quantity==='number'?(x.price-x.avg)*x.quantity:null;
     for(const v of ['토스증권','…'+(a.tail||''),(x.name||'')+' '+(x.symbol||''),String(x.quantity??'-'),fmt(x.avg,x.currency),fmt(x.price,x.currency),pl===null?'-':(pl>0?'+':'')+fmt(pl,x.currency)])tr.append(el('td',v));t.append(tr)}}
   table.replaceChildren(t);status.textContent='토스 보유종목 '+n+'개 · '+new Date().toLocaleTimeString('ko-KR')+' 기준 · 화면에만 표시';
  }catch(e){status.textContent=e.message||ERR.RELAY_OFF}finally{load.disabled=state!=='ready'}
 });
 return {destroy(){off();box.remove()}};
}
const api=Object.freeze({permission,config,setConfig,forget,probe,read,state:()=>state,subscribe,sign,toLedgerRows,tradeDay,tradeExecutions,mountPanel,ERR,DEFAULT_URL});
root.MYInvestTossLocalV1=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
