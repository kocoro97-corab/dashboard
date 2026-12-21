'use strict';
// 가짜 값만 쓴다. 실제 계좌 자료를 넣지 않는다.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
class Sheet{constructor(){this.rows=[]}getLastRow(){return this.rows.length}getDataRange(){return {getValues:()=>this.rows.map(r=>[...r])}}appendRow(r){this.rows.push([...r])}
 getRange(row,col){const s=this;return {setNumberFormat(){return this},setValues(v){v.forEach((vals,i)=>{s.rows[row+i-1]=s.rows[row+i-1]||[];vals.forEach((x,j)=>s.rows[row+i-1][col+j-1]=x)})}}}}
const NOW=Date.UTC(2026,11,21,6);// KST 12-21 15:00
function store(){
 const ctx=vm.createContext({});vm.runInContext(fs.readFileSync(path.join(__dirname,'../gas/AssetDaily.gs'),'utf8'),ctx);
 const sheet=new Sheet();let n=0;
 const io={sheet:(name,cols)=>{assert.equal(name,'AssetDaily');if(!sheet.rows.length)sheet.appendRow(cols);return sheet},hash:t=>crypto.createHash('sha256').update(t).digest('hex'),
  now:()=>'2026-12-21T06:00:'+String(++n).padStart(2,'0')+'Z',clock:()=>NOW,lock:f=>f(),flush(){}};
 return {A:ctx.createAssetDaily_(io),sheet};
}
const snap=(day,value,extra={})=>({day,valueKrw:value,costKrw:'1000000',profitKrw:'-50000',domesticKrw:value,overseasKrw:'0',holdings:3,complete:true,...extra});

test('평가액 기록: 하루 한 줄, 같은 날은 바꾸고, 리비전·확인을 본다',()=>{
 const {A,sheet}=store();const r0=A.read('u1');assert.equal(r0.total,0);
 const s1=A.save('u1',snap('2026-12-21','950000'),r0.revision,true);assert.equal(s1.day.valueKrw,'950000');
 assert.throws(()=>A.save('u1',snap('2026-12-21','960000'),r0.revision,true),/ASSET_CONFLICT/);
 assert.throws(()=>A.save('u1',snap('2026-12-21','960000'),s1.revision,false),/ASSET_CONFIRM/);
 const s2=A.save('u1',snap('2026-12-21','960000'),s1.revision,true);assert.equal(s2.total,1);
 const s3=A.save('u1',snap('2026-12-19','900000'),s2.revision,true);assert.equal(s3.total,2);
 const r=A.read('u1');assert.deepEqual(r.days.map(x=>x.day),['2026-12-19','2026-12-21']);assert.equal(r.days[1].valueKrw,'960000');
 assert.equal(r.days[1].profitKrw,'-50000');assert.equal(r.days[1].complete,true);
 assert.ok(sheet.rows.slice(1).every(row=>row.every(v=>typeof v==='string')));
 assert.equal(A.read('u2').total,0);
});

test('완성된 기록은 덜 된 값으로 덮지 않는다',()=>{
 const {A}=store();const s1=A.save('u1',snap('2026-12-21','950000'),A.read('u1').revision,true);
 const s2=A.save('u1',snap('2026-12-21','10',{complete:false}),s1.revision,true);assert.equal(s2.kept,true);assert.equal(s2.day.valueKrw,'950000');
});

test('날짜 범위·숫자 형식·수식은 거부한다',()=>{
 const {A}=store();const rev=A.read('u1').revision;
 for(const bad of [snap('2026-12-22','1'),snap('2026-12-14','1'),snap('12/21','1'),snap('2026-12-21','1.5'),snap('2026-12-21','-1'),snap('2026-12-21','=1'),
  snap('2026-12-21','1',{profitKrw:'-0'}),snap('2026-12-21','1',{costKrw:'1e5'}),snap('2026-12-21','1',{holdings:-1}),snap('2026-12-21','1'.repeat(16)),null,[]])
  assert.throws(()=>A.save('u1',bad,rev,true),/ASSET_INVALID/);
 assert.throws(()=>A.save('=u',snap('2026-12-21','1'),rev,true),/ASSET_INVALID/);
 const ok=A.save('u1',snap('2026-12-15','1',{costKrw:null,profitKrw:undefined}),rev,true);assert.equal(ok.day.costKrw,null);
});
