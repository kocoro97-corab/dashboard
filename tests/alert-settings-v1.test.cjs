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
