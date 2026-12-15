(function(root){
'use strict';
/* 내 계좌관리 목록 공용 부품: 보유종목·매매내역을 카드 대신 한 줄 목록으로 그린다.
 * - 넓으면 한 줄(머리글 있음), 목록 폭이 좁으면 두 줄(첫 줄: 이름·금액, 둘째 줄: 나머지를 '이름 값'으로).
 *   화면 폭이 아니라 목록 상자 폭으로 정한다(넓은 화면에서 계좌 목록을 나란히 놓아도 맞게 바뀐다).
 * - 아래 쪽 번호(« ‹ 1 2 3 › »)로 바로 이전 자료로 간다. 한 쪽은 작게 그려 화면을 빨리 연다.
 * - 값은 화면에만 그리고 어디에도 저장하지 않는다. */
const doc=root.document;
const CSS=`.al{container-type:inline-size;min-width:0;display:grid;gap:4px}
.al-head,.al-row{display:grid;grid-template-columns:var(--al-cols);gap:2px 10px;align-items:baseline;min-width:0}
.al-head{font-size:11px;color:var(--muted,#9fb0c8);padding:0 8px 2px;border-bottom:1px solid #2c3a52}
.al-head>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.al-row{padding:6px 8px;border-bottom:1px solid #1f2a3c;font-size:13px}.al-row:nth-child(even){background:#ffffff06}
.al-row.al-click{cursor:pointer}.al-row.al-click:focus-visible{outline:2px solid #4aa3ff;outline-offset:-2px}
.al-a,.al-b{display:contents}.al-c{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.al-num{text-align:right;font-variant-numeric:tabular-nums}.al-name{font-weight:700}
.al-c[data-wide-label]::before{content:none}
.al-detail{grid-column:1/-1;order:999;font-size:12px;color:var(--muted,#9fb0c8);white-space:normal;overflow-wrap:anywhere}
.al-link{background:none;border:0;padding:0;margin:0;font:inherit;color:inherit;cursor:pointer;text-align:left;text-decoration:underline dotted 1px;text-underline-offset:3px}
.al-tag{display:inline-block;font-size:11px;font-weight:400;border-radius:6px;padding:0 5px;margin-left:5px;border:1px solid #3a4a64;color:#cfe0f5;vertical-align:1px}
.al-tag.buy{color:#ff8a8a;border-color:#a94a4a}.al-tag.sell{color:#7fb6ff;border-color:#3d6aa8}.al-tag.inc{color:#8fe3b0;border-color:#3f8a5c}.al-tag.warn{color:#ffd27a;border-color:#8a6a2c}
.al-up{color:#ff8a8a}.al-down{color:#7fb6ff}
.al-empty{margin:0;padding:8px;font-size:12px;color:var(--muted,#9fb0c8)}
.al-pager{display:flex;flex-wrap:wrap;gap:4px;justify-content:center;align-items:center;margin-top:4px}
.al-pager button{min-width:36px;min-height:34px;padding:4px 8px;border-radius:7px}.al-pager button[aria-current=page]{background:#203e5e;border-color:#4aa3ff;font-weight:700}
.al-pager span{font-size:12px;color:var(--muted,#9fb0c8);padding:0 2px}
.al-groups{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,620px),1fr));gap:12px;min-width:0;align-items:start}
.al-panel{border:1px solid #2c3a52;border-radius:9px;padding:8px;min-width:0;display:grid;gap:6px}
.al-panel>h3{margin:0;font-size:14px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 10px;min-width:0}.al-panel>h3 small{font-size:12px;font-weight:400;color:var(--muted,#9fb0c8)}
@container (max-width:560px){
 .al-head{display:none}
 .al-row{display:block}
 .al-a{display:flex;justify-content:space-between;gap:2px 10px;align-items:baseline;min-width:0}
 .al-a>.al-c:first-child{flex:1 1 auto}.al-a>.al-c{flex:0 1 auto}
 .al-b{display:flex;flex-wrap:wrap;gap:0 10px;font-size:12px;color:var(--muted,#9fb0c8);margin-top:2px}
 .al-b>.al-c{text-align:left;white-space:nowrap}
 .al-b>.al-c[data-label]::before{content:attr(data-label) ' ';color:#71829b}
 .al-detail{margin-top:3px}
}
.al.al-wide8 .al-head,.al.al-wide8 .al-row{font-size:12.5px}
@container (min-width:561px) and (max-width:700px){.al.al-wide8 .al-row,.al.al-wide8 .al-head{gap:2px 6px;font-size:12px}}`;
let styled=false;
function style(){if(styled||!doc?.head)return;const s=doc.createElement('style');s.textContent=CSS;s.dataset.accountList='v1';doc.head.append(s);styled=true}
const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
// 쪽 번호. pages 쪽 중 page(1부터). 가까운 번호 5개와 처음·끝을 보여 준다.
function pageList(page,pages){
 if(pages<=7)return Array.from({length:pages},(_,i)=>i+1);
 const out=[1],from=Math.max(2,Math.min(page-2,pages-5)),to=Math.min(pages-1,Math.max(page+2,6));
 if(from>2)out.push('…');for(let i=from;i<=to;i++)out.push(i);if(to<pages-1)out.push('…');out.push(pages);return out;
}
function pager(page,pages,go,{label='목록'}={}){
 const nav=el('nav',null,'al-pager');nav.setAttribute('aria-label',label+' 쪽 번호');if(pages<=1){nav.hidden=true;return nav}
 const b=(text,target,aria,current)=>{const x=el('button',text);x.type='button';if(aria)x.setAttribute('aria-label',aria);if(current)x.setAttribute('aria-current','page');x.disabled=!current&&(target<1||target>pages||target===page);x.addEventListener('click',()=>go(target));return x};
 nav.append(b('«',1,'첫 쪽',false),b('‹',page-1,'이전 쪽',false));
 for(const p of pageList(page,pages))nav.append(p==='…'?el('span','…'):b(String(p),p,p+'쪽',p===page));
 nav.append(b('›',page+1,'다음 쪽',false),b('»',pages,'끝 쪽',false));
 return nav;
}
function clampPage(page,total,size){const pages=Math.max(1,Math.ceil(total/size));return {page:Math.min(Math.max(1,page|0||1),pages),pages}}
// cols: [{key,label,short?,num?,line:1|2,order?,width}] — line 1 칸은 좁을 때 첫 줄, line 2 칸은 둘째 줄.
// 넓을 때는 order 순서로 한 줄에 놓인다(없으면 넣은 순서).
// rows: [{cells:{key:text|Node}, tones:{key:'al-up'|'al-down'}, detail?:string, open?:bool, onToggle?:fn(open)}]
function table(cols,rows,{empty='자료가 없어요.',className='',label='목록'}={}){
 style();
 const wrap=el('div',null,'al'+(className?' '+className:''));wrap.setAttribute('role','table');wrap.setAttribute('aria-label',label);
 const ordered=cols.map((c,i)=>({...c,o:c.order??i}));
 wrap.style.setProperty?.('--al-cols',ordered.slice().sort((a,b)=>a.o-b.o).map(c=>c.width||'minmax(0,1fr)').join(' '));
 const head=el('div',null,'al-head');head.setAttribute('role','row');
 for(const c of ordered.slice().sort((a,b)=>a.o-b.o)){const h=el('span',c.label,c.num?'al-num':'');h.setAttribute('role','columnheader');head.append(h)}
 wrap.append(head);
 if(!rows.length){wrap.append(el('p',empty,'al-empty'));return wrap}
 for(const r of rows){
  const row=el('div',null,'al-row'),a=el('div',null,'al-a'),b=el('div',null,'al-b');row.setAttribute('role','row');
  for(const c of ordered){
   const v=r.cells?.[c.key],cell=el('span',null,'al-c'+(c.num?' al-num':'')+(c.name?' al-name':'')+(r.tones?.[c.key]?' '+r.tones[c.key]:''));cell.setAttribute('role','cell');cell.style.order=String(c.o);
   // false = 이 줄에는 해당 없음(빈 칸, 좁을 때 이름표도 숨김). null·'' = 값 모름(—).
   if(v&&typeof v==='object'&&v.nodeType)cell.append(v);else cell.textContent=v===false?'':v==null||v===''?'—':String(v);
   if(c.line===2&&v!==false&&(c.short??c.label))cell.dataset.label=c.short??c.label;
   if(typeof v==='string'&&v.length>12)cell.title=v;
   (c.line===2?b:a).append(cell);
  }
  row.append(a,b);
  // 상세 줄은 다시 그리지 않고 그 자리에서 펼친다(onToggle로 펼침 상태만 알려 준다).
  if(r.detail){
   const d=el('div',r.detail,'al-detail');d.hidden=!r.open;row.append(d);row.className+=' al-click';row.tabIndex=0;row.setAttribute('aria-expanded',String(!!r.open));
   const go=()=>{d.hidden=!d.hidden;row.setAttribute('aria-expanded',String(!d.hidden));try{r.onToggle?.(!d.hidden)}catch{}};
   row.addEventListener('click',e=>{if(e?.target?.closest?.('a,button'))return;go()});row.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault?.();go()}});
  }
  wrap.append(row);
 }
 return wrap;
}
root.MYInvestAccountListV1=Object.freeze({CSS,table,pager,pageList,clampPage,style});
})(globalThis);
