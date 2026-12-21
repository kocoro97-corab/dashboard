// 뉴스·이벤트 'AI 지금 장 요약(Gemini)' 칸. 중계에 저장된 요약을 보여 주고, '생성'을 누르면 중계가 지금 시세·뉴스를 모아 새로 만든다.
// 키는 중계 비밀값에만 있다. 화면은 글자만 그린다(textContent). 실패해도 아래 7시 브리핑은 그대로 둔다.
(function(root){
'use strict';
const REASON={CACHED:'같은 30분 안에 만든 요약이 있어 그것을 보여 드립니다.',RUNNING:'다른 요청이 만드는 중입니다. 잠시 뒤 다시 눌러 주세요.',DAY_LIMIT:'오늘 만들 수 있는 횟수를 다 썼습니다. 내일 다시 쓸 수 있습니다.',TOO_SOON:'너무 빨리 다시 눌렀습니다.',KEY_MISSING:'Gemini 키가 아직 설정되지 않았습니다.',QUOTA:'Gemini 무료 사용량이 잠시 찼습니다. 조금 뒤 다시 해 주세요.',KEY_OR_REQUEST:'Gemini 키나 요청이 거부되었습니다. 키를 확인해 주세요.',MODEL:'Gemini 모델을 찾지 못했습니다.',UPSTREAM:'Gemini 서버가 응답하지 않았습니다.',NETWORK:'Gemini에 연결하지 못했습니다.',NO_DATA:'요약할 시세·뉴스 자료를 찾지 못했습니다.',BLOCKED:'Gemini가 답을 막았습니다.',EMPTY:'Gemini가 빈 답을 보냈습니다.',FORMAT:'Gemini 답을 읽지 못했습니다.',STORE:'요약 저장소를 열지 못했습니다.',TIMEOUT:'시간 안에 자료를 다 모으지 못했습니다. 잠시 뒤 다시 해 주세요.',ERROR:'만드는 중 오류가 났습니다.'};
const kst=v=>Number.isFinite(v)&&v>0?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'미확인';
const hhmm=v=>Number.isFinite(v)&&v>0?new Date(v).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'}):'';
function message(r){if(!r||typeof r!=='object')return '응답을 읽지 못했습니다.';if(r.status==='ok')return '';const base=REASON[r.reason]||'요약을 만들지 못했습니다.';return r.reason==='TOO_SOON'&&r.retryAt?base+' '+hhmm(r.retryAt)+' 이후 가능합니다.':base}
function cleanBrief(b){if(!b||typeof b!=='object'||typeof b.text!=='string'||!b.text.trim())return null;return {text:b.text.slice(0,6000),model:typeof b.model==='string'?b.model.slice(0,60):'',generatedAt:Number(b.generatedAt),dataAt:Number(b.dataAt),counts:b.counts&&typeof b.counts==='object'?b.counts:{}}}
function stampLine(b){const c=b.counts||{},parts=[];if(c.indices)parts.push('지수·환율 '+c.indices);if(c.movers)parts.push('종목 '+c.movers);if(c.news)parts.push('뉴스 제목 '+c.news);return 'AI 요약(Gemini'+(b.model?' · '+b.model:'')+') · 생성 '+kst(b.generatedAt)+' · 자료 '+kst(b.dataAt)+(parts.length?' · '+parts.join(', '):'')}
const usable=()=>{const c=root.MYINVEST_TRANSPORT_CONFIG;return c?.devSession===true&&c?.publicMarket===true&&typeof (typeof extPost==='function'?extPost:root.extPost)==='function'};
const call=x=>(typeof extPost==='function'?extPost:root.extPost)('aiMarketBrief',x||{});
function mount(host,opts={}){
 const doc=host.ownerDocument||root.document,send=opts.post||call,canUse=opts.usable||usable;let alive=true,busy=false;
 const el=(t,txt,cls)=>{const n=doc.createElement(t);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n};
 const box=el('section',undefined,'nev5-card');box.dataset.newsBlock='ai-market-brief';
 const head=el('div',undefined,'nev5-nav'),title=el('h3','AI 지금 장 요약 (Gemini)'),gen=el('button','생성');gen.type='button';head.append(title,gen);
 const note=el('p','공개 시세·뉴스 제목만 모아 Gemini 무료 API로 요약합니다. AI가 만든 글이라 틀릴 수 있고, 매매 권유가 아닙니다. 생성은 실패해도 하루 횟수를 1회 씁니다.','nev5-muted');
 const stamp=el('p','','nev5-muted'),body=el('div'),info=el('p','','nev5-muted');info.setAttribute('role','status');body.style.whiteSpace='pre-wrap';
 box.append(head,note,stamp,body,info);host.append(box);
 function draw(r){if(!alive)return;const b=cleanBrief(r?.brief);if(b){stamp.textContent=stampLine(b);body.textContent=b.text}else if(!body.textContent){stamp.textContent='';body.textContent='아직 만든 요약이 없습니다. 생성을 누르면 지금 장 요약을 만듭니다. 아침 7시 브리핑은 아래에 그대로 있습니다.'}
  const left=Number.isFinite(r?.max)&&Number.isFinite(r?.count)?' 오늘 '+r.count+'/'+r.max+'회 사용.':'';info.textContent=(message(r)+left).trim();if(r?.ai===false||r?.reason==='KEY_MISSING')gen.disabled=true}
 async function load(){if(!canUse()){gen.disabled=true;info.textContent='개발 연결 뒤에 쓸 수 있습니다.';return}try{draw(await send({}))}catch{if(alive)info.textContent='저장된 요약을 불러오지 못했습니다.'}}
 gen.addEventListener('click',async()=>{if(busy||!canUse())return;busy=true;gen.disabled=true;gen.textContent='만드는 중…';info.textContent='시세·뉴스를 모아 요약하는 중입니다. 20초쯤 걸릴 수 있습니다.';
  try{draw(await send({generate:true}))}catch{if(alive)info.textContent='요약을 만들지 못했습니다. 아래 7시 브리핑은 그대로입니다.'}finally{busy=false;if(alive){gen.textContent='생성';if(!info.textContent.includes('키가 아직'))gen.disabled=false}}});
 void load();
 return {destroy(){alive=false;box.remove()},refresh:load};
}
root.MYInvestAiMarketBriefV1={mount,message,stampLine,cleanBrief};
if(typeof module!=='undefined'&&module.exports)module.exports=root.MYInvestAiMarketBriefV1;
})(typeof window!=='undefined'?window:globalThis);
