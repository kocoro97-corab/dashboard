import {createMultiSheetsReader} from './sheets-multi-reader.mjs';
const DAY=/^20[2-9]\d-\d{2}-\d{2}$/;
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const validDay=x=>typeof x==='string'&&DAY.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
export function multiEnabled(env,config,sheetsOn){
 const flag=env.MYINVEST_NEWS_MULTI_ENABLED;
 if(flag===undefined||flag==='false')return false;
 const raw=env.MYINVEST_NEWS_EXTRA_SHEET_ID;
 if(flag!=='true'||!sheetsOn||!config.dedicated||!config.loginOwner||config.privateBriefings!==true||typeof raw!=='string'||!/^\d{1,10}$/.test(raw)||!Number.isSafeInteger(Number(raw))||Number(raw)<1||Number(raw)>2147483647)throw Error('RELAY_CONFIG_INVALID');
 return true;
}
export function multiRequest(body,enabled){
 if(body.schemaVersion!==2||!enabled||!['latest','list','id'].includes(body.mode))return false;
 const keys=['action','token','schemaVersion','mode',...(body.mode==='id'?['id']:[])];
 return Object.keys(body).sort().join('|')===keys.sort().join('|')&&(body.mode!=='id'||typeof body.id==='string'&&(UUID.test(body.id)||body.id.startsWith('regular:')&&validDay(body.id.slice(8))));
}
export async function readMulti({env,config,body,gateway,gate,ownerBinding,getToken,fetcher,readerFactory=createMultiSheetsReader}){
 if(!config.multiBriefings||!multiRequest(body,true))return {success:false,code:'PRIVATE_BRIEFING_BAD_REQUEST',layer:'gas'};
 const token=body.token;
 // Reuse the host's real authentication authority and owner binding; no browser assertion.
 const authorize=async()=>{const o=await gateway.post({action:'sessionInfo',token});if(o?.success!==true||o.isAdmin!==true||o.mustChangePassword!==false||o.canReadPrivateBriefing===false||!await ownerBinding(gate,'check',token))return null;return token;};
 const read=readerFactory({folderId:env.MYINVEST_NEWS_FOLDER_ID,spreadsheetId:env.MYINVEST_NEWS_ARCHIVE_SHEET_ID,extraSheetId:Number(env.MYINVEST_NEWS_EXTRA_SHEET_ID),authorize,getToken,fetcher});
 return read({schemaVersion:2,mode:body.mode,...(body.mode==='id'?{id:body.id}:{})});
}
