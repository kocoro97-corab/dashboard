(function(root){
'use strict';
// 열린 선택 목록을 바깥을 누르면 닫는 공용 처리. 문서에는 누름 감시를 한 벌만 단다(목록이 등록돼 있을 때만).
//  watch({inside,isOpen,close,inline}) → 등록 해제 함수
//   inside: 목록과 그 목록을 여는 단추·입력칸(요소, 배열, 또는 그것을 돌려주는 함수). 여기를 누르면 닫지 않는다.
//   inline: 화면 흐름 안에 있는 목록. 누르는 순간 닫으면 아래 내용이 올라와 엉뚱한 것이 눌리므로,
//           누름이 끝난 뒤(click 처리 뒤, click이 없으면 잠시 뒤) 닫고, 손가락으로 화면을 밀 때는 닫지 않는다.
//   떠 있는 목록(기본)은 누르는 순간 닫는다. 누른 단추는 그대로 눌린다.
const MOVE_MAX=10,CLICK_WAIT=350;
function create(doc,{setTimer=(f,ms)=>root.setTimeout(f,ms),clearTimer=id=>root.clearTimeout(id)}={}){
 const list=new Set();let pressed=null,timer=null,bound=false;
 const nodes=v=>{const x=typeof v==='function'?v():v;return (Array.isArray(x)?x:[x]).filter(Boolean)};
 const hit=(entry,e)=>{const path=e.composedPath?.();return nodes(entry.inside).some(n=>n===e.target||path?.includes?.(n)||!!n.contains?.(e.target))};
 const shut=entry=>{try{if(list.has(entry)&&entry.isOpen())entry.close()}catch{}};
 const drop=()=>{if(timer!==null){clearTimer(timer);timer=null}pressed=null};
 const finish=()=>{const p=pressed;drop();for(const entry of p?.wait||[])shut(entry)};
 function down(e){
  if(e.isPrimary===false)return;
  if(timer!==null)finish();else drop();
  const wait=[];
  for(const entry of [...list]){let out=false;try{out=entry.isOpen()&&!hit(entry,e)}catch{}
   if(!out)continue;if(entry.inline)wait.push(entry);else shut(entry)}
  if(wait.length)pressed={wait,x:e.clientX||0,y:e.clientY||0};
 }
 function up(e){
  if(!pressed||timer!==null||e.isPrimary===false)return;
  if(Math.hypot((e.clientX||0)-pressed.x,(e.clientY||0)-pressed.y)>MOVE_MAX){drop();return}
  timer=setTimer(finish,CLICK_WAIT);
 }
 // click은 눌린 단추의 처리가 다 끝난 다음에 닫는다. 단추가 새로 연 목록은 건드리지 않도록 누를 때 정한 것만 닫는다.
 function click(){if(!pressed||timer===null)return;clearTimer(timer);timer=setTimer(finish,0)}
 const events=[['pointerdown',down],['pointerup',up],['pointercancel',drop],['click',click]];
 function bind(on){if(on===bound)return;bound=on;for(const [name,f] of events)doc[on?'addEventListener':'removeEventListener']?.(name,f,true);if(!on)drop()}
 function watch(entry){
  if(typeof entry?.isOpen!=='function'||typeof entry.close!=='function')throw Error('OUTSIDE_CLOSE_ENTRY');
  list.add(entry);bind(true);
  return ()=>{list.delete(entry);if(!list.size)bind(false)};
 }
 return {watch,size:()=>list.size};
}
let shared=null;
const api={create,watch:entry=>{shared??=root.document?create(root.document):null;return shared?shared.watch(entry):()=>{}}};
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestOutsideCloseV1=Object.freeze(api);
})(typeof window==='undefined'?globalThis:window);
