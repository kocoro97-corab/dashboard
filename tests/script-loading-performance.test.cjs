'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync('index.html','utf8');
const external=fs.readFileSync('js/external_accounts.js','utf8');
const presentation=fs.readFileSync('js/dashboard-presentation.js','utf8');
test('all first-party classic scripts are deferred and retain dependency order',()=>{
 const tags=[...html.matchAll(/<script\b[^>]*\bsrc="(js\/[^"]+)"[^>]*><\/script>/g)];
 assert.ok(tags.length>=60,'expected all dashboard modules');
 for(const tag of tags){
  assert.match(tag[0],/\bdefer\b/,'first-party execution must be deferred: '+tag[1]);
  assert.doesNotMatch(tag[0],/\basync\b/,'first-party execution order must remain: '+tag[1]);
 }
 const required=['js/transport.js','js/auth.js','js/data.js','js/invest-workflow.js',
 'js/exchange-session-proof.js','js/sector-cache-rotation-bridge.js','js/page-sectors.js',
 'js/cached-strategy-bridge.js','js/analysis-integration-panel-v1.js',
 'js/page-strategy.js','js/app-shell.js','js/init.js'];
 const positions=required.map(s=>html.indexOf('src="'+s+'?'));
 assert.ok(positions.every((v,i)=>v>=0&&(i===0||v>positions[i-1])),
  'ordered dependencies must remain unchanged');
});
test('OCR engine is lazy, same-origin only and shared by every OCR caller',()=>{
 const engine=fs.readFileSync('js/ocr-engine-v1.js','utf8');
 const tradeImage=fs.readFileSync('js/trade-image-v1.js','utf8');
 assert.doesNotMatch(html,/<script\b[^>]*src="https:\/\/cdn\.jsdelivr\.net\/npm\/tesseract\.js/);
 // 외부 CDN 로더는 모두 지웠다(CSP script-src 'self'에서는 동작하지 않던 코드).
 for(const src of [external,engine,tradeImage])assert.doesNotMatch(src,/cdn\.jsdelivr\.net|unpkg\.com/);
 assert.match(external,/async function ocrImage\(file,opts=\{\}\)/);
 const start=external.indexOf('async function ocrImage(file,opts={})');
 const loader=external.slice(start,start+2500);
 assert.match(loader,/MYInvestOcrEngineV1/);
 // 엔진: 같은 출처 vendor/ocr만, 시간 제한, 실패 시 재시도 가능, 개발 화면 동의 경로 유지.
 assert.match(engine,/vendor\/ocr\//);
 assert.match(engine,/script\.onerror=/);
 assert.match(engine,/OCR_LOAD_TIMEOUT/);
 assert.match(engine,/root\.__myInvestOcrLoader=null/);
 assert.match(engine,/DevelopmentOCR\.ready\(\)/);
 assert.match(tradeImage,/MYInvestOcrEngineV1/);
 const at=name=>html.indexOf('src="js/'+name+'?');
 assert.ok(at('ocr-engine-v1.js')>=0&&at('ocr-engine-v1.js')<at('external_accounts.js'));
 assert.match(external,/async function processExternalUploads\(\)/);
 assert.doesNotMatch(external,/\bsubmitOrder\b|\bplaceOrder\b/);
});
test('initial script markup stays valid and instrument catalog is deferred',()=>{
 const tags=[...html.matchAll(/<script\b[^>]*>/g)].map(m=>m[0]);
 assert.ok(tags.length>=60);
 assert.equal(tags.filter(t=>t.includes('js/init.js')).length,1);
 assert.equal(tags.filter(t=>t.includes('tesseract.min.js')).length,0);
 assert.equal(tags.filter(t=>t.startsWith('<script defer ')).length,tags.length);
 assert.match(presentation,/requestIdleCallback\(loadNames,\{timeout:4000\}\)/);
 assert.match(presentation,/setTimeout\(loadNames,1200\)/);
});
