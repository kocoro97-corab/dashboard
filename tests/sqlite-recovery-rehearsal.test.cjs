'use strict';
// Real temporary SQLite files, synthetic content, no providers or live stores.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createHash}=require('node:crypto'),{spawn}=require('node:child_process');
const {once}=require('node:events'),{DatabaseSync}=require('node:sqlite');
const {openPrivateMarketStore}=require('../server/private-market-sqlite-v1.cjs');
const storeModule=require.resolve('../server/private-market-sqlite-v1.cjs');
const key='news-archive-v1:'+'a'.repeat(64),otherKey='news-archive-v1:'+'b'.repeat(64);
const keys=[key,otherKey,'synthetic-settings'];
const archive=n=>({provider:'SYNTHETIC',scope:'recovery-fixture',nextAt:17,
 records:Array.from({length:n},(_,i)=>({key:'SYNTHETIC:'+i,title:'합성 💠 원문\r\n'+i})),
 coverageV1:{revision:1,windows:[{start:'2026-11-25',end:'2026-11-26',at:1}],variants:[]}});
const baseline={[key]:archive(3),[otherKey]:archive(2),'synthetic-settings':{revision:1,label:'합성 설정'}};
const updated={...baseline,[key]:archive(5),'synthetic-settings':{revision:2,label:'합성 변경'}};
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const digest=x=>createHash('sha256').update(typeof x==='string'||Buffer.isBuffer(x)?x:JSON.stringify(canonical(x))).digest('hex');
function directory(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'myinvest-sqlite-recovery-'));fs.chmodSync(dir,0o700);t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
const file=dir=>path.join(dir,'market-private.sqlite');
async function seed(dir,legacy){const store=openPrivateMarketStore(dir);try{await store.transaction(async tx=>{for(const k of keys)if(!legacy||!k.startsWith('news-archive-v1:'))await tx.put(k,baseline[k]);});}finally{await store.close();}if(legacy){const db=new DatabaseSync(file(dir));try{for(const k of [key,otherKey])db.prepare('INSERT INTO kv VALUES(?,?)').run(k,JSON.stringify(baseline[k]));}finally{db.close();}}}
async function inspect(dir){
 const store=openPrivateMarketStore(dir);
 try{return await store.transaction(async tx=>{
  const values=[];for(const k of keys)values.push([k,await tx.get(k)]);
  return Object.fromEntries(values);
 });}finally{await store.close();}
}
function integrity(dir){const db=new DatabaseSync(file(dir));try{assert.deepEqual(Object.values(db.prepare('PRAGMA integrity_check').get()),['ok']);assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);}finally{db.close();}}

for(const legacy of [true,false])test(`closed ${legacy?'legacy JSON':'row-format'} database backup restores exact logical data without touching source`,async t=>{
 const source=directory(t),backup=directory(t),restored=directory(t);await seed(source,legacy);
 const sourceBefore=digest(fs.readFileSync(file(source))),logicalBefore=digest(await inspect(source));
 fs.copyFileSync(file(source),file(backup),fs.constants.COPYFILE_EXCL);fs.chmodSync(file(backup),0o600);
 const backupHash=digest(fs.readFileSync(file(backup)));assert.equal(backupHash,sourceBefore);
 const store=openPrivateMarketStore(source);try{await store.transaction(async tx=>{await tx.put(key,updated[key]);await tx.put('synthetic-settings',updated['synthetic-settings']);});}finally{await store.close();}
 assert.deepEqual(await inspect(source),updated);assert.notEqual(digest(fs.readFileSync(file(source))),sourceBefore);
 fs.copyFileSync(file(backup),file(restored),fs.constants.COPYFILE_EXCL);fs.chmodSync(file(restored),0o600);
 assert.equal(digest(fs.readFileSync(file(restored))),backupHash);
 assert.deepEqual(await inspect(restored),baseline);assert.equal(digest(await inspect(restored)),logicalBefore);
 integrity(restored);assert.equal(digest(fs.readFileSync(file(backup))),backupHash);assert.deepEqual(await inspect(source),updated);
 assert.equal(fs.statSync(file(restored)).mode&0o777,0o600);
 t.diagnostic(JSON.stringify({mode:'SYNTHETIC',format:legacy?'legacy':'rows',backupFileSha256:backupHash,restoredFileHashMatches:true,logicalSha256:logicalBefore,restoredLogicalHashMatches:true,sourceNewerStatePreserved:true}));
});

