// 시험용 D1 흉내: node:sqlite 메모리 DB에 D1의 prepare/bind/all/first/run/batch 모양을 입힌다.
import {DatabaseSync} from 'node:sqlite';
export function sqliteD1(){
 const db=new DatabaseSync(':memory:');let writes=0,reads=0;
 const stmt=(sql,args=[])=>({sql,args,bind:(...a)=>stmt(sql,a),
  all:async()=>{const r=db.prepare(sql).all(...args);reads+=r.length;return {results:r}},
  first:async()=>{const r=db.prepare(sql).all(...args);reads+=r.length;return r[0]??null},
  run:async()=>{const r=db.prepare(sql).run(...args);writes+=Number(r.changes)||0;return {meta:{changes:r.changes}}}});
 return {prepare:sql=>stmt(sql),batch:async list=>{db.exec('BEGIN');try{const out=[];for(const s of list){if(/^\s*(SELECT|WITH)/i.test(s.sql))out.push(await s.all());else out.push(await s.run())}db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}},
  stats:()=>({writes,reads}),raw:db};
}
