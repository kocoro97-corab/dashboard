/* Relative-strength quadrant for the sectors menu.
 * x = 20-day relative return vs benchmark (trend), y = 5-day relative return (recent momentum).
 * Points come only from already verified, date-aligned windows computed by the page.
 * Descriptive only: no fund-flow claim and no buy/sell signal. No I/O. */
(function(root){
'use strict';
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const ZONES=Object.freeze({lead:{label:'주도',note:'추세·최근 모두 강함',color:'#2fbf71'},weak:{label:'약화',note:'추세 강함·최근 꺾임',color:'#e0a63a'},improve:{label:'개선',note:'추세 약함·최근 반등',color:'#4f8ff7'},lag:{label:'부진',note:'추세·최근 모두 약함',color:'#ef5350'}});

function zone(x,y){return x>=0?(y>=0?'lead':'weak'):(y>=0?'improve':'lag')}

// entries: [{id,name,windows:{5:[relatives...],20:[relatives...]}}] or direct {x,y}.
function points(entries){
 return (Array.isArray(entries)?entries:[]).map(e=>{
  const x=finite(e?.x)?e.x:null,y=finite(e?.y)?e.y:null;
  return x===null||y===null?null:{id:String(e.id??e.name),name:String(e.name??e.id),x,y,zone:zone(x,y)};
 }).filter(Boolean);
}

// Equal-weight mean of member relatives; any missing member drops the whole entry (no partial averages).
function mean(values){return Array.isArray(values)&&values.length&&values.every(finite)?values.reduce((a,b)=>a+b,0)/values.length:null}

function summary(list){
 const out={};for(const k of Object.keys(ZONES))out[k]=list.filter(p=>p.zone===k).sort((a,b)=>Math.hypot(b.x,b.y)-Math.hypot(a.x,a.y));
 return out;
}

function render(host,list,{onSelect,benchmark='기준 지수',missing=0}={}){
 if(!host)return null;
 const doc=host.ownerDocument||root.document;if(!doc)return null;
 const NS='http://www.w3.org/2000/svg';
 const el=(t,c,x)=>{const e=doc.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=String(x);return e};
 const sv=(t,a={})=>{const e=doc.createElementNS(NS,t);for(const [k,v] of Object.entries(a))e.setAttribute(k,String(v));return e};
 host.replaceChildren();
 const box=el('section','sqv');box.dataset.module='sector-quadrant-v1';
 const style=el('style');style.textContent='.sqv{margin:8px 0;padding:8px 10px;border:1px solid #465775;border-radius:10px;background:#131d30;min-width:0}.sqv h3{margin:0 0 4px;font-size:14px}'+
  '.sqv-chips{display:flex;flex-wrap:wrap;gap:5px;margin:4px 0 6px}.sqv-chip{font-size:12px;padding:2px 8px;border-radius:999px;background:#1b2740;color:#c9d6e8;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sqv-chip b{margin-right:4px}'+
  '.sqv-body{display:grid;grid-template-columns:minmax(0,480px) minmax(0,1fr);gap:8px;align-items:start}.sqv svg{width:100%;max-width:520px;height:auto;display:block;overflow:hidden;background:#0f1828;border-radius:6px}'+
  '.sqv svg text{font-size:11px;fill:#c9d6e8}.sqv svg .sqv-z{font-size:12px;font-weight:700;opacity:.55}.sqv svg circle{cursor:pointer}.sqv svg circle:hover{stroke:#fff;stroke-width:2}'+
  '.sqv-list{font-size:12px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.sqv-list div{min-width:0}.sqv-list strong{display:block;font-size:12px}.sqv-list span{display:block;color:#9fb1c9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'+
  '.sqv-side{display:flex;flex-direction:column;gap:8px;min-width:0}.sqv-list em{display:block;font-style:normal;font-size:11px;color:#8fa3bf}.sqv-guide{font-size:12px;border-top:1px solid #2c3a52;padding-top:6px;display:flex;flex-direction:column;gap:2px}.sqv-guide span{color:#b6c5d9}'+
  '.sqv-note{font-size:11px;color:#9fb1c9;margin:4px 0 0}@media(max-width:900px){.sqv-body{grid-template-columns:1fr}}';
 box.append(style,el('h3',null,'상대강도 4분면 · 가로 20일 · 세로 5일 · '+benchmark+' 대비'));
 if(!list.length){box.append(el('p','sqv-note','5일·20일 모두 같은 거래일로 검증된 항목이 없어 4분면을 그리지 않습니다'+(missing?' · 제외 '+missing+'개':'')+'. 시계열 조회 후 다시 표시됩니다.'));host.append(box);return box}
 const groups=summary(list),chips=el('div','sqv-chips');
 for(const [k,z] of Object.entries(ZONES)){const c=el('span','sqv-chip');c.style.borderLeft='3px solid '+z.color;c.append(el('b',null,z.label+' '+groups[k].length));c.append(doc.createTextNode(groups[k].slice(0,2).map(p=>p.name).join(', ')||'-'));c.title=z.note;chips.append(c)}
 box.append(chips);
 const W=420,H=300,P=28,lim=Math.max(1,...list.map(p=>Math.abs(p.x)),...list.map(p=>Math.abs(p.y)))*1.15;
 const sx=x=>P+(x+lim)/(2*lim)*(W-2*P),sy=y=>H-P-(y+lim)/(2*lim)*(H-2*P);
 const svg=sv('svg',{viewBox:'0 0 '+W+' '+H,role:'img','aria-label':'상대강도 4분면 · '+Object.entries(ZONES).map(([k,z])=>z.label+' '+groups[k].length+'개').join(', ')});
 for(const [k,x,y,anchor] of [['lead',W-P-4,P+14,'end'],['weak',W-P-4,H-P-6,'end'],['improve',P+4,P+14,'start'],['lag',P+4,H-P-6,'start']]){const t=sv('text',{x,y,'text-anchor':anchor,class:'sqv-z',fill:ZONES[k].color});t.style.fill=ZONES[k].color;t.textContent=ZONES[k].label;svg.append(t)}
 svg.append(sv('line',{x1:sx(0),y1:P,x2:sx(0),y2:H-P,stroke:'#56647a'}),sv('line',{x1:P,y1:sy(0),x2:W-P,y2:sy(0),stroke:'#56647a'}));
 const ax=(x,y,txt,anchor)=>{const t=sv('text',{x,y,'text-anchor':anchor});t.textContent=txt;svg.append(t)};
 ax(W-P,sy(0)-4,'20일 +','end');ax(P,sy(0)-4,'20일 −','start');ax(sx(0)+4,P-8,'5일 +','start');ax(sx(0)+4,H-8,'5일 −','start');
 const labelled=new Set(list.slice().sort((a,b)=>Math.hypot(b.x,b.y)-Math.hypot(a.x,a.y)).slice(0,8).map(p=>p.id));
 for(const p of list){
  const c=sv('circle',{cx:sx(p.x).toFixed(1),cy:sy(p.y).toFixed(1),r:5,fill:ZONES[p.zone].color,'fill-opacity':.85,tabindex:0});
  const title=sv('title');title.textContent=p.name+' · 20일 '+(p.x>0?'+':'')+p.x.toFixed(2)+'%p · 5일 '+(p.y>0?'+':'')+p.y.toFixed(2)+'%p · '+ZONES[p.zone].label;c.append(title);
  if(onSelect){c.addEventListener('click',()=>onSelect(p));c.addEventListener('keydown',e=>{if(e.key==='Enter')onSelect(p)})}
  svg.append(c);
  if(labelled.has(p.id)){const right=sx(p.x)>W/2,t=sv('text',{x:(sx(p.x)+(right?-7:7)).toFixed(1),y:(sy(p.y)+4).toFixed(1),'text-anchor':right?'end':'start'});t.textContent=p.name.length>10?p.name.slice(0,10)+'…':p.name;svg.append(t)}
 }
 const listBox=el('div','sqv-list');
 for(const [k,z] of Object.entries(ZONES)){const d=el('div'),s=el('strong',null,z.label+' · '+z.note);s.style.color=z.color;d.append(s);const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null,ax2=avg(groups[k].map(p=>p.x)),ay2=avg(groups[k].map(p=>p.y));if(ax2!==null)d.append(el('em',null,'평균 20일 '+(ax2>0?'+':'')+ax2.toFixed(1)+' · 5일 '+(ay2>0?'+':'')+ay2.toFixed(1)));for(const p of groups[k].slice(0,6))d.append(el('span',null,p.name+' '+(p.x>0?'+':'')+p.x.toFixed(1)+' / '+(p.y>0?'+':'')+p.y.toFixed(1)));if(!groups[k].length)d.append(el('span',null,'없음'));listBox.append(d)}
 const side=el('div','sqv-side');side.append(listBox);
 const guide=el('div','sqv-guide');guide.append(el('strong',null,'읽는 법 · 상대 회전'));
 for(const t of ['보통 개선 → 주도 → 약화 → 부진 순으로 시계 방향으로 돕니다.','개선: 추세는 약하지만 최근 반등 · 관찰 후보 목록에 올려 볼 구역','주도: 추세와 최근 모두 시장보다 강함 · 이미 오른 만큼 추격 위험 점검','약화: 추세는 강하지만 최근 꺾임 · 보유 중이면 비중·손절선 점검','부진: 둘 다 약함 · 반등 근거 확인 전까지 관망'])guide.append(el('span',null,t));
 side.append(guide);
 const body=el('div','sqv-body');body.append(svg,side);box.append(body);
 box.append(el('p','sqv-note','단위 %p · 같은 거래일로 맞춘 확정 종가 기준 상대 가격수익률 · 구성종목 표본은 동일가중 · 자금 유입·매수 신호 아님'+(missing?' · 5일·20일 검증 안 된 '+missing+'개 제외':'')));
 host.append(box);return box;
}

const api=Object.freeze({ZONES,zone,points,mean,summary,render});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestSectorQuadrantV1=api;
})(typeof globalThis!=='undefined'?globalThis:this);
