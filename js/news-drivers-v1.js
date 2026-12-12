/* News menu summary row: market drivers (strongest/weakest themes paired with
 * headlines that name the theme or its leading stocks), today/tomorrow agenda and
 * the outline of today's AI briefing. Pure projection of data already in memory
 * (theme list, received headlines, event context, rendered briefing headings).
 * No network calls or storage. Headline pairing is a title text match only,
 * not a causal claim. */
(function(root){
'use strict';
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const norm=s=>String(s||'').replace(/\s+/g,'').toLowerCase();

function themeKeys(name){
 // "2차전지(소재/부품)" -> ["2차전지(소재/부품)", "2차전지"]; ignore very short keys.
 const full=norm(name),base=norm(String(name||'').split(/[(/·]/)[0]);
 return [...new Set([full,base])].filter(k=>k.length>=2);
}

function pair(keys,articles,used){
 for(const a of articles){
  if(used.has(a.title))continue;
  const t=norm(a.title);
  if(keys.some(k=>t.includes(k))){used.add(a.title);return a}
 }
 return null;
}

function drivers({themeList,themeRows,articles}={},limit=3){
 const list=Array.isArray(themeList?.all)&&themeList.all.length?themeList.all:
  Array.isArray(themeRows)?themeRows.filter(t=>t&&finite(t.rate)).slice().sort((a,b)=>b.rate-a.rate):[];
 const rows=Array.isArray(themeRows)?themeRows:[];
 const news=(Array.isArray(articles)?articles:[]).filter(a=>a&&typeof a.title==='string'&&a.title.trim());
 const used=new Set();
 const build=t=>{
  const detail=rows.find(r=>r&&r.name===t.name);
  const stocks=(Array.isArray(detail?.top)?detail.top:[]).filter(s=>s&&s.name&&finite(s.rate)).slice().sort((a,b)=>Math.abs(b.rate)-Math.abs(a.rate)).slice(0,2)
   .map(s=>({name:String(s.name),code:s.code?String(s.code):null,rate:s.rate}));
  const keys=[...themeKeys(t.name),...stocks.map(s=>norm(s.name)).filter(k=>k.length>=2)];
  return {name:String(t.name),rate:t.rate,stocks,article:pair(keys,news,used)};
 };
 const valid=list.filter(t=>t&&t.name&&finite(t.rate));
 const up=valid.filter(t=>t.rate>0).slice(0,limit).map(build);
 const down=valid.filter(t=>t.rate<0).slice(-limit).reverse().map(build);
 return {up,down,total:valid.length,breadth:valid.length?{up:valid.filter(t=>t.rate>0).length,down:valid.filter(t=>t.rate<0).length}:null};
}

function agenda(period,limit=5){
 const events=Array.isArray(period?.events)?period.events:[];
 return {items:events.filter(e=>e&&e.date&&e.title).slice().sort((a,b)=>(a.priority==='critical'?0:1)-(b.priority==='critical'?0:1)||String(a.date).localeCompare(String(b.date)))
  .slice(0,limit).map(e=>({date:String(e.date),startsAt:e.startsAt||null,title:String(e.title),source:e.source?String(e.source):'',critical:e.priority==='critical'})),
  incomplete:period?.incomplete===true,known:!!period};
}

function outline(headings,limit=5){
 return (Array.isArray(headings)?headings:[]).map((h,i)=>({index:i,text:String(h||'').replace(/\s+/g,' ').trim().slice(0,60)})).filter(h=>h.text).slice(0,limit);
}

const CSS='.ndv-row{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr) minmax(0,1fr);gap:8px;margin:6px 0 10px}'+
'.ndv-box{min-width:0;border:1px solid #344158;border-radius:10px;padding:8px 10px;background:#111c2d}.ndv-box h3{margin:0 0 6px;font-size:14px;display:flex;justify-content:space-between;gap:6px}.ndv-box h3 small{font-weight:400;font-size:11px;color:#8fa3bf}'+
'.ndv-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:3px;font-size:12px}.ndv-list li{min-width:0;display:flex;flex-wrap:wrap;column-gap:6px;row-gap:1px;align-items:baseline}.ndv-art{flex-basis:100%;padding-left:12px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#9fb1c9}.ndv-art a{color:#cfe3ff}'+
'.ndv-list li>*{min-width:0}.ndv-name{flex:none;max-width:42%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}.ndv-rate{flex:none;font-variant-numeric:tabular-nums}.ndv-up{color:#ff8a87}.ndv-down{color:#7fb0ff}'+
'.ndv-sub{color:#9fb1c9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}.ndv-sub a{color:#cfe3ff}.ndv-sep{border-top:1px solid #2c3a52;margin:3px 0}'+
'.ndv-tag{flex:none;font-size:11px;padding:0 6px;border-radius:999px;background:#1b2740;color:#c9d6e8}.ndv-tag.critical{background:#4f1a1a;color:#ffb0ae}'+
'.ndv-idx{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:3px;font-size:11px}.ndv-idx div{min-width:0;background:#172238;border-radius:5px;padding:2px 5px;display:flex;justify-content:space-between;gap:4px}.ndv-idx span{color:#9fb1c9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ndv-box h3+.ndv-idx{margin-top:0}.ndv-box .ndv-list+h3,.ndv-box p+h3,.ndv-box button+h3{margin-top:8px}'+
'.ndv-muted{font-size:11px;color:#8fa3bf;margin:4px 0 0}.ndv-box button{font-size:12px;text-align:left;background:none;border:0;color:#cfe3ff;padding:1px 0;cursor:pointer;min-height:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}.ndv-box button:hover{text-decoration:underline}'+
'.ndv-box .ndv-chip{display:inline-block;margin-top:5px;font-size:12px;padding:2px 9px;border-radius:999px;background:#1b2740;border:1px solid #344158!important;color:#e8eef8!important}'+
'@media(max-width:1100px){.ndv-row{grid-template-columns:repeat(2,minmax(0,1fr))}.ndv-row>.ndv-drivers{grid-column:1/-1}}@media(max-width:600px){.ndv-row{grid-template-columns:1fr}.ndv-name{max-width:50%}}';

function render(host,m,{onHolding,onOutline,onTheme}={}){
 if(!host||!m)return;
 const doc=host.ownerDocument||root.document;if(!doc)return;
 const el=(t,c,x)=>{const e=doc.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=String(x);return e};
 const pct=v=>(v>0?'+':'')+v.toFixed(2)+'%';
 host.replaceChildren();host.className='ndv-row';host.setAttribute('aria-label','오늘의 시장 동인·일정·브리핑 요지');
 if(!doc.getElementById('ndvStyle')){const st=el('style');st.id='ndvStyle';st.textContent=CSS;(doc.head||host).append(st)}

 const d=m.drivers,box=el('section','ndv-box ndv-drivers'),h=el('h3',null,'시장 동인 · 테마 ↔ 기사');
 h.append(el('small',null,d.breadth?'상승 '+d.breadth.up+' / 하락 '+d.breadth.down+' 테마':'테마 미수신'));box.append(h);
 const list=el('ul','ndv-list');
 const line=(t,dir)=>{const li=el('li'),name=el('button','ndv-name',t.name);name.type='button';name.title=t.name+' · 산업·테마에서 상세';name.addEventListener('click',()=>onTheme?.(t));
  const sub=el('span','ndv-sub');
  if(t.stocks.length)sub.append(doc.createTextNode(t.stocks.map(s=>s.name+' '+pct(s.rate)).join(', ')));
  else sub.append(doc.createTextNode('대표 종목 미수신'));
  li.append(name,el('span','ndv-rate '+dir,pct(t.rate)),sub);
  if(t.article){const art=el('div','ndv-art','↳ ');const a=el(t.article.href?'a':'span',null,t.article.title);if(t.article.href){a.href=t.article.href;a.target='_blank';a.rel='noopener noreferrer'}a.title=t.article.title+(t.article.source?' · '+t.article.source:'');art.append(a);if(t.article.source)art.append(doc.createTextNode(' · '+t.article.source));li.append(art)}
  return li};
 for(const t of d.up)list.append(line(t,'ndv-up'));
 if(d.up.length&&d.down.length)list.append(el('li','ndv-sep'));
 for(const t of d.down)list.append(line(t,'ndv-down'));
 if(!d.up.length&&!d.down.length)list.append(el('li','ndv-muted','테마 자료를 받는 중이거나 아직 없습니다 · 산업·테마 메뉴와 같은 자료를 씁니다.'));
 box.append(list,el('p','ndv-muted','↳ 기사는 제목에 테마·종목명이 들어간 수신 기사만 연결합니다 · 원인 판정 아님 · 네이버 테마 · 실시간 아님'));
 host.append(box);

 const ag=el('section','ndv-box');ag.append(el('h3',null,'다가오는 일정 · 7일'));
 const al=el('ul','ndv-list');
 for(const e of m.agenda.items){const li=el('li'),time=e.startsAt?new Date(e.startsAt):null,hm=time&&Number.isFinite(time.getTime())?' '+time.toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false}):'';
  li.append(el('span','ndv-tag'+(e.critical?' critical':''),e.date.slice(5)+hm),el('span','ndv-sub',e.title+(e.source?' · '+e.source:'')));li.title=e.title+' · 공식 일정 · 매매 신호 아님';al.append(li)}
 if(!m.agenda.items.length)al.append(el('li','ndv-muted',m.agenda.known?'7일 안에 수집된 주요 공식 일정 없음':'일정 자료 확인 중'));
 ag.append(al);if(m.agenda.incomplete)ag.append(el('p','ndv-muted','일부 일정 원천 미연결 · 공식 출처 재확인 필요'));
 host.append(ag);

 const br=el('section','ndv-box');br.append(el('h3',null,'오늘 AI 브리핑 요지'));
 if(m.outline.length){const ol=el('ul','ndv-list');for(const o of m.outline){const li=el('li'),b=el('button',null,(o.index+1)+'. '+o.text);b.type='button';b.title='원문의 해당 위치로 이동';b.addEventListener('click',()=>onOutline?.(o.index));li.append(b);ol.append(li)}br.append(ol)}
 else br.append(el('p','ndv-muted',m.briefingState==='loading'?'브리핑 원문 확인 중':'표시된 오늘 브리핑 원문 없음 · 소유자 로그인 시 원문 소제목이 표시됩니다.'));
 if(finite(m.holdingArticles)&&m.holdingArticles>0){const c=el('button','ndv-chip','보유종목 언급 기사 '+m.holdingArticles+'건 보기');c.type='button';c.addEventListener('click',()=>onHolding?.());br.append(c)}
 if(Array.isArray(m.indices)&&m.indices.length){
  br.append(el('h3',null,'주요 지표 · 수신값'));const g=el('div','ndv-idx');
  for(const q of m.indices){const d=el('div');d.append(el('span',null,q.label),el('b',q.chg>0?'ndv-up':q.chg<0?'ndv-down':null,(q.chg>0?'+':'')+q.chg.toFixed(2)+'%'));d.title=q.label+' '+q.p.toLocaleString('ko-KR',{maximumFractionDigits:2})+(q.stale?' · 지연·갱신 실패 값':'')+' · 실시간 아님';if(q.stale)d.style.opacity='.6';g.append(d)}
  br.append(g,el('p','ndv-muted','다른 메뉴에서 이미 받은 값 · 실시간 아님 · 흐린 값은 지연'));
 }
 host.append(br);
}

const api=Object.freeze({drivers,agenda,outline,themeKeys,render});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestNewsDriversV1=api;
})(typeof globalThis!=='undefined'?globalThis:this);
