// 공개 시세 서버 저장본(서버 우선 구조).
// - 예약 실행이 5분마다 기본 지수·환율·선물(Yahoo 1일 시세)을 받아 D1에 저장한다.
// - 화면의 공개 읽기는 60초 안의 저장본이 있으면 외부 조회 없이 그것을 쓰고, 외부가 실패(502 등)하면
//   12시간 안의 저장본을 대신 돌려준다(응답 본문 안의 관측 시각이 그대로라 화면이 기준 시각을 보인다).
// - 화면은 publicSnapshot 한 번으로 저장본 묶음을 받아 첫 화면을 바로 그린다.
// 공개 시세 본문만 다루며 계좌·토큰은 저장하지 않는다.
const YAHOO='https://query1.finance.yahoo.com/v8/finance/chart/';
export const WARM_SYMBOLS=Object.freeze(['^KS11','^KQ11','^GSPC','^IXIC','^DJI','^SOX','^VIX','^NDX','^RUT','KRW=X','DX-Y.NYB','^TNX','^IRX','GC=F','CL=F','NQ=F','ES=F','YM=F']);
export const quoteUrl=s=>YAHOO+encodeURIComponent(s)+'?interval=1d&range=1d';
const KEY=/^https:\/\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/[A-Za-z0-9%^=.-]{1,40}\?interval=1d&range=1d$/;
const MAX_BODY=48*1024,FRESH_MS=60000,STALE_MS=12*3600000,WRITE_GAP=55000,SNAP_MAX=40,CONC=6;
const SCHEMA='CREATE TABLE IF NOT EXISTS pub_snap_v1 (url TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL)';
// 저장 대상: Yahoo 1일 시세(지수·환율·선물·종목 현재가). 작은 본문만.
export const snapKey=url=>typeof url==='string'&&KEY.test(url);
// 예약 실행 시간대: 국내·미국·선물 시장이 열릴 수 있는 시간(KST 월 06:00 ~ 토 07:00).
export function warmWindow(at){
 const k=new Date(at+9*3600000),w=k.getUTCDay(),h=k.getUTCHours();
 if(w===0)return false;if(w===6)return h<7;if(w===1)return h>=6;return true;
}
export function createPublicSnap({db,now=Date.now}={}){
 if(typeof db?.prepare!=='function')throw TypeError('PUBLIC_SNAP_CONFIG');
 let ready=null;
 const ensure=()=>ready??=db.prepare(SCHEMA).run().catch(e=>{ready=null;throw e});
 async function get(url){if(!snapKey(url))return null;await ensure();const r=await db.prepare('SELECT body,at FROM pub_snap_v1 WHERE url=?').bind(url).first();return r&&typeof r.body==='string'?{body:r.body,at:r.at}:null}
 // 같은 주소는 55초에 한 번만 쓴다(쓰기 한도 보호).
 async function put(url,body){
  if(!snapKey(url)||typeof body!=='string'||!body||body.length>MAX_BODY)return false;
  await ensure();const t=now();
  const r=await db.prepare('INSERT INTO pub_snap_v1 (url,body,at) VALUES (?,?,?) ON CONFLICT(url) DO UPDATE SET body=excluded.body,at=excluded.at WHERE pub_snap_v1.at<?').bind(url,body,t,t-WRITE_GAP).run();
  return (r?.meta?.changes??1)>0;
 }
 async function fresh(url){const e=await get(url).catch(()=>null);return e&&now()-e.at>=0&&now()-e.at<FRESH_MS?e:null}
 async function fallback(url){const e=await get(url).catch(()=>null);return e&&now()-e.at>=0&&now()-e.at<STALE_MS?e:null}
 // 화면 첫 그리기용 묶음: 요청한 주소 중 저장본이 있는 것만(외부 조회 없음).
 async function snapshot(urls){
  if(!Array.isArray(urls)||urls.length<1||urls.length>SNAP_MAX||new Set(urls).size!==urls.length||!urls.every(snapKey))return {status:'invalid'};
  await ensure();
  const marks=urls.map(()=>'?').join(',');
  const r=await db.prepare('SELECT url,body,at FROM pub_snap_v1 WHERE url IN ('+marks+') AND at>?').bind(...urls,now()-STALE_MS).all();
  return {status:'ok',items:(r?.results||[]).map(x=>({url:x.url,text:x.body,at:x.at}))};
 }
 // 예약 실행: 기본 목록을 받아 저장. 1분 안에 이미 받은 것은 건너뛴다.
 async function warm(fetchImpl,at=now()){
  if(!warmWindow(at))return {status:'closed'};
  await ensure();
  const have=await db.prepare('SELECT url FROM pub_snap_v1 WHERE at>?').bind(at-WRITE_GAP).all();
  const skip=new Set((have?.results||[]).map(x=>x.url));
  const todo=WARM_SYMBOLS.map(quoteUrl).filter(u=>!skip.has(u));
  let ok=0,failed=0,i=0;
  await Promise.all(Array.from({length:Math.min(CONC,todo.length)},async()=>{
   while(i<todo.length){const url=todo[i++];
    try{const r=await fetchImpl(url,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json','User-Agent':'Mozilla/5.0',Referer:'https://finance.yahoo.com/'}});
     const text=r.status===200?await r.text():'';
     if(text&&text.length<=MAX_BODY&&text.includes('"chart"')&&await put(url,text))ok++;else failed++;
    }catch{failed++}}
  }));
  return {status:'ok',ok,failed,skipped:skip.size};
 }
 return {get,put,fresh,fallback,snapshot,warm};
}
