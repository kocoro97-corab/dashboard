(function(root){
'use strict';
/* 글자 인식 엔진 공유 모듈.
 * - Tesseract는 같은 출처의 vendor/ocr/ 파일만 쓴다(외부 CDN 없음). 이미지는 브라우저 밖으로 나가지 않는다.
 * - 개발 화면에서는 DevelopmentOCR 동의(enable) 뒤에만 불러온다.
 * - 언어별 작업자(worker)를 한 번 만들어 다시 쓰고, 2분 동안 안 쓰면 닫아 폰 메모리를 돌려준다.
 * - 공개 언어 자료(kor·eng traineddata)는 브라우저 저장소에 캐시해 두 번째부터 빨리 뜬다. */
const IDLE_MS=120000,LOAD_MS=15000;
const doc=root.document;
const base=()=>{try{return new URL('vendor/ocr/',doc.baseURI).href}catch{return 'vendor/ocr/'}};
function options(){
 const dev=root.DevelopmentOCR?.options;
 const b=base();
 return {...(dev||{workerPath:b+'worker.min.js',corePath:b,langPath:b,workerBlobURL:false}),cacheMethod:'write'};
}
function loadScript(){
 if(root.Tesseract)return Promise.resolve();
 if(!root.__myInvestOcrLoader){
  root.__myInvestOcrLoader=new Promise((resolve,reject)=>{
   const script=doc.createElement('script');script.src=base()+'tesseract.min.js';script.async=true;
   const timer=setTimeout(()=>finish(Error('OCR_LOAD_TIMEOUT')),LOAD_MS);
   function finish(error){clearTimeout(timer);script.onload=null;script.onerror=null;if(error){script.remove?.();reject(error)}else resolve()}
   script.onload=()=>finish(root.Tesseract?null:Error('OCR_ENGINE_UNAVAILABLE'));
   script.onerror=()=>finish(Error('OCR_LOAD_FAILED'));
   doc.head.appendChild(script);
  }).catch(error=>{root.__myInvestOcrLoader=null;throw error});
 }
 return root.__myInvestOcrLoader;
}
async function ready(){
 if(root.Tesseract)return root.Tesseract;
 if(root.DevelopmentOCR){await root.DevelopmentOCR.ready()}
 else{try{await loadScript()}catch{}}
 if(!root.Tesseract)throw Error('글자 인식 엔진을 불러오지 못했습니다. 연결 상태를 확인하고 다시 시도하세요.');
 return root.Tesseract;
}
const pool=new Map();// lang → {job, worker, timer, busy, progress}
function slot(lang){let s=pool.get(lang);if(!s){s={job:null,worker:null,timer:null,queue:Promise.resolve(),progress:null};pool.set(lang,s)}return s}
async function worker(lang){
 const s=slot(lang);clearTimeout(s.timer);
 if(s.worker)return s;
 if(!s.job){
  s.job=(async()=>{const T=await ready();const logger=m=>{if(m&&m.status==='recognizing text'&&typeof s.progress==='function'){try{s.progress(m.progress||0)}catch{}}};const w=typeof T.createWorker==='function'?await T.createWorker(lang,1,{...options(),logger}):{recognize:image=>(root.Tesseract||T).recognize(image,lang,{...options(),logger}),setParameters:async()=>{},terminate:async()=>{}};s.worker=w;return s})()
   .catch(error=>{s.job=null;throw error});
 }
 return s.job;
}
function idle(lang){const s=pool.get(lang);if(!s)return;clearTimeout(s.timer);s.timer=setTimeout(()=>{void close(lang)},IDLE_MS)}
async function close(lang){const s=pool.get(lang);if(!s)return;pool.delete(lang);clearTimeout(s.timer);const w=s.worker||(s.job?await s.job.then(x=>x.worker).catch(()=>null):null);try{await w?.terminate()}catch{}}
const DEFAULTS=Object.freeze({tessedit_pageseg_mode:'3',tessedit_char_whitelist:''});
// 같은 언어 작업자는 한 번에 한 작업만 한다(차례대로). params는 작업 동안만 적용하고 끝나면 기본값으로 돌린다.
function run(lang,task,{params=null,progress=null}={}){
 const s=slot(lang);
 const next=s.queue.then(async()=>{
  const current=await worker(lang);clearTimeout(current.timer);current.progress=progress;
  try{
   if(params)await current.worker.setParameters(params);
   return await task(current.worker);
  }finally{
   current.progress=null;
   if(params){try{await current.worker.setParameters(DEFAULTS)}catch{}}
   idle(lang);
  }
 });
 s.queue=next.catch(()=>{});
 return next;
}
function recognize(image,{lang='kor+eng',progress=null,params=null}={}){
 return run(lang,async w=>(await w.recognize(image)).data||{text:''},{progress,params});
}
async function closeAll(){await Promise.all([...pool.keys()].map(close))}
// 확대 재분석·이름 다시 읽기는 작업자를 만들 수 있는 엔진에서만 한다(인식만 되는 대체 엔진에서는 건너뜀).
function reusable(){return !!root.Tesseract&&typeof root.Tesseract.createWorker==='function'}
root.MYInvestOcrEngineV1=Object.freeze({ready,recognize,run,closeAll,options,reusable});
})(globalThis);
