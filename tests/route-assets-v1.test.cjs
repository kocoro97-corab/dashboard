const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const assets=require('../js/route-assets-v1.js');
// Development builds add the diagnostics menu; load the router as it runs there.
globalThis.MYINVEST_DEV_DIAGNOSTICS=true;
const router=require('../js/app-router.js');
delete globalThis.MYINVEST_DEV_DIAGNOSTICS;
const SRI='sha256-'+'A'.repeat(43)+'=';
const manifest=()=>({v:1,groups:{
  base:[{src:'js/a.js?v=1',integrity:SRI,i:2},{src:'js/b.js?v=2',integrity:SRI,i:0}],
  coach:[{src:'js/c.js?v=1',integrity:SRI,i:1,attrs:{'data-review-integrity':SRI}}]},
  routes:{market:['base'],coach:['base','coach']}});
function fakeDoc(){
  const appended=[];
  const doc={appended,head:{appendChild(el){appended.push(el)}},createElement(){
    const attrs={};return {attrs,setAttribute(k,v){attrs[k]=v},remove(){this.removed=true}}}};
  return doc;
}
const timers=()=>{const list=[];return {list,later:(fn,ms)=>{list.push({fn,ms});return list.length},cancel:id=>{list[id-1].cancelled=true}}};

test('parse accepts the build list and rejects unsafe entries',()=>{
  assert.ok(assets.parse(manifest()));
  const bad=[
    m=>{m.v=2},
    m=>{m.groups.base[0].src='https://evil.example/a.js?v=1'},
    m=>{m.groups.base[0].src='js/../a.js?v=1'},
    m=>{m.groups.base[0].src='js/a.js?v=1&dev=x'},
    m=>{m.groups.base[0].integrity='sha384-abc'},
    m=>{m.groups.coach[0].attrs={onload:'alert(1)'}},
    m=>{m.groups.coach[0].attrs={'data-review-integrity':'x'}},
    m=>{m.groups.base.push({src:'js/a.js?v=9',integrity:SRI,i:3})},
    m=>{m.routes.market=['missing']},
    m=>{m.groups.base[0].i=-1},
    m=>{m.groups.Base=m.groups.base}
  ];
  for(const change of bad){const m=manifest();change(m);assert.equal(assets.parse(m),null)}
});

test('a page without the list opens every menu right away',()=>{
  const api=assets.create({doc:fakeDoc(),base:'https://x.example/app/',manifest:null});
  assert.equal(api.enabled,false);assert.equal(api.pending('market'),null);assert.deepEqual(api.status().groups,{});
});

test('menu files load once, in original order, same origin, with integrity and dev tag',async()=>{
  const doc=fakeDoc(),t=timers();
  const api=assets.create({doc,base:'https://x.example/app/index.html',dev:'0123456789ab',manifest:assets.parse(manifest()),later:t.later,cancel:t.cancel});
  assert.equal(api.pending('home'),null);
  const waiting=api.pending('coach');assert.ok(waiting);
  assert.deepEqual(doc.appended.map(s=>s.src),['https://x.example/app/js/b.js?v=2&dev=0123456789ab','https://x.example/app/js/c.js?v=1&dev=0123456789ab','https://x.example/app/js/a.js?v=1&dev=0123456789ab']);
  for(const s of doc.appended){assert.equal(s.async,false);assert.equal(s.integrity,SRI);assert.equal(s.crossOrigin,'anonymous')}
  assert.deepEqual(doc.appended[1].attrs,{'data-review-integrity':SRI});
  // A second open while loading reuses the same downloads.
  const again=api.pending('market');assert.equal(doc.appended.length,3);
  doc.appended.forEach(s=>s.onload());
  assert.equal(await waiting,true);assert.equal(await again,true);
  assert.equal(api.pending('coach'),null);assert.equal(api.pending('market'),null);
  assert.ok(t.list.every(x=>x.cancelled));
  assert.deepEqual(api.status(),{enabled:true,files:3,groups:{base:'ready',coach:'ready'}});
});

test('a failed file is removed and retried; a slow file is kept and waited on, never inserted twice',async()=>{
  const doc=fakeDoc(),t=timers();
  const api=assets.create({doc,base:'https://x.example/',manifest:assets.parse(manifest()),timeoutMs:5,later:t.later,cancel:t.cancel});
  const first=api.pending('market');
  doc.appended[0].onerror();t.list[1].fn();
  assert.equal(await first,false);
  assert.ok(doc.appended[0].removed);assert.ok(!doc.appended[1].removed);
  assert.equal(api.status().groups.base,'failed');
  const retry=api.pending('market');
  // Only the errored file gets a new element; the slow one is reused.
  assert.equal(doc.appended.length,3);
  doc.appended[1].onload();doc.appended[2].onload();assert.equal(await retry,true);
  assert.equal(api.pending('market'),null);
});

test('a slow file that finishes after its time-out counts as loaded without a retry',async()=>{
  const doc=fakeDoc(),t=timers();
  const api=assets.create({doc,base:'https://x.example/',manifest:assets.parse(manifest()),timeoutMs:5,later:t.later,cancel:t.cancel});
  const first=api.pending('market');
  t.list.forEach(x=>x.fn());assert.equal(await first,false);
  doc.appended.forEach(s=>s.onload());
  assert.equal(api.pending('market'),null);assert.equal(doc.appended.length,2);
});

test('a script that would leave the page origin is never inserted',async()=>{
  const doc=fakeDoc();
  const api=assets.create({doc,base:'not a url',manifest:assets.parse(manifest())});
  assert.equal(await api.pending('market'),false);assert.equal(doc.appended.length,0);
});

test('the source list only names real menus and existing shared-out files',()=>{
  const cfg=JSON.parse(fs.readFileSync(__dirname+'/../config/route-assets-v1.json','utf8'));
  const html=fs.readFileSync(__dirname+'/../index.html','utf8');
  const builder=fs.readFileSync(__dirname+'/../tools/build_dev_pages.py','utf8');
  for(const page of Object.keys(cfg.routes))assert.ok(router.routes.includes(page),page);
  for(const files of Object.values(cfg.groups))for(const f of files){
    assert.ok(fs.existsSync(__dirname+'/../js/'+f),f);
    // Every listed file is a script of the source page or one the development build adds.
    assert.ok(html.includes('src="js/'+f+'?')||builder.includes(f),f);
  }
  // The loader runs before the shell and after the version check.
  const at=n=>html.indexOf('src="js/'+n+'?');
  assert.ok(at('version-check-v1.js')<at('route-assets-v1.js')&&at('route-assets-v1.js')<at('app-shell.js'));
});
