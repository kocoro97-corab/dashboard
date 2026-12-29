// Security boundary for the existing GAS backend. No spreadsheet IDs or credentials here.
const SECURITY_PASSWORD_ROUNDS = 600000;
const SECURITY_IDLE_MS = 5 * 60 * 1000;
const SECURITY_MAX_SESSION_MS = 8 * 60 * 60 * 1000;

function securityBytes_(text) {
  return new Uint8Array(Utilities.newBlob(String(text)).getBytes().map(function(b){return b & 255}));
}
function securityEqual_(a,b) {
  a=String(a);b=String(b);let diff=a.length^b.length;
  for(let i=0;i<Math.max(a.length,b.length);i++)diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);
  return diff===0;
}
function securityHex_(bytes) {
  return Array.from(bytes).map(function(b){return ('0'+b.toString(16)).slice(-2)}).join('');
}
function securityHash_(password,salt,rounds) {
  return securityHex_(SecurityKdf.pbkdf2(SecurityKdf.sha256,securityBytes_(password),securityBytes_(salt),{c:rounds,dkLen:32}));
}
function securityNewPassword_(password) {
  const salt=(Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'');
  return 'pbkdf2-sha256$'+SECURITY_PASSWORD_ROUNDS+'$'+salt+'$'+securityHash_(password,salt,SECURITY_PASSWORD_ROUNDS);
}
function securityVerifyPassword_(password,stored) {
  const fields=String(stored).split('$');
  if(fields[0]!=='pbkdf2-sha256')return securityEqual_(password,stored); // migrate legacy only after a successful login
  const rounds=Number(fields[1]);
  if(fields.length!==4||!Number.isInteger(rounds)||rounds<100000||rounds>1000000||!/^\w{32,128}$/.test(fields[2])||!/^[a-f0-9]{64}$/.test(fields[3]))return false;
  return securityEqual_(securityHash_(password,fields[2],rounds),fields[3]);
}
// ---- Per-request scope (phase 2, approved 2026-12-11) ----
// Holds values computed inside ONE doPost execution only. It is opened when doPost starts and
// cleared in its finally block, so nothing is reused across requests: every request still runs
// the full session check (session property + Users sheet) at least once. Writers (login
// migration, registration, password change) always read the Users sheet fresh and drop the
// scope's copy after writing; a password change also drops every session result in the scope.
let SECURITY_REQUEST_=null;
function securityRequestOpen_(){SECURITY_REQUEST_={memo:{},sessions:{},users:null,action:'',t0:Date.now(),n:{},ms:{}};return SECURITY_REQUEST_}
function securityRequestClose_(){
  const r=SECURITY_REQUEST_;SECURITY_REQUEST_=null;
  // TEST GAS only: StagingBridge may define a recorder; the production bundle has none.
  if(r&&typeof securityEnvironmentPerfRecord_==='function'){try{securityEnvironmentPerfRecord_({action:r.action,totalMs:Date.now()-r.t0,n:r.n,ms:r.ms})}catch(e){}}
}
function securityCount_(name,ms){const r=SECURITY_REQUEST_;if(!r)return;r.n[name]=(r.n[name]||0)+1;if(typeof ms==='number')r.ms[name]=(r.ms[name]||0)+ms}
function securityTimed_(name,fn){const t=Date.now();try{return fn()}finally{securityCount_(name,Date.now()-t)}}
// Memoize a value for the rest of this request only. Outside doPost it simply computes.
function securityRequestMemo_(key,fn){
  const r=SECURITY_REQUEST_;if(!r)return fn();
  if(Object.prototype.hasOwnProperty.call(r.memo,key)){securityCount_(key+'Memo');return r.memo[key]}
  const value=fn();r.memo[key]=value;return value;
}
function securityUsersRows_(fresh) {
  const r=SECURITY_REQUEST_;
  if(r&&r.users&&!fresh){securityCount_('usersMemo');return r.users}
  const value=securityTimed_('usersRead',function(){const sheet=getSheet('Users');return {sheet:sheet,rows:sheet.getDataRange().getValues()}});
  if(r)r.users=value;
  return value;
}
function securityUsersChanged_(){if(SECURITY_REQUEST_)SECURITY_REQUEST_.users=null}
function securitySessionsChanged_(){if(SECURITY_REQUEST_)SECURITY_REQUEST_.sessions={}}
function securityFindUser_(user,fresh) {
  const users=securityUsersRows_(fresh),rows=users.rows;
  for(let i=1;i<rows.length;i++)if(String(rows[i][0]).trim()===user)return {sheet:users.sheet,index:i+1,row:rows[i]};
  return null;
}
// ---- Revocation markers (phase 2 review, 2026-12-11) ----
// A request that already read a session can write its touch after a concurrent logout or
// password change deleted it, which would bring the revoked session back. Revokers therefore
// write X_<token> BEFORE deleting S_<token>, and every touch reads X_<token> AFTER writing.
// Whichever order the two requests run in, either the delete removes the touch or the touch
// sees the marker and deletes itself. A marker is written only for a session that exists at that
// moment: if S_<token> is already gone, whoever removed it (an earlier revoke, which wrote its own
// marker, or an expiry check, which never touches) leaves nothing for an in-flight request to
// write back, so a logout for an unknown token stores nothing and does no pruning.
// A marker only has to outlive requests already in flight (GAS caps one execution at 6 minutes),
// so it is kept for SECURITY_REVOKE_MARK_MS (1 hour) and pruned on the next revoke.
// Hardening (2026-12-11): a marker write can fail when script-property storage is full. The
// session is then still deleted, early-expired markers are pruned, and the marker is written and
// the session deleted once more. With delete -> mark -> delete, a touch written before the second
// delete is removed by it and a touch written after the mark sees the marker, so a revoked session
// cannot return. Only if the retry also fails does the old (pre-marker) race window remain, and the
// session is still deleted. Under pressure, or past SECURITY_REVOKE_MARK_SOFT_MAX markers, markers
// older than SECURITY_REVOKE_MARK_MIN_MS are pruned: still above the 6-minute execution cap.
// No lock is taken here (callers may already hold the script lock; normal requests take none).
// Double failure (2026-12-11): if the retried marker write fails too, the revoke falls back to the
// owner's Users row: column F holds a cut-off (ms): sessions created at or before it are invalid. Every
// session check already reads that row fresh, so the fallback costs the normal path nothing and a
// session written back by a late touch is refused by the next request that reads the row. The
// fallback is fail-closed: it ends every session of that user, not only the revoked one. If even
// that write fails the revoke throws, so the caller reports failure instead of claiming success.
// Password change always writes column F first (inside its lock), so its revocation never depends
// on marker storage at all.
const SECURITY_NOT_BEFORE_COL = 6;
function securityNotBefore_(row){const n=Number(row&&row[SECURITY_NOT_BEFORE_COL-1]);return Number.isFinite(n)&&n>0?n:0}
function securitySetNotBefore_(found,at){
  const cell=found.sheet.getRange(found.index,SECURITY_NOT_BEFORE_COL),prev=Number(cell.getValue())||0;
  if(!(prev>=at))cell.setValue(at);
  securityUsersChanged_();
}
const SECURITY_REVOKE_MARK_MS = 60 * 60 * 1000;
const SECURITY_REVOKE_MARK_MIN_MS = 10 * 60 * 1000;
const SECURITY_REVOKE_MARK_SOFT_MAX = 2000;
function securityRevokePrune_(props,ageMs) {
  try{const all=props.getProperties(),limit=Date.now()-ageMs;let kept=0;
    Object.keys(all).forEach(function(k){if(!k.startsWith('X_'))return;if(Number(all[k])>limit)kept++;else props.deleteProperty(k)});
    return kept}catch(e){return -1}
}
function securityRevokeSessions_(tokens,known) {
  const props=PropertiesService.getScriptProperties(),now=String(Date.now());
  const owners={};
  tokens=tokens.filter(function(t){
    if(typeof t!=='string'||!/^[a-f0-9]{64}$/i.test(t))return false;
    if(known)return true;
    const raw=props.getProperty('S_'+t);if(raw===null)return false;
    try{const r=JSON.parse(raw);owners[t]={u:r.u,c:Number(r.c)}}catch(e){}
    return true});
  if(!tokens.length)return;
  const unmarked=[],lost=[];
  tokens.forEach(function(t){try{props.setProperty('X_'+t,now)}catch(e){unmarked.push(t)}});
  tokens.forEach(function(t){props.deleteProperty('S_'+t)});
  if(unmarked.length){
    securityRevokePrune_(props,SECURITY_REVOKE_MARK_MIN_MS);
    unmarked.forEach(function(t){try{props.setProperty('X_'+t,String(Date.now()))}catch(e){lost.push(t)}});
    unmarked.forEach(function(t){props.deleteProperty('S_'+t)});
  }
  securitySessionsChanged_();
  // known: the caller (password change) already wrote the owner's column F before revoking.
  if(lost.length&&!known){
    // Rare path only. The lock serialises every column F writer (password change holds the same
    // lock), so the cut-off never moves backwards. The cut-off is at least the revoked session's own
    // creation time, so clock skew between GAS servers cannot leave the revoked session valid.
    const cuts={};
    lost.forEach(function(t){const o=owners[t];if(!o||typeof o.u!=='string')throw new Error('REVOKE_UNCONFIRMED');cuts[o.u]=Math.max(cuts[o.u]||0,Number.isFinite(o.c)?o.c:0)});
    securityWithLock_(function(){
      const at=Date.now();
      Object.keys(cuts).forEach(function(u){cuts[u]=Math.max(at,cuts[u]);const found=securityFindUser_(u,true);if(found)securitySetNotBefore_(found,cuts[u])});
      // Remove every session the cut-off invalidates now, then retry the markers in the space
      // that frees, so a later rollback to marker-only code still refuses these tokens.
      const all=props.getProperties();
      Object.keys(all).forEach(function(k){if(!k.startsWith('S_'))return;try{const r=JSON.parse(all[k]);if(Object.prototype.hasOwnProperty.call(cuts,r.u)&&!(r.c>cuts[r.u]))props.deleteProperty(k)}catch(e){}});
      lost.forEach(function(t){try{props.setProperty('X_'+t,String(Date.now()))}catch(e){}});
    });
  }
  if(securityRevokePrune_(props,SECURITY_REVOKE_MARK_MS)>SECURITY_REVOKE_MARK_SOFT_MAX)securityRevokePrune_(props,SECURITY_REVOKE_MARK_MIN_MS);
}
function securityWithLock_(fn) {
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try{return fn()}finally{lock.releaseLock()}
}
function securityLimited_(key,limit,seconds,consume) {
  return securityWithLock_(function(){
    const cache=CacheService.getScriptCache(),value=Number(cache.get(key)||0);
    if(value>=limit)return true;
    if(consume)cache.put(key,String(value+1),seconds);
    return false;
  });
}
function securityRateKey_(user) {
  return 'login_'+securityHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(user)).map(function(b){return b&255}));
}
function securityBlockedBootstrap_(user,password) {
  // Fingerprint of the retired built-in bootstrap password; do not accept it even after migration.
  return user==='admin'&&securityHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,password).map(function(b){return b&255}))==='5c06eb3d5a05a19f49476d694ca81a36344660e9d5b98e3d6a6630f31c2422e7';
}
function securityLogin_(user,password) {
  user=typeof user==='string'?user.trim():'';
  if(!user||user.length>64||typeof password!=='string'||!password||password.length>256)return jsonResponse({success:false,message:'아이디와 비밀번호를 확인하세요.'});
  const rate=securityRateKey_(user);
  // Count attempts before password hashing so parallel requests cannot bypass the limit.
  if(securityLimited_(rate,8,900,true))return jsonResponse({success:false,message:'로그인 시도가 많습니다. 15분 후 다시 시도하세요.'});
  if(securityBlockedBootstrap_(user,password))return jsonResponse({success:false,message:'초기 관리자 비밀번호는 사용할 수 없습니다. 소유자가 Users 시트에서 12자 이상 새 비밀번호를 설정한 후 로그인하세요.'});
  const started=Date.now(),found=securityFindUser_(user,true);
  if(!found||!securityVerifyPassword_(password,found.row[1])||String(found.row[2])!=='approved')return jsonResponse({success:false,message:'로그인 정보 또는 계정 승인 상태를 확인하세요.'});
  let expected=String(found.row[1]);
  if(!String(found.row[1]).startsWith('pbkdf2-sha256$')){
    const hashed=securityNewPassword_(password);
    securityWithLock_(function(){
      if(String(found.sheet.getRange(found.index,2).getValue())!==String(found.row[1]))throw new Error('계정 정보가 변경됐습니다. 다시 로그인하세요.');
      found.sheet.getRange(found.index,2).setValue(hashed);securityUsersChanged_();
    });
    expected=hashed;
  }
  CacheService.getScriptCache().remove(rate);
  const reset=password.length<12,token=securityCreateSession_(user,reset);
  // Verification takes seconds. A password change (or approval removal) that landed meanwhile must
  // not leave a session issued for the old password: re-read the row after the session exists.
  // A change that reads sessions after this point revokes this one itself (see change password).
  const after=securityFindUser_(user,true);
  if(!after||String(after.row[1])!==expected||String(after.row[2])!=='approved'||securityNotBefore_(after.row)>=started){
    PropertiesService.getScriptProperties().deleteProperty('S_'+token);securitySessionsChanged_();
    return jsonResponse({success:false,message:'계정 정보가 변경됐습니다. 다시 로그인하세요.'});
  }
  return jsonResponse({success:true,token:token,isAdmin:String(found.row[3])==='true',mustChangePassword:reset});
}
function securityRegister_(user,password) {
  user=typeof user==='string'?user.trim():'';
  if(!/^[가-힣A-Za-z0-9][가-힣A-Za-z0-9_.@-]{1,63}$/.test(user)||typeof password!=='string'||password.length<12||password.length>256)return jsonResponse({success:false,message:'아이디는 2~64자, 비밀번호는 12~256자로 입력하세요.'});
  if(securityLimited_('registration_limit',20,3600,true))return jsonResponse({success:false,message:'가입 요청이 많습니다. 잠시 후 다시 시도하세요.'});
  const hash=securityNewPassword_(password);
  return securityWithLock_(function(){
    if(securityFindUser_(user,true))return jsonResponse({success:false,message:'이미 존재하는 아이디입니다.'});
    getSheet('Users').appendRow([user,hash,'pending','false',new Date()]);securityUsersChanged_();
    return jsonResponse({success:true,message:'가입 신청이 완료되었습니다. 관리자 승인 후 로그인할 수 있습니다.'});
  });
}
function securityIdleMs_() {
  if(typeof securityEnvironmentSessionIdleMs_!=='function')return SECURITY_IDLE_MS;
  const idle=securityRequestMemo_('idlePolicy',securityEnvironmentSessionIdleMs_);
  if(idle!==SECURITY_IDLE_MS&&idle!==3600000)throw new Error('SESSION_POLICY_INVALID');
  return idle;
}
function securitySessionIdleMs_(session,policy) {
  return session&&session.i===3600000&&(policy===undefined?securityIdleMs_():policy)===3600000?3600000:SECURITY_IDLE_MS;
}
function securitySessionRecord_(user,mustChange) {
  const record={u:user,t:Date.now(),c:Date.now(),v:2,p:!!mustChange};
  if(securityIdleMs_()===3600000)record.i=3600000;
  return record;
}
function securityCreateSession_(user,mustChange) {
  const token=(Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'');
  PropertiesService.getScriptProperties().setProperty('S_'+token,JSON.stringify(securitySessionRecord_(user,mustChange)));
  purgeSessions_();return token;
}
function securitySession_(token) {
  if(typeof token!=='string'||!/^[a-f0-9]{64}$/i.test(token))return null;
  // Within one request the first full check decides; later checks of the same token reuse it.
  const r=SECURITY_REQUEST_;
  if(r&&Object.prototype.hasOwnProperty.call(r.sessions,token)){securityCount_('sessionMemo');return r.sessions[token]}
  const session=securityTimed_('sessionCheck',function(){return securitySessionCheck_(token)});
  if(r)r.sessions[token]=session;
  return session;
}
function securitySessionCheck_(token) {
  const props=PropertiesService.getScriptProperties(),raw=props.getProperty('S_'+token);let s;
  try{s=JSON.parse(raw||'null')}catch(e){return null}
  if(!s)return null;
  if(s.v!==2||typeof s.u!=='string'||!Number.isFinite(s.t)||!Number.isFinite(s.c)||Date.now()-s.t>securitySessionIdleMs_(s)||Date.now()-s.c>SECURITY_MAX_SESSION_MS||s.t>Date.now()+1000){props.deleteProperty('S_'+token);return null}
  const user=securityFindUser_(s.u);
  if(!user||String(user.row[2])!=='approved'||s.c<=securityNotBefore_(user.row)){props.deleteProperty('S_'+token);return null}
  s.t=Date.now();props.setProperty('S_'+token,JSON.stringify(s));
  if(securityTimed_('revokeCheck',function(){return props.getProperty('X_'+token)})){props.deleteProperty('S_'+token);return null}
  return s;
}
function securityChangePassword_(token,current,password) {
  const session=securitySession_(token);
  if(!session)return jsonResponse({success:false,message:'다시 로그인하세요.'});
  if(typeof current!=='string'||current.length>256||typeof password!=='string'||password.length<12||password.length>256||password===current)return jsonResponse({success:false,message:'기존 비밀번호와 다른 12~256자 비밀번호를 입력하세요.'});
  if(securityLimited_(securityRateKey_(session.u)+'_change',8,900,true))return jsonResponse({success:false,message:'비밀번호 변경 시도가 많습니다. 잠시 후 다시 시도하세요.'});
  const found=securityFindUser_(session.u,true);
  if(!found||!securityVerifyPassword_(current,found.row[1]))return jsonResponse({success:false,message:'현재 비밀번호를 확인하세요.'});
  const hash=securityNewPassword_(password);
  return securityWithLock_(function(){
    if(String(found.sheet.getRange(found.index,2).getValue())!==String(found.row[1]))throw new Error('계정 정보가 변경됐습니다. 다시 로그인하세요.');
    // Column F, then the hash, then the session scan: a login that issued its session before the scan
    // is revoked here, one that issued after it sees the new hash on its own re-read and refuses.
    // Column F first: if it cannot be written, nothing changes and the caller sees an error.
    let cut=Date.now();securitySetNotBefore_(found,cut);
    found.sheet.getRange(found.index,2).setValue(hash);securityUsersChanged_();
    const props=PropertiesService.getScriptProperties(),all=props.getProperties(),mine=[];let newest=0;
    Object.keys(all).filter(function(k){return k.startsWith('S_')}).forEach(function(k){try{const r=JSON.parse(all[k]);if(r.u===session.u){mine.push(k.slice(2));if(Number(r.c)>newest)newest=Number(r.c)}}catch(e){}});
    // At least the newest old session's creation time, whatever clock the server that made it had.
    if(newest>=cut){cut=newest;securitySetNotBefore_(found,cut)}
    securityRevokeSessions_(mine,true);
    // Caller receives a fresh token; every old session is revoked.
    const next=(Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'');
    const record=securitySessionRecord_(session.u,false);if(record.c<=cut)record.c=cut+1;
    props.setProperty('S_'+next,JSON.stringify(record));
    return jsonResponse({success:true,token:next,isAdmin:String(found.row[3])==='true'});
  });
}
function securitySafeHolding_(x) {
  return x&&typeof x==='object'&&['ISA','PENSION','IRP','GENERAL'].includes(x.accountType)&&
    typeof x.code==='string'&&(!x.code||/^[A-Z0-9]{6}$/.test(x.code))&&
    typeof x.name==='string'&&x.name.trim().length>0&&x.name.length<=60&&!/^[\s]*[=+@\-\t\r\n]/.test(x.name)&&
    typeof x.quantity==='number'&&Number.isFinite(x.quantity)&&x.quantity>=0&&
    typeof x.avgPrice==='number'&&Number.isFinite(x.avgPrice)&&x.avgPrice>=0&&
    (!x.accountId||(typeof x.accountId==='string'&&/^(?:legacy-(?:ISA|PENSION|IRP|GENERAL)|ext-[A-Za-z0-9-]{8,48})$/.test(x.accountId)))&&
    (!x.source||(typeof x.source==='string'&&x.source.length<=20&&!/^[\s]*[=+@\-\t\r\n]/.test(x.source)));
}
// Legacy private code is not copied here. Failures crossing its response boundary
// must not forward exception text, upstream HTML, or credential-bearing URLs.
function securityDiagnosticResponse_(result,allowText){
  let data=result;
  if(result&&typeof result.getContent==='function'){
    try{data=JSON.parse(result.getContent())}catch(error){if(allowText)return result;return jsonResponse({success:false,code:'GAS_NON_JSON',message:'요청을 처리하지 못했습니다. 입력값과 연결 상태를 확인하세요.'})}
  }
  if(data&&typeof data==='object'&&(data.success===false||data.error))return jsonResponse({success:false,code:'GAS_REJECTED',message:'요청을 처리하지 못했습니다. 입력값과 연결 상태를 확인하세요.'});
  return result;
}
function doPost(e) {
  securityRequestOpen_();
  try{return securityDoPost_(e)}finally{securityRequestClose_()}
}
function securityDoPost_(e) {
  try{
    const text=(e&&e.postData&&e.postData.contents)||'{}';
    if(text.length>200000)return jsonResponse({success:false,message:'요청이 너무 큽니다.'});
    const body=JSON.parse(text);
    if(!body||Array.isArray(body)||typeof body!=='object')return jsonResponse({success:false,message:'잘못된 요청입니다.'});
    if(typeof securityEnvironmentGuard_==='function')securityEnvironmentGuard_(body);
    const action=body.action;
    if(SECURITY_REQUEST_)SECURITY_REQUEST_.action=typeof action==='string'&&/^[A-Za-z]{1,40}$/.test(action)?action:'';
    if(action==='appVersion')return jsonResponse(Object.assign({success:true,version:'v11-nh-v2',foreignIdentityVersion:typeof createNhForeignReferenceV2_==='function'?1:0,gatewayVersion:2,storeEngine:'account-store-v2',externalAccountCatalogVersion:1,securityVersion:1,features:['nhAccounts','externalHoldings','nhExternalQuotes','changePassword','privateMorningBriefing'],readOnly:true},typeof devNewsRssEnabled_==='function'&&devNewsRssEnabled_()?{developmentNewsRss:1}:{},typeof devStockNewsEnabled_==='function'&&devStockNewsEnabled_()?{developmentStockNews:1}:{},typeof securityEnvironmentMetadata_==='function'?securityEnvironmentMetadata_():{}));
    if(action==='login')return securityLogin_(body.user,body.pass);
    if(action==='register')return securityRegister_(body.user,body.pass);
    if(action==='logout'){securityRevokeSessions_([body.token]);deleteSession_(body.token);securitySessionsChanged_();return jsonResponse({success:true})}
    if(action==='changePassword')return securityChangePassword_(body.token,body.currentPass,body.newPass);
    const session=securitySession_(body.token);
    if(!session)return jsonResponse({success:false,message:'로그인이 필요합니다. 다시 로그인하세요.'});
    if(action==='sessionInfo'){
      const admin=verifyAdmin(body.token);
      const data=Object.assign({success:true,isAdmin:admin,mustChangePassword:!!session.p},typeof securityEnvironmentSessionMetadata_==='function'?securityEnvironmentSessionMetadata_(session):{});
      const briefingOwner=PropertiesService.getScriptProperties().getProperty('MYINVEST_PRIVATE_BRIEFING_OWNER_USER');
      data.canReadPrivateBriefing=!!(admin&&!session.p&&briefingOwner&&session.u===briefingOwner);
      return jsonResponse(data);
    }
    if(session.p)return jsonResponse({success:false,message:'12자 이상 비밀번호로 변경한 후 이용하세요.',mustChangePassword:true});
    if(action==='privateMorningBriefing'){
      const keys=Object.keys(body).sort().join(',');
      if(!['action,mode,token','action,date,mode,token','action,token'].includes(keys))
        return jsonResponse({success:false,code:'PRIVATE_BRIEFING_BAD_REQUEST'});
      const briefingOwner=PropertiesService.getScriptProperties().getProperty('MYINVEST_PRIVATE_BRIEFING_OWNER_USER');
      if(!briefingOwner||session.u!==briefingOwner||!verifyAdmin(body.token))
        return jsonResponse({success:false,code:'PRIVATE_BRIEFING_FORBIDDEN'});
      return jsonResponse(privateMorningBriefingRead_(body));
    }
    // Development TEST GAS only: absent from the production bundle and off unless enabled there.
    if(action==='devNewsRss')return jsonResponse(typeof devNewsRssRead_==='function'?devNewsRssRead_(body):{success:false,code:'DEV_NEWS_DISABLED'});
    if(['nhSnapshotRead','nhSnapshotCapture','nhSnapshotRestore'].includes(action))return handleNhSnapshotV2_(body.token,action,body);
    if(action==='nhStockQuotes')return handleNhStockQuotesV2(body.token,body.items);
    if(action==='externalAccounts')return handleExternalAccountCatalog_(body.token);
    if(action==='saveExternalAccounts')return handleSaveExternalAccountCatalog_(body.token,body.accounts,body.brokers,body.expectedRevision,body.confirmReplace);
    if(['userLayoutState','userLayoutRead','userLayoutSave'].includes(action))return typeof handleUserLayout_==='function'?handleUserLayout_(action,body):jsonResponse({success:false,code:'LAYOUT_DISABLED'});
    if(['importPatternsRead','importPatternsSave'].includes(action))return typeof handleImportPatterns_==='function'?handleImportPatterns_(action,body):jsonResponse({success:false,code:'PATTERN_DISABLED'});
    if(['cashLedgerState','cashLedgerAll','cashLedgerSave','cashLedgerUndo'].includes(action))return typeof handleCashLedger_==='function'?handleCashLedger_(action,body):jsonResponse({success:false,code:'CASH_DISABLED'});
    if(['tradeLedgerState','tradeLedgerRead','tradeLedgerAll','tradeLedgerSave','tradeLedgerUndo'].includes(action))return typeof handleTradeLedger_==='function'?handleTradeLedger_(action,body):jsonResponse({success:false,code:'LEDGER_DISABLED'});
    if(['assetDailyRead','assetDailySave'].includes(action))return typeof handleAssetDaily_==='function'?handleAssetDaily_(action,body):jsonResponse({success:false,code:'ASSET_DISABLED'});
    if(action==='externalHoldings')return handleExternalHoldingsV2(body.token);
    if(action==='externalHistory')return handleExternalHistory(body.token);
    if(action==='restoreExternalHoldings')return handleRestoreExternalHoldings(body.token,body.snapshotId,body.expectedRevision,body.confirmReplace);
    if(action==='nhStockDaily')return typeof handleNhStockDailyV2_==='function'?handleNhStockDailyV2_(body.token,body.codes,body.days):jsonResponse({success:false,code:'NH_DAILY_DISABLED'});
    if(action==='nhUsQuotes')return typeof handleNhUsQuotesV2_==='function'?handleNhUsQuotesV2_(body.token,body.codes):jsonResponse({success:false,code:'NH_US_DISABLED'});
    if(action==='nhUsDaily')return typeof handleNhUsDailyV2_==='function'?handleNhUsDailyV2_(body.token,body.codes,body.days):jsonResponse({success:false,code:'NH_US_DISABLED'});
    if(action==='nhTradeExecutions')return typeof handleNhTradeExecutionsV2_==='function'?handleNhTradeExecutionsV2_(body.token,body.from,body.to):jsonResponse({success:false,code:'NH_EXEC_DISABLED'});
    if(action==='nhAccounts'&&!verifyAdmin(body.token))return jsonResponse({success:false,message:'소유자 NH 계좌 잔고는 관리자만 조회할 수 있습니다.'});
    if(action==='protectedHoldings'){
      if(!verifyAdmin(body.token))return jsonResponse({success:false,message:'소유자 보유목록은 관리자만 조회할 수 있습니다.'});
      return jsonResponse({success:true,holdings:typeof SECURITY_PROTECTED_HOLDINGS==='undefined'?[]:SECURITY_PROTECTED_HOLDINGS});
    }
    if(action==='saveExternalHoldings'){
      if(!Array.isArray(body.holdings)||body.holdings.length>150||!body.holdings.every(securitySafeHolding_)||/^[\s]*[=+@\-\t\r\n]/.test(session.u))return jsonResponse({success:false,message:'저장할 종목 형식이 올바르지 않습니다. 기존 자료는 유지됩니다.'});
      return handleSaveExternalHoldingsV2(body.token,body.holdings,body.expectedRevision,body.confirmReplace,body.externalAccountsVersion);
    }
    return securityDiagnosticResponse_(securityLegacyDoPost_(e),false);
  }catch(error){return jsonResponse({success:false,message:'요청을 처리하지 못했습니다. 입력값과 연결 상태를 확인하세요.'})}
}
function doGet(e) {
  const url=String((e&&e.parameter&&e.parameter.url)||'');
  const match=/^https:\/\/([a-z0-9.-]+)(?::443)?(?:\/|\?|$)/i.exec(url);
  if(!match||/[\u0000-\u0020\\]/.test(url)||PROXY_ALLOWED_HOSTS.indexOf(match[1].toLowerCase())<0)return jsonResponse({error:'허용되지 않은 주소입니다.'});
  try{return securityDiagnosticResponse_(securityLegacyDoGet_(e),true)}catch(error){return jsonResponse({error:'GAS_UPSTREAM'})}
}
