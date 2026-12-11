'use strict';
// A01 NH_CONTRACT_NAME: sanitized contract-identity diagnostic and code/expiry-month consistency.
// The name check is not relaxed. Synthetic NH responses only.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function setup(){
  const cache=new Map();
  const ctx=vm.createContext({Date,JSON,CacheService:{getScriptCache:()=>({get:k=>cache.get(k)??null,put:(k,v)=>cache.set(k,v)})},
    Utilities:{formatDate:()=> '20261211'},Logger:{log(m){ctx.logged=m}}});
  vm.runInContext(fs.readFileSync('gas/Nhplug.gs','utf8'),ctx);
  ctx.nhFutObserved_=()=>Date.now()-30000;ctx.nhFailure_=code=>Object.assign(Error(code),{code});
  return {ctx,cache};
}
const out=o=>({prpr:'400',vrss:'1',sign:'2',iem_cd:'A0173000',iem_nm:'코스피200 F 202703',last_tr_date:'20270311',acml_vol:'1',acml_tr_pbmn:'1',bsop_hour:'153000',...o});
const fresh=(e,o,code='A0173000',prefix='A01')=>{e.ctx.nhCall_=()=>({http:200,body:{Output_0:out(o)}});return e.ctx.nhFutQuoteFresh_(prefix,code)};
const diag=(e,code='A0173000')=>JSON.parse(e.cache.get('nhq_diag_v1_'+code));