const CHILD=String.raw`const {openPrivateMarketStore}=require(process.argv[1]);
const input=JSON.parse(process.argv[4]);
(async()=>{const store=openPrivateMarketStore(process.argv[2]);
 await store.transaction(async tx=>{for(const [key,value] of Object.entries(input))await tx.put(key,value);
 if(process.argv[3]==='before-commit'){process.stdout.write('READY'+String.fromCharCode(10));await new Promise(()=>setInterval(()=>{},1000));}});
 process.stdout.write('READY'+String.fromCharCode(10));setInterval(()=>{},1000);
})().catch(()=>{process.stderr.write('SYNTHETIC_CHILD_FAILED\n');process.exit(1)});`;
async function killAt(t,dir,phase){
 const child=spawn(process.execPath,['-e',CHILD,storeModule,dir,phase,JSON.stringify(updated)],{stdio:['ignore','pipe','pipe']});
 t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');});
 await new Promise((resolve,reject)=>{let output='',done=false;const finish=error=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve();};const timer=setTimeout(()=>{child.kill('SIGKILL');finish(Error('SQLITE_CHILD_READY_TIMEOUT'));},10000);
  child.stdout.on('data',b=>{output+=b;if(output==='READY'+String.fromCharCode(10))finish();else if(output.length>1024)finish(Error('SQLITE_CHILD_OUTPUT'));});
  child.once('error',finish);child.once('exit',()=>finish(Error('SQLITE_CHILD_EARLY_EXIT')));
 });
 const exit=once(child,'exit');assert.equal(child.kill('SIGKILL'),true);const [code,signal]=await exit;assert.equal(code,null);assert.equal(signal,'SIGKILL');
}
test('process death mid-migration recovers legacy JSON and unrelated keys without partial rows',async t=>{
 const dir=directory(t);await seed(dir,true);await killAt(t,dir,'before-commit');
 integrity(dir);assert.deepEqual(await inspect(dir),baseline);
 const db=new DatabaseSync(file(dir));try{assert.equal(db.prepare('SELECT COUNT(*) n FROM archive_rows_v1').get().n,0);assert.equal(db.prepare('SELECT v FROM kv WHERE k=?').get(key).v,JSON.stringify(baseline[key]));}finally{db.close();}
});
test('process death after commit preserves migrated rows and committed unrelated keys',async t=>{
 const dir=directory(t);await seed(dir,true);await killAt(t,dir,'after-commit');integrity(dir);assert.deepEqual(await inspect(dir),updated);
 const db=new DatabaseSync(file(dir));try{assert.equal(db.prepare('SELECT v FROM kv WHERE k=?').get(key).v,'{"archiveRowFormat":1}');}finally{db.close();}
});
test('independent writer contention fails closed then recovers after rollback',async t=>{
 const dir=directory(t);await seed(dir,false);const first=openPrivateMarketStore(dir),second=openPrivateMarketStore(dir);
 let release,entered;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
 const write=first.transaction(async tx=>{await tx.put(key,updated[key]);entered();await gate;throw Error('SYNTHETIC_ROLLBACK');});
 try{await ready;await assert.rejects(second.transaction(tx=>tx.get(key)),/locked|busy/i);release();await assert.rejects(write,/SYNTHETIC_ROLLBACK/);assert.deepEqual(await second.transaction(tx=>tx.get(key)),baseline[key]);}
 finally{release();await write.catch(()=>{});await first.close();await second.close();}
 integrity(dir);
});
test('corrupt restore candidate fails closed and leaves valid source and backup untouched',async t=>{
 const source=directory(t),backup=directory(t),bad=directory(t);await seed(source,false);
 fs.copyFileSync(file(source),file(backup),fs.constants.COPYFILE_EXCL);fs.chmodSync(file(backup),0o600);
 const before=digest(fs.readFileSync(file(backup)));fs.writeFileSync(file(bad),'SYNTHETIC_NOT_SQLITE',{mode:0o600});const badBefore=digest(fs.readFileSync(file(bad)));
 assert.throws(()=>openPrivateMarketStore(bad),/database|encrypted|malformed/i);
 assert.equal(digest(fs.readFileSync(file(bad))),badBefore);assert.equal(digest(fs.readFileSync(file(backup))),before);
 assert.deepEqual(await inspect(source),baseline);assert.deepEqual(await inspect(backup),baseline);
});
test('restore candidates with public permissions or linked sidecars are rejected without changing source',async t=>{
 const source=directory(t),bad=directory(t);await seed(source,false);
 fs.copyFileSync(file(source),file(bad),fs.constants.COPYFILE_EXCL);fs.chmodSync(file(bad),0o644);
 assert.throws(()=>openPrivateMarketStore(bad),/MARKET_STORE_PRIVATE/);fs.chmodSync(file(bad),0o600);
 fs.symlinkSync(file(source),file(bad)+'-wal');assert.throws(()=>openPrivateMarketStore(bad),/MARKET_STORE_PRIVATE/);
 assert.deepEqual(await inspect(source),baseline);
});
