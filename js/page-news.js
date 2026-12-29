(function(root){
'use strict';
// Module 5: read-only news and user-entered event workspace. Existing verified news renderer remains authoritative.
const EVENT_KEY='myinvest_events_manual_v1',WATCH_KEY='myinvest_sector_watch_v2';
const valid=s=>/^(?:[0-9][0-9A-Z]{5}|[A-Z][A-Z0-9.=-]{0,14})$/.test(s);
const kstNewsDay=value=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
function isNewsPostedToday(raw,now=Date.now()){
 const stamp=typeof raw==='string'&&raw?Date.parse(raw):NaN;
 return Number.isFinite(stamp)&&stamp>0&&stamp<=now+300000&&kstNewsDay(stamp)===kstNewsDay(now);
}
// Exact article identity only: never collapse similar headlines or different publishers.
function articleIdentity(article){
 const title=article.querySelector('strong')?.textContent?.trim()||'';
 const link=article.querySelector('strong a')?.getAttribute('href')||'';
 return title&&/^https:\/\//i.test(link)?JSON.stringify([link,title]):null;
}
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
const btn=(text,fn)=>{const e=el('button',text);e.type='button';e.addEventListener('click',fn);return e};
function loadEvents(){try{const x=JSON.parse(localStorage.getItem(EVENT_KEY)||'[]');return Array.isArray(x)?x.filter(v=>v&&typeof v.id==='string'&&typeof v.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v.date)&&typeof v.title==='string'&&v.title.length<=100&&typeof v.category==='string').slice(0,100):[]}catch{return []}}
function loadWatch(){try{const x=JSON.parse(localStorage.getItem(WATCH_KEY)||'[]');return Array.isArray(x)?x.filter(s=>typeof s==='string'&&valid(s)).slice(0,100):[]}catch{return []}}
const CALENDAR_GLOBAL_CSS='.nev5-overlay{position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:9999;display:flex;align-items:center;justify-content:center;padding:12px}.nev5-modal{width:min(760px,100%);max-height:88vh;overflow:auto;background:#101a2a;color:#e7eef9;border:1px solid #465775;border-radius:12px;padding:16px}.nev5-calendar{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}.nev5-calendar>strong{text-align:center;font-size:12px}.nev5-day{min-height:65px;background:#172238;border:1px solid #344158;border-radius:5px;padding:4px;overflow-wrap:anywhere}.nev5-day small{display:block;font-size:10px;margin-top:4px;color:#9fd4ff}.nev5-row{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0}.nev5-nav{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.nev5-calendar-support{margin:12px 0}.nev5-calendar-support>summary{cursor:pointer;min-height:40px;padding:9px;border:1px solid #465775;border-radius:7px;background:#172238;color:#e7eef9}.nev5-calendar-support-body{padding:10px 4px}.nev5-modal button{cursor:pointer;padding:7px 10px;background:#264365;border:1px solid #465775;border-radius:7px;color:#e7eef9}.nev5-muted{font-size:12px;color:#b6c5d9}@media(max-width:550px){.nev5-day{min-height:45px;padding:2px}.nev5-day small{font-size:9px}}';
// Calendar categories remain local-only until a verified read-only calendar source is connected.
const CALENDAR_CATEGORIES=Object.freeze({
 holidayKR:{label:'한국 공휴일',badge:'nev5-holiday-kr'},
 closeKRX:{label:'한국거래소 휴장',badge:'nev5-event-krx'},
 holidayUS:{label:'미국 증시 휴장',badge:'nev5-holiday-us'},
 earlyUS:{label:'미국 증시 조기폐장',badge:'nev5-event-early'},
 macro:{label:'경제지표',badge:'nev5-event-macro'},
 policy:{label:'금리·정책',badge:'nev5-event-macro'},
 earnings:{label:'기업 실적',badge:'nev5-event-earnings'},
 anniversary:{label:'기념일',badge:'nev5-event-anniversary'},
 googlePersonal:{label:'Google 개인 일정',badge:'nev5-event-anniversary'},
 other:{label:'기타',badge:'nev5-event-other'}
});
const CALENDAR_COLOR_CSS='.nev5-day.nev5-sunday{background:#3b202b;border-color:#995260}.nev5-day.nev5-saturday{background:#192d48;border-color:#4b78a3}.nev5-day.nev5-holiday-kr{background:#48202c;border:2px solid #e5687f}.nev5-day.nev5-holiday-us{background:#302449;border:2px solid #a591ed}.nev5-day.nev5-krx-only{background:#3d2c18;border:2px solid #d89b50}.nev5-day.nev5-holiday-both{background:linear-gradient(135deg,#48202c 49%,#302449 51%);border:2px solid #e9b0d8}.nev5-day.nev5-sunday>strong,.nev5-day.nev5-holiday-kr>strong{color:#ffb3c0}.nev5-day.nev5-saturday>strong{color:#a6caff}.nev5-day small.nev5-event{border-radius:4px;padding:2px 3px;color:#fff;line-height:1.25}.nev5-day small.nev5-holiday-kr{background:#a22b49}.nev5-day small.nev5-holiday-us{background:#62439d}.nev5-day small.nev5-event-krx{background:#9a6631}.nev5-day small.nev5-event-early{background:#795a15}.nev5-day small.nev5-event-critical{background:#a22b49}.nev5-day small.nev5-event-macro{background:#965012}.nev5-day small.nev5-event-earnings{background:#236f4a}.nev5-day small.nev5-event-anniversary{background:#167d80}.nev5-day small.nev5-event-other{background:#375b82}.nev5-legend{display:flex;flex-wrap:wrap;gap:5px;margin:8px 0;font-size:11px}.nev5-legend span{border:1px solid #59708d;border-radius:5px;padding:3px 6px}.nev5-legend .kr{background:#48202c}.nev5-legend .krx{background:#77501f}.nev5-legend .us{background:#302449}.nev5-legend .market{background:#965012}.nev5-legend .earnings{background:#236f4a}.nev5-legend .personal{background:#167d80}.nev5-day{min-width:0}.nev5-day small{overflow-wrap:anywhere}@media(max-width:550px){.nev5-day small.nev5-event{font-size:9px}}';
function calendarKstDate(now=Date.now()){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(now)}
function calendarCurrentMonth(now=Date.now()){const [y,m]=calendarKstDate(now).split('-').map(Number);return new Date(y,m-1,1)}
let newsHoldings=()=>[],calendarDialog=null,calendarMonth=calendarCurrentMonth(),calendarFocus=null,calendarKeys=null,icsStatus='',googleRows=[],googleMonth='',googleLoading=false,googleError='',googleRequest=0,economicRequest=0,calendarRedraw=null;
 function closeCalendar(){googleRequest++;economicRequest++;googleRows=[];googleMonth='';googleLoading=false;googleError='';calendarRedraw=null;icsStatus='';if(calendarKeys){document.removeEventListener('keydown',calendarKeys);calendarKeys=null}if(calendarDialog){calendarDialog.remove();calendarDialog=null}const focus=calendarFocus;calendarFocus=null;if(focus?.isConnected&&focus.getClientRects().length)focus.focus()}
 function openCalendar(){if(!document.getElementById('myinvest-calendar-global-style')){const style=el('style');style.id='myinvest-calendar-global-style';style.textContent=CALENDAR_GLOBAL_CSS+CALENDAR_COLOR_CSS;document.head.append(style)}closeCalendar();let calendarSettingsOpen=false;calendarFocus=document.activeElement;calendarDialog=el('div',undefined,'nev5-overlay');googleRows=[];googleMonth='';googleError='';calendarDialog.setAttribute('role','dialog');calendarDialog.setAttribute('aria-modal','true');calendarDialog.setAttribute('aria-label','투자 일정 캘린더');const panel=el('div',undefined,'nev5-modal'),owner=calendarDialog;
 const current=()=>calendarDialog===owner&&owner.isConnected;
 let priorCalendar=null;
 const moveMonth=offset=>{googleRequest++;googleLoading=false;googleError='';calendarMonth=new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()+offset,1);draw()};
 calendarDialog.append(panel);calendarDialog.addEventListener('click',e=>{if(e.target===calendarDialog)closeCalendar()});
 const draw=()=>{
 if(!current())return;
 const year=calendarMonth.getFullYear(),month=calendarMonth.getMonth(),currentMonth=year+'-'+String(month+1).padStart(2,'0');
 if(googleMonth!==currentMonth){googleRows=[];googleMonth=''}
 const sync=root.MYInvestGoogleCalendarSync,enabled=sync?.status()?.connected===true;
 const googleAuth=root.MYInvestGoogleCalendarAuth,authReady=googleAuth?.state()?.available===true;
 const economy=root.MYInvestEconomicCalendar,bea=root.MYInvestBeaCalendar,fomc=root.MYInvestFomcSchedule,bok=root.MYInvestBokStatsCalendar,bokPolicy=root.MYInvestBokPolicySchedule,earningSvc=root.MYInvestEarningsCalendar;
 const eco=economy?.current(),beaStatus=bea?.current(),bokStatus=bok?.current(),policy=root.MYInvestOfficialPolicyCalendar?.current(),earningState=earningSvc?.current();
 const collection=root.MYInvestEventContext?.collectionStatus?.()||[];
 const watchSet=loadWatch(),ownedSet=newsHoldings(),matches=earningSvc?.matches({holdings:ownedSet,watch:watchSet})||[];
 const manual=loadEvents(),officialUS=root.MYInvestMarketHolidays?.list(year)||[],officialKR=root.MYInvestKoreanHolidays?.list(year)||[],ics=root.MYInvestIcsCalendar?.list()||[];
 const econ=economy?.month(year,month+1)||[],beaEvents=bea?.month(year,month+1)||[],fedEvents=fomc?.list(year)||[],earningsEvents=earningSvc?.month(year,month+1)||[],bokEvents=bok?.month(year,month+1)||[],bokPolicyEvents=bokPolicy?.list(year)||[];
 const dateToday=calendarKstDate();
 const state=[eco,beaStatus,bokStatus,policy,earningState].map(x=>[x?.status,x?.retrievedAt,x?.events?.length]);
 const key=JSON.stringify([currentMonth,dateToday,enabled,authReady,googleLoading,googleError,googleMonth,googleRows,icsStatus,
  state,collection,watchSet,ownedSet,matches.length,manual,officialUS,officialKR,ics,econ,beaEvents,fedEvents,earningsEvents,bokEvents,bokPolicyEvents]);
 if(priorCalendar===key)return;
 priorCalendar=key;panel.replaceChildren();
const support=el('details',undefined,'nev5-calendar-support');support.open=calendarSettingsOpen;
const supportBody=el('div',undefined,'nev5-calendar-support-body');
support.append(el('summary','설명·연동·설정 보기'),supportBody);
support.addEventListener('toggle',()=>{if(support.isConnected)calendarSettingsOpen=support.open});
const heading=el('div',undefined,'nev5-row');heading.append(el('h3','투자 일정 · '+calendarMonth.getFullYear()+'년 '+(calendarMonth.getMonth()+1)+'월'),btn('닫기',closeCalendar));panel.append(heading);const controls=el('div',undefined,'nev5-nav');controls.append(btn('◀ 이전 달',()=>moveMonth(-1)),btn('오늘',()=>{googleRequest++;googleLoading=false;googleError='';calendarMonth=calendarCurrentMonth();draw()}),btn('다음 달 ▶',()=>moveMonth(1)),btn('Google 캘린더 열기',()=>root.open('https://calendar.google.com/calendar/u/0/r/month','_blank','noopener,noreferrer')));panel.append(controls);supportBody.append(el('p','색상은 수동 입력 일정의 분류를 표시합니다. NYSE 2026~2028년 및 한국 공휴일·KRX 휴장 2026년의 검증된 일정표를 내장해 자동 표시합니다(실시간 API 동기화 아님). 다른 연도 한국 일정과 Google 캘린더 동기화는 미연결입니다. 사용자 입력은 공식 검증 자료가 아닙니다. 수동 일정은 이 브라우저의 다른 로그인 사용자와 공유되며, 계정별로 분리되지 않습니다.','nev5-muted'));const legend=el('div',undefined,'nev5-legend');for(const [label,cls] of [['한국 공휴일','kr'],['KRX 증시 휴장','krx'],['미국 시장 휴장','us'],['경제·정책','market'],['기업 실적','earnings'],['기념일','personal']])legend.append(el('span',label,cls));supportBody.append(legend);
const importRow=el('div',undefined,'nev5-nav'),icsLabel=el('label','Google 캘린더 일정 파일(.ics) 가져오기'),icsInput=el('input');icsInput.type='file';icsInput.accept='.ics,text/calendar';icsInput.setAttribute('aria-label','Google 캘린더 ICS 파일 선택');icsLabel.append(icsInput);icsLabel.style.display='inline-grid';icsLabel.style.gap='4px';importRow.append(icsLabel,btn('가져온 일정 지우기',()=>{root.MYInvestIcsCalendar?.clear();icsStatus='가져온 일정을 지웠습니다.';draw()}));icsInput.addEventListener('change',async()=>{const file=icsInput.files?.[0];if(!file)return;if(file.size>1048576){icsStatus='1MB 이하 ICS 파일만 가져올 수 있습니다.';draw();return}try{const dialog=calendarDialog,version=googleRequest,text=await file.text();if(!dialog?.isConnected||calendarDialog!==dialog||version!==googleRequest)return;const result=root.MYInvestIcsCalendar?.importText(text);icsStatus='일정 '+result.events.length+'건 가져옴 · 반복 규칙 '+result.recurrences+'건은 시작일만 표시 · 생략 '+result.skipped+'건. 브라우저를 닫으면 삭제됩니다.';}catch{if(!current())return;icsStatus='파일 형식 또는 용량 오류 · 기존 가져오기 자료는 유지됩니다.'}draw()});supportBody.append(importRow,el('p',icsStatus||'Google 캘린더에서 내보낸 .ics 파일을 선택하세요. 개인 일정은 이 브라우저의 현재 세션에서만 표시됩니다. 실시간 연동은 아닙니다.','nev5-muted'));
const syncBox=el('section',undefined,'nev5-muted');
syncBox.append(el('strong','Google 캘린더 자동 조회 · '+(enabled?'연결됨':'미연결')));
if(!enabled){
 syncBox.append(el('p',authReady?'Google 캘린더 접근에 동의한 다음 연결 상태를 확인하세요. 기존 대시보드 로그인만으로는 Google 권한이 부여되지 않습니다.':'읽기 전용 OAuth 백엔드가 아직 연결되지 않아 자동 동기화를 실행할 수 없습니다. 위 .ics 가져오기는 사용 가능합니다.'));
 if(authReady){
  const authActions=el('div',undefined,'nev5-nav');
  authActions.append(btn('Google 읽기 전용 연결',async()=>{
   // Open a blank tab synchronously to preserve a user gesture; no token enters URL.
   const tab=root.open('about:blank','_blank');if(!tab){googleError='브라우저에서 새 탭 열기를 허용하세요.';draw();return}
   try{await googleAuth.openAuthorization(tab);if(!current())return;googleError='Google 인증을 마친 후 여기에서 연결 확인을 누르세요.'}
   catch{tab.close();if(!current())return;googleError='인증 준비 실패 · 서버 연결 또는 권한 구성을 확인하세요.'}
   draw();
  }),btn('연결 확인',async()=>{const result=await googleAuth.verify().catch(()=>({connected:false}));if(!current())return;googleError=result.connected?'읽기 전용 연결이 확인되었습니다.':'연결 확인 실패 또는 아직 승인되지 않았습니다.';draw()}));
  syncBox.append(authActions);
 }
}else if(authReady){
 syncBox.append(btn('Google 연결 해제',async()=>{try{await googleAuth.revoke();if(!current())return;googleRows=[];googleMonth='';googleError='Google 캘린더 연결을 해제했습니다.'}catch{if(!current())return;googleError='연결 해제 요청 실패. 서버 상태를 확인하세요.'}draw()}));
}
if(googleError)syncBox.append(el('p',googleError));
if(enabled){
 const syncButton=btn('이번 달 일정 동기화',async()=>{
  const request=++googleRequest,month=currentMonth;googleLoading=true;googleError='';draw();
  try{const rows=await sync.events(calendarMonth.getFullYear(),calendarMonth.getMonth()+1,true);
   if(request!==googleRequest||!calendarDialog||month!==calendarMonth.getFullYear()+'-'+String(calendarMonth.getMonth()+1).padStart(2,'0'))return;
   googleRows=rows;googleMonth=month;
  }catch{if(request===googleRequest){googleRows=[];googleMonth='';googleError='읽기 전용 일정 조회에 실패했습니다. 연결 상태를 확인하세요.'}}
  finally{if(request===googleRequest){googleLoading=false;draw()}}
 });syncButton.disabled=googleLoading;syncBox.append(syncButton);
 if(googleLoading)syncBox.append(el('span',' · 조회 중'));
 if(googleError)syncBox.append(el('p',googleError));
 const choices=el('div',undefined,'nev5-legend');syncBox.append(choices);
 sync.calendars().then(rows=>{if(!syncBox.isConnected)return;choices.replaceChildren();for(const row of rows){const label=el('label'),input=el('input');input.type='checkbox';input.checked=!sync.isHidden(row.id);input.addEventListener('change',()=>{sync.hide(row.id,!input.checked);googleRows=[];googleMonth='';draw()});label.append(input,document.createTextNode(' '+row.name));choices.append(label)}}).catch(()=>{if(syncBox.isConnected)choices.textContent='캘린더 목록을 조회하지 못했습니다.'});
}
supportBody.append(syncBox);
const ecoBox=el('section',undefined,'nev5-muted');
for(const row of collection)if(row.status==='FAILED')ecoBox.append(el('p',(row.source||row.file)+' 최근 수집 실패 · 이전 자료 수집 '+(row.retrievedAt||'미확인')+' · 공식 원문 확인 필요'));
ecoBox.append(el('strong','공식 경제일정 · BLS '+(eco?.status==='ready'?eco.events.length+'건':'미연결')+' / BEA '+(beaStatus?.status==='ready'?beaStatus.events.length+'건':'미연결')+' / 한국은행 통계 '+(bokStatus?.status==='ready'?bokStatus.events.length+'건':'미연결')+' / FOMC·금통위 '+(root.MYInvestOfficialPolicyCalendar?.current()?.status==='ready'?root.MYInvestOfficialPolicyCalendar.current().events.length+'건':'미연결')))
ecoBox.append(el('p',eco?.status==='ready'?'BLS 발표 일정 · 마지막 수집 '+eco.retrievedAt+' · 발표시각은 한국시간 날짜로 표시됩니다.':'BLS 공식 일정 스냅샷이 아직 없거나 48시간 이상 경과했습니다. 임의의 발표 날짜를 표시하지 않습니다.'));
ecoBox.append(btn('공식 일정 확인',async()=>{
 const current=++economicRequest;await Promise.allSettled([economy?.refresh(true),bea?.refresh(true),bok?.refresh(true),root.MYInvestOfficialPolicyCalendar?.refresh(true)]);
 if(current===economicRequest&&calendarDialog?.isConnected)draw();
}));
const sourceLink=el('a','BLS 공식 일정 ↗');sourceLink.href='https://www.bls.gov/schedule/news_release/bls.ics';sourceLink.target='_blank';sourceLink.rel='noopener noreferrer';const beaLink=el('a','BEA 공식 일정 ↗');beaLink.href='https://www.bea.gov/news/schedule/icalendar';beaLink.target='_blank';beaLink.rel='noopener noreferrer';beaLink.style.marginLeft='12px';const fedLink=el('a','FOMC 공식 일정 ↗');fedLink.href='https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';fedLink.target='_blank';fedLink.rel='noopener noreferrer';fedLink.style.marginLeft='12px';const bokLink=el('a','한국은행 공표일정 ↗');bokLink.href='https://www.bok.or.kr/portal/stats/statsPublictSchdul/listCldr.do?menuNo=200775&year=2026';bokLink.target='_blank';bokLink.rel='noopener noreferrer';bokLink.style.marginLeft='12px';ecoBox.append(sourceLink,beaLink,fedLink,bokLink);supportBody.append(ecoBox);
supportBody.append(el('p','FOMC·금통위 수집 '+(root.MYInvestOfficialPolicyCalendar?.current()?.retrievedAt||'미확인')+' · 회의일만 확인, 발표시각 미확인','nev5-muted'));
supportBody.append(el('p','BEA 수집 '+(beaStatus?.retrievedAt||'미확인')+' · 한국은행 통계 수집 '+(bokStatus?.retrievedAt||'미확인'),'nev5-muted'));
const earningBox=el('section',undefined,'nev5-muted');
earningBox.append(el('strong','기업 실적 발표 · '+(earningState?.status==='ready'?'출처 검증 일정 '+earningState.events.length+'건':'공식 일정 데이터 미연결')));
earningBox.append(el('p','확정: 기업의 공시·발표 원문 확인 / 예상: 외부 일정 추정(미검증). 발표시각 미확인 시 시간을 임의로 표시하지 않습니다.'));

earningBox.append(el('p','보유·관심종목 연결 일정 '+matches.length+'건 (보유종목은 현재 검증된 계좌 자료 기준)','nev5-muted'));
earningBox.append(btn('실적 일정 갱신',async()=>{const id=++economicRequest;await Promise.resolve(earningSvc?.refresh(true)).catch(()=>{});if(id===economicRequest&&calendarDialog?.isConnected)draw()}));
earningBox.append(el('p','실적 자료 수집 '+(earningState?.retrievedAt||'미확인')+' · 확인된 과거 발표는 미래 예정일로 추정하지 않습니다.'));supportBody.append(earningBox);
const grid=el('div',undefined,'nev5-calendar');for(const d of ['일','월','화','수','목','금','토'])grid.append(el('strong',d));const first=new Date(year,month,1).getDay(),days=new Date(year,month+1,0).getDate(),items=[...officialUS,...officialKR,...econ,...beaEvents,...bokEvents,...fedEvents,...bokPolicyEvents,...earningsEvents,...manual,...ics.filter(x=>!manual.some(m=>m.date===x.date&&m.title===x.title)),...googleRows.filter(x=>googleMonth===currentMonth&&!manual.some(m=>m.date===x.date&&m.title===x.title)&&!ics.some(i=>i.date===x.date&&i.title===x.title))];const byDate=new Map();for(const item of items){if(!byDate.has(item.date))byDate.set(item.date,[]);byDate.get(item.date).push(item)}for(let i=0;i<first;i++)grid.append(el('div',''));for(let d=1;d<=days;d++){const key=year+'-'+String(month+1).padStart(2,'0')+'-'+String(d).padStart(2,'0'),cell=el('div',undefined,'nev5-day');const dayOfWeek=new Date(year,month,d).getDay();if(dayOfWeek===0)cell.classList.add('nev5-sunday');if(dayOfWeek===6)cell.classList.add('nev5-saturday');const matching=byDate.get(key)||[],kr=matching.some(x=>x.category==='holidayKR'),us=matching.some(x=>x.category==='holidayUS'),krx=matching.some(x=>x.category==='closeKRX');if(kr&&us)cell.classList.add('nev5-holiday-both');else if(kr)cell.classList.add('nev5-holiday-kr');else if(us)cell.classList.add('nev5-holiday-us');else if(krx)cell.classList.add('nev5-krx-only');if(key===dateToday){cell.setAttribute('aria-current','date');cell.style.outline='2px solid #72b5ff';cell.style.outlineOffset='-2px'}cell.append(el('strong',String(d)+(key===dateToday?' · 오늘':'')));matching.forEach(x=>{const info=CALENDAR_CATEGORIES[x.category]||CALENDAR_CATEGORIES.other;const badge=el('small',(x.category==='earnings'?((ownedSet.includes(x.symbol)?'◆ 보유 ':watchSet.includes(x.symbol)?'☆ 관심 ':'')+x.symbol+' · '+(x.dateStatus==='confirmed'?'확정':'예상')+' · '):'')+x.title+((x.publisher==='BLS'||x.publisher==='BEA'||x.publisher==='BOK'&&x.startsAt)?' · '+new Date(x.startsAt).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false}):''),'nev5-event '+((x.publisher==='BLS'||x.publisher==='BEA'||x.publisher==='FED'||x.publisher==='BOK')&&x.priority==='critical'?'nev5-event-critical':info.badge));badge.title=x.category==='earnings'?('기업 실적 · '+(x.dateStatus==='confirmed'?'기업 발표로 날짜 확인':'예상일 · 기업 확인 전')+' · '+(x.localTimeBasis==='America/New_York'?'미국 현지 발표일':'한국 기준 날짜')+' · '+x.sourceUrl):(info.label+(x.verified?' · '+x.source+' · '+(x.publisher==='FED'?'미국 현지 날짜 · 발표시각 미확인':x.publisher==='BOK'&&x.timeStatus==='unconfirmed'?'한국 현지 회의일 · 발표시각 미확인':x.category==='holidayUS'||x.category==='earlyUS'?'미국 현지 날짜':'한국 날짜'):' · 사용자 입력 · 공식 검증 전'));if(x.category==='earnings'){const link=el('a');link.href=x.sourceUrl;link.target='_blank';link.rel='noopener noreferrer';link.append(badge);cell.append(link)}else if(x.verified&&x.sourceUrl){const link=el('a');link.href=x.sourceUrl;link.target='_blank';link.rel='noopener noreferrer';link.append(badge);cell.append(link)}else cell.append(badge)});grid.append(cell)}panel.append(grid,support);const upcoming=manual.filter(x=>x.date>=dateToday).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,8);panel.append(el('h4','다가오는 수동 등록 일정'));if(!upcoming.length)panel.append(el('p','등록된 예정 일정이 없습니다.','nev5-muted'));for(const item of upcoming){const line=el('div',undefined,'nev5-row');line.append(el('span',item.date+' · '+item.title));panel.append(line)}};calendarRedraw=draw;document.body.append(calendarDialog);draw();calendarKeys=e=>{if(e.key==='Escape'){e.preventDefault();closeCalendar();return}if(e.key==='Tab'&&calendarDialog){const all=[...calendarDialog.querySelectorAll('button,a,input,select,textarea,[tabindex="0"]')].filter(x=>!x.disabled&&x.getClientRects().length);const first=all[0],last=all.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}}};document.addEventListener('keydown',calendarKeys);calendarDialog.querySelector('button')?.focus()}