test('a consistent KOSPI200 March 2027 contract passes and records all checks true',()=>{
  const e=setup(),q=fresh(e,{});assert.equal(q.contractVerified,true);assert.equal(q.product,'KOSPI200_FUTURE');
  const d=diag(e);assert.deepEqual([d.codeOk,d.nameOk,d.monthOk,d.expiry,d.code],[true,true,true,'20270311','A0173000']);
});
test('the name check is not relaxed: an unrecognised name still fails and the diagnostic shows why',()=>{
  for(const name of ['F 202703','KOSPI 선물 2703','코스닥150 F 202703','미니코스피 F 202703']){
    const e=setup();assert.throws(()=>fresh(e,{iem_nm:name}),/NH_CONTRACT_NAME/);
    const d=diag(e);assert.equal(d.nameOk,false);assert.equal(d.codeOk,true);assert.equal(d.monthOk,true);assert.equal(d.name,name.replace(/[^가-힣A-Za-z0-9]/g,''));
  }
});
test('expiry month or year that disagrees with the code is refused',()=>{
  for(const last_tr_date of ['20270610','20280309','20261210']){
    const e=setup();assert.throws(()=>fresh(e,{last_tr_date}),/NH_CONTRACT_EXPIRY/);assert.equal(diag(e).monthOk,false);
  }
  const e=setup();assert.throws(()=>fresh(e,{iem_cd:'A0176000'}),/NH_CONTRACT_CODE/);assert.equal(diag(e).codeOk,false);assert.equal(diag(e).returnedCode,'A0176000');
});
test('A06 March and December (C) codes map to their expiry month; October expiry for a C code fails',()=>{
  const e=setup();const q=fresh(e,{iem_cd:'A0673000',iem_nm:'코스닥150 F 202703'},'A0673000','A06');assert.equal(q.product,'KOSDAQ150_FUTURE');
  const c=setup();assert.equal(fresh(c,{iem_cd:'A067C000',iem_nm:'코스닥150 F 202712',last_tr_date:'20271209'},'A067C000','A06').expiry,'20271209');
  const m=setup();assert.throws(()=>fresh(m,{iem_cd:'A067C000',iem_nm:'코스닥150 F 202712',last_tr_date:'20271014'},'A067C000','A06'),/NH_CONTRACT_EXPIRY/);
});
test('diagnostic holds only public contract fields, sanitized and bounded',()=>{
  const e=setup();assert.throws(()=>fresh(e,{iem_nm:'<script>x</script>'+'가'.repeat(80)}),/NH_CONTRACT_NAME/);
  const d=diag(e);assert.deepEqual(Object.keys(d).sort(),['at','code','codeOk','expiry','monthOk','name','nameOk','returnedCode']);
  assert.ok(d.name.length<=32&&/^[가-힣A-Za-z0-9]*$/.test(d.name));
  const src=fs.readFileSync('gas/Nhplug.gs','utf8');const fn=src.slice(src.indexOf('function nhFutDiagRecord_'),src.indexOf('function nhFutDiag()'));
  assert.ok(!/acct|token|sessionUser|holding|Properties|cano/i.test(fn));
});
test('editor function nhFutDiag logs the stored diagnostics',()=>{
  const e=setup();e.ctx.nhFutCode_=p=>p+'73000';try{fresh(e,{iem_nm:'X'})}catch(x){}
  e.ctx.nhFutDiag();assert.match(e.ctx.logged,/^NH_FUT_DIAG \/ A0173000 \{.*"nameOk":false/);assert.match(e.ctx.logged,/A0673000 none/);
});
test('A01 short NH name (선물 YYMM월(kp)) is accepted only when YYMM equals the verified expiry',()=>{
  for(const name of ['선물 2703월(kp)','선물2703월kp','선물 2703월(KP)','선물 2703월[kp]']){const e=setup();assert.equal(fresh(e,{iem_nm:name}).contractVerified,true,name);assert.equal(diag(e).nameOk,true)}
  for(const name of ['선물 2706월(kp)','선물 2603월(kp)','선물 2703월(kq)','선물 2703월','미니선물 2703월(kp)','선물 2703월(kp) 야간','옵션 2703월(kp)','2703월(kp)','선물 2703월(kp','선물 2703월kp)','선물 2703월[kp','선물 2703월kp]','선물 2703월(kp]','선물 2703월[kp)','선물 2703월((kp))','선물 2703월{kp}']){
    const e=setup();assert.throws(()=>fresh(e,{iem_nm:name}),/NH_CONTRACT_NAME/,name);assert.equal(diag(e).nameOk,false);
  }
  // A06 never accepts the short KOSPI form; A01 short form still needs the A01 code and month checks.
  const k=setup();assert.throws(()=>fresh(k,{iem_cd:'A0673000',iem_nm:'선물 2703월(kp)'},'A0673000','A06'),/NH_CONTRACT_NAME/);
  const w=setup();assert.throws(()=>fresh(w,{iem_nm:'선물 2703월(kp)',last_tr_date:'20270610'}),/NH_CONTRACT/);
  const c=setup();assert.throws(()=>fresh(c,{iem_nm:'선물 2703월(kp)',iem_cd:'A0176000'}),/NH_CONTRACT_CODE/);
});
test('NH_NO_PRICE records only field presence and value class, never values or response text',()=>{
  const nop=(e,code='A0173000')=>JSON.parse(e.cache.get('nhq_nop_v1_'+code));
  const cases=[
    [{prpr:'0'},{prpr:'s:zero'}],
    [{prpr:'-412.35'},{prpr:'s:neg'}],
    [{prpr:'abc'},{prpr:'s:text3'}],
    [{prpr:'',vrss:''},{prpr:'s:empty',vrss:'s:empty'}],
    [{prpr:'412.35',sign:'X',vrss:null,sdpr:undefined},{prpr:'s:pos',sign:'s:text1',signKnown:false,vrss:'null',sdpr:'absent'}],
  ];
  for(const [o,want] of cases){
    const e=setup();const src={...o};for(const k of Object.keys(src))if(src[k]===undefined)delete src[k];
    e.ctx.nhCall_=()=>{const b=out(src);for(const k of Object.keys(o))if(o[k]===undefined)delete b[k];return {http:200,body:{Output_0:b}}};
    assert.throws(()=>e.ctx.nhFutQuoteFresh_('A01','A0173000'),/NH_NO_PRICE/);
    const d=nop(e);for(const [k,v] of Object.entries(want))assert.equal(d.f[k],v,JSON.stringify(o)+' '+k);
    const text=e.cache.get('nhq_nop_v1_A0173000');
    for(const secret of ['412.35','412','abc','코스피200','202703','20270311','153000'])assert.ok(!text.includes(secret),secret+' leaked: '+text);
    assert.equal(e.cache.has('nhq_diag_v1_A0173000'),false,'name diagnostics are not written for a price failure');
  }
  // Sign values are classified, not stored; A06 records under its own key.
  const e=setup();e.ctx.nhCall_=()=>({http:200,body:{Output_0:out({prpr:'0',iem_cd:'A0673000',iem_nm:'코스닥150 F'})}});
  assert.throws(()=>e.ctx.nhFutQuoteFresh_('A06','A0673000'),/NH_NO_PRICE/);
  const d=nop(e,'A0673000');assert.equal(d.f.signKnown,true);assert.equal(d.f.codeOk,true);assert.equal(d.f.o1,'absent');
  e.ctx.nhFutCode_=p=>p+'73000';e.ctx.nhFutDiag();assert.match(e.ctx.logged,/A0673000 none noPrice=\{.*"prpr":"s:zero"/);
  // Successful quotes never write the no-price key and still pass every unchanged check.
  const ok=setup();assert.equal(fresh(ok,{}).contractVerified,true);assert.equal(ok.cache.has('nhq_nop_v1_A0173000'),false);
});
