// 뉴스·이벤트 'AI 지금 장 요약(Gemini)'. 'AI 생성' 버튼은 AI 뉴스 원문 날짜·시간 버튼 옆에 붙는다(attach).
// 완성되면 기존 뉴스 창(원문 자리)에 요약을 보여 주고, 실패하면 기존 뉴스는 그대로 두고 버튼 밑에 이유·코드를 적는다.
// 키는 중계 비밀값에만 있다. 화면은 글자만 그린다(textContent). 원문 보기(V2)가 없을 때만 따로 칸을 만든다(mount).
(function(root){
'use strict';
const REASON={TRUNCATED:'Gemini 답이 출력 한도에서 잘려 보여 드리지 않았습니다. 3분 뒤 다시 눌러 주세요.',CACHED:'같은 30분 안에 만든 요약이 있어 그것을 보여 드립니다.',RUNNING:'다른 요청이 만드는 중입니다. 잠시 뒤 다시 눌러 주세요.',DAY_LIMIT:'오늘 만들 수 있는 횟수를 다 썼습니다. 내일 다시 쓸 수 있습니다.',TOO_SOON:'너무 빨리 다시 눌렀습니다.',KEY_MISSING:'Gemini 키가 아직 설정되지 않았습니다.',QUOTA:'Gemini 무료 사용량이 잠시 찼습니다. 조금 뒤 다시 해 주세요.',KEY_OR_REQUEST:'Gemini 키나 요청이 거부되었습니다. 키를 확인해 주세요.',KEY:'Gemini가 키를 거부했습니다. 키를 확인해 주세요.',REQUEST:'Gemini가 요청 형식을 거부했습니다.',LOCATION:'Gemini가 중계 서버 위치(지역)에서의 사용을 막았습니다. 하루 횟수는 쓰지 않았습니다.',REDIRECT:'Gemini 주소가 다른 곳으로 넘기려 해서 막았습니다.',MODEL:'Gemini 모델을 찾지 못했습니다.',MODEL_NAME:'Gemini 모델 이름 설정이 잘못됐습니다.',UPSTREAM:'Gemini 서버가 응답하지 않았습니다.',NETWORK:'Gemini에 연결하지 못했습니다.',NO_DATA:'요약할 시세·뉴스 자료를 찾지 못했습니다.',BLOCKED:'Gemini가 답을 막았습니다.',EMPTY:'Gemini가 빈 답을 보냈습니다.',FORMAT:'Gemini 답을 읽지 못했습니다.',STORE:'요약 저장소를 열지 못했습니다.',TIMEOUT:'시간 안에 자료를 다 모으지 못했습니다. 잠시 뒤 다시 해 주세요.',ERROR:'만드는 중 오류가 났습니다.'};
// 중계까지 가는 길에서 난 오류(extPost 예외의 diagnostic.code).
const TRANSPORT={CLIENT_TIMEOUT:'응답이 너무 오래 오지 않아 기다리기를 멈췄습니다(중계 지연 또는 연결 끊김). 요약이 늦게 완성되면 \'보기\'로 열 수 있습니다.',FRONTEND_NETWORK:'중계 서버에서 응답을 받지 못했습니다(연결 끊김 또는 중계 오류).',RELAY_BUSY:'중계 서버가 다른 요청을 처리하느라 바빠 세 번 시도했지만 받지 못했습니다. 횟수는 쓰지 않았습니다. 잠시 뒤 다시 눌러 주세요.',RELAY_RATE_LIMIT:'1분 요청 한도를 넘었습니다. 1분 뒤 다시 눌러 주세요.',AUTH_REQUIRED:'로그인 세션이 끝났습니다. 다시 로그인해 주세요.',NO_TOKEN:'로그인이 필요합니다.',SESSION_CHANGED:'요청 중에 로그인 세션이 바뀌었습니다.',RELAY_SCOPE_BLOCKED:'중계에서 이 기능이 아직 켜져 있지 않습니다.',RELAY_BAD_REQUEST:'중계가 요청 형식을 거부했습니다.',RELAY_BAD_RESPONSE:'중계 안에서 오류가 났습니다.',RELAY_CONFIG_INVALID:'개발 연결 설정이 맞지 않습니다.',GAS_HTTP:'중계가 오류 페이지를 보냈습니다.',GAS_NON_JSON:'중계 응답을 읽지 못했습니다.'};
const kst=v=>Number.isFinite(v)&&v>0?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'미확인';
const hhmm=v=>Number.isFinite(v)&&v>0?new Date(v).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const kstDay=v=>new Date(v+9*3600000).toISOString().slice(0,10);
function message(r){if(!r||typeof r!=='object')return '응답을 읽지 못했습니다.';if(r.status==='ok')return '';const base=REASON[r.reason]||'요약을 만들지 못했습니다.';return r.reason==='TOO_SOON'&&r.retryAt?base+' '+hhmm(r.retryAt)+' 이후 가능합니다.':base}
const safeCode=v=>typeof v==='string'&&/^[A-Z][A-Z0-9_]{1,40}$/.test(v)?v:'';
// 코드 꼬리표: (코드 LOCATION · HTTP 400 · FAILED_PRECONDITION)
function codeTag(code,http,extra){const p=[];if(code)p.push('코드 '+code);if(Number.isInteger(http)&&http>0)p.push('HTTP '+http);if(extra)p.push(extra);return p.length?' ('+p.join(' · ')+')':''}
// 위치 막힘이면 중계가 실제로 나간 지역(예: HK-HKG)을 덧붙이고, 횟수를 쓰지 않았음을 알린다.
const egress=v=>typeof v==='string'&&/^[A-Z]{2,3}(-[A-Z]{3})?(,[A-Z]{2,3}(-[A-Z]{3})?)?$/.test(v)?'나간 지역 '+v:'';
function failText(r){const g=safeCode(r?.gstatus),e=egress(r?.egress);return '요약을 만들지 못했습니다. '+message(r)+codeTag(safeCode(r?.reason),r?.http,[g,e].filter(Boolean).join(' · '))}
function errorCode(e){if(e?.name==='StaleSession')return 'SESSION_CHANGED';const c=safeCode(e?.diagnostic?.code)||safeCode(e?.code);if(c)return c;if(e?.message==='로그인이 필요합니다.')return 'NO_TOKEN';return 'CLIENT_ERROR'}
function transportText(e){const code=errorCode(e),http=Number(e?.diagnostic?.http);return '요약을 만들지 못했습니다. '+(TRANSPORT[code]||'요청 중 오류가 났습니다.')+codeTag(code,Number.isInteger(http)?http:0)}
function cleanBrief(b){if(!b||typeof b!=='object'||typeof b.text!=='string'||!b.text.trim())return null;return {text:b.text.slice(0,6000),model:typeof b.model==='string'?b.model.slice(0,60):'',generatedAt:Number(b.generatedAt),dataAt:Number(b.dataAt),counts:b.counts&&typeof b.counts==='object'?b.counts:{}}}
function stampLine(b){const c=b.counts||{},parts=[];if(c.indices)parts.push('지수·환율 '+c.indices);if(c.movers)parts.push('종목 '+c.movers);if(c.news)parts.push('뉴스 제목 '+c.news);return 'AI 요약(Gemini'+(b.model?' · '+b.model:'')+') · 생성 '+kst(b.generatedAt)+' · 자료 '+kst(b.dataAt)+(parts.length?' · '+parts.join(', '):'')+' · AI가 만든 글이라 틀릴 수 있고 매매 권유가 아닙니다.'}
const usable=()=>{const c=root.MYINVEST_TRANSPORT_CONFIG;return c?.devSession===true&&c?.publicMarket===true&&typeof (typeof extPost==='function'?extPost:root.extPost)==='function'};
const call=x=>(typeof extPost==='function'?extPost:root.extPost)('aiMarketBrief',x||{});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
// bar: 버튼을 넣을 줄, under: 버튼 밑 안내 줄, show({meta,text,label}): 기존 뉴스 창에 요약 표시.
function attach({doc,bar,under,show,chip,post,usable:canUseOpt,now=Date.now,retryMs=2500,timeoutMs=45000,pollMs=3000,lateMs=30000}={}){
 if(!doc||!bar||!under||typeof show!=='function')return null;
 const raw=post||call,canUse=canUseOpt||usable;let alive=true,busy=false,last=null,max=null,count=null,keyMissing=false,waits=0,run=0;const timers=new Set();
 const later=(f,ms)=>{const t=setTimeout(()=>{timers.delete(t);if(alive)f()},ms);timers.add(t)};
 // 화면 쪽 시간 제한: 중계 생성 마감(약 23초)보다 넉넉히. 넘으면 CLIENT_TIMEOUT으로 끝내고 버튼을 푼다.
 const send=x=>new Promise((ok,no)=>{let done=false;const t=setTimeout(()=>{if(!done){done=true;no(Object.assign(new Error('CLIENT_TIMEOUT'),{code:'CLIENT_TIMEOUT'}))}},timeoutMs);
  Promise.resolve().then(()=>raw(x)).then(v=>{if(!done){done=true;clearTimeout(t);ok(v)}},e=>{if(!done){done=true;clearTimeout(t);no(e)}})});
 const el=(t,txt)=>{const n=doc.createElement(t);if(txt!=null)n.textContent=txt;return n};
 const gen=el('button','AI 생성');gen.type='button';gen.setAttribute('style',(chip||'min-height:34px;padding:4px 10px;border-radius:7px;white-space:nowrap'));
 gen.setAttribute('title','지금 시세·뉴스 제목을 모아 Gemini 무료 API로 요약합니다. 실패해도 하루 횟수를 1회 씁니다(위치 막힘은 제외).');gen.setAttribute('aria-label','AI 지금 장 요약 생성');
 bar.append(gen);
 const info=el('span'),view=el('button','보기');info.setAttribute('role','status');view.type='button';view.hidden=true;
 view.setAttribute('style','margin-left:6px;padding:2px 8px;border-radius:6px;min-height:28px');
 // 긴 오류 문구가 날짜·시간 버튼 줄을 밀지 않게: 줄 폭에 기여하지 않고(width:0;min-width:100%) 그 안에서 줄바꿈.
 under.setAttribute('style','display:block;width:0;min-width:100%;margin:4px 0 0;font-size:13px;overflow-wrap:anywhere');under.append(info,view);
 const left=()=>Number.isFinite(max)&&Number.isFinite(count)?' 오늘 '+count+'/'+max+'회 사용.':'';
 const showBrief=b=>show({meta:stampLine(b),text:b.text,label:'AI '+hhmm(b.generatedAt)});
 function note(r){if(Number.isFinite(r?.max))max=r.max;if(Number.isFinite(r?.count))count=r.count;const b=cleanBrief(r?.brief);if(b)last=b;
  if(r?.ai===false||r?.reason==='KEY_MISSING'){keyMissing=true;gen.disabled=true}}
 function offerLast(){view.hidden=!(last&&Number.isFinite(last.generatedAt)&&kstDay(last.generatedAt)===kstDay(now()))}
 view.addEventListener('click',()=>{if(last)showBrief(last)});
 // 연결 전에 만들어졌으면 연결될 때까지 잠깐씩 다시 보고(최대 약 2분), 연결되면 버튼을 켠다.
 async function load(){if(!alive)return;if(!canUse()){gen.disabled=true;info.textContent='AI 생성은 개발 연결 뒤에 쓸 수 있습니다.';if(waits++<40)later(load,pollMs);return}
  if(!busy&&!keyMissing)gen.disabled=false;
  try{const r=await send({});if(!alive)return;note(r);offerLast();
   info.textContent=r?.ai===false?REASON.KEY_MISSING:(view.hidden?'':'마지막 AI 요약 '+hhmm(last.generatedAt)+' 생성.')+left();info.textContent=info.textContent.trim()}
  catch(e){if(alive)info.textContent='저장된 AI 요약을 불러오지 못했습니다.'+codeTag(errorCode(e),Number(e?.diagnostic?.http)||0)}}
 // 중계 혼잡(503 RELAY_BUSY)은 문지기가 요청을 받기 전에 거절한 것이라 생성·하루 횟수가 시작되지 않았다.
 // 그래서 그때만 조금씩 더 기다렸다가 두 번까지 다시 보낸다(중계가 알려 주는 대기 5초 안팎). 다른 오류는 바로 알린다.
 async function request(){
  for(let i=0;;i++){
   try{return await send({generate:true})}
   catch(e){if(errorCode(e)!=='RELAY_BUSY'||i>=2||!alive)throw e;
    info.textContent='중계 서버가 바빠 '+(i+1)+'번째로 다시 시도합니다. 아래 뉴스는 그대로입니다.';await wait(retryMs*(i+1));if(!alive)throw e}
  }
 }
 gen.addEventListener('click',async()=>{if(busy||!canUse())return;busy=true;const turn=++run,before=last?.generatedAt??now()-60000;gen.disabled=true;gen.textContent='생성 중…';view.hidden=true;
  info.textContent='시세·뉴스를 모아 요약하는 중입니다. 20초쯤 걸릴 수 있습니다. 그동안 아래 뉴스는 그대로입니다.';
  try{const r=await request();if(!alive)return;note(r);const b=cleanBrief(r?.brief);
   if(b&&(r.status==='ok'||r.reason==='CACHED')){showBrief(b);offerLast();info.textContent=((r.status==='ok'?'AI 요약을 만들어 아래 뉴스 창에 띄웠습니다.':message(r))+left()).trim()}
   else{info.textContent=(failText(r)+left()).trim();offerLast()}}
  catch(e){if(alive){info.textContent=transportText(e);offerLast();
   // 기다리기를 멈춘 뒤에도 중계가 늦게 완성했을 수 있으니 30초 뒤 저장본을 한 번 다시 본다('보기'로 열 수 있게).
   // 그 사이 다시 눌렀으면 그쪽 결과를 덮지 않고, 멈추기 전 저장본보다 새것일 때만 알린다.
   if(errorCode(e)==='CLIENT_TIMEOUT')later(async()=>{if(turn!==run)return;try{const r=await send({});if(!alive||turn!==run)return;note(r);offerLast();
    if(!view.hidden&&last.generatedAt>before)info.textContent+=' 늦게 완성된 요약이 있습니다.'}catch{}},lateMs)}}
  finally{busy=false;if(alive){gen.textContent='AI 생성';if(!keyMissing)gen.disabled=false}}});
 void load();
 return {destroy(){alive=false;for(const t of timers)clearTimeout(t);timers.clear();gen.remove?.();info.remove?.();view.remove?.()},refresh:()=>{waits=0;return load()}};
}
// 원문 보기(V2)가 없을 때 쓰는 따로 칸. 요약은 이 칸 안에만 보이고 아래 브리핑은 건드리지 않는다.
function mount(host,opts={}){
 const doc=host.ownerDocument||root.document;
 const el=(t,txt,cls)=>{const n=doc.createElement(t);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n};
 const box=el('section',undefined,'nev5-card');box.dataset.newsBlock='ai-market-brief';
 const head=el('div',undefined,'nev5-nav'),title=el('h3','AI 지금 장 요약 (Gemini)');head.append(title);
 const under=el('p',undefined,'nev5-muted'),stamp=el('p','','nev5-muted'),body=el('div');body.style.whiteSpace='pre-wrap';
 box.append(head,under,stamp,body);host.append(box);
 const a=attach({doc,bar:head,under,show:v=>{stamp.textContent=v.meta;body.textContent=v.text},post:opts.post,usable:opts.usable,now:opts.now,retryMs:opts.retryMs,timeoutMs:opts.timeoutMs,pollMs:opts.pollMs});
 return {destroy(){a?.destroy();box.remove()},refresh:()=>a?.refresh()};
}
root.MYInvestAiMarketBriefV1={attach,mount,message,stampLine,cleanBrief,transportText,errorCode};
if(typeof module!=='undefined'&&module.exports)module.exports=root.MYInvestAiMarketBriefV1;
})(typeof window!=='undefined'?window:globalThis);
