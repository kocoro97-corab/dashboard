const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {create}=require('../asset-cache-sw.js'),page=require('../js/asset-cache-v1.js');
const SCOPE='https://example.test/site/',sha=b=>crypto.createHash('sha256').update(Buffer.from(b)).digest('hex');
const A='a'.repeat(40),B='b'.repeat(40),tag=c=>c.slice(0,12);
function memoryCaches(){
 const stores=new Map();
 return {stores,open:async n=>{if(!stores.has(n))stores.set(n,new Map());const s=stores.get(n);return {
  match:async k=>s.get(typeof k==='string'?k:k.url)?.clone(),put:async(k,r)=>{s.set(k,r)},delete:async k=>s.delete(typeof k==='string'?k:k.url),keys:async()=>[...s.keys()].map(url=>({url}))}}};
}
function site(commit,files){
 const mark=JSON.stringify({myinvestDevelopmentOnly:true,sourceCommit:commit}),list={'development-only.json':sha(mark)};
 for(const [p,b] of Object.entries(files))list[p]=sha(b);
 return {...files,'development-only.json':mark,'asset-manifest.json':JSON.stringify(list)};
}
function setup(initial){
 const s={files:initial,log:[],clock:0,timers:[]},caches=memoryCaches();
 const fetcher=async r=>{const u=new URL(typeof r==='string'?r:r.url),p=u.pathname.slice('/site/'.length);s.log.push(p);
  if(s.down?.has(p))throw Error('offline');const b=s.files[p];return b===undefined?new Response('no',{status:404}):new Response(b,{headers:{'Content-Type':'application/javascript'}})};
 const make=()=>create({scope:SCOPE,caches,fetcher,digest:async b=>sha(b),now:()=>s.clock,later:(f,ms)=>{s.timers.push([f,ms])}});
 let svc=make();const url=(p,c)=>`${SCOPE}${p}?v=1&dev=${tag(c)}`;
 const get=async(p,c)=>{const jobs=[],u=url(p,c),r=await svc.respond({url:u},svc.parse(u),j=>jobs.push(j));const body=await r.text();await Promise.all(jobs);return body};
 return {s,caches,get,url,restart(){svc=make()},svc:()=>svc};
}
test('게시가 바뀌어도 내용이 같은 파일은 다시 받지 않고 바뀐 파일만 받는다',async()=>{
 const h=setup(site(A,{'js/a.js':'a1','js/b.js':'b1'}));
 assert.equal(await h.get('js/a.js',A),'a1');assert.equal(await h.get('js/b.js',A),'b1');
 h.s.log.length=0;assert.equal(await h.get('js/a.js',A),'a1');assert.deepEqual(h.s.log,[]);
 h.s.files=site(B,{'js/a.js':'a1','js/b.js':'b2'});
 assert.equal(await h.get('js/a.js',B),'a1');assert.equal(await h.get('js/b.js',B),'b2');
 assert.deepEqual(h.s.log.filter(x=>x.endsWith('.js')),['js/b.js']);
 h.restart();h.s.log.length=0;assert.equal(await h.get('js/b.js',B),'b2');assert.deepEqual(h.s.log.filter(x=>x.endsWith('.js')),[],'다시 켜져도 저장본을 쓴다');
 const kept=[...h.caches.stores.get('mi-assets-v1').keys()];assert.equal(kept.length,2);assert.ok(!kept.some(k=>k.endsWith(sha('b1'))),'옛 파일은 지운다');
 assert.equal(h.caches.stores.get('mi-asset-maps-v1').size,1);
});
test('목록과 다른 내용은 저장하지 않고, 목록을 믿을 수 없으면 평소처럼 받는다',async()=>{
 const h=setup({...site(A,{'js/a.js':'a1'}),'js/a.js':'변조'});
 assert.equal(await h.get('js/a.js',A),'변조');assert.equal(h.caches.stores.get('mi-assets-v1')?.size||0,0,'해시가 다르면 저장 안 함');
 const old=setup(site(B,{'js/a.js':'new'}));
 assert.equal(await old.get('js/a.js',A),'new');assert.equal(old.caches.stores.get('mi-assets-v1')?.size||0,0,'열린 화면과 게시본이 다르면 저장 안 함');
 const bad=setup({...site(A,{'js/a.js':'a1'}),'development-only.json':JSON.stringify({sourceCommit:A})});
 assert.equal(await bad.get('js/a.js',A),'a1');assert.equal(bad.caches.stores.get('mi-asset-maps-v1')?.size||0,0,'목록과 표시 파일이 엇갈리면 안 씀');
 const off=setup(site(A,{'js/a.js':'a1'}));off.s.down=new Set(['asset-manifest.json']);assert.equal(await off.get('js/a.js',A),'a1');
});
test('목록 조회가 멈추면 4초 뒤 바로 네트워크로 받는다',async()=>{
 const h=setup(site(A,{'js/a.js':'a1'})),svc=create({scope:SCOPE,caches:h.caches,digest:async b=>sha(b),later:(f,ms)=>{if(ms===4000)setImmediate(f)},
  fetcher:async r=>typeof r==='string'?new Promise(()=>{}):new Response('net')});
 const u=h.url('js/a.js',A);assert.equal(await (await svc.respond({url:u},svc.parse(u))).text(),'net');
});
test('저장소가 고장 나도 화면 파일은 받는다',async()=>{
 const f=site(A,{'js/a.js':'a1'}),svc=create({scope:SCOPE,caches:{open:async()=>{throw Error('quota')}},digest:async b=>sha(b),later:()=>{},
  fetcher:async r=>new Response(f[new URL(typeof r==='string'?r:r.url).pathname.slice(6)])});
 const u=`${SCOPE}js/a.js?v=1&dev=${tag(A)}`,jobs=[];assert.equal(await (await svc.respond({url:u},svc.parse(u),j=>jobs.push(j))).text(),'a1');await Promise.all(jobs);
});
test('화면 본문·자료·중계·다른 주소는 건드리지 않는다',()=>{
 const {svc}=setup(site(A,{})),p=svc().parse,d='?v=1&dev='+tag(A);
 for(const u of [SCOPE,SCOPE+'index.html'+d,SCOPE+'data/x.json'+d,SCOPE+'vendor/ocr/a.js'+d,SCOPE+'asset-cache-sw.js'+d,SCOPE+'js/a.js?v=1',SCOPE+'js/a.js?dev=zz',
  SCOPE+'js/a.js'+d+'&dev='+tag(A),SCOPE+'js/../x/a.js'+d,'https://other.test/site/js/a.js'+d,'https://example.test/js/a.js'+d,'not a url'])assert.equal(p(u),null,u);
 assert.deepEqual(p(SCOPE+'css/a-b.css'+d),{path:'css/a-b.css',tag:tag(A)});
});
test('처음 켜질 때 열린 화면의 파일을 한 번만 채우고, 같은 커밋 재게시도 10분 뒤 맞춘다',async()=>{
 const h=setup(site(A,{'js/a.js':'a1','css/c.css':'c1'})),urls=[h.url('js/a.js',A),h.url('css/c.css',A),h.url('js/a.js',A),'https://evil.test/js/a.js?dev='+tag(A),7];
 assert.equal(await h.svc().warm(urls),2);assert.equal(await h.svc().warm(urls),0);assert.equal(await h.svc().warm('x'),0);
 h.s.files=site(A,{'js/a.js':'a2','css/c.css':'c1'});assert.equal(await h.get('js/a.js',A),'a1');
 h.s.clock=600001;await h.get('css/c.css',A);assert.equal(await h.get('js/a.js',A),'a2');
});
test('실제 서비스 워커 연결: GET의 대상 파일만 응답하고 잘못된 메시지는 무시한다',async()=>{
 const src=fs.readFileSync(path.join(__dirname,'../asset-cache-sw.js'),'utf8'),on={},f=site(A,{'js/a.js':'a1'});let skipped=0,claimed=0;
 const self={registration:{scope:SCOPE},location:{origin:'https://example.test'},caches:memoryCaches(),crypto:crypto.webcrypto,clients:{claim:async()=>{claimed++}},skipWaiting(){skipped++},addEventListener:(n,h)=>{on[n]=h},
  fetch:async r=>new Response(f[new URL(typeof r==='string'?r:r.url).pathname.slice(6)])};
 vm.runInNewContext(src,{self,URL,Response,TextDecoder,Uint8Array,setTimeout:()=>0,Date,Map,Set,JSON,Promise,Object,Error,Array});
 on.install({});let job;on.activate({waitUntil:p=>{job=p}});await job;assert.deepEqual([skipped,claimed],[1,1]);
 const fire=(url,method='GET',headers={})=>{let out=null;const jobs=[];on.fetch({request:{url,method,headers:new Headers(headers)},respondWith:p=>{out=p},waitUntil:p=>jobs.push(p)});return {out,jobs}};
 const ok=fire(`${SCOPE}js/a.js?v=1&dev=${tag(A)}`);assert.equal(await (await ok.out).text(),'a1');await Promise.all(ok.jobs);assert.equal(self.caches.stores.get('mi-assets-v1').size,1);
 assert.equal(fire(SCOPE+'index.html').out,null);assert.equal(fire(`${SCOPE}js/a.js?dev=${tag(A)}`,'POST').out,null);assert.equal(fire(`${SCOPE}js/a.js?dev=${tag(A)}`,'GET',{range:'bytes=0-1'}).out,null);
 on.message({origin:'https://evil.test',data:{type:'myinvest-warm-assets',urls:[]},waitUntil(){assert.fail()}});on.message({data:null,waitUntil(){assert.fail()}});
});
test('개발 게시본에서만 등록하고, 처음 한 번만 채우기를 부탁한다',async()=>{
 const own='https://example.test/site/js/asset-cache-v1.js?v=1&dev='+tag(A),sent=[],reg=[];
 const doc={querySelectorAll:()=>[{src:own},{href:'https://example.test/site/css/c.css?v=1&dev='+tag(A)},{src:own}]};
 const nav=controller=>({serviceWorker:{controller,register:async(...a)=>{reg.push(a)},ready:Promise.resolve({active:{postMessage:m=>sent.push(m)}})}});
 assert.equal(await page.start({doc,nav:nav(null),own:'js/asset-cache-v1.js?v=1'}),'off');assert.equal(await page.start({doc,nav:{},own}),'off');assert.equal(reg.length,0);
 assert.equal(await page.start({doc,nav:nav(null),own}),'installed');assert.deepEqual(reg[0],['asset-cache-sw.js',{scope:'./'}]);assert.equal(sent[0].urls.length,2);
 assert.equal(await page.start({doc,nav:nav({}),own}),'active');assert.equal(sent.length,1);
 assert.equal(await page.start({doc,own,nav:{serviceWorker:{register:async()=>{throw Error('x')}}}}),'failed');
});