// Preserve legacy manual reports; unknown timestamps stay unknown.
function normalizeBrief(row){
 if(!row||!/^\d{4}-\d{2}-\d{2}$/.test(row.date)||!Number.isFinite(Date.parse(row.date+'T00:00:00Z'))||new Date(row.date+'T00:00:00Z').toISOString().slice(0,10)!==row.date||typeof row.text!=='string'||!row.text.trim()||row.text.length>20000||!Number.isFinite(row.at)||row.at<=0||row.at>Date.now()+300000)return null;
 const stamp=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=Date.now()+300000?v:null;
 return {date:row.date,text:row.text,at:row.at,generatedAt:stamp(row.generatedAt),observedAt:stamp(row.observedAt),retrievedAt:stamp(row.retrievedAt),source:'user'};
}
root.MYInvestBriefingData=Object.freeze({normalize:normalizeBrief});
function create(){
 const legacy=DashboardPages.legacy({ids:['newsSection'],intro:'기존 뉴스 피드: 실제 수신 기사만 표시합니다. 기사 게시시각·출처·원문 링크를 확인하세요.',refresh:(ctx,force)=>ctx.news(force)});
 let driversHost=null,driversKey=null,driversTimer=null,driversObserver=null,headingEls=[];
 let view,eventsArea,symbolsArea,status,ctxRef,active=false,filter='all',newsVersion=0,newsEpoch=0,symbolsKey=null,newsTodayOnly=false,newsDayHost=null,newsDayStatus=null,todayButton=null,recentButton=null,retryNewsButton=null,newsReadJob=null,newsReadState='idle';
 let newsScope='all',scopeButtons=[],articleMatches=new WeakMap();

 const BRIEF_KEY='myinvest_public_ai_briefings_v1';
 const briefToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 let aiBrief=null,briefingArea=null,selectedBrief='',briefOpen=true;
 let sharedPublicFeed=null,archivePanel=null,privateOriginal=null;
 const refreshPrivateAfterConnection=()=>{if(active&&root.MYInvestPrivateOriginalBriefing?.available())void privateOriginal?.refreshIfNeeded()};
 function readBriefs(){try{const x=JSON.parse(localStorage.getItem(BRIEF_KEY)||'[]');if(!Array.isArray(x))return [];const rows=x.map(normalizeBrief).filter(Boolean).sort((a,b)=>b.at-a.at),unique=new Map();for(const r of rows)if(!unique.has(r.date))unique.set(r.date,r);return [...unique.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,30)}catch{return []}}
 function renderBrief(){
  if(!active||!briefingArea)return;
  briefingArea.replaceChildren();
  const records=readBriefs(),existing=records.some(r=>r.date===selectedBrief);
  if(!existing)selectedBrief=records[0]?.date||'';
  const head=el('div',undefined,'nev5-brief-row');
  head.append(el('h3','기존 수동 브리핑 입력·보관'),el('small','공개 가능한 수동 등록 자료 · 비공개 원문과 별도'));
  briefingArea.append(head,el('p','비공개 원문은 상단 AI 브리핑의 연결·저장 상태에 따라 확인하세요. 이 영역은 기존 공개 가능한 수동 등록 자료 전용입니다. 계좌·토큰·개인정보 입력 금지.','nev5-muted'));
  const controls=el('div',undefined,'nev5-brief-row'),select=el('select');
  select.setAttribute('aria-label','브리핑 날짜 선택');select.disabled=!records.length;
  if(!records.length){const o=el('option','등록된 보고서 없음');o.value='';select.append(o)}
  records.forEach(r=>{const o=el('option',r.date+' · 사용자 등록');o.value=r.date;select.append(o)});
  if(records.length)select.value=selectedBrief;
  select.addEventListener('change',()=>{selectedBrief=select.value;renderBrief()});
  controls.append(select);
  const editor=el('details',undefined,'nev5-brief-editor');
  editor.append(el('summary','브리핑 붙여넣기 / 수정'));
  const form=el('form'),date=el('input'),body=el('textarea'),save=btn('보고서 저장',()=>{});
  date.type='date';date.required=true;date.value=selectedBrief||briefToday();body.maxLength=20000;body.required=true;body.rows=6;
  body.placeholder='ChatGPT에서 받은 공개 가능한 브리핑 텍스트를 붙여넣으세요.';
  body.value=records.find(r=>r.date===date.value)?.text||'';
  date.addEventListener('change',()=>{body.value=readBriefs().find(r=>r.date===date.value)?.text||''});
  const stamps=el('details'),stampInputs={};stamps.append(el('summary','생성·관측·조회 시각 (선택 · 한국시간)'));const local=v=>v?new Date(v+9*3600000).toISOString().slice(0,19):'';
  for(const [key,label] of [['generatedAt','브리핑 생성시각'],['observedAt','시장 데이터 관측시각'],['retrievedAt','자료 조회시각']]){const wrap=el('label'),input=el('input');input.type='datetime-local';input.step='1';input.setAttribute('aria-label',label);input.value=local(records.find(r=>r.date===date.value)?.[key]);wrap.append(el('span',label),input);stamps.append(wrap);stampInputs[key]=input}
  date.addEventListener('change',()=>{const r=readBriefs().find(r=>r.date===date.value);for(const [key,input] of Object.entries(stampInputs))input.value=local(r?.[key])});const formStatus=el('p');formStatus.setAttribute('role','status');save.type='submit';form.append(date,body,stamps,save,formStatus);editor.append(form);
  form.addEventListener('submit',event=>{
   event.preventDefault();const day=date.value,content=body.value.trim();
   if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day+'T00:00:00Z'))||!content||content.length>20000)return;
   const times={};for(const [key,input] of Object.entries(stampInputs)){const value=input.value?Date.parse(input.value+'+09:00'):null;if(input.value&&(!Number.isFinite(value)||value>Date.now()+300000)){formStatus.textContent='입력한 한국시간을 확인하세요. 미래 시각은 저장하지 않습니다.';return}times[key]=value}if(times.observedAt&&times.retrievedAt&&times.observedAt>times.retrievedAt){formStatus.textContent='시장 관측시각은 자료 조회시각보다 늦을 수 없습니다.';return}
   const next=[{date:day,text:content,at:Date.now(),...times},...readBriefs().filter(r=>r.date!==day)].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,30);
   try{localStorage.setItem(BRIEF_KEY,JSON.stringify(next))}catch{briefingArea.append(el('p','저장하지 못했습니다. 브라우저 저장 용량 또는 설정을 확인하세요.','nev5-muted'));return}
   selectedBrief=day;renderBrief();
  });
  controls.append(editor);briefingArea.append(controls);
  const selected=records.find(r=>r.date===selectedBrief),viewer=el('article',undefined,'nev5-brief-scroll');
  if(selected){
   const stamp=v=>v?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST':'미확인';briefingArea.append(el('p','대상일 '+selected.date+' · 직접 등록 · 생성 '+stamp(selected.generatedAt)+' · 시장 관측 '+stamp(selected.observedAt)+' · 자료 조회 '+stamp(selected.retrievedAt)+' · 저장 '+stamp(selected.at),'nev5-muted'));
   viewer.textContent=selected.text;
   controls.append(btn('선택 보고서 삭제',()=>{try{localStorage.setItem(BRIEF_KEY,JSON.stringify(readBriefs().filter(r=>r.date!==selectedBrief)))}catch{return}selectedBrief='';renderBrief()}));
  }else viewer.textContent='등록된 AI 브리핑이 없습니다.\n\n기존 공개 수동 등록 자료가 없습니다. 비공개 원문은 상단 AI 브리핑 영역의 조회 상태를 확인하세요.';
  const bodyDetails=el('details',undefined,'nev5-brief-body');bodyDetails.open=briefOpen;bodyDetails.append(el('summary','브리핑 본문 접기·펼치기'),viewer);bodyDetails.addEventListener('toggle',()=>{if(bodyDetails.isConnected)briefOpen=bodyDetails.open});briefingArea.append(bodyDetails);sharedPublicFeed?.refreshLocal?.();
 }
 const BRIEF_CSS='.nev5-news-top button[aria-pressed=true]{background:#315b86;border-color:#9bc8ff;font-weight:700}.nev5-news-top button:disabled{opacity:.55;cursor:wait}.nev5-news-search{display:inline-flex;align-items:center;color:#b1d9ff;padding:7px 8px;min-height:38px}.nev5-news-top .news[hidden]{display:none!important}.nev5-news-top{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;align-items:start}.nev5-news-top>*{min-width:0}.nev5-news-top>.page-content{max-height:600px;overflow:auto}.nev5-news-top>.page-content>.page-note{display:none}.nev5-news-top #newsSection{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}.nev5-news-top #newsSection>.card{min-width:0}@media(max-width:600px){.nev5-news-top #newsSection{grid-template-columns:minmax(0,1fr)}}.nev5-brief-body>summary{cursor:pointer;min-height:38px;padding:7px 0}.nev5-brief-editor label{display:grid;gap:3px}.nev5-brief-editor input{min-width:0;max-width:100%;box-sizing:border-box}@media(max-width:900px){.nev5-news-top{grid-template-columns:1fr}.nev5-news-top>.page-content{max-height:480px}}.nev5-brief{margin:8px 0 14px;background:#111c2d;border:1px solid #344158;padding:12px;border-radius:10px}.nev5-brief-row{display:flex;align-items:center;gap:10px;justify-content:space-between;flex-wrap:wrap;margin:8px 0}.nev5-brief-row h3{margin:0}.nev5-brief-row small{color:#b6c5d9}.nev5-brief-row select,.nev5-brief-editor input,.nev5-brief-editor textarea{background:#101a2a;color:#e7eef9;border:1px solid #465775;border-radius:7px;padding:8px}.nev5-brief-editor{flex:1;min-width:180px;border:1px solid #465775;border-radius:7px;padding:8px}.nev5-brief-editor summary{cursor:pointer}.nev5-brief-editor form{display:grid;gap:7px;margin-top:10px}.nev5-brief-editor textarea{width:100%;box-sizing:border-box;resize:vertical}.nev5-brief-row button{padding:7px 10px;color:#fff;background:#264365;border:1px solid #465775;border-radius:7px}.nev5-brief-scroll{height:clamp(350px,39vh,450px);overflow:auto;overscroll-behavior:contain;white-space:pre-wrap;overflow-wrap:anywhere;background:#0c1626;color:#edf3ff;padding:13px;border-radius:8px;border:1px solid #344158;line-height:1.5;font-size:13px}@media(max-width:900px){.nev5-brief-scroll{height:clamp(220px,34vh,320px)}}';

 const css='.nev5-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start}.nev5-layout>section{min-width:0;border:1px solid #344158;border-radius:12px;padding:14px;background:#111c2d}.nev5-layout .nev5-grid{grid-template-columns:1fr}@media(max-width:900px){.nev5-layout{grid-template-columns:1fr}}.nev5-overlay{position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:9999;display:flex;align-items:center;justify-content:center;padding:12px}.nev5-modal{width:min(760px,100%);max-height:88vh;overflow:auto;background:#101a2a;color:#e7eef9;border:1px solid #465775;border-radius:12px;padding:16px}.nev5-calendar{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}.nev5-calendar>strong{text-align:center;font-size:12px}.nev5-day{min-height:65px;background:#172238;border:1px solid #344158;border-radius:5px;padding:4px;overflow-wrap:anywhere}.nev5-day small{display:block;font-size:10px;margin-top:4px;color:#9fd4ff}@media(max-width:550px){.nev5-day{min-height:45px;padding:2px}.nev5-day small{font-size:9px}}.nev5{margin-bottom:20px}.nev5 button{cursor:pointer}.nev5-nav{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.nev5-nav button{padding:8px 12px;border:1px solid #465775;border-radius:7px;background:#172238;color:#e7eef9}.nev5-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.nev5-card{border:1px solid #344158;background:#172238;color:#e7eef9;border-radius:9px;padding:12px}.nev5-muted{font-size:12px;color:#b6c5d9}.nev5-owned{display:inline-block;margin:0 6px 0 0;padding:1px 8px;border-radius:999px;background:#5a4a12;color:#ffe28a;font-size:12px;font-weight:700}.nev5-form{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.nev5-form input,.nev5-form select{min-width:0;padding:9px;border:1px solid #52637c;border-radius:6px;background:#101a2a;color:#fff}.nev5-row{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0}.nev5-row button{color:#e7eef9;background:#264365;border:0;border-radius:6px;padding:6px 9px}@media(max-width:550px){.nev5-grid{grid-template-columns:1fr}.nev5-form input{width:100%}}';
 function filterNewsByDay(){
  if(!active||!newsDayHost||!newsDayStatus)return;
  const articles=[...newsDayHost.querySelectorAll('.news')];
  const today=briefToday();
  const selected=newsScope==='holding'?new Set(holdings().map(x=>x.code)):newsScope==='watch'?new Set(loadWatch()):null;
  let visible=0,unclassified=0,unique=0;const seen=new Set(),todayKeys=new Set(),visibleKeys=new Set();let count=0;
  for(const article of articles){
   const raw=article.getAttribute('data-news-published');
   const current=isNewsPostedToday(raw);
   const identity=articleIdentity(article),duplicate=identity!==null&&seen.has(identity);
   if(!duplicate)unique++;
   if(current&&(identity===null||!todayKeys.has(identity))){count++;if(identity!==null)todayKeys.add(identity)}
   if(identity!==null)seen.add(identity);
   const record=articleMatches.get(article),title=article.querySelector('strong')?.textContent||'';
   const classified=record?.title===title;
   if(selected&&!classified)unclassified++;
   const inScope=!selected||(classified&&record.codes.some(code=>selected.has(code)));
   const eligible=(!newsTodayOnly||current)&&inScope;
   const hidden=!eligible||(identity!==null&&visibleKeys.has(identity));
   if(article.hidden!==hidden)article.hidden=hidden;
   if(!hidden){visible++;if(identity!==null)visibleKeys.add(identity)}
  }
  if(todayButton?.getAttribute('aria-pressed')!==String(newsTodayOnly))todayButton?.setAttribute('aria-pressed',String(newsTodayOnly));
  if(recentButton?.getAttribute('aria-pressed')!==String(!newsTodayOnly))recentButton?.setAttribute('aria-pressed',String(!newsTodayOnly));
  const mode=newsTodayOnly?'오늘의 뉴스':'최근 수신 뉴스';
  const partial=[...newsDayHost.querySelectorAll('#nst_mk,#nst_hd')].some(n=>/실패|미수신/.test(n.textContent));
  let summary=mode+' · ';
  if(newsReadState==='loading')summary+='기사 조회 중…'+(articles.length?' · 이전 수신 기사 '+unique+'건 표시':'');
  else if(newsReadState==='partial')summary+='일부 원천 미수신 · '+unique+'건 표시 · 다시 조회할 수 있습니다.';
  else if(newsReadState==='disabled')summary+='공개 뉴스 연결이 활성화되지 않았습니다.';
  else if(!articles.length)summary+=newsReadState==='failed'?'원천 수신 실패 · 기사 다시 조회로 재시도하세요.':newsReadState==='ready'?'조회 완료 · 수신 기사 0건':'아직 조회된 기사가 없습니다. 버튼을 누르면 조회합니다.';
  else summary+=newsTodayOnly?today+' (한국시간) 게시 확인 '+count+'건'+(!count?' · 최근 수신 뉴스에서 이전 기사를 볼 수 있습니다.':''):
   '수신 기사 '+unique+'건 · 오늘 '+count+'건 · 게시시각은 각 기사에서 확인';
  if(articles.length&&(newsReadState==='failed'||partial))summary+=' · 원천 수신 실패로 이전 기사가 포함될 수 있습니다.';
  if(articles.length>unique)summary+=' · 동일 기사 '+(articles.length-unique)+'건 중복 통합';
  if(selected)summary+=' · '+(newsScope==='holding'?'보유':'관심')+'종목 제목 연결 '+visible+'건'+(unclassified?' · 연결 확인 전 '+unclassified+'건':'')+' · 미언급 기사는 제외 (전체 관련뉴스 수집 아님)';
  for(const [scope,button] of scopeButtons)if(button.getAttribute('aria-pressed')!==String(newsScope===scope))button.setAttribute('aria-pressed',String(newsScope===scope));
  if(newsDayHost.getAttribute('aria-busy')!==String(newsReadState==='loading'))newsDayHost.setAttribute('aria-busy',String(newsReadState==='loading'));
  if(retryNewsButton)retryNewsButton.disabled=newsReadState==='loading';
  if(newsDayStatus.textContent!==summary)newsDayStatus.textContent=summary;
  scheduleDrivers();
 }
 // Summary row above the briefing/news split. Reads only what is already in memory or on screen.
 function scheduleDrivers(){if(!active||!driversHost)return;clearTimeout(driversTimer);driversTimer=setTimeout(drawDrivers,150)}
 function drawDrivers(){
  const api=root.MYInvestNewsDriversV1;if(!active||!driversHost||!api)return;
  try{
   const nodes=newsDayHost?[...newsDayHost.querySelectorAll('.news')]:[];
   const articles=nodes.map(n=>{const a=n.querySelector('a'),href=String(a?.getAttribute('href')||'');return {title:(n.querySelector('strong')?.textContent||'').trim(),href:/^https:\/\//i.test(href)?href:'',source:(n.querySelector('.mini')?.textContent||'').trim().split(' · ')[0]}});
   const held=new Set(holdings().map(x=>x.code));let holdingArticles=0;if(held.size)for(const n of nodes){const r=articleMatches.get(n);if(r&&r.codes.some(c=>held.has(c)))holdingArticles++}
   let period=null;try{period=root.MYInvestEventContext?.collect({horizonDays:7})??null}catch{period=null}
   const quotes=typeof Q!=='undefined'&&Q?Q:{};
   const indices=[['^KS11','코스피'],['^KQ11','코스닥'],['^GSPC','S&P500'],['^IXIC','나스닥'],['KRW=X','원/달러'],['^TNX','미 10년'],['^VIX','VIX'],['CL=F','WTI']].map(([id,label])=>{const q=quotes[id];return Number.isFinite(q?.p)&&q.p>0&&Number.isFinite(q?.prev)&&q.prev>0?{label,p:q.p,chg:(q.p/q.prev-1)*100,stale:q.refreshFailed===true||q.stale===true}:null}).filter(Boolean);
   const reader=view?.querySelector('[data-news-block="private-original"]');
   headingEls=reader?[...reader.querySelectorAll('article h1,article h2,article h3')].filter(h=>!h.closest('[hidden]')):[];
   const m={drivers:api.drivers({themeList:typeof THM_LIST!=='undefined'?THM_LIST:null,themeRows:typeof THM!=='undefined'?THM:[],articles}),agenda:api.agenda(period,9),indices,outline:api.outline(headingEls.map(h=>h.textContent)),holdingArticles};
   const key=JSON.stringify(m);if(key===driversKey)return;driversKey=key;
   api.render(driversHost,m,{onHolding:()=>{newsScope='holding';filterNewsByDay();newsDayHost?.scrollIntoView?.({block:'start'})},onOutline:i=>headingEls[i]?.scrollIntoView?.({block:'start'}),onTheme:()=>{root.location.hash='#/sectors'}});
  }catch{}
 }
 function selectNewsMode(todayOnly){
  newsTodayOnly=todayOnly;filterNewsByDay();
  if(!newsDayHost?.querySelector('.news'))void readArticles(true);
 }
 function readArticles(force=false){
  if(!active)return Promise.resolve({dataState:'degraded'});
  if(newsReadJob)return newsReadJob.promise;
  if(ctxRef?.publicConnected?.()===false){newsReadState='disabled';filterNewsByDay();return Promise.resolve({dataState:'ready',newsDisabled:true})}
  const epoch=newsEpoch,context=ctxRef,job={promise:null},current=()=>active&&epoch===newsEpoch&&newsReadJob===job;
  newsReadJob=job;newsReadState='loading';filterNewsByDay();
  job.promise=Promise.resolve().then(()=>current()?legacy.refresh(context,force):undefined).then(result=>{
   if(!current())return {dataState:'degraded'};
   const partial=result?.dataState==='degraded';
   newsReadState=partial?'partial':'ready';
   status.textContent=partial?'일부 뉴스 원천 미수신 · 비공개 브리핑 조회는 별도':'뉴스 원천 조회 완료 · 기사 출처·게시시각 확인';
   const annotations=annotateNews().catch(()=>{if(active&&epoch===newsEpoch)status.textContent+=' · 종목명 연결 일부 미확인'});
   return {dataState:partial?'degraded':'ready',annotations};
  }).catch(()=>{
   if(current()){newsReadState='failed';status.textContent='실시간 뉴스 원천 수신 실패 · 저장된 브리핑·일정은 계속 이용할 수 있습니다.'}
   return {dataState:'degraded'};
  }).finally(()=>{if(current()){newsReadJob=null;filterNewsByDay()}});
  return job.promise;
 }
 function holdings(){let snap;try{snap=ctxRef?.snapshot()}catch{}if(!snap||!Array.isArray(snap.details)||!Array.isArray(snap.result?.rows))return [];const set=new Map();snap.details.forEach((h,i)=>{const a=snap.result.rows[i],s=String(h?.code||'').toUpperCase();if(!valid(s)||h.draft||!a?.identity||a.issues?.includes('IDENTITY_UNKNOWN')||!Number.isFinite(h.quantity)||h.quantity<=0)return;const label=(h.name||s)+' ('+s+')';if(!set.has(s))set.set(s,{code:s,name:label,accounts:[]});set.get(s).accounts.push(h.accountLabel||'계좌명 미확인')});return [...set.values()]}
 // Cache only public title-to-symbol matches, never account data or article bodies.
 let titleMatchCache=new Map(),krNamesKey=null,nameRevision=0;
 const invalidateTitleMatches=()=>{nameRevision++;titleMatchCache.clear()};
 async function annotateNews(){
  const version=++newsVersion;
  const [usLoaded]=await Promise.all([Promise.resolve().then(()=>root.InstrumentNames?.load()),Promise.resolve().then(()=>typeof loadExternalMaster==='function'?loadExternalMaster():undefined).catch(()=>{})]);
  if(!active||version!==newsVersion)return;
  const krNames=typeof EXT_MASTER!=='undefined'&&EXT_MASTER?.byCode?[...EXT_MASTER.byCode.values()].filter(row=>typeof row.name==='string'&&row.name.length>=3).map(row=>[row.code,row.name]):[];
  const key=JSON.stringify(krNames);
  if(krNamesKey!==key){titleMatchCache.clear();krNamesKey=key}
  const cacheable=usLoaded===true&&krNames.length>0,revision=nameRevision;
  if(!cacheable)titleMatchCache.clear();
  const wordCache=new Map(),ownedCodes=new Set(newsHoldings());
  for(const article of view.querySelectorAll('.news')){
   const old=article.querySelector('.nev5-news-links'),title=article.querySelector('strong')?.textContent||'';
   let matches=cacheable?titleMatchCache.get(title):null;
   if(!matches){
    matches=new Map();
    for(const [code,name] of krNames)if(title.includes(name))matches.set(code,{symbol:code,name});
    for(const word of title.split(/[^가-힣A-Za-z0-9.]+/).filter(w=>w.length>=3)){
     if(!wordCache.has(word))wordCache.set(word,(root.InstrumentNames?.search(word,20)||[]).filter(r=>r.nameKo===word||r.nameEn.toLowerCase()===word.toLowerCase()||r.nameEn.toLowerCase().startsWith(word.toLowerCase()+' ')));
     const rows=wordCache.get(word);if(rows.length===1)matches.set(rows[0].symbol,{symbol:rows[0].symbol,name:rows[0].nameKo||rows[0].nameEn});
    }
    if(cacheable&&revision===nameRevision){titleMatchCache.set(title,matches);if(titleMatchCache.size>128)titleMatchCache.delete(titleMatchCache.keys().next().value)}
   }
   const display=[...matches.values()].slice(0,3).map(row=>({...row,owned:ownedCodes.has(row.symbol),themes:typeof THM!=='undefined'?THM.filter(t=>(t.rows||[]).some(r=>r.code===row.symbol)).map(t=>t.name).slice(0,2):[]}));
 articleMatches.set(article,{title,codes:[...matches.keys()]});const key=JSON.stringify(display);if(old?.dataset.renderKey===key)continue;
 const box=el('div',undefined,'nev5-news-links');box.dataset.renderKey=key;box.append(el('small','중요도 미검증 · 기사 제목의 검증된 종목명 언급만 연결'));for(const row of display){const themes=row.themes;if(row.owned)box.append(el('span','보유','nev5-owned'));box.append(btn(row.name+' ('+row.symbol+') 분석',()=>root.MYInvestStockSelection?.open(row.symbol,{peek:false,name:row.name,source:'news',mode:'swing'})));if(themes.length)box.append(el('small','구성종목 기준 테마 후보: '+themes.join(' · ')))}if(old)old.replaceWith(box);else article.append(box)}filterNewsByDay()}
 function symbols(){if(!active)return;const owned=holdings(),watch=loadWatch(),ownedSet=new Set(owned.map(x=>x.code)),all=[...owned,...watch.filter(x=>!ownedSet.has(x)).map(code=>({code,name:code,accounts:[]}))];const key=JSON.stringify([all.length,all.slice(0,60)]);if(key===symbolsKey)return;symbolsKey=key;symbolsArea.replaceChildren();symbolsArea.append(el('h3','보유·관심종목 뉴스 탐색'),el('p','보유종목은 조회된 계좌 기준, 관심종목은 브라우저 저장 목록 기준입니다. 아래 버튼은 종목 분석 또는 외부 뉴스 검색으로 연결하며 해당 종목의 뉴스 수신을 보장하지 않습니다.','nev5-muted'));if(!all.length){symbolsArea.append(el('p','검증된 보유종목 또는 등록된 관심종목이 없습니다.','nev5-muted'));return}const grid=el('div',undefined,'nev5-grid');all.slice(0,60).forEach(x=>{const card=el('div',undefined,'nev5-card');card.append(el('strong',x.name),el('p',x.accounts.length?'보유 계좌: '+x.accounts.join(', '):'관심종목','nev5-muted'));const nav=el('div',undefined,'nev5-nav');nav.append(btn('AI 종목분석',()=>root.MYInvestStockSelection?.open(x.code,{peek:false,name:x.name,mode:'swing'})));const search=btn('뉴스 검색',()=>{const q=encodeURIComponent(x.code+' 주식 최신 뉴스');root.open('https://www.google.com/search?tbm=nws&q='+q,'_blank','noopener,noreferrer')});nav.append(search);card.append(nav);grid.append(card)});symbolsArea.append(grid);if(all.length>60)symbolsArea.append(el('p','종목 '+all.length+'개 중 앞의 60개 표시','nev5-muted'))}
 function events(){if(!active)return;eventsArea.replaceChildren();eventsArea.append(el('h3','경제·기업 이벤트 일정'),el('p','공식 경제·기업 일정은 투자 캘린더에서 출처와 수집시각을 확인하세요. 아래는 이 브라우저의 모든 로그인 사용자에게 보이는 공용 메모입니다. 계정별 분리가 완료되기 전에는 개인·민감한 일정을 입력하지 마세요.','nev5-muted'));const form=el('form',undefined,'nev5-form'),date=el('input'),title=el('input'),type=el('select');date.type='date';date.required=true;date.setAttribute('aria-label','이벤트 날짜');title.placeholder='예: FOMC 발표 확인';title.maxLength=100;title.required=true;title.setAttribute('aria-label','이벤트 제목');for(const [value,label] of [['macro','거시경제'],['earnings','기업 실적'],['policy','정책·금리'],['holidayKR','한국 공휴일 (수동·미검증)'],['holidayUS','미국 시장 휴장 (수동·미검증)'],['anniversary','기념일'],['other','기타']]){const o=el('option',label);o.value=value;type.append(o)}const add=btn('일정 등록',()=>{});add.type='submit';form.append(date,type,title,add);form.addEventListener('submit',e=>{e.preventDefault();const day=date.value,name=title.value.trim();if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day+'T00:00:00Z'))||!name)return;const items=loadEvents();if(items.length>=100){status.textContent='수동 일정은 최대 100건까지 저장됩니다.';return}items.push({id:String(Date.now())+'-'+Math.random().toString(36).slice(2,8),date:day,title:name,category:type.value});try{localStorage.setItem(EVENT_KEY,JSON.stringify(items))}catch{status.textContent='브라우저에 일정을 저장하지 못했습니다.';return}title.value='';events()});eventsArea.append(form);
 const items=loadEvents().sort((a,b)=>a.date.localeCompare(b.date));const today=new Date().toLocaleDateString('sv-SE');const future=items.filter(x=>x.date>=today),past=items.filter(x=>x.date<today);for(const [label,rows] of [['예정 · 사용자 입력',future],['지난 일정 · 사용자 입력',past]]){eventsArea.append(el('h4',label));if(!rows.length){eventsArea.append(el('p','등록된 일정 없음','nev5-muted'));continue}for(const x of rows.slice(0,50)){const line=el('div',undefined,'nev5-row');line.append(el('span',x.date+' · '+(CALENDAR_CATEGORIES[x.category]?.label||'기타')+' · '+x.title));line.append(btn('삭제',()=>{try{localStorage.setItem(EVENT_KEY,JSON.stringify(loadEvents().filter(y=>y.id!==x.id)))}catch{status.textContent='일정을 삭제하지 못했습니다.';return}events()}));eventsArea.append(line)}}}
 // 아침 브리핑 맨 앞의 내 종목 소식. 주인만 보이고, 서버가 이미 모아 둔 것을 읽기만 한다(보유 목록을 보내지 않는다).
 function mountMine(host){
  const api=root.MYInvestMyStockNewsV1;if(!api?.shared||!api.renderBrief)return;
  const box=el('section',undefined,'msnb'),style=el('style');style.textContent=api.BRIEF_CSS;box.dataset.newsBlock='my-stocks';box.hidden=true;host.append(style,box);
  const paint=()=>{if(active&&view===host)api.renderBrief(box,{store:api.shared,onHome:()=>{root.location.hash='#/home'},onPick:r=>root.MYInvestStockSelection?.open(r.code,{name:r.name,source:'news',...(r.market==='US'?{market:'US'}:{})})})};
  paint();void api.shared.load().then(paint).then(()=>active&&view===host?api.shared.fill():false).then(done=>{if(done)paint()}).catch(()=>{});
 }
 function mount(container,ctx){
  active=true;newsEpoch++;symbolsKey=null;ctxRef=ctx;newsHoldings=()=>holdings().map(x=>x.code);view=el('section',undefined,'nev5');const style=el('style');style.textContent=css;view.append(style);
  const nav=el('div',undefined,'nev5-nav');
  const calendarButton=btn('▦ 투자 캘린더',()=>root.MYInvestCalendar?.open());calendarButton.dataset.investCalendarTrigger='true';nav.append(calendarButton);
  const openBriefing=btn('오늘의 AI 뉴스·투자전략 원문 보기',()=>{
     view.querySelector('[data-news-block="private-original"]')?.scrollIntoView?.({block:'start',behavior:'instant'});
     if(root.MYInvestPrivateBriefingHost?.available())void privateOriginal?.refresh();else void privateOriginal?.refreshIfNeeded();
   });
   openBriefing.dataset.todayBriefingAccess='true';nav.append(openBriefing);view.append(nav);
  status=el('p','뉴스 피드 갱신 전에는 기존 수신 자료가 표시될 수 있습니다.','nev5-muted');view.append(status);
  mountMine(view);
  driversHost=el('div');driversHost.dataset.newsBlock='drivers';driversKey=null;view.append(driversHost);
  // 뉴스 묶음은 전체 폭: 실시간 시장 뉴스(왼쪽)·기본 관심종목 뉴스(오른쪽), 좁은 화면(600px 이하)은 위아래.
  const split=el('div',undefined,'nev5-split'),splitMain=el('div',undefined,'nev5-split-main');split.append(splitMain);view.append(split);
  const privateHost=el('div');privateHost.dataset.newsBlock='private-original';splitMain.append(privateHost);
  if(typeof root.MutationObserver==='function'){driversObserver=new root.MutationObserver(scheduleDrivers);driversObserver.observe(privateHost,{childList:true,subtree:true})}
  {const hub=root.MYInvestDataHub;for(const id of ['themes.day','calendar.near'])hub?.need?.(id)?.then?.(scheduleDrivers,()=>{})}
   // AI 생성 버튼은 AI 뉴스 원문의 날짜·시간 버튼 옆(V2)에, 원문 보기가 V1이면 원문 위 따로 칸에 붙는다.
   const AI=root.MYInvestAiMarketBriefV1;
   // 보유 종목은 이 화면에서 글자와 맞춰 보는 데만 쓴다(보내지 않음). 계좌를 아직 못 읽었으면 null, 일부만 읽었으면 partial 표시.
   const aiOpts={held:()=>{try{const snap=ctxRef?.snapshot();if(!Array.isArray(snap?.details)||snap.status==='unqueried')return null;const h=holdings();if(snap.complete!==true)h.partial=true;return h}catch{return null}},openStock:h=>root.MYInvestStockSelection?.open(h.code,{peek:false,name:h.name.replace(/ \([^)]*\)$/,''),source:'news',mode:'swing'})};
   if(root.MYInvestPrivateBriefingHost)privateOriginal=root.MYInvestPrivateBriefingHost.mount(privateHost,{addon:AI?.attach?o=>AI.attach({...o,...aiOpts}):undefined,fallback:AI?h=>AI.mount(h,aiOpts):null})||null;
   else{const aiHost=el('div');privateHost.before(aiHost);aiBrief=AI?.mount(aiHost,aiOpts)||null;privateOriginal=root.MYInvestPrivateOriginalBriefing?.mount(privateHost)||null}
   root.addEventListener('myinvest-private-briefing-capability',refreshPrivateAfterConnection);
   void privateOriginal?.refreshIfNeeded();
   const oldPublic=el('details',undefined,'nev5-legacy-public');oldPublic.append(el('summary','기존 공개 브리핑 파일 보기 (ChatGPT 원문과 별도)'));splitMain.append(oldPublic);
   const sharedHost=el('div');sharedHost.dataset.newsBlock='briefing';oldPublic.append(sharedHost);
  const briefStyle=el('style');briefStyle.textContent=BRIEF_CSS+'.nev5-legacy-public>summary{padding:9px;cursor:pointer}.nev5-news-top{display:block}.nev5-news-top>.page-content{max-height:none}.nev5-management{margin:12px 0;min-width:0}.nev5-management>summary{cursor:pointer;min-height:40px;padding:9px;background:#172238;border:1px solid #344158;border-radius:8px}.mifv1-stale{color:#ffd383}.nev5-split{display:grid;gap:10px;min-width:0}.nev5-split-main{min-width:0}@media(min-width:1100px){.nev5-split-main{max-height:clamp(520px,calc(100dvh - 240px),960px);overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;padding-right:4px}}';view.append(briefStyle);
  const newsTop=el('section',undefined,'nev5-news-top');newsTop.dataset.newsBlock='live-news';newsTop.append(el('h3','실시간 주요 뉴스'));
  newsDayHost=newsTop;newsTodayOnly=false;newsReadJob=null;newsReadState='idle';newsScope='all';scopeButtons=[];articleMatches=new WeakMap();
  const newsActions=el('div',undefined,'nev5-nav');
  todayButton=btn('오늘의 뉴스',()=>selectNewsMode(true));
  recentButton=btn('최근 수신 뉴스',()=>selectNewsMode(false));
  retryNewsButton=btn('기사 다시 조회',()=>{void readArticles(true)});
  const sourceLink=el('a','Google 뉴스 원문 검색');sourceLink.href='https://news.google.com/search?q='+encodeURIComponent('한국 미국 증시')+'&hl=ko&gl=KR&ceid=KR:ko';
  sourceLink.target='_blank';sourceLink.rel='noopener noreferrer';sourceLink.className='nev5-news-search';
  newsActions.append(todayButton,recentButton,retryNewsButton,sourceLink);newsTop.append(newsActions);
  const scopeNav=el('div',undefined,'nev5-nav');scopeNav.setAttribute('aria-label','수신 기사 종목 범위');for(const [scope,label] of [['all','전체 기사'],['holding','보유종목 언급'],['watch','관심종목 언급']]){const b=btn(label,()=>{newsScope=scope;filterNewsByDay()});scopeButtons.push([scope,b]);scopeNav.append(b)}newsTop.append(scopeNav);
  newsDayStatus=el('p','수신된 기사 게시일 확인 중…','nev5-muted');newsDayStatus.setAttribute('role','status');newsTop.append(newsDayStatus);
  view.append(newsTop);
  symbolsArea=el('section');symbolsArea.dataset.newsBlock='symbols';view.append(symbolsArea);
  const management=el('details',undefined,'nev5-management');management.dataset.newsBlock='history';management.append(el('summary','지난 브리핑 조회·관리'));view.append(management);
  const archiveHost=el('div');management.append(archiveHost);archivePanel=root.MYInvestBriefingPanelV1?.mount(archiveHost,{onChange:()=>sharedPublicFeed?.refreshLocal?.()});
  briefingArea=el('section',undefined,'nev5-brief');management.append(briefingArea);renderBrief();
  sharedPublicFeed=root.MYInvestPublicBriefingFeedV1?.mount(sharedHost,{fallbackRecords:()=>{
   const now=Date.now(),saved=root.MYInvestBriefingPanelV1?.read(localStorage,{now});
   const rows=saved?.ok?saved.records:[];const converted=readBriefs().map(row=>root.MYInvestBriefingArchiveV1?.legacy(row,{now})).filter(x=>x?.ok).map(x=>x.record);
   const keys=new Set(rows.map(r=>r.date+'|'+r.origin));return rows.concat(converted.filter(r=>!keys.has(r.date+'|'+r.origin))).slice(0,90);
  }})||null;
  eventsArea=el('section');eventsArea.dataset.newsBlock='events';view.append(eventsArea);
  legacy.mount(container,ctx);newsTop.append(container.firstElementChild);container.prepend(view);root.addEventListener('myinvest:news-feed',filterNewsByDay);root.addEventListener('myinvest:instrument-names',invalidateTitleMatches);filterNewsByDay();symbols();events();if(root.MYInvestCalendarPending){root.MYInvestCalendarPending=false;root.MYInvestCalendar?.open()}
 }

 return {mount,refresh:async(ctx,force)=>{
   if(force===true)void privateOriginal?.refresh();
   const epoch=newsEpoch,current=()=>active&&epoch===newsEpoch;
   const outcome=await readArticles(force),sourceFailed=outcome?.dataState==='degraded';
   if(!current())return {dataState:sourceFailed?'degraded':'ready'};
   symbols();
   await outcome?.annotations;
   return {dataState:sourceFailed?'degraded':'ready'};
  },unmount(){active=false;clearTimeout(driversTimer);driversTimer=null;driversObserver?.disconnect();driversObserver=null;driversHost=null;driversKey=null;headingEls=[];root.removeEventListener('myinvest-private-briefing-capability',refreshPrivateAfterConnection);root.removeEventListener('myinvest:news-feed',filterNewsByDay);root.removeEventListener('myinvest:instrument-names',invalidateTitleMatches);invalidateTitleMatches();krNamesKey=null;newsEpoch++;newsVersion++;symbolsKey=null;closeCalendar();newsDayHost=null;newsDayStatus=null;todayButton=null;recentButton=null;retryNewsButton=null;newsReadJob=null;newsReadState='idle';newsScope='all';scopeButtons=[];articleMatches=new WeakMap();archivePanel?.destroy?.();archivePanel=null;sharedPublicFeed?.destroy?.();sharedPublicFeed=null;privateOriginal?.destroy?.();privateOriginal=null;aiBrief?.destroy?.();aiBrief=null;ctxRef=null;newsHoldings=()=>[];briefingArea=null;view?.remove();legacy.unmount()},getStatus:()=>({status:active?'ready':'unmounted',events:loadEvents().length})};

}
root.MYInvestCalendar=Object.freeze({open:()=>{openCalendar();const id=++economicRequest;Promise.resolve(root.MYInvestEventContext?.refreshAll()).then(()=>{if(id===economicRequest&&calendarDialog?.isConnected)calendarRedraw?.()}).catch(()=>{});return true},close:closeCalendar});DashboardPages.register('news',create);
})(window);
