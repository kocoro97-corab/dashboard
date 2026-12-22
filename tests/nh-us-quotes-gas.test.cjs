'use strict';
// NH 미국 종목 예비 시세(TEST GAS). 합성 응답만. 실제 NH 응답은 반영 뒤 소유자 로그인으로 확인해야 한다.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8'),plain=x=>JSON.parse(JSON.stringify(x));
const ROWS={AAPL:{gic:'G-AAPL',symbol:'AAPL',isin:'US0000000001',exchange:'NASDAQ',currency:'USD'},'BRK/B':{gic:'G-BRKB',symbol:'BRK/B',isin:'US0000000002',exchange:'NYSE',currency:'USD'}};
function service(reply,{admin=true,reference=null}={}){
  const calls=[],refs=[],store=new Map();
  const ctx=vm.createContext({Date,verifyAdmin:t=>admin&&t==='T',jsonResponse:x=>x,
    nhCall_:(p,i)=>{calls.push({p,i:plain(i)});return reply(p,i)},
    nhForeignReferenceV2_:codes=>{refs.push([...codes]);if(reference)return reference(codes);return {resolve:(c,cur)=>{if(cur!=='USD'||!ROWS[c])throw Error('NOT_FOUND');return {row:ROWS[c]}}}},
    CacheService:{getScriptCache:()=>({get:k=>store.get(k)??null,put:(k,v,ttl)=>{assert.ok(ttl<=21600);store.set(k,v)}})},
    Utilities:{formatDate:()=>'20261222',parseDate:d=>new Date(d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6,8)+'T12:00:00-05:00')}});
  vm.runInContext(read('gas/NhUsQuotesV2.gs'),ctx);
  return {quotes:(...a)=>plain(ctx.handleNhUsQuotesV2_(...a)),daily:(...a)=>plain(ctx.handleNhUsDailyV2_(...a)),calls,refs,store,ctx};
}
const cur=(o={})=>({http:200,body:{rsp_cd:'00000',Output_0:{iem_cd:'AAPL',currency_unit:'USD',trdprc:'202.5',hst_trdprc:'200',trade_date:'20261222',quote_time:'101500',...o}}});
test('현재가: 조회 경로 하나만 쓰고 가격·전일 종가·뉴욕 시각을 돌려준다',()=>{
  const s=service(()=>cur()),r=s.quotes('T',['AAPL']);
  assert.deepEqual(r,{success:true,prices:{AAPL:{price:202.5,prev:200,currency:'USD',exchange:'NASDAQ',observedAt:'2026-12-22T15:15:00.000Z'}},errors:{},source:'NH'});
  assert.deepEqual(s.calls,[{p:'/gbstock/quote/v1/current',i:{iem_cd:'AAPL'}}]);
  s.quotes('T',['AAPL']);assert.equal(s.refs.length,1,'종목 확인 결과는 저장해 다시 받지 않는다');
  assert.ok(![...s.store.values()].some(v=>/price|token/i.test(v)),'저장에는 공개 종목 정보만');
});
test('주식 종류 구분자(BRK-B)는 거래소 표기로 찾는다',()=>{
  const s=service((p,i)=>cur({iem_cd:i.iem_cd})),r=s.quotes('T',['BRK-B']);assert.equal(r.prices['BRK-B'].price,202.5);assert.equal(s.calls[0].i.iem_cd,'BRK/B');
});
test('소유자만, 종목 수·형식 제한이 있고 막히면 NH를 부르지 않는다',()=>{
  const s=service(()=>cur());assert.equal(s.quotes('X',['AAPL']).code,'NH_US_OWNER_ONLY');assert.equal(s.daily('X',['AAPL']).code,'NH_US_OWNER_ONLY');
  for(const bad of [[],null,['aapl'],['005930'],['AAPL','AAPL'],['A','B','C','D','E','F'],[1]])assert.equal(s.quotes('T',bad).code,'INVALID_CODES',JSON.stringify(bad));
  assert.equal(s.daily('T',['AAPL','MSFT']).code,'INVALID_CODES');assert.equal(s.calls.length,0);assert.equal(s.refs.length,0);
});
test('값이 이상하면 0이 아니라 오류 코드로 주고 비밀값은 새지 않는다',()=>{
  const one=reply=>service(reply).quotes('T',['AAPL']);
  const err=(reply,code)=>{const r=one(reply);assert.deepEqual(r.prices,{},code);assert.equal(r.errors.AAPL,code)};
  err(()=>cur({iem_cd:'MSFT'}),'NH_SYMBOL_MISMATCH');err(()=>cur({currency_unit:'HKD'}),'NH_CURRENCY_MISMATCH');err(()=>cur({trdprc:'0'}),'NH_NO_PRICE');err(()=>cur({hst_trdprc:''}),'NH_NO_PRICE');
  err(()=>({http:500,body:{}}),'NH_HTTP');err(()=>({http:200,body:{rsp_cd:'99999'}}),'NH_RSP');err(()=>({http:200,body:{rsp_cd:'PARSE'}}),'GAS_UPSTREAM_JSON');
  err(()=>{throw Error('oauth token https://x?appkey=SECRET')},'GAS_TOKEN');err(()=>{throw Error('socket SECRET')},'GAS_UPSTREAM');
  assert.ok(!JSON.stringify(one(()=>{throw Error('SECRET')})).includes('SECRET'));
  assert.equal(service(()=>cur()).quotes('T',['ZZZZ']).errors.ZZZZ,'NH_IDENTITY_UNVERIFIED');
  const down=service(()=>cur(),{reference:()=>{throw Object.assign(Error('x'),{safeCode:'NH_REFERENCE_HTTP'})}});assert.equal(down.quotes('T',['AAPL']).errors.AAPL,'NH_REFERENCE_HTTP');assert.equal(down.calls.length,0);
  assert.equal(one(()=>cur({quote_time:'9'})).prices.AAPL.observedAt,null,'시각을 모르면 비운다');
});
test('일봉: 기간 조회 경로만, 잘못된 봉 제거·날짜순·개수 제한',()=>{
  const bar=(d,c,o={})=>({trade_date:d,open_prc:String(c),high:String(c+2),low:String(c-2),close_prc:String(c+1),movolume:'10',...o});
  const s=service(()=>({http:200,body:{rsp_cd:'00000',Output_0:{iem_cd:'AAPL'},Output_1:[bar('20261222',12),bar('20261221',11),bar('20261221',11),bar('x',1),bar('20261218',10,{low:'0'}),bar('20261217',10,{high:'1'})]}}));
  const r=s.daily('T',['AAPL'],260);assert.deepEqual(r.series.AAPL,[['2026-12-21',11,13,9,12,10],['2026-12-22',12,14,10,13,10]]);assert.equal(r.adjusted,null);
  assert.equal(s.calls[0].p,'/gbstock/quote/v1/period');assert.equal(s.calls[0].i.count,'0260');assert.equal(s.calls[0].i.end_dt,'20261222');
  const wrong=service(()=>({http:200,body:{rsp_cd:'0',Output_0:{iem_cd:'MSFT'},Output_1:[]}}));assert.equal(wrong.daily('T',['AAPL']).errors.AAPL,'NH_SYMBOL_MISMATCH');
  const none=service(()=>({http:200,body:{rsp_cd:'0',Output_0:{iem_cd:'AAPL'}}}));assert.equal(none.daily('T',['AAPL']).errors.AAPL,'NH_NO_ROWS');
});
test('게이트웨이는 조회 경로로만 등록하고 주문 경로가 없다',()=>{
  const gw=read('gas/NhGatewayV2.gs'),sec=read('gas/Security.gs'),src=read('gas/NhUsQuotesV2.gs');
  assert.ok(gw.includes("[api,'/gbstock/quote/v1/period','post','inquiry'],"));
  for(const f of ['handleNhUsQuotesV2_(body.token,body.codes)','handleNhUsDailyV2_(body.token,body.codes,body.days)'])assert.ok(sec.includes(f));
  assert.deepEqual([...src.matchAll(/nhCall_\('([^']+)'/g)].map(m=>m[1]).sort(),['/gbstock/quote/v1/current','/gbstock/quote/v1/period']);
});
