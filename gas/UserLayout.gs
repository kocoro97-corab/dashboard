// User-scoped screen layout per device type (fold, unfold, pc, tablet). One row
// per user, JSON stored as text. Revision-checked saves; no market or account data.
const USER_LAYOUT_COLUMNS=['userId','revision','updatedAt','layout'];
const USER_LAYOUT_LIMITS={bytes:16000,pages:24,blocks:40,prefKeys:8,prefItems:80};
const USER_LAYOUT_PROFILES=['unfold','fold','pc','tabL','tabP'];
function createUserLayout_(io){
  const ID=/^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
  function sheet(){return io.sheet('UserLayout',USER_LAYOUT_COLUMNS)}
  function cleanProfile(p){
    if(!p||typeof p!=='object'||Array.isArray(p))throw Error('LAYOUT_INVALID');
    const lanes=p.lanes;if(!Array.isArray(lanes)||lanes.length<1||lanes.length>4||!lanes.every(x=>Number.isInteger(x)&&x>=1&&x<=12))throw Error('LAYOUT_INVALID');
    const ids=v=>{if(!Array.isArray(v)||v.length>USER_LAYOUT_LIMITS.blocks||!v.every(x=>typeof x==='string'&&ID.test(x)))throw Error('LAYOUT_INVALID');return v.slice()};
    const place={};const raw=p.place&&typeof p.place==='object'&&!Array.isArray(p.place)?p.place:{};
    const keys=Object.keys(raw);if(keys.length>USER_LAYOUT_LIMITS.blocks)throw Error('LAYOUT_INVALID');
    for(const k of keys){const v=raw[k];if(!ID.test(k)||!(v==='top'||v==='bottom'||Number.isInteger(v)&&v>=0&&v<4))throw Error('LAYOUT_INVALID');place[k]=v}
    return {lanes:lanes.slice(),order:ids(p.order||[]),place,hidden:ids(p.hidden||[])};
  }
  // 화면 종류별 사용자 선택값(예: 글로벌 시장 핵심 지표 목록). 값은 짧은 식별자 배열만 허용한다.
  const PREF_ITEM=/^[A-Za-z0-9^=._-]{1,24}$/;
  function cleanPrefs(raw){
    if(raw===undefined)return null;
    if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('LAYOUT_INVALID');
    const out={},names=Object.keys(raw);if(names.length>USER_LAYOUT_LIMITS.pages)throw Error('LAYOUT_INVALID');
    for(const name of names){
      const entry=raw[name];if(!ID.test(name)||!entry||typeof entry!=='object'||Array.isArray(entry))throw Error('LAYOUT_INVALID');
      out[name]={};
      for(const profile of Object.keys(entry)){
        if(!USER_LAYOUT_PROFILES.includes(profile))throw Error('LAYOUT_INVALID');
        const values=entry[profile];if(!values||typeof values!=='object'||Array.isArray(values))throw Error('LAYOUT_INVALID');
        const keys=Object.keys(values);if(keys.length>USER_LAYOUT_LIMITS.prefKeys)throw Error('LAYOUT_INVALID');
        out[name][profile]={};
        for(const key of keys){
          const list=values[key];
          if(!ID.test(key)||!Array.isArray(list)||list.length>USER_LAYOUT_LIMITS.prefItems||!list.every(x=>typeof x==='string'&&PREF_ITEM.test(x)))throw Error('LAYOUT_INVALID');
          out[name][profile][key]=list.slice();
        }
      }
    }
    return out;
  }
  function validate(layout){
    if(!layout||typeof layout!=='object'||Array.isArray(layout)||layout.v!==1)throw Error('LAYOUT_INVALID');
    const src=layout.pages&&typeof layout.pages==='object'&&!Array.isArray(layout.pages)?layout.pages:null;if(!src)throw Error('LAYOUT_INVALID');
    const names=Object.keys(src);if(names.length>USER_LAYOUT_LIMITS.pages)throw Error('LAYOUT_INVALID');
    const pages={};
    for(const name of names){
      if(!ID.test(name))throw Error('LAYOUT_INVALID');const entry=src[name];if(!entry||typeof entry!=='object'||Array.isArray(entry))throw Error('LAYOUT_INVALID');
      pages[name]={};for(const profile of Object.keys(entry)){if(!USER_LAYOUT_PROFILES.includes(profile))throw Error('LAYOUT_INVALID');pages[name][profile]=cleanProfile(entry[profile])}
    }
    const prefs=cleanPrefs(layout.prefs);
    const text=JSON.stringify(prefs?{v:1,pages,prefs}:{v:1,pages});if(text.length>USER_LAYOUT_LIMITS.bytes)throw Error('LAYOUT_LIMIT');
    return text;
  }
  function find(user){
    const rows=sheet().getDataRange().getValues().slice(1);
    for(let i=0;i<rows.length;i++)if(String(rows[i][0])===user)return {index:i+2,revision:String(rows[i][1]),updatedAt:String(rows[i][2]),text:String(rows[i][3])};
    return null;
  }
  function state(user){return io.lock(()=>{const r=find(user);return {success:true,revision:r?r.revision:'',updatedAt:r?r.updatedAt:null}})}
  function read(user){return io.lock(()=>{const r=find(user);let layout=null;if(r){try{layout=JSON.parse(r.text)}catch(e){layout=null}}return {success:true,revision:r?r.revision:'',updatedAt:r?r.updatedAt:null,layout}})}
  function save(user,layout,expectedRevision){
    if(/^\s*[=+@-]/.test(user))throw Error('LAYOUT_INVALID');
    const text=validate(layout);
    return io.lock(()=>{
      // 중계의 쓰기 규칙(빈 버전 금지)에 맞춰 첫 저장은 'none'으로 보낸다.
      const r=find(user),current=r?r.revision:'none';
      if(String(expectedRevision||'')!==current)throw Error('LAYOUT_CONFLICT');
      const updatedAt=io.now(),revision=io.hash(user+'|'+updatedAt+'|'+text).slice(0,24),values=[[user,revision,updatedAt,text]];
      const s=sheet(),row=r?r.index:s.getLastRow()+1;
      s.getRange(row,1,1,USER_LAYOUT_COLUMNS.length).setNumberFormat('@');s.getRange(row,1,1,USER_LAYOUT_COLUMNS.length).setValues(values);io.flush();
      const after=find(user);if(!after||after.revision!==revision)throw Error('LAYOUT_WRITE_FAILED');
      return {success:true,revision,updatedAt};
    });
  }
  return {validate,state,read,save};
}
let USER_LAYOUT_INSTANCE;
function userLayout_(){
  if(!USER_LAYOUT_INSTANCE)USER_LAYOUT_INSTANCE=createUserLayout_({
    sheet:externalStoreSheet_,
    hash:text=>Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text).map(b=>('0'+(b&255).toString(16)).slice(-2)).join(''),
    now:()=>new Date().toISOString(),lock:securityWithLock_,
    flush:()=>{if(typeof SpreadsheetApp!=='undefined')SpreadsheetApp.flush()}
  });
  return USER_LAYOUT_INSTANCE;
}
function handleUserLayout_(action,body){
  const user=sessionUser_(body.token);if(!user)return jsonResponse({success:false,code:'AUTH_REQUIRED',message:'다시 로그인하세요.'});
  const messages={LAYOUT_CONFLICT:'다른 기기에서 배치가 먼저 바뀌었습니다. 최신 배치를 불러왔습니다.',LAYOUT_LIMIT:'배치 설정이 너무 큽니다.',LAYOUT_INVALID:'배치 설정 형식이 올바르지 않습니다.'};
  try{
    const store=userLayout_();
    if(action==='userLayoutState')return jsonResponse(store.state(user));
    if(action==='userLayoutRead')return jsonResponse(store.read(user));
    if(action==='userLayoutSave')return jsonResponse(store.save(user,body.layout,body.expectedRevision));
    return jsonResponse({success:false,code:'LAYOUT_INVALID'});
  }catch(error){
    const raw=String(error&&error.message||''),code=Object.prototype.hasOwnProperty.call(messages,raw)?raw:'LAYOUT_WRITE_FAILED';
    return jsonResponse({success:false,code,layer:'storage',message:messages[code]||'배치 저장 실패. 이 브라우저에는 저장되어 있습니다.'});
  }
}
