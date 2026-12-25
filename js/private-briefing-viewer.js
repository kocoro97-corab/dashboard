/* Read-only presentation of verified briefing text. No HTML interpreter, eval,
 * embedded documents, remote resources or original mutations. */
(function(root){
'use strict';
const SVG='http://www.w3.org/2000/svg';
const containers=new Set(['grid','grid-item','box','card','title','row','text','caption','link','svg','line','rect','path','circle','polyline','polygon','g','p','strong','em','ul','ol','li','blockquote','table','thead','tbody','tr','th','td','h1','h2','h3','h4','h5','h6']);
const blocked=new Set(['script','style','iframe','object','embed','form','input','button','textarea','select','img','image','use','foreignobject','animate','set','audio','video','source','meta','base','head']);
const svgTags=new Set(['svg','line','rect','path','circle','polyline','polygon','g','text','title']);
function decode(s){return String(s).replace(/&(?:#(x[\da-f]+|\d+)|([a-z]+));/gi,(raw,n,name)=>{
 if(n){const v=n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n);return v>0&&v<=0x10ffff&&!(v>=0xd800&&v<=0xdfff)?String.fromCodePoint(v):'\ufffd'}
 return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '})[name.toLowerCase()]??raw;
})}
function attributes(tag){const out={};for(const a of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(?:"([^"]*)"|'([^']*)'|(-?\d+(?:\.\d+)?))\s*\}|([^\s/>]+))/g))out[a[1].toLowerCase()]=decode(a[2]??a[3]??a[4]??a[5]??a[6]??a[7]??'');return out}
function tokens(text){
 const out=[];let i=0,pending=0;
 while(i<text.length){
  const start=text.indexOf('<',i);if(start<0)break;
  if(text.startsWith('<!--',start)){
   if(start>pending)out.push(text.slice(pending,start));
   const end=text.indexOf('-->',start+4);pending=i=end<0?text.length:end+3;continue;
  }
  if(!/^<\/?[A-Za-z]/.test(text.slice(start,start+3))){i=start+1;continue}
  // Scan quoted attributes without evaluating any expression.
  let end=start+1,quote=null,escaped=false;
  for(;end<text.length;end++){
   const c=text[end];if(quote){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c===quote)quote=null;}
   else if(c==='"'||c==="'")quote=c;else if(c==='>')break;
  }
  if(end===text.length)break;
  if(start>pending)out.push(text.slice(pending,start));
  out.push(text.slice(start,end+1));pending=i=end+1;
  if(out.length>12000)throw Error('VIEWER_LIMIT');
 }
 if(pending<text.length)out.push(text.slice(pending));
 return out;
}
function presentationTokens(text){
 // Preserve Chart's literal JSON unchanged; convert legacy inline references only outside it.
 const out=[];let buffer='';
 const flush=()=>{if(!buffer)return;const normalized=buffer.replace(/<Cite\b[^>]*\/?>/gi,'〔인용〕').replace(/<\/Cite\s*>/gi,'').replace(/<Link\b([^>]*)>([\s\S]*?)<\/Link>/gi,(_,attrs,label)=>{const href=safeUrl(attributes(attrs).url||'');return href?'['+label+']('+href+')':label});
  for(const t of tokens(normalized)){out.push(t);if(out.length>12000)throw Error('VIEWER_LIMIT')}buffer='';};
 for(const t of tokens(text)){if(/^<Chart\b/i.test(t)){flush();out.push(t);}else buffer+=t}
 flush();return out;
}
function parse(text){
 if(typeof text!=='string'||text.length>280000)throw Error('VIEWER_SIZE');
 const tree={tag:'root',children:[]},stack=[tree];let skip=null,count=0,dynamicDepth=0,chartCount=0,chartCells=0;
 const activeSvg=()=>stack.findLast(n=>n.tag==='svg');
 const unavailable=()=>{const svg=activeSvg();if(svg)svg.dynamic=true;else stack.at(-1).children.push({tag:'visual-unavailable',children:[]})};
 for(const token of presentationTokens(text)){
  if(++count>12000)throw Error('VIEWER_LIMIT');
  const m=/^<(\/?)([A-Za-z][\w:-]*)\b/.exec(token),tag=m?.[2].toLowerCase();
  if(skip){if(m?.[1]&&tag===skip)skip=null;continue}
  if(token.startsWith('<!--'))continue;
  if(!m){
   // Drop unsupported dynamic control blocks as a unit instead of showing a misleading partial graph.
   let last=0;
   for(const directive of token.matchAll(/\{#(?:each|if)\b|\{\/(?:each|if)\s*\}/g)){
    if(!dynamicDepth&&directive.index>last)stack.at(-1).children.push(token.slice(last,directive.index));
    if(directive[0][1]==='#'){if(!dynamicDepth)unavailable();dynamicDepth++;}else if(dynamicDepth)dynamicDepth--;
    last=directive.index+directive[0].length;
   }
   if(!dynamicDepth&&last<token.length){const tail=token.slice(last);if(activeSvg()&&/\{[^{}]+\}/.test(tail))activeSvg().dynamic=true;else stack.at(-1).children.push(tail)}
   continue;
  }
  if(dynamicDepth)continue;
  if(m){
   if(blocked.has(tag)){if(activeSvg())activeSvg().dynamic=true;if(!m[1]&&!/\/\s*>$/.test(token)&&!['img','image','input','meta','base','source','embed'].includes(tag))skip=tag;continue}
   if(m[1]){for(let i=stack.length-1;i>0;i--)if(stack[i].tag===tag){stack.length=i;break}continue}
   if(tag==='cite'){stack.at(-1).children.push({tag:'citation',children:[]});continue}
   if(['divider','hr','br','icon'].includes(tag)){stack.at(-1).children.push({tag:tag==='br'?'br':tag==='icon'?'icon':'hr',children:[]});continue}
   if(tag==='chart'){
    const chart=++chartCount<=12?parseChart(token):null;
    if(chart)chartCells+=chart.rows.length*chart.series.length;
    if(chart&&chartCells<=1200&&!activeSvg())stack.at(-1).children.push({tag:'chart',chart,children:[]});else unavailable();
    continue;
   }
   if(!containers.has(tag)){if(activeSvg())activeSvg().dynamic=true;else if(['appblock','asyncimage','asyncimagegroup','graph','mapwidgetv2','learningviz','flow','carousel'].includes(tag)){unavailable();if(!/\/\s*>$/.test(token)&&['appblock','flow','carousel'].includes(tag))skip=tag;}continue;}
   const node={tag,attrs:attributes(token),children:[]};
   // SVG attributes with expressions are not executable and must not become partial graphs.
   const svg=tag==='svg'?node:activeSvg();
   if(svg&&/\{/.test(token.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\{\s*-?\d+(?:\.\d+)?\s*\}/g,'')))svg.dynamic=true;
   stack.at(-1).children.push(node);
   if(!/\/\s*>$/.test(token)&&!['line','rect','path','circle','polyline','polygon'].includes(tag)){
    if(stack.length>=32)throw Error('VIEWER_DEPTH');stack.push(node);
   }
  }
 }
 return tree;
}
function safeUrl(value){try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null}catch{return null}}
function inline(d,host,text,depth=0){
 text=decode(text);if(depth>6||text.length>4096){host.append(d.createTextNode(text));return}
 const pattern=/!\[([^\]]*)\]\([^\n)]*\)|\[([^\]]+)\]\(([^\s)]+)\)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|`([^`\n]+)`|\*([^*\n]+)\*/g;let last=0;
 for(const m of text.matchAll(pattern)){
  host.append(d.createTextNode(text.slice(last,m.index)));last=m.index+m[0].length;
  if(m[1]!==undefined){host.append(d.createTextNode(m[1]));continue}
  const link=m[2]!==undefined,href=link?safeUrl(m[3]):null;
  const el=d.createElement(link&&href?'a':m[4]||m[5]?'strong':m[6]?'code':m[7]?'em':'span');
  if(href){el.href=href;el.target='_blank';el.rel='noopener noreferrer'}
  inline(d,el,m[2]??m[4]??m[5]??m[6]??m[7]??'',depth+1);host.append(el);
 }
 host.append(d.createTextNode(text.slice(last)));
}
function markdown(d,host,text){
 const lines=text.replace(/\r\n?/g,'\n').split('\n');let i=0;
 const cells=line=>line.trim().replace(/^\||\|$/g,'').split('|').map(x=>x.trim());
 const divider=line=>/^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
 while(i<lines.length){
  const s=lines[i];if(!s.trim()){i++;continue}
  if(s.includes('|')&&i+1<lines.length&&divider(lines[i+1])){
   const scroll=d.createElement('div');scroll.className='mipr-table-scroll';const table=d.createElement('table'),head=d.createElement('thead'),tr=d.createElement('tr');
   for(const c of cells(s)){const th=d.createElement('th');inline(d,th,c);tr.append(th)}head.append(tr);table.append(head);i+=2;const body=d.createElement('tbody');
   while(i<lines.length&&lines[i].includes('|')&&lines[i].trim()){const row=d.createElement('tr');for(const c of cells(lines[i++])){const td=d.createElement('td');inline(d,td,c);row.append(td)}body.append(row)}
   table.append(body);scroll.append(table);host.append(scroll);continue;
  }
  const h=/^\s*(#{1,6})\s+(.+)$/.exec(s),list=/^\s*(?:([-*+])|\d+[.)])\s+(.+)$/.exec(s);
  if(h){const el=d.createElement('h'+h[1].length);inline(d,el,h[2]);host.append(el);i++;continue}
  if(/^\s*(?:---+|\*\*\*+)\s*$/.test(s)){host.append(d.createElement('hr'));i++;continue}
  if(list){const el=d.createElement(list[1]?'ul':'ol');while(i<lines.length){const item=/^\s*(?:[-*+]|\d+[.)])\s+(.+)$/.exec(lines[i]);if(!item)break;const li=d.createElement('li');inline(d,li,item[1]);el.append(li);i++}host.append(el);continue}
  const quote=/^\s*>\s?(.*)/.exec(s),el=d.createElement(quote?'blockquote':'p');inline(d,el,quote?quote[1]:s);host.append(el);i++;
 }
}
function svgAttributes(el,attrs){
 const numeric={x:'x',y:'y',x1:'x1',x2:'x2',y1:'y1',y2:'y2',width:'width',height:'height',rx:'rx',ry:'ry',cx:'cx',cy:'cy',r:'r',fontsize:'font-size',strokewidth:'stroke-width'};
 for(const [rawKey,value] of Object.entries(attrs||{})){
  const key=({'font-size':'fontsize','stroke-width':'strokewidth','text-anchor':'textanchor','font-weight':'fontweight'})[rawKey]??rawKey;
  if(numeric[key]&&/^-?\d+(?:\.\d+)?$/.test(value)&&Math.abs(Number(value))<=100000)el.setAttribute(numeric[key],value);
  else if(key==='viewbox'&&/^[-\d. ,]+$/.test(value)&&value.trim().split(/[ ,]+/).length===4&&value.trim().split(/[ ,]+/).every(v=>Number.isFinite(Number(v))&&Math.abs(Number(v))<=100000))el.setAttribute('viewBox',value);
  else if(['fill','stroke'].includes(key)&&/^(?:#[\da-f]{3,8}|none|currentColor|white|black|red|blue|green|orange|gray|grey|transparent)$/i.test(value))el.setAttribute(key,value);
  else if(key==='opacity'&&Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=1)el.setAttribute(key,value);
  else if(key==='textanchor'&&['start','middle','end'].includes(value))el.setAttribute('text-anchor',value);
  else if(key==='fontweight'&&/^(?:[1-9]00|bold|normal)$/.test(value))el.setAttribute('font-weight',value);
  else if(key==='d'&&value.length<=4000&&/^[MmZzLlHhVvCcSsQqTtAa0-9eE+.,\s-]+$/.test(value))el.setAttribute('d',value);
  else if(key==='points'&&value.length<=4000&&/^[-\d.eE+,\s]+$/.test(value))el.setAttribute('points',value);
 }
}
// Text in original diagrams often has no colour of its own and inherits the light reader colour, which vanishes on pale boxes.
// Work only from the accepted attributes: find what is drawn under the text's centre and, when the contrast is below 3:1,
// use dark or light text instead. The original text, tags and attributes are not changed.
const INK={light:'#dbeafe',dark:'#182331',paper:'#122034'};
const NAMED={white:'#fff',black:'#000',red:'#f00',blue:'#00f',green:'#008000',orange:'#ffa500',gray:'#808080',grey:'#808080'};
function rgba(v){
 v=String(v).toLowerCase();if(v==='none'||v==='transparent')return null;
 let h=(v==='currentcolor'?INK.light:NAMED[v]||v).slice(1);if(h.length<5)h=h.replace(/./g,'$&$&');if(h.length!==6&&h.length!==8)return null;
 const n=[0,2,4,6].map(i=>parseInt(h.slice(i,i+2)||'ff',16));if(n.some(Number.isNaN))return null;n[3]/=255;return n;
}
const luminance=c=>c.slice(0,3).map(v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
const over=(top,alpha,under)=>under.map((v,i)=>i<3?top[i]*alpha+v*(1-alpha):1);
function covers(s,x,y){
 if(s.tag==='rect')return x>=s.x&&x<=s.x+s.w&&y>=s.y&&y<=s.y+s.h;
 if(s.tag==='circle')return (x-s.x)**2+(y-s.y)**2<=s.r**2;
 let inside=false;for(let i=0,j=s.p.length-1;i<s.p.length;j=i++){const [ax,ay]=s.p[i],[bx,by]=s.p[j];if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside}
 return inside;
}
function svgPaint(el,tag,node,up){
 const get=k=>el.getAttribute(k),n=(k,v=0)=>{const a=get(k);return a===null||a===undefined?v:Number(a)};
 // 바깥 svg에 적힌 fill은 화면 스타일이 덮으므로 계산에 넣지 않는다.
 const own={...up,fill:tag==='svg'?up.fill:get('fill')||up.fill,size:n('font-size',up.size),anchor:get('text-anchor')||up.anchor,alpha:up.alpha*n('opacity',1)};
 if(['rect','circle','polygon'].includes(tag)){
  const c=rgba(own.fill);if(!c||!(c[3]*own.alpha>0)||own.shapes.length>=400)return own;
  const s={tag,c,alpha:c[3]*own.alpha};
  if(tag==='rect')Object.assign(s,{x:n('x'),y:n('y'),w:n('width'),h:n('height')});
  else if(tag==='circle')Object.assign(s,{x:n('cx'),y:n('cy'),r:n('r')});
  else{const v=(get('points')||'').trim().split(/[\s,]+/).map(Number);if(v.length<6||v.length>400||v.some(Number.isNaN))return own;s.p=[];for(let i=0;i+1<v.length;i+=2)s.p.push([v[i],v[i+1]])}
  own.shapes.push(s);
 }else if(tag==='text'){
  const ink=rgba(own.fill);if(!ink)return own;
  // Rough width: Korean letters are about one font size wide, others a little over half.
  const words=node.children.filter(c=>typeof c==='string').map(decode).join('').replace(/\s+/g,' ').trim().slice(0,200);
  const half=[...words].reduce((a,c)=>a+(c>'\u1100'?1:.55),0)*own.size/2;
  const x=n('x')+(own.anchor==='middle'?0:own.anchor==='end'?-half:half),y=n('y')-own.size*.35;
  const under=own.shapes.reduce((b,s)=>covers(s,x,y)?over(s.c,s.alpha,b):b,rgba(INK.paper));
  if(contrast(ink,under)<3)el.setAttribute('fill',contrast(rgba(INK.dark),under)>contrast(rgba(INK.light),under)?INK.dark:INK.light);
 }
 return own;
}
// Restricted data-only Chart schema. Never evaluate original markup, bindings or functions.
const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const keys=(v,allowed)=>plain(v)&&Object.keys(v).every(k=>allowed.includes(k));
const label=v=>typeof v==='string'&&v.length>0&&v.length<=100&&!/[\x00-\x1f<>]/.test(v);
const num=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e15;
const axisKey=v=>label(v)&&!['__proto__','constructor','prototype'].includes(v);
function parseChart(token){
 // Accept only literal JSON inside content={...}, with no additional attributes.
 const match=/^<Chart\s+content\s*=\s*\{\s*(\{[\s\S]*\})\s*\}\s*\/\s*>$/i.exec(token);
 if(!match||match[1].length>48000)return null;
 let c;try{c=JSON.parse(match[1])}catch{return null}
 if(!keys(c,['chartType','xKey','nameKey','valueKey','series','data','xAxisLabel','axisLabel','valueSuffix','yAxisMin','yAxisMax','xAxisScale','layout']))return null;
 const type=c.chartType;if(!['line','bar','scatter','pie'].includes(type)||!Array.isArray(c.data)||c.data.length<1||c.data.length>80)return null;
 if(!Array.isArray(c.series)||c.series.length<1||c.series.length>4)return null;
 if(type==='pie'&&(c.series.length!==1||!axisKey(c.nameKey)||!axisKey(c.valueKey)||c.series[0]?.dataKey!==c.valueKey))return null;
 const xkey=type==='pie'?c.nameKey:c.xKey;if(!axisKey(xkey))return null;
 const series=[],legacySuffixes=[];
 for(const e of c.series){
  if(!keys(e,['dataKey','label','valueFormat','valuePrefix','valueSuffix'])||!axisKey(e.dataKey)||e.dataKey===xkey||series.some(v=>v.key===e.dataKey)||
     (own(e,'label')&&!label(e.label))||(own(e,'valuePrefix')&&(!label(e.valuePrefix)||e.valuePrefix.length>12))||
     (own(e,'valueFormat')&&!['integer','decimal','compact','percent','number','currency'].includes(e.valueFormat)))return null;
  if(own(e,'valueSuffix')&&(!label(e.valueSuffix)||e.valueSuffix.length>12))return null;
  legacySuffixes.push(e.valueSuffix??null);
  series.push({key:e.dataKey,label:e.label??e.dataKey,prefix:e.valuePrefix??''});
 }
 for(const k of ['xAxisLabel','axisLabel','valueSuffix'])if(own(c,k)&&!label(c[k]))return null;
 // Historical reports placed the shared unit inside series. Normalize only
 // an unambiguous identical unit; never combine axes with different units.
 const legacy=legacySuffixes.filter(v=>v!==null);
 if(legacy.length&&(legacy.some(v=>v!==legacy[0])||
     (own(c,'valueSuffix')?c.valueSuffix!==legacy[0]:legacy.length!==series.length)))return null;
 const suffix=c.valueSuffix??legacy[0]??'';
 if(own(c,'xAxisScale')&&(c.xAxisScale!=='linear'||type!=='line'))return null;
 if(own(c,'layout')&&(c.layout!=='vertical'||type!=='bar'))return null;
 if(type==='pie'&&(own(c,'yAxisMin')||own(c,'yAxisMax')))return null;
 const rows=[];
 for(const r of c.data){
  if(!plain(r)||!own(r,xkey)||!(label(r[xkey])||num(r[xkey]))||((c.xAxisScale==='linear'||type==='scatter')&&!num(r[xkey])))return null;
  const values=[];for(const q of series){const v=own(r,q.key)?r[q.key]:null;if(v!==null&&!num(v))return null;if(type==='pie'&&(v===null||v<0))return null;values.push(v)}
  rows.push({x:r[xkey],values});
 }
 const vals=rows.flatMap(r=>r.values).filter(v=>v!==null);if(!vals.length)return null;
 if(type==='pie'&&(!(vals.reduce((a,b)=>a+b,0)>0)||rows.length>20))return null;
 if((own(c,'yAxisMin')&&(!num(c.yAxisMin)||c.yAxisMin>Math.min(...vals)))||(own(c,'yAxisMax')&&(!num(c.yAxisMax)||c.yAxisMax<Math.max(...vals)))||
    (own(c,'yAxisMin')&&own(c,'yAxisMax')&&c.yAxisMax<=c.yAxisMin))return null;
 // A bar chart must have a zero baseline; refuse deceptive bounds.
 if(type==='bar'&&((c.yAxisMin??0)>0||(c.yAxisMax??0)<0))return null;
 return {type,series,rows,xkey,xLabel:typeof c.xAxisLabel==='string'?c.xAxisLabel:'',yLabel:c.axisLabel??'',suffix,min:c.yAxisMin,max:c.yAxisMax,linear:c.xAxisScale==='linear'||type==='scatter',horizontal:c.layout==='vertical'};
}
// 보기 좋은 눈금(순수): 1·2·2.5·5×10^k 간격으로 lo~hi를 감싼다. 원문이 축 범위를 정했으면 그 범위 안 눈금만.
function niceTicks(lo,hi,{count=4,fixedLo=false,fixedHi=false}={}){
 const raw=(hi-lo)/count,mag=10**Math.floor(Math.log10(raw)),step=[1,2,2.5,5,10].map(m=>m*mag).find(x=>x>=raw*0.999)||10*mag;
 const a=fixedLo?lo:Math.floor(lo/step+1e-9)*step,b=fixedHi?hi:Math.ceil(hi/step-1e-9)*step,out=[];
 for(let v=Math.ceil(a/step-1e-9)*step;v<=b+step*1e-9;v+=step)out.push(Math.abs(v)<step*1e-9?0:Number(v.toPrecision(12)));
 const dec=Math.max(0,-Math.floor(Math.log10(step)+1e-9)+(String(step/mag).includes('.')?1:0));
 return {lo:a,hi:b,ticks:out,dec:Math.min(6,dec)};
}
// 글자 폭 추정(px): 한글 등 넓은 글자는 1em, 나머지 0.6em.
const textWidth=(s,size)=>[...String(s)].reduce((w,ch)=>w+(ch.charCodeAt(0)>0x2e80?1:0.6)*size,0);
const palette=['#60a5fa','#fbbf24','#34d399','#f472b6','#a78bfa','#fb923c','#22d3ee','#e879f9'];
function visualNote(d,parent){const n=d.createElement('p');n.className='mipr-visual-note';n.textContent='일부 시각화 형식은 안전하게 재현할 수 없습니다. 아래 원문 보기에서 확인하세요.';parent.append(n)}
function renderChart(d,c){
 const el=d.createElement('figure');el.className='mipr-chart';
 const caption=d.createElement('figcaption');caption.textContent=c.series.map(s=>s.label).join(' · ')+(c.yLabel?' ('+c.yLabel+')':'');el.append(caption);
 const svg=d.createElementNS(SVG,'svg');svg.classList.add('mipr-svg','mipr-data-chart');svg.setAttribute('role','img');svg.setAttribute('aria-label',caption.textContent+' 원문 데이터 도표');
 const add=(tag,attrs={},value,parent=svg)=>{const n=d.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(value!==undefined)n.textContent=String(value);parent.append(n);return n};
 const fmt=(v,i)=>v===null?'미확인':c.series[i].prefix+v.toLocaleString('ko-KR',{maximumFractionDigits:4})+c.suffix;
 const short=s=>String(s).length>12?String(s).slice(0,11)+'…':String(s);
 const tip=(n,row,i)=>add('title',{},String(row.x)+' · '+c.series[i].label+' '+fmt(row.values[i],i),n);
 const W=480;let H=c.horizontal?Math.max(220,65+c.rows.length*Math.max(24,c.series.length*11)):248;
 svg.setAttribute('viewBox',`0 0 ${W} ${H}`);
 if(c.type==='pie'){
  const total=c.rows.reduce((a,r)=>a+r.values[0],0);let angle=-Math.PI/2;
  c.rows.forEach((r,i)=>{const v=r.values[0];if(v===0)return;const end=angle+v/total*2*Math.PI;const color=palette[i%palette.length];let n;
   if(v===total)n=add('circle',{cx:240,cy:120,r:96,fill:color});
   else n=add('path',{d:`M240 120 L${240+96*Math.cos(angle)} ${120+96*Math.sin(angle)} A96 96 0 ${end-angle>Math.PI?1:0} 1 ${240+96*Math.cos(end)} ${120+96*Math.sin(end)} Z`,fill:color});
   tip(n,r,0);angle=end;
  });
 }else{
  const vals=c.rows.flatMap(r=>r.values).filter(v=>v!==null);let lo=c.min??Math.min(...vals),hi=c.max??Math.max(...vals);
  if(c.type==='bar'){lo=Math.min(lo,0);hi=Math.max(hi,0)}
  if(lo===hi){const pad=Math.max(1,Math.abs(lo)*.02);lo-=pad;hi+=pad}
  // 막대 위·아래 값 글자가 막대와 겹치지 않게 여유를 두고(원문이 범위를 정하지 않았을 때만), 눈금은 보기 좋은 간격으로.
  const showValues=c.type==='bar'&&c.rows.length*c.series.length<=6;
  if(showValues&&!c.horizontal){const span=hi-lo;if(c.max==null&&hi>0)hi+=span*.14;if(c.min==null&&lo<0)lo-=span*.14}
  const nt=niceTicks(lo,hi,{fixedLo:c.min!=null,fixedHi:c.max!=null});lo=nt.lo;hi=nt.hi;
  // 가로 막대가 아니면 아래 이름: 다 들어가면 가로로 전부, 좁으면 기울여 전부(행이 많으면 간격을 두고).
  const left=c.horizontal?114:88,right=W-16,top=16,pw=right-left;
  const groupW=pw/c.rows.length,maxLabel=Math.max(...c.rows.map(r=>textWidth(short(r.x),10)));
  const tilt=!c.horizontal&&c.type==='bar'&&maxLabel>groupW-4;
  // 40도 기울인 이름의 세로 길이는 약 0.65배: 그만큼 아래 공간을 늘려 잘리지 않게.
  const tiltH=tilt?Math.min(72,Math.round(maxLabel*.66)):0;
  if(tilt){H+=tiltH;svg.setAttribute('viewBox',`0 0 ${W} ${H}`)}
  const bottom=H-(tilt?tiltH+32:44)+(c.xLabel?0:12),ph=bottom-top;
  const valuePos=v=>c.horizontal?left+(v-lo)/(hi-lo)*pw:bottom-(v-lo)/(hi-lo)*ph;
  const xs=c.rows.map(r=>r.x),xmin=c.linear?Math.min(...xs):0,xmax=c.linear?Math.max(...xs):Math.max(1,c.rows.length-1);
  const group=(c.horizontal?ph:pw)/c.rows.length;
  const xPos=(r,i)=>c.horizontal?top+(i+.5)*group:c.type==='bar'?left+(i+.5)*group:c.rows.length===1||xmin===xmax?(left+right)/2:left+(c.linear?(r.x-xmin)/(xmax-xmin):i/(c.rows.length-1))*pw;
  for(const v of nt.ticks){
   const p=valuePos(v);const a=c.horizontal?{x1:p,y1:top,x2:p,y2:bottom}:{x1:left,y1:p,x2:right,y2:p};
   add('line',{...a,stroke:'currentColor',opacity:.22,'stroke-width':1});
   add('text',c.horizontal?{x:p,y:bottom+15,'text-anchor':'middle','font-size':10}:{x:left-6,y:p+3,'text-anchor':'end','font-size':10},v.toLocaleString('ko-KR',{minimumFractionDigits:nt.dec,maximumFractionDigits:nt.dec})+c.suffix);
  }
  if(c.type==='bar'){const z=valuePos(0);add('line',c.horizontal?{x1:z,y1:top,x2:z,y2:bottom,stroke:'currentColor',opacity:.7}:{x1:left,y1:z,x2:right,y2:z,stroke:'currentColor',opacity:.7})}
  const stride=c.horizontal?Math.max(1,Math.ceil(c.rows.length/24)):c.type==='bar'?Math.max(1,Math.ceil(c.rows.length/(tilt?24:12))):maxLabel<=pw/Math.max(1,c.rows.length-1)-4?1:Math.max(1,Math.ceil(c.rows.length/Math.max(2,Math.floor(pw/(maxLabel+8)))));
  c.rows.forEach((r,i)=>{if(i%stride&&i!==c.rows.length-1)return;const p=xPos(r,i);
   if(c.horizontal)add('text',{x:left-6,y:p+3,'text-anchor':'end','font-size':10},short(r.x));
   else if(tilt)add('text',{x:p,y:bottom+12,'text-anchor':'end','font-size':10,transform:`rotate(-40 ${p} ${bottom+12})`},short(r.x));
   else add('text',{x:p,y:bottom+16,'text-anchor':'middle','font-size':10},short(r.x))});
  if(c.xLabel)add('text',{x:(left+right)/2,y:H-5,'text-anchor':'middle','font-size':10},short(c.xLabel));
  for(let j=0;j<c.series.length;j++){
   let prev=null;const color=palette[j];
   c.rows.forEach((r,i)=>{const v=r.values[j];if(v===null){prev=null;return}const x=xPos(r,i),y=valuePos(v);let n;
    if(c.type==='bar'){
     const z=valuePos(0),w=Math.max(.6,group*.75/c.series.length),offset=(j-(c.series.length-1)/2)*w;
     n=add('rect',c.horizontal?{x:Math.min(z,y),y:x+offset-w/2,width:Math.abs(z-y),height:w,fill:color}:{x:x+offset-w/2,y:Math.min(z,y),width:w,height:Math.abs(z-y),fill:color});
    }else{if(c.type==='line'&&prev)add('line',{x1:prev.x,y1:prev.y,x2:x,y2:y,stroke:color,'stroke-width':2,fill:'none'});n=add('circle',{cx:x,cy:y,r:3.2,fill:color});prev={x,y};}
    tip(n,r,j);
    // Small comparison charts should show exact values without hover on phones.
    if(showValues){
     const w=Math.max(.6,group*.75/c.series.length),offset=(j-(c.series.length-1)/2)*w,label=fmt(v,j);
     if(c.horizontal){const end=v>=0?Math.min(right-2,y+5):Math.max(left+2,y-5);add('text',{x:end,y:x+offset+4,'text-anchor':v>=0?(y+48>right?'end':'start'):(y-48<left?'start':'end'),'font-size':12},label);}
     else{
      // 막대 폭보다 글자가 넓으면 작게, 그래도 넓으면 옆 막대 글자와 높이를 엇갈려 겹치지 않게.
      const size=textWidth(label,12)<=w+group*.25/c.series.length?12:10,stagger=c.series.length>1&&textWidth(label,size)>w+2&&j%2?12:0;
      const labelY=Math.min(bottom-2,Math.max(top+size-2,v>=0?y-6-stagger:y+size+3+stagger));add('text',{x:x+offset,y:labelY,'text-anchor':'middle','font-size':size},label);}
    }
   });
  }
 }
 el.append(svg);
 const legend=d.createElement('div');legend.className='mipr-chart-legend';
 (c.type==='pie'?c.rows.map(r=>String(r.x)):c.series.map(s=>s.label)).forEach((s,i)=>{const key=d.createElement('span');key.style.borderLeft='8px solid '+palette[i%palette.length];key.textContent=s;legend.append(key)});el.append(legend);
 // Exact values remain accessible even on a narrow screen or with a missing point.
 const details=d.createElement('details'),summary=d.createElement('summary');summary.textContent='차트 원문 데이터 ('+c.rows.length+'행)';details.append(summary);
 const scroll=d.createElement('div');scroll.className='mipr-table-scroll';const table=d.createElement('table'),head=d.createElement('thead'),body=d.createElement('tbody'),tr=d.createElement('tr');
 for(const v of [c.xLabel||'항목',...c.series.map(s=>s.label)]){const th=d.createElement('th');th.textContent=v;tr.append(th)}head.append(tr);
 for(const r of c.rows){const row=d.createElement('tr');[String(r.x),...r.values.map((v,i)=>fmt(v,i))].forEach(v=>{const td=d.createElement('td');td.textContent=v;row.append(td)});body.append(row)}
 table.append(head,body);scroll.append(table);details.append(scroll);el.append(details);return el;
}
function render(d,text){
 const real=d;let remaining=8000;d={};
 for(const method of ['createElement','createElementNS','createTextNode','createDocumentFragment'])d[method]=(...args)=>{if(--remaining<0)throw Error('VIEWER_NODES');return real[method](...args)};
 const fragment=d.createDocumentFragment(),tree=parse(text);let count=0;
 function add(node,parent,inSvg=false,paint=null){
  if(++count>8000)throw Error('VIEWER_NODES');
  if(typeof node==='string'){if(inSvg)parent.append(d.createTextNode(decode(node)));else markdown(d,parent,node);return}
  const tag=node.tag;
  if(tag==='root'){node.children.forEach(n=>add(n,parent));return}
  if(tag==='visual-unavailable'||(tag==='svg'&&node.dynamic)){if(!inSvg)visualNote(d,parent);return;}
  if(tag==='chart'){if(!inSvg)parent.append(renderChart(d,node.chart));return;}
  if(inSvg&&!svgTags.has(tag))return;
  const svg=inSvg||tag==='svg';let el,inner=null;
  if(svg){el=d.createElementNS(SVG,tag);svgAttributes(el,node.attrs);
   // A nested svg has its own coordinates, so its text is left as written.
   if(tag==='svg')inner=inSvg?null:svgPaint(el,tag,node,{fill:'currentColor',size:16,anchor:'start',alpha:1,shapes:[]});else if(paint)inner=svgPaint(el,tag,node,paint);
   if(tag==='svg'){el.classList.add('mipr-svg');el.setAttribute('role','img');el.setAttribute('aria-label','원문 도표')}}
  else{
   const map={'grid':'div','grid-item':'div','box':'section','card':'section','title':'h3','row':'div','text':'div','caption':'p','link':'a','citation':'span','icon':'span'};
   el=d.createElement(map[tag]||tag);
   const classes={grid:'mipr-grid','grid-item':'mipr-grid-item',box:'mipr-card',card:'mipr-card',row:'mipr-row',caption:'mipr-caption',citation:'mipr-citation'};
   if(classes[tag])el.className=classes[tag];
   if(['title','text','caption'].includes(tag)){
    const color={success:'#65e3a0',danger:'#ff9b9b',warning:'#f8cf78',secondary:'#bdd1e3'}[node.attrs?.color];
    if(typeof color==='string')el.style.color=color;
    if(tag==='title'&&['2xl','xl','lg'].includes(node.attrs?.size))el.style.fontSize=({ '2xl':'1.65em',xl:'1.4em',lg:'1.2em' })[node.attrs.size];
   }
   if(tag==='grid'&&/^[1-4]$/.test(node.attrs?.columns||''))el.style.setProperty('--mipr-cols',node.attrs.columns);
   if(tag==='link'){const href=safeUrl(node.attrs?.url||'');if(href){el.href=href;el.target='_blank';el.rel='noopener noreferrer'}}
   if(tag==='citation'){el.textContent='〔인용〕';el.title='원문에 포함된 ChatGPT 내부 인용 표기';}
   if(tag==='icon'){el.textContent='•';el.setAttribute('aria-hidden','true')}
  }
  for(const child of node.children){if(!svg&&typeof child==='string'&&['title','caption','link'].includes(tag))inline(d,el,child);else add(child,el,svg,inner)}parent.append(el);
 }
 add(tree,fragment);return fragment;
}
const api=Object.freeze({parse,render,safeUrl,parseChart});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestPrivateBriefingViewer=api;
})(typeof globalThis!=='undefined'?globalThis:this);
