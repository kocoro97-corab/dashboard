'use strict';
// Trusted local Node 22 host only. Never publish the database or its WAL files.
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path');
const {createArchiveRows,isArchiveKey,marker}=require('./archive-row-store-v1.cjs');
function openPrivateMarketStore(directory){
 if(typeof directory!=='string'||!path.isAbsolute(directory)||fs.realpathSync(directory)!==path.resolve(directory))throw Error('MARKET_STORE_DIRECTORY');
 const d=fs.statSync(directory);if(!d.isDirectory()||(d.mode&0o077)!==0||process.getuid&&d.uid!==process.getuid())throw Error('MARKET_STORE_PRIVATE');
 const file=path.join(directory,'market-private.sqlite');
 for(const p of [file,file+'-wal',file+'-shm',file+'-journal'])if(fs.existsSync(p)||(()=>{try{fs.lstatSync(p);return true;}catch{return false;}})()){const s=fs.lstatSync(p);if(!s.isFile()||s.nlink!==1||(s.mode&0o077)!==0||process.getuid&&s.uid!==process.getuid())throw Error('MARKET_STORE_PRIVATE');}
 if(!fs.existsSync(file))fs.closeSync(fs.openSync(file,'wx',0o600));
 const db=new DatabaseSync(file);let archive;try{db.exec('PRAGMA busy_timeout=0; PRAGMA journal_mode=DELETE; CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL)');archive=createArchiveRows(db);}catch(e){db.close();throw e;}
 const get=db.prepare('SELECT v FROM kv WHERE k=?'),put=db.prepare('INSERT INTO kv VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v WHERE kv.v IS NOT excluded.v'),del=db.prepare('DELETE FROM kv WHERE k=?');
 function atomicArchive(fn){db.exec('SAVEPOINT archive_row_write');try{fn();db.exec('RELEASE archive_row_write');}catch(e){db.exec('ROLLBACK TO archive_row_write; RELEASE archive_row_write');throw e;}}
 let tail=Promise.resolve(),closing=false,closed=false;
 const key=k=>{if(typeof k!=='string'||!k.length||k.length>1024)throw Error('MARKET_STORE_KEY');return k;};
 function transaction(fn){if(closing||typeof fn!=='function')return Promise.reject(Error('MARKET_STORE_CLOSED'));const task=tail.then(async()=>{db.exec('BEGIN IMMEDIATE');let active=true;const check=()=>{if(!active)throw Error('MARKET_STORE_TRANSACTION_ENDED');};try{const result=await fn(Object.freeze({get:async k=>{check();k=key(k);const r=get.get(k);return r?(isArchiveKey(k)&&r.v===marker?archive.read(k):JSON.parse(r.v)):undefined;},put:async(k,v)=>{check();const text=JSON.stringify(v);if(typeof text!=='string')throw Error('MARKET_STORE_VALUE');k=key(k);if(isArchiveKey(k)){atomicArchive(()=>{archive.write(k,v);put.run(k,marker);});}else put.run(k,text);},delete:async k=>{check();k=key(k);if(isArchiveKey(k))atomicArchive(()=>{archive.clear(k);del.run(k);});else del.run(k);}}));active=false;db.exec('COMMIT');return result;}catch(e){active=false;db.exec('ROLLBACK');throw e;}});tail=task.catch(()=>{});return task;}
 async function close(){closing=true;await tail;if(!closed){db.close();closed=true;}}
 return Object.freeze({transaction,close});
}
module.exports=Object.freeze({openPrivateMarketStore});
