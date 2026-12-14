'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
class Sheet{constructor(){this.rows=[]}getLastRow(){return this.rows.length}getDataRange(){return {getValues:()=>this.rows.map(r=>[...r])}}appendRow(r){this.rows.push([...r])}
 getRange(row,col,count=1){const s=this;return {setNumberFormat(){return this},setValues(v){v.forEach((vals,i)=>{s.rows[row+i-1]=s.rows[row+i-1]||[];vals.forEach((x,j)=>s.rows[row+i-1][col+j-1]=x)})}}}}
function store(){
 const ctx=vm.createContext({});vm.runInContext(fs.readFileSync(path.join(__dirname,'../gas/UserLayout.gs'),'utf8'),ctx);
 const sheet=new Sheet();let n=0;
 const io={sheet:(name,cols)=>{assert.equal(name,'UserLayout');if(!sheet.rows.length)sheet.appendRow(cols);return sheet},hash:t=>crypto.createHash('sha256').update(t).digest('hex'),now:()=>'2026-12-13T00:00:0'+(++n)+'Z',lock:f=>f(),flush:()=>{}};
 return {S:ctx.createUserLayout_(io),sheet};
}
const L=(cols=[1,1])=>({v:1,pages:{home:{unfold:{lanes:cols,order:['main','summary'],place:{main:'top',summary:0},hidden:['news']}}}});

test('사용자 배치 저장은 버전 확인 후 한 행을 갱신한다',()=>{
 const {S,sheet}=store();assert.equal(S.state('u1').revision,'');
 const r1=S.save('u1',L(),'none');assert.ok(r1.revision);assert.equal(sheet.rows.length,2);
 assert.throws(()=>S.save('u1',L([2,1]),'none'),/LAYOUT_CONFLICT/);
 const r2=S.save('u1',L([2,1]),r1.revision);assert.notEqual(r2.revision,r1.revision);assert.equal(sheet.rows.length,2);
 assert.deepEqual(JSON.parse(JSON.stringify(S.read('u1').layout.pages.home.unfold.lanes)),[2,1]);
 assert.ok(sheet.rows.slice(1).every(r=>r.every(v=>typeof v==='string')));
});
test('사용자끼리 분리되고 잘못된 형식·수식·큰 값은 거부한다',()=>{
 const {S}=store();S.save('u1',L(),'none');assert.equal(S.state('u2').revision,'');assert.equal(S.read('u2').layout,null);
 assert.throws(()=>S.save('u2',{v:1,pages:{'=HYPERLINK(1)':{}}},'none'),/LAYOUT_INVALID/);
 assert.throws(()=>S.save('u2',{v:1,pages:{home:{watch:{lanes:[1]}}}},'none'),/LAYOUT_INVALID/);
 assert.throws(()=>S.save('u2',{v:1,pages:{home:{pc:{lanes:[13]}}}},'none'),/LAYOUT_INVALID/);
 assert.throws(()=>S.save('u2',{v:2,pages:{}},'none'),/LAYOUT_INVALID/);
 const big={v:1,pages:{}};for(let i=0;i<24;i++)big.pages['p'+i]={unfold:{lanes:[1],order:Array.from({length:40},(_,j)=>'block_name_'+j),place:{},hidden:[]}};
 assert.throws(()=>S.save('u2',big,'none'),/LAYOUT_LIMIT/);
});

test('화면 종류별 선택값(prefs)은 식별자 배열만 저장하고 형식이 틀리면 거부한다',()=>{
 const {S}=store();
 const ok={...L(),prefs:{market:{fold:{KR:['^KS11','KRW=X','k3'],US:['^GSPC','NQ=F']},pc:{KR:['^KQ11']}}}};
 const r=S.save('u1',ok,'none');assert.ok(r.revision);
 assert.deepEqual(JSON.parse(JSON.stringify(S.read('u1').layout.prefs.market.fold.KR)),['^KS11','KRW=X','k3']);
 assert.throws(()=>S.save('u2',{...L(),prefs:{market:{watch:{KR:['^KS11']}}}},'none'),/LAYOUT_INVALID/);
 assert.throws(()=>S.save('u2',{...L(),prefs:{market:{fold:{KR:['=HYPERLINK(1)']}}}},'none'),/LAYOUT_INVALID/);
 assert.throws(()=>S.save('u2',{...L(),prefs:{market:{fold:{KR:'^KS11'}}}},'none'),/LAYOUT_INVALID/);
 assert.throws(()=>S.save('u2',{...L(),prefs:{market:{fold:{KR:Array.from({length:81},(_,i)=>'x'+i)}}}},'none'),/LAYOUT_INVALID/);
 const noPrefs=S.save('u3',L(),'none');assert.ok(noPrefs.revision);assert.equal(S.read('u3').layout.prefs,undefined);
});
