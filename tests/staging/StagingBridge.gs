// ONLY for an isolated, newly created NH staging project. Never deploy to production.
const NH_STAGING_SCRIPT_ID='__SCRIPT_ID__';
const NH_STAGING_REVISION='__REVISION__';
const NH_STAGING_SOURCE_DIGEST='__SOURCE_DIGEST__';
const NH_PRODUCTION_SCRIPT_ID='1WwqTZuH36L3sYdwmz8POXLmW-1Xw4oC4AGkFPSeueaEVBMB31ua_CkYL';
const NH_PRODUCTION_SHEET_HASH='a151f7f6339a9f699aa24cc0d8b968e7c11777c374942250dda33bed11a52c95';
const PROXY_ALLOWED_HOSTS=[];
function stagingHash_(value){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,value).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('')}
function stagingProjectGuard_(){
  const id=ScriptApp.getScriptId();
  if(id===NH_PRODUCTION_SCRIPT_ID||id!==NH_STAGING_SCRIPT_ID)throw new Error('STAGING_PROJECT_MISMATCH');
}
function stagingSheetOpen_(){
  stagingProjectGuard_();const props=PropertiesService.getScriptProperties(),id=props.getProperty('STAGING_SHEET_ID');
  if(props.getProperty('APP_ENV')!=='nh-staging'||!id||stagingHash_(id)===NH_PRODUCTION_SHEET_HASH)throw new Error('STAGING_SHEET_MISMATCH');
  const sheet=SpreadsheetApp.openById(id);if(!sheet.getName().startsWith('NH-STAGING '))throw new Error('STAGING_SHEET_NAME');return sheet;
}
// Phase 2: opened (and its guards run) once per doPost; outside a request it opens every time.
function stagingSheet_(){
  if(typeof securityRequestMemo_!=='function')return stagingSheetOpen_();
  return securityRequestMemo_('sheetOpen',function(){return securityTimed_('sheetOpen',stagingSheetOpen_)});
}
// TEST GAS only: per-request timing/count samples per action and KST hour (no tokens, users or
// sheet ids). Not atomic; a lower bound. Read with stagingPerfStats() in the editor.
// The action name is stored only when it is on this fixed list; anything else is 'other'.
const STAGING_PERF_ACTIONS=['nhQuotes','devNewsRss','sessionInfo','nhAccounts','externalHoldings','externalAccounts','externalHistory','nhExternalQuotes','nhStockQuotes','appVersion','login','logout','changePassword','privateMorningBriefing','krxSavedClose'];
function stagingPerfAction_(action){return STAGING_PERF_ACTIONS.indexOf(action)>=0?action:'other'}
// Columns: 0 totalMs, 1-3 sessionCheck n/ms/memo, 4-6 usersRead n/ms/memo, 7-9 sheetOpen n/ms/memo,
// 10 recorder cache read ms (the recorder's own cost; its write is measured by stagingPerfCacheCost),
// 11-12 revokeCheck n/ms.
function securityEnvironmentPerfRecord_(r){
  const cache=CacheService.getScriptCache(),hour=new Date(Date.now()+32400000).toISOString().slice(0,13).replace(/[-T]/g,'');
  const key='perf_v1_'+hour+'_'+stagingPerfAction_(r.action);
  const t0=Date.now();let v;try{v=JSON.parse(cache.get(key)||'null')}catch(e){v=null}
  const readMs=Date.now()-t0;
  if(!v||!Array.isArray(v.s))v={c:0,s:[]};
  const pick=n=>Number(r.n&&r.n[n])||0,ms=n=>Number(r.ms&&r.ms[n])||0;
  v.c++;v.s.push([r.totalMs,pick('sessionCheck'),ms('sessionCheck'),pick('sessionMemo'),pick('usersRead'),ms('usersRead'),pick('usersMemo'),pick('sheetOpen'),ms('sheetOpen'),pick('sheetOpenMemo'),readMs,pick('revokeCheck'),ms('revokeCheck')]);
  if(v.s.length>60)v.s=v.s.slice(-60);
  cache.put(key,JSON.stringify(v),21600);
}
function stagingPerfStats(){
  const cache=CacheService.getScriptCache(),out=[],actions=STAGING_PERF_ACTIONS.concat(['other']);
  const q=(a,p)=>{if(!a.length)return null;const b=a.slice().sort((x,y)=>x-y);return b[Math.min(b.length-1,Math.ceil(p*b.length)-1)]};
  for(let h=0;h<6;h++){
    const hour=new Date(Date.now()-h*3600000+32400000).toISOString().slice(0,13).replace(/[-T]/g,'');
    actions.forEach(a=>{let v;try{v=JSON.parse(cache.get('perf_v1_'+hour+'_'+a)||'null')}catch(e){v=null}
      if(!v||!v.s||!v.s.length)return;const col=i=>v.s.map(x=>Number(x[i])||0);const avg=i=>Math.round(col(i).reduce((s,x)=>s+x,0)/v.s.length*10)/10;
      out.push(hour+' '+a+' n='+v.c+' total p50='+q(col(0),0.5)+' p95='+q(col(0),0.95)+' sessionCheck/req='+avg(1)+' ms='+avg(2)+' sessionMemo='+avg(3)+' usersRead/req='+avg(4)+' ms='+avg(5)+' usersMemo='+avg(6)+' sheetOpen/req='+avg(7)+' ms='+avg(8)+' sheetMemo='+avg(9)+' recorderRead ms='+avg(10)+' revokeCheck/req='+avg(11)+' ms='+avg(12))});
  }
  Logger.log('STAGING_PERF / '+(out.join(' | ')||'none'));
}
// Editor-only: cost of the recorder's own cache read+write on a blob of the real maximum size.
function stagingPerfCacheCost(){
  const cache=CacheService.getScriptCache(),key='perf_v1_costprobe',blob=JSON.stringify({c:60,s:Array.from({length:60},()=>[9999,1,999,1,1,999,1,1,999,1,99,1,99])}),g=[],p=[];
  for(let i=0;i<10;i++){let t=Date.now();cache.put(key,blob,60);p.push(Date.now()-t);t=Date.now();cache.get(key);g.push(Date.now()-t)}
  cache.remove(key);
  const q=(a,x)=>a.slice().sort((m,n)=>m-n)[Math.min(a.length-1,Math.ceil(x*a.length)-1)];
  Logger.log('STAGING_PERF_CACHE_COST / bytes='+blob.length+' put p50='+q(p,0.5)+' p95='+q(p,0.95)+' get p50='+q(g,0.5)+' p95='+q(g,0.95));
}
function securityEnvironmentGuard_(body){
  const sheet=stagingSheet_();
  if(body.action==='register')throw new Error('STAGING_REGISTRATION_DISABLED');
  if(body.action!=='appVersion'&&body.stagingBinding!==stagingHash_(sheet.getId()))throw new Error('STAGING_BINDING_REQUIRED');
}
function securityEnvironmentSessionIdleMs_(){
  const sheet=stagingSheet_(),props=PropertiesService.getScriptProperties();
  return props.getProperty('NH_V2_FRESH_TEST')==='true'&&ScriptApp.getScriptId()!==NH_SNAPSHOT_OLD_SCRIPT&&sheet.getId()!==NH_SNAPSHOT_OLD_SHEET?3600000:300000;
}
function securityEnvironmentSessionMetadata_(session){
  return {developmentSessionPolicyVersion:1,sessionIdleMs:session?securitySessionIdleMs_(session):securityEnvironmentSessionIdleMs_(),sessionAbsoluteMs:28800000};
}
function securityEnvironmentMetadata_(){
  const props=PropertiesService.getScriptProperties();const sheet=stagingSheet_();
  return Object.assign({freshTestEnvironment:props.getProperty('NH_V2_FRESH_TEST')==='true'&&ScriptApp.getScriptId()!==NH_SNAPSHOT_OLD_SCRIPT&&sheet.getId()!==NH_SNAPSHOT_OLD_SHEET,gatewayVersion:2,storeEngine:'account-store-v2',testEnvironment:'nh-staging',scriptHash:stagingHash_(ScriptApp.getScriptId()),sheetHash:stagingHash_(sheet.getId()),sourceDigest:NH_STAGING_SOURCE_DIGEST,revision:NH_STAGING_REVISION,storeVersion:2,nhTestCredentialsDeclared:props.getProperty('NHPLUG_KEY_USAGE')==='staging-readonly'&&!!props.getProperty('NHPLUG_APP_KEY')&&!!props.getProperty('NHPLUG_APP_SECRET')},securityEnvironmentSessionMetadata_(),typeof calendarIdentityMetadata_==='function'?calendarIdentityMetadata_():{});
}
function getSheet(name){const ss=stagingSheet_();let sheet=ss.getSheetByName(name);if(!sheet){sheet=ss.insertSheet(name);if(name==='Users')sheet.appendRow(['userId','password','status','isAdmin','createdAt'])}return sheet}
function jsonResponse(value){return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON)}
function getSession_(token){return securitySession_(token)}
function sessionUser_(token){const session=securitySession_(token);return session?session.u:null}
function deleteSession_(token){if(typeof token==='string')PropertiesService.getScriptProperties().deleteProperty('S_'+token)}
function purgeSessions_(){const idle=securityIdleMs_(),props=PropertiesService.getScriptProperties(),all=props.getProperties();Object.keys(all).filter(k=>k.startsWith('S_')).forEach(k=>{try{const s=JSON.parse(all[k]);if(!s||s.v!==2||!Number.isFinite(s.t)||!Number.isFinite(s.c)||s.t>Date.now()+1000||Date.now()-s.t>securitySessionIdleMs_(s,idle)||Date.now()-s.c>28800000)props.deleteProperty(k)}catch(error){props.deleteProperty(k)}})}
function verifyAdmin(token){const user=sessionUser_(token);const found=user&&securityFindUser_(user);return !!found&&String(found.row[3])==='true'}
function securityLegacyDoPost_(e){
  const body=JSON.parse(e.postData.contents);securityEnvironmentGuard_(body);
  if(body.action==='calendarPrivateIdentityV1')return handleCalendarIdentityV1_(body);
  if(body.action==='calendarOwnerConfigureIdentityV1')return configureCalendarIdentityV1_(body);
  if(body.action==='nhAccounts')return handleNhAccounts(body.token);
  if(body.action==='nhExternalQuotes')return handleNhExternalQuotes(body.token,body.codes);
  if(body.action==='nhQuotes')return handleNhQuotes(body.token,body.items);
  return jsonResponse({success:false,code:'STAGING_UNSUPPORTED',message:'지원하지 않는 테스트 요청입니다.'});
}
function securityLegacyDoGet_(){return jsonResponse({success:false,code:'STAGING_POST_ONLY'})}
// Run once in the staging editor as the owner, after configuring the properties below.
function setupNhStaging(){
  stagingProjectGuard_();const props=PropertiesService.getScriptProperties();
  if(props.getProperty('APP_ENV')&&props.getProperty('APP_ENV')!=='nh-staging')throw new Error('STAGING_ENV_MISMATCH');
  const user=props.getProperty('STAGING_TEST_USER'),password=props.getProperty('STAGING_TEST_PASSWORD');
  if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{1,63}$/.test(user||'')||!password||password.length<16||password.length>256)throw new Error('SET_STAGING_USER_AND_16_CHARACTER_PASSWORD');
  if(props.getProperty('NHPLUG_KEY_USAGE')!=='staging-readonly'||!props.getProperty('NHPLUG_APP_KEY')||!props.getProperty('NHPLUG_APP_SECRET'))throw new Error('SET_SEPARATE_NH_TEST_CREDENTIALS');
  props.setProperty('APP_ENV','nh-staging');
  if(!props.getProperty('STAGING_SHEET_ID')){const sheet=SpreadsheetApp.create('NH-STAGING PR2 '+NH_STAGING_REVISION.slice(0,12));props.setProperty('STAGING_SHEET_ID',sheet.getId())}
  const sheet=stagingSheet_(),users=getSheet('Users'),found=securityFindUser_(user);
  if(found){if(!securityVerifyPassword_(password,found.row[1])||String(found.row[2])!=='approved'||String(found.row[3])!=='true')throw new Error('EXISTING_STAGING_USER_MISMATCH')}
  else{if(users.getLastRow()>1)throw new Error('STAGING_USERS_NOT_EMPTY');users.appendRow([user,securityNewPassword_(password),'approved','true',new Date()])}
  props.deleteProperty('STAGING_TEST_PASSWORD');
  Logger.log(JSON.stringify({status:'STAGING_SETUP_OK',sourceOrValuesIncluded:false}));
}

