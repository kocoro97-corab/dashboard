// User-scoped daily account value history (one row per user per KST day).
// Stores totals only: value, cost, profit and market split in KRW as integer text.
// No account numbers, no holdings list. Today's row may be replaced during the
// day; days older than 7 days are read-only. Values stored as text.
const ASSET_DAILY_COLUMNS=['userId','day','savedAt','valueKrw','costKrw','profitKrw','domesticKrw','overseasKrw','holdings','complete'];
const ASSET_DAILY_LIMITS={rowsPerUser:4000,readDays:4000,editableDays:7};
function createAssetDaily_(io){
  const DAY_MS=86400000;
  const kstDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
  const int=(v,{neg=false,optional=false}={})=>{
    if(optional&&(v===null||v===undefined||v===''))return '';
    if(typeof v!=='string'||!(neg?/^-?(0|[1-9]\d{0,14})$/:/^(0|[1-9]\d{0,14})$/).test(v)||v==='-0')throw Error('ASSET_INVALID');
    return v;
  };
  function sheet(){return io.sheet('AssetDaily',ASSET_DAILY_COLUMNS)}
  function validate(snap){
    if(!snap||typeof snap!=='object'||Array.isArray(snap))throw Error('ASSET_INVALID');
    const now=io.clock(),today=kstDay(now),oldest=kstDay(now-(ASSET_DAILY_LIMITS.editableDays-1)*DAY_MS);
    if(typeof snap.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(snap.day)||snap.day>today||snap.day<oldest)throw Error('ASSET_INVALID');
    const out={day:snap.day,valueKrw:int(snap.valueKrw),costKrw:int(snap.costKrw,{optional:true}),profitKrw:int(snap.profitKrw,{neg:true,optional:true}),
      domesticKrw:int(snap.domesticKrw,{optional:true}),overseasKrw:int(snap.overseasKrw,{optional:true}),
      holdings:Number.isSafeInteger(snap.holdings)&&snap.holdings>=0&&snap.holdings<=1000?String(snap.holdings):(()=>{throw Error('ASSET_INVALID')})(),
      complete:snap.complete===true?'1':'0'};
    return out;
  }
  function records(user){
    return sheet().getDataRange().getValues().slice(1).map((r,i)=>({r,index:i+2})).filter(x=>String(x.r[0])===user).map(({r,index})=>({index,
      day:String(r[1]),savedAt:String(r[2]),valueKrw:String(r[3]),costKrw:String(r[4]||''),profitKrw:String(r[5]||''),domesticKrw:String(r[6]||''),overseasKrw:String(r[7]||''),
      holdings:Number(r[8])||0,complete:String(r[9])==='1'}));
  }
  function revision(user,rows){
    const last=rows.reduce((a,x)=>x.savedAt>a?x.savedAt:a,'');
    return io.hash('asset|'+user+'|'+rows.length+'|'+last).slice(0,24);
  }
  const view=x=>({day:x.day,savedAt:x.savedAt,valueKrw:x.valueKrw,costKrw:x.costKrw||null,profitKrw:x.profitKrw||null,domesticKrw:x.domesticKrw||null,overseasKrw:x.overseasKrw||null,holdings:x.holdings,complete:x.complete});
  function read(user,days){
    const n=Number.isSafeInteger(days)&&days>0?Math.min(days,ASSET_DAILY_LIMITS.readDays):ASSET_DAILY_LIMITS.readDays;
    return io.lock(()=>{const rows=records(user),list=rows.slice().sort((a,b)=>a.day.localeCompare(b.day)).slice(-n);
      return {success:true,schemaVersion:1,revision:revision(user,rows),total:rows.length,asOf:io.clock(),days:list.map(view)}});
  }
  function save(user,input,expectedRevision,confirm){
    if(/^\s*[=+@-]/.test(user))throw Error('ASSET_INVALID');
    const snap=validate(input);
    return io.lock(()=>{
      if(confirm!==true)throw Error('ASSET_CONFIRM');
      const existing=records(user);if(expectedRevision!==revision(user,existing))throw Error('ASSET_CONFLICT');
      const same=existing.find(x=>x.day===snap.day);
      // A complete snapshot is never replaced by an incomplete one.
      if(same&&same.complete&&snap.complete!=='1')return {success:true,kept:true,revision:revision(user,existing),total:existing.length,day:view(same)};
      if(!same&&existing.length>=ASSET_DAILY_LIMITS.rowsPerUser)throw Error('ASSET_LIMIT');
      const savedAt=io.now(),values=[[user,snap.day,savedAt,snap.valueKrw,snap.costKrw,snap.profitKrw,snap.domesticKrw,snap.overseasKrw,snap.holdings,snap.complete]];
      const s=sheet(),at=same?same.index:s.getLastRow()+1;
      s.getRange(at,1,1,ASSET_DAILY_COLUMNS.length).setNumberFormat('@');s.getRange(at,1,1,ASSET_DAILY_COLUMNS.length).setValues(values);io.flush();
      const after=records(user),row=after.find(x=>x.day===snap.day);
      if(!row||row.savedAt!==savedAt||row.valueKrw!==snap.valueKrw)throw Error('ASSET_WRITE_FAILED');
      return {success:true,kept:false,revision:revision(user,after),total:after.length,day:view(row)};
    });
  }
  return {validate,read,save,kstDay};
}
let ASSET_DAILY_INSTANCE;
function assetDaily_(){
  if(!ASSET_DAILY_INSTANCE)ASSET_DAILY_INSTANCE=createAssetDaily_({
    sheet:externalStoreSheet_,
    hash:text=>Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text).map(b=>('0'+(b&255).toString(16)).slice(-2)).join(''),
    now:()=>new Date().toISOString(),clock:()=>Date.now(),lock:securityWithLock_,
    flush:()=>{if(typeof SpreadsheetApp!=='undefined')SpreadsheetApp.flush()}
  });
  return ASSET_DAILY_INSTANCE;
}
function handleAssetDaily_(action,body){
  const user=sessionUser_(body.token);if(!user)return jsonResponse({success:false,code:'AUTH_REQUIRED',message:'다시 로그인하세요.'});
  try{
    if(action==='assetDailyRead')return jsonResponse(assetDaily_().read(user,body.days));
    if(action==='assetDailySave')return jsonResponse(assetDaily_().save(user,body.snapshot,body.expectedRevision,body.confirmReplace));
    return jsonResponse({success:false,code:'ASSET_INVALID'});
  }catch(error){
    const messages={ASSET_CONFIRM:'저장 전 확인이 필요합니다.',ASSET_CONFLICT:'다른 화면에서 평가액 기록이 바뀌었습니다. 다시 조회한 뒤 저장합니다.',ASSET_LIMIT:'평가액 기록 저장 한도를 넘었습니다.',ASSET_INVALID:'평가액 기록 형식이 올바르지 않습니다. 기존 기록은 유지됩니다.'};
    const raw=String(error&&error.message||''),code=Object.prototype.hasOwnProperty.call(messages,raw)?raw:'ASSET_WRITE_FAILED';
    return jsonResponse({success:false,code:code,layer:'storage',message:messages[code]||'평가액 기록 저장 실패'});
  }
}
