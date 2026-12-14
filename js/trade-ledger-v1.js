(function(root){
'use strict';
/* User-scoped trade ledger client for reviewed broker files.
 * Saves only rows the official-file review passed, after an explicit second
 * click, in revision-checked chunks. Reads stay in memory only. No orders. */
const CHUNK=150,ALL_TTL=60000;
const listeners=new Set();
let cache=null;
// auth.js declares LS with const (global lexical scope, not a window property), so use the bare name.
const token=()=>{try{return typeof LS==='function'?LS('invest_session_token'):typeof root.LS==='function'?root.LS('invest_session_token'):null}catch{return null}};
async function call(action,extra){
 if(!token())throw Error('로그인이 필요합니다.');
 const post=typeof extPost==='function'?extPost:root.extPost;
 if(typeof post!=='function')throw Error('원장 연결 모듈이 없습니다.');
 return post(action,extra||{});
}
function notify(){cache=null;for(const f of [...listeners]){try{f()}catch{}}}
const source=Object.freeze({
 currentKey(){return token()?'trade-ledger-v1':null},
 subscribe(f){if(typeof f!=='function')return()=>{};listeners.add(f);return()=>listeners.delete(f)},
 // Server and browser clocks differ by seconds; the history view checks asOf
 // and expiresAt against the browser clock, so keep the 30s window but anchor it here.
 async read(query){const v=await call('tradeLedgerRead',query);if(v?.status==='ready'&&Number.isSafeInteger(v.asOf)&&Number.isSafeInteger(v.expiresAt)){const now=Date.now(),span=Math.max(1000,Math.min(30000,v.expiresAt-v.asOf));return {...v,asOf:now,expiresAt:now+span}}return v}
});
if(!root.MYInvestTradeHistorySourceV1)root.MYInvestTradeHistorySourceV1=source;

// Rows the review accepted: no format errors, no correction rows (not applied yet).
function savable(result){
 const out=[];let invalid=0,corrections=0;
 for(const item of result?.items||[]){
  if(item.status==='invalid'||item.errors?.length){invalid++;continue}
  const n=item.normalized;if(!n){invalid++;continue}
  if(n.correctionId){corrections++;continue}
  out.push({id:n.id,at:n.at,listingId:n.listingId,currency:n.currency,side:n.side,quantity:n.quantity,priceMinor:n.priceMinor??null,grossMinor:n.grossMinor,feeMinor:n.feeMinor??null,taxMinor:n.taxMinor??null});
 }
 return {rows:out,invalid,corrections};
}
// 같은 계좌의 같은 거래가 여러 경로(증권사 조회 API·파일 업로드·캡처 이미지)로 두 번 저장되지 않게 한다.
// 체결 id 접두어로 증권사·계좌(장부)와 경로를 가르고, 장부가 같고 경로가 다른 기존 행과
// (KST 날짜, 종목, 매수/매도) 묶음 단위로 비교한다. 수량 합이 같고 금액 차이가 1% 이내면 이미 있는 거래로 보고 건너뛰고,
// 수량이 다르면 자동으로 고르지 않고 "확인 필요"로 남긴다(저장하지 않음). 표준 형식 파일(계좌 불명)은 비교하지 않는다.
// 접두어: nh{f|i|m}:{gen|isa|irp}: = NH 장부(파일·이미지·직접 입력), x{f|i|m}:{계좌키}: = 그 밖의 계좌(연금저축·다른 증권사 등, 계좌 목록의 id).
const KIND={f:'file',i:'image',m:'manual'};
function bookOf(id){const s=String(id||'');let m=/^nh([fim]):(gen|isa|irp):/.exec(s);if(m)return {book:'nh-'+m[2],kind:KIND[m[1]]};m=/^x([fim]):([A-Za-z0-9-]{1,64}):/.exec(s);if(m)return {book:'x-'+m[2],kind:KIND[m[1]]};if(/^(nh|nhus):/.test(s))return {book:'nh-gen',kind:'api'};if(/^toss:/.test(s))return {book:'toss',kind:'api'};m=/^toss([fim]):/.exec(s);if(m)return {book:'toss',kind:KIND[m[1]]};return null}
const dayKst=at=>new Date(at+9*3600000).toISOString().slice(0,10);
function crossDedupe(rows,existing){
 const groups=new Map(),key=(b,r)=>b.book+'|'+dayKst(r.at)+'|'+r.listingId+'|'+r.side;
 const add=(map,r,tag)=>{const b=bookOf(r?.id);if(!b||!Number.isSafeInteger(r.at))return null;const k=key(b,r)+'|'+tag+b.kind;const g=map.get(k)||{qty:0,gross:0n,rows:[]};g.qty+=Number(r.quantity)||0;try{g.gross+=BigInt(r.grossMinor||0)}catch{}g.rows.push(r);map.set(k,g);return k};
 for(const r of Array.isArray(existing)?existing:[])add(groups,r,'old:');
 const incoming=new Map(),keep=[],dup=[],conflicts=[],status=new Map();
 for(const r of rows){const k=add(incoming,r,'new:');if(!k)keep.push(r)}
 for(const [k,g] of incoming){
  const [book,day,listing,side,tagKind]=k.split('|'),kind=tagKind.slice(4),other=['api','file','image','manual'].filter(x=>x!==kind).map(x=>groups.get([book,day,listing,side].join('|')+'|old:'+x)).find(Boolean);
  if(!other){keep.push(...g.rows);continue}
  const diff=g.gross>other.gross?g.gross-other.gross:other.gross-g.gross,tol=other.gross/100n>1n?other.gross/100n:1n;
  if(g.qty===other.qty&&diff<=tol){dup.push(...g.rows);for(const r of g.rows)status.set(r,{kind:'dup'})}
  else{conflicts.push({book,day,listingId:listing,side,qty:g.qty,existingQty:other.qty,rows:g.rows.length});for(const r of g.rows)status.set(r,{kind:'conflict',qty:g.qty,existingQty:other.qty})}
 }
 const order=new Map(rows.map((r,i)=>[r,i]));keep.sort((a,b)=>order.get(a)-order.get(b));
 return {rows:keep,duplicates:dup.length,conflicts,status};
}
async function state(){return call('tradeLedgerState')}
// options.force: 사용자가 "그래도 저장"을 고른 체결 id. 다른 경로 중복 비교를 건너뛴다(같은 체결번호는 서버가 여전히 건너뜀).
async function save(rows,progress,options={}){
 if(!Array.isArray(rows)||!rows.length)throw Error('저장할 행이 없습니다.');
 const force=new Set(options.force||[]),forced=rows.filter(r=>force.has(r.id));rows=rows.filter(r=>!force.has(r.id));
 // 다른 경로로 이미 저장된 같은 거래는 건너뛴다(원장 최근 5,000건 기준).
 let cross={rows,duplicates:0,conflicts:[]};
 if(rows.some(r=>bookOf(r.id))){const all=await trades();cross=crossDedupe(rows,all.trades)}
 rows=[...cross.rows,...forced];
 const result={added:0,skipped:0,imports:[],crossSkipped:cross.duplicates,conflicts:cross.conflicts};
 if(!rows.length)return result;
 let rev=(await state()).revision;
 try{
  for(let i=0;i<rows.length;i+=CHUNK){
   const r=await call('tradeLedgerSave',{trades:rows.slice(i,i+CHUNK),expectedRevision:rev,confirmReplace:true});
   rev=r.revision;result.added+=r.added;result.skipped+=r.skipped;if(r.importId)result.imports.push(r.importId);
   if(typeof progress==='function')progress(Math.min(rows.length,i+CHUNK),rows.length);
  }
 }finally{notify()}
 // 저장한 국내 매매의 그날 장중 흐름을 1년 보관하도록 고정(공개 종목 코드·날짜만 보냄, 실패해도 저장 결과와 무관).
 try{root.MYInvestStockStoreV1?.shared?.pinTrades?.(rows)?.catch?.(()=>{})}catch{}
 return result;
}
async function undo(importId){
 const rev=(await state()).revision;
 try{return await call('tradeLedgerUndo',{importId,expectedRevision:rev,confirmReplace:true})}finally{notify()}
}
// Whole ledger (recent 5,000) for in-browser analysis; memory only, short TTL.
async function trades({force=false}={}){
 const t=token();if(!force&&cache&&cache.token===t&&cache.until>Date.now())return cache.value;
 const v=await call('tradeLedgerAll');if(!Array.isArray(v?.trades))throw Error('원장 형식 오류');
 if(token()!==t)throw Error('세션이 변경됐습니다.');
 cache={token:t,until:Date.now()+ALL_TTL,value:v};return v;
}

const CSS='.tlg-box{margin-top:8px;border:1px solid #2c3a52;border-radius:8px;padding:8px 10px;min-width:0}.tlg-box h4{margin:0 0 4px;font-size:13px}.tlg-box p{margin:4px 0;font-size:12px;overflow-wrap:anywhere}.tlg-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.tlg-box button.warn{border-color:#c98a2b}.tlg-list{display:grid;gap:4px;margin-top:6px;font-size:12px}.tlg-list div{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;justify-content:space-between;border-top:1px solid #22304a;padding-top:4px}.tlg-list span{overflow-wrap:anywhere;min-width:0}';
const kst=iso=>{const t=Date.parse(iso);return Number.isFinite(t)?new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'-'};
function el(doc,t,c,x){const e=doc.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
const crossText=r=>(r.crossSkipped?' · 다른 경로(증권사 조회/파일/이미지)에 이미 있는 거래 '+r.crossSkipped+'행 건너뜀':'')+(r.conflicts?.length?' · 수량이 달라 저장하지 않은 묶음 '+r.conflicts.length+'개('+r.conflicts.slice(0,3).map(c=>c.day+' '+c.listingId.replace(/^(KR|US):/,'')+' '+(c.side==='BUY'?'매수':'매도')+' '+c.qty+'주/기존 '+c.existingQty+'주').join(', ')+') 확인 필요':'');
const message=e=>String(e?.message||'').slice(0,120)||'원장 처리 실패';

// Save card under a reviewed file. valid() says the preview still belongs to this session.
function mountSave(host,result,{valid=()=>true,onSaved}={}){
 const doc=host.ownerDocument,box=el(doc,'section','tlg-box'),style=el(doc,'style');style.textContent=CSS;
 const {rows,invalid,corrections}=savable(result);
 const info=el(doc,'p',null,'원장 저장 가능 '+rows.length+'행'+(invalid?' · 형식 오류 '+invalid+'행 제외':'')+(corrections?' · 정정 행 '+corrections+'행 제외':'')+' · 같은 체결번호는 건너뜁니다.');
 const button=el(doc,'button',null,'원장에 저장'),cancel=el(doc,'button',null,'취소'),status=el(doc,'p');status.setAttribute('role','status');
 button.type=cancel.type='button';cancel.hidden=true;button.disabled=!rows.length;
 const line=el(doc,'div','tlg-row');line.append(button,cancel);
 box.append(style,el(doc,'h4',null,'체결 원장 저장'),info,line,status,el(doc,'p',null,'원장은 로그인한 사용자별로 서버에 저장되며 업로드 단위로 되돌릴 수 있습니다. 계좌번호·비밀번호는 저장하지 않습니다.'));
 let armed=false,busy=false;
 const reset=()=>{armed=false;button.textContent='원장에 저장';button.classList.remove('warn');cancel.hidden=true};
 cancel.addEventListener('click',()=>{if(!busy){reset();status.textContent='저장을 취소했습니다.'}});
 button.addEventListener('click',async()=>{
  if(busy||!rows.length)return;
  if(!valid()){status.textContent='검토본이 만료됐습니다. 파일을 다시 검토하세요.';button.disabled=true;return}
  if(!armed){armed=true;button.textContent='저장 확인 ('+rows.length+'행)';button.classList.add('warn');cancel.hidden=false;status.textContent='파일의 계좌·기간이 맞는지 확인한 뒤 한 번 더 누르세요.';return}
  busy=true;button.disabled=true;cancel.hidden=true;status.textContent='원장 저장 중…';
  try{
   const r=await save(rows,(done,total)=>{status.textContent='원장 저장 중… '+done+'/'+total+'행'});
   status.textContent='저장 완료 · 추가 '+r.added+'행 · 중복 건너뜀 '+r.skipped+'행'+crossText(r);button.textContent='저장됨';
   if(typeof onSaved==='function')onSaved(r);
  }catch(e){reset();button.disabled=false;status.textContent='저장 실패 · '+message(e)+' · 일부 묶음이 저장됐을 수 있으니 업로드 기록을 확인하세요.'}
  finally{busy=false}
 });
 host.append(box);
 return {destroy(){box.remove()}};
}

// Upload history with whole-import undo.
function mountPanel(host,{enabled=()=>true}={}){
 const doc=host.ownerDocument,box=el(doc,'section','tlg-box'),style=el(doc,'style');style.textContent=CSS;
 const load=el(doc,'button',null,'원장 업로드 기록'),status=el(doc,'p'),list=el(doc,'div','tlg-list');load.type='button';status.setAttribute('role','status');
 box.append(style,el(doc,'h4',null,'체결 원장 관리'),el(doc,'div','tlg-row'),status,list);box.children[2].append(load);
 status.textContent='저장된 원장의 업로드 기록(최근 10건)을 확인하고 잘못 올린 파일은 통째로 되돌릴 수 있습니다.';
 let serial=0,closed=false;
 async function refresh(){
  if(closed||!enabled())return;const ticket=++serial;status.textContent='기록 조회 중…';list.replaceChildren();
  try{
   const s=await state();if(closed||ticket!==serial)return;
   status.textContent='원장 전체 '+s.total+'건 · 업로드 '+s.imports.length+'회 표시';
   for(const x of s.imports){
    const row=el(doc,'div'),undoButton=el(doc,'button',null,'되돌리기');undoButton.type='button';let armed=false;
    row.append(el(doc,'span',null,kst(x.importedAt)+' · '+x.count+'건'),undoButton);
    undoButton.addEventListener('click',async()=>{
     if(!armed){armed=true;undoButton.textContent='삭제 확인 ('+x.count+'건)';undoButton.classList.add('warn');return}
     undoButton.disabled=true;status.textContent='되돌리는 중…';
     try{const r=await undo(x.importId);status.textContent='되돌림 완료 · '+r.removed+'건 삭제'}catch(e){status.textContent='되돌리기 실패 · '+message(e);undoButton.disabled=false}
    });
    list.append(row);
   }
  }catch(e){if(!closed&&ticket===serial)status.textContent='기록 조회 실패 · '+message(e)}
 }
 load.addEventListener('click',refresh);
 const off=source.subscribe(()=>{if(list.childElementCount)refresh()});
 host.append(box);
 return {refresh,destroy(){closed=true;serial++;off();box.remove()}};
}

root.MYInvestTradeLedgerV1=Object.freeze({source,savable,state,save,undo,trades,mountSave,mountPanel,CHUNK,crossDedupe,bookOf,crossText});
})(globalThis);
