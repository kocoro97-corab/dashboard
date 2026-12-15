// NH 퇴직연금 '잔고·매도' 카드형 캡처 읽기. 모든 이름·코드·숫자는 형식만 같은 가짜 값이다(실제 계좌 자료 아님).
const {test}=require('node:test');const assert=require('node:assert/strict');
const core=require('../js/external_core.js');
const {w,card,header,A,B,F,cash,instruments}=require('./fixtures/synthetic-pension-cards.cjs');
const master=core.master({schema:1,source:{name:'synthetic'},instruments});
test('카드형 화면: 머리글 없이 종목명·코드·잔고·매입가를 읽고 숫자가 서로 맞는지 확인한다',()=>{
  const data={words:[...header,...card(560,A),...card(1030,B)]};
  assert.equal(core.parse(data,'IRP',master).layoutVerified,false,'기존 표 방식은 카드형을 못 읽는다(원인 재현)');
  const r=core.parseAny(data,'IRP',master);
  assert.equal(r.layout,'card');assert.equal(r.holdings.length,2);
  assert.deepEqual(r.holdings.map(h=>[h.name,h.code,h.quantity,h.avgPrice]),[['가상테스트 반도체ETF','900010',120,12000],['가상 배당 ETF','900020',3,7000]]);
  assert.ok(r.cards.every(c=>c.status==='ok'),JSON.stringify(r.cards.map(c=>c.reasons)));
  assert.ok(r.holdings.every(h=>!h.needsReview));
  assert.equal(r.cards[0].price,10500);assert.equal(r.cards[0].value,1260000);
  assert.ok(!JSON.stringify(r).includes('000-00-000000'),'계좌번호 줄은 읽지 않는다');
});
test('펀드: 좌 단위·1,000좌 기준가는 평가금액으로 단위를 확인해 1좌 매입가로 바꾸고, 상장 종목표에 없는 코드는 붙이지 않는다',()=>{
  const r=core.parseAny({words:[...card(560,F),...cash(1050)]},'IRP',master);
  assert.equal(r.holdings.length,1);const h=r.holdings[0],m=r.cards[0];
  assert.equal(h.code,'');assert.equal(h.quantity,2000000);assert.equal(h.avgPrice,1);
  assert.equal(m.scale,1000);assert.equal(m.status,'ok');assert.equal(m.kind,'FUND');assert.equal(m.observedCode,'ZFND01');assert.equal(m.hint,null);
  assert.deepEqual(r.cash,[123456]);assert.ok(h.needsReview,'코드 없는 종목은 확인 대상');
  assert.doesNotThrow(()=>core.validate(r.holdings));
});
test('숫자가 안 맞으면(읽기 오류) 확인 필요로 표시한다',()=>{
  const bad={...A,left:['120','1,260,000원','13,000원']};// 매입가만 틀림 → 손익·수익률과 안 맞음
  const r=core.parseAny({words:card(560,bad)},'IRP',master);
  assert.equal(r.cards[0].status,'mismatch');assert.ok(r.holdings[0].needsReview);assert.match(r.cards[0].reasons.join(),/매입가/);
  const qty={...A,left:['12','1,260,000원','12,000원']};// 수량 틀림 → 평가금액과 안 맞음
  assert.match(core.parseAny({words:card(560,qty)},'IRP',master).cards[0].reasons.join(),/평가금액/);
});
test('이름이 틀리게 읽히면 코드를 추측하지 않고, 화면 코드가 종목표에 있을 때 후보만 보여 준다',()=>{
  const r=core.parseAny({words:card(560,{...A,name:'가상데스트 반도체ETF'})},'IRP',master);
  assert.equal(r.holdings[0].code,'');assert.deepEqual(r.cards[0].hint,{code:'900010',name:'가상테스트 반도체ETF'});
  assert.equal(r.regions.length,0,'화면 코드 후보가 있으면 이름 칸을 다시 읽지 않는다(빠르게)');
  const miss=core.parseAny({words:card(560,{...A,name:'가상데스트 반도체ETF',code:'900099'})},'IRP',master);
  assert.equal(miss.holdings[0].code,'');assert.equal(miss.cards[0].hint,null);assert.equal(miss.regions.length,1,'종목표에 없는 6자리 코드면 이름 칸만 다시 읽는다');
  const c=core.parseAny({words:card(560,{...A,code:'900030'})},'IRP',master);
  assert.equal(c.holdings[0].code,'');assert.equal(c.cards[0].status,'mismatch');assert.equal(c.cards[0].hint,null);
});
test('여러 장: 위·아래가 잘린 카드는 건너뛰고, 겹친 종목은 한 번만 남긴다',()=>{
  const one=core.parseAny({words:[...header,...card(560,A),...card(1030,B,),...card(1500,{...F,cut:'bottom'})]},'IRP',master);
  const two=core.parseAny({words:[...header,...card(380,{...B,cut:'top'}),...card(700,{...B}),...card(1170,F),...cash(1700)]},'IRP',master);
  assert.equal(one.skipped.bottom,1);assert.equal(two.skipped.top,1);
  const merged=core.mergeCards([...one.holdings.map((h,i)=>({holding:h,meta:one.cards[i]})),...two.holdings.map((h,i)=>({holding:h,meta:two.cards[i]}))]);
  assert.deepEqual(merged.items.map(x=>x.holding.name),['가상테스트 반도체ETF','가상 배당 ETF',F.name]);
  assert.equal(merged.duplicates.same,1);
  const diff=core.mergeCards([{holding:{...one.holdings[0]},meta:one.cards[0]},{holding:{...one.holdings[0],quantity:121},meta:{...one.cards[0],status:'ok',reasons:[]}}]);
  assert.equal(diff.items.length,1);assert.equal(diff.items[0].meta.status,'mismatch');assert.equal(diff.duplicates.differ,1);
  const prefer=core.mergeCards([{holding:{...one.holdings[0],quantity:121},meta:{...one.cards[0],status:'mismatch',reasons:['x']}},{holding:one.holdings[0],meta:one.cards[0]}]);
  assert.equal(prefer.items[0].holding.quantity,120);
});
test('표 머리글 화면은 그대로 기존 방식으로 읽는다',()=>{
  const data={words:[w('종목명',100,100,90),w('수량',500,100,60),w('평균매입가',800,100,140),w('가상 배당 ETF',100,160,200),w('5',520,160,20),w('7,000',800,160,80)]};
  const r=core.parseAny(data,'ISA',master);assert.notEqual(r.layout,'card');assert.equal(r.holdings.length,1);assert.equal(r.holdings[0].code,'900020');
});
test('값 형식: 부호·쉼표·소수·단위만 받는다',()=>{
  assert.deepEqual(core.cardValue('-1,234원'),{n:-1234,unit:'원',step:1});assert.deepEqual(core.cardValue('1,368.26원'),{n:1368.26,unit:'원',step:0.01});
  assert.deepEqual(core.cardValue('−3.5%'),{n:-3.5,unit:'%',step:0.1});assert.equal(core.cardValue('000-00-000000'),null);assert.equal(core.cardValue('12a'),null);
});
test('검토 지적: 수량·매입가 한 자리 오독은 숫자 확인에서 잡힌다',()=>{
  const big={...A,left:['1,001','10,500,000원','12,000원'],right:['-1,500,000원','-12.50%','10,500원']};// 실제 1,000주
  assert.equal(core.parseAny({words:card(560,big)},'IRP',master).cards[0].status,'mismatch');
  const avg={...A,left:['120','1,260,000원','12,010원']};// 실제 12,000원
  const m=core.parseAny({words:card(560,avg)},'IRP',master).cards[0];
  assert.equal(m.status,'mismatch');assert.match(m.reasons.join(),/매입가/);
  // 맞는 값은 그대로 통과
  assert.equal(core.parseAny({words:card(560,{...A,left:['1,000','10,500,000원','12,000원'],right:['-1,500,000원','-12.50%','10,500원']})},'IRP',master).cards[0].status,'ok');
});
test('검토 지적: 영문·숫자 6자로 시작하는 종목명을 코드 줄로 보지 않는다',()=>{
  const m2=core.master({schema:1,source:{name:'synthetic'},instruments:[...instruments,{name:'TEST20 가상',code:'900050',type:'ETF'}]});
  const C={...A,name:'TEST20 가상',code:'900050'};
  const r=core.parseAny({words:[...card(560,B),...card(1030,C)]},'IRP',m2);
  assert.equal(r.holdings.length,2);assert.deepEqual(r.holdings.map(h=>h.code),['900020','900050']);assert.deepEqual(r.skipped,{top:0,bottom:0});
});
test('검토 지적: 세 장을 합칠 때 한 번 달랐던 종목은 뒤에 같은 값이 와도 확인 필요로 남는다',()=>{
  const r=core.parseAny({words:card(560,A)},'IRP',master),h=r.holdings[0],ok={...r.cards[0],status:'ok',reasons:[]};
  const m=core.mergeCards([{holding:{...h,quantity:120},meta:ok},{holding:{...h,quantity:121},meta:ok},{holding:{...h,quantity:120},meta:ok}]);
  assert.equal(m.items.length,1);assert.equal(m.items[0].meta.status,'mismatch');assert.ok(m.items[0].holding.needsReview);
  assert.equal(m.items[0].meta.reasons.filter(x=>/두 캡처/.test(x)).length,1);
});
test('검토 지적: 60자 넘는 두 줄 펀드 이름도 버리지 않고 앞 60자로 넣는다',()=>{
  const long={...F,name:'가'.repeat(30)+' '+'나'.repeat(40)};
  const r=core.parseAny({words:card(560,long)},'IRP',master);
  assert.equal(r.holdings.length,1);assert.ok(r.holdings[0].name.length<=60&&r.holdings[0].name.length>=50);assert.doesNotThrow(()=>core.validate(r.holdings));
  assert.match(r.warnings.join(),/60자/);
});
test('검토 지적: 예전 업로드 경로는 숫자 확인이 안 된 카드를 넣지 않는다',()=>{
  const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','js/external_accounts.js'),'utf8');
  const m=/function extLegacyCards\(result\)\{[\s\S]*?\n\}\n/.exec(src);assert.ok(m);
  const extLegacyCards=new Function(m[0]+';return extLegacyCards')();
  const bad={...A,left:['120','1,260,000원','13,000원']};
  const r=extLegacyCards(core.parseAny({words:[...card(560,bad),...card(1030,B)]},'IRP',master));
  assert.deepEqual(r.holdings.map(h=>h.code),['900020']);assert.match(r.warnings.join(),/등록 화면/);
  assert.equal(require('node:assert').ok(src.split('extLegacyCards(ExternalCore.parseAny').length===3),undefined);
});