// Fresh follow-up environment only. Refuses existing test project and any pre-bound Sheet.
function setupNhFreshV2(){
  stagingProjectGuard_();const p=PropertiesService.getScriptProperties();
  if(ScriptApp.getScriptId()===NH_SNAPSHOT_OLD_SCRIPT||p.getProperty('APP_ENV')||p.getProperty('STAGING_SHEET_ID'))throw new Error('FRESH_UNBOUND_PROJECT_REQUIRED');
  if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{1,63}$/.test(p.getProperty('STAGING_TEST_USER')||'')||(p.getProperty('STAGING_TEST_PASSWORD')||'').length<16||(p.getProperty('STAGING_TEST_PASSWORD')||'').length>256||p.getProperty('NHPLUG_KEY_USAGE')!=='staging-readonly'||!p.getProperty('NHPLUG_APP_KEY')||!p.getProperty('NHPLUG_APP_SECRET'))throw new Error('PRIVATE_TEST_SETTINGS_REQUIRED');
  const sheet=SpreadsheetApp.create('NH-STAGING V2 FRESH '+NH_STAGING_REVISION.slice(0,12));
  p.setProperty('STAGING_SHEET_ID',sheet.getId());p.setProperty('NH_V2_FRESH_TEST','true');
  setupNhStaging();
}
