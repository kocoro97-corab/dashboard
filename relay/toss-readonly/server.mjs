// 토스증권 조회 전용 중계 (토스 허용 IP로 등록된 집 PC에서 127.0.0.1로 실행).
// - 토스는 등록된 허용 IP에서 온 요청만 받으므로, 허용 IP가 등록된 집 PC에서 띄우고 같은 PC의 화면이 부른다.
// - 공유 키 HMAC 서명과 시각·재사용 검사, 허용한 화면 주소(ALLOW_ORIGINS)만 CORS 허용.
// - 주문·정정·취소 경로는 없다: 아래 OPS 여섯 가지 조회만 있고, 어댑터도 GET 허용 목록만 부른다.
// 설정은 환경변수로만 받는다(TOSS_CLIENT_ID, TOSS_CLIENT_SECRET, RELAY_SHARED_KEY, PORT, HOST, ALLOW_ORIGINS).
// 집 PC 모드: 토스 허용 IP가 집 공인 IP이므로 집 PC에서 127.0.0.1로 띄우고, 같은 PC의 대시보드 화면이
// 브라우저에서 직접 부른다. ALLOW_ORIGINS에 적힌 화면 주소에서 온 요청에만 CORS를 연다.
import http from 'node:http';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createTossReader} from './toss-readonly.mjs';

const MAX_BODY=16*1024;
const SKEW_MS=60000;
const SEEN_MS=2*SKEW_MS;
const SYM=/^[0-9][0-9A-Z]{5}$/;
const SAFE_CODES=new Set(['TOSS_IP_NOT_ALLOWED','TOSS_CLIENT_REJECTED','TOSS_TOKEN_EXPIRED','TOSS_RATE_LIMITED','TOSS_UPSTREAM','TOSS_FORMAT',
 'TOSS_ACCOUNT_REQUIRED','TOSS_BAD_REQUEST','TOSS_PATH_DENIED']);

// 조회 항목별 인자 검사. 통과한 값만 어댑터로 넘긴다.
const OPS={
 quotes:{run:(t,a)=>t.quotes(a.symbols),check:a=>Array.isArray(a.symbols)&&a.symbols.length>0&&a.symbols.length<=200&&a.symbols.every(s=>typeof s==='string'&&SYM.test(s))},
 indices:{run:(t,a)=>t.indices(a.symbols),check:a=>a.symbols===undefined||(Array.isArray(a.symbols)&&a.symbols.length<=8&&a.symbols.every(s=>typeof s==='string'))},
 rankings:{run:(t,a)=>t.rankings({type:a.type,duration:a.duration,count:a.count,excludeInvestmentCaution:a.excludeInvestmentCaution===true}),check:()=>true},
 accounts:{run:t=>t.accounts(),check:()=>true},
 holdings:{run:(t,a)=>t.holdings(a.account),check:a=>Number.isSafeInteger(a.account)},
 transactions:{run:(t,a)=>t.transactions(a.account,{from:a.from,to:a.to,cursor:a.cursor,limit:a.limit}),
  check:a=>Number.isSafeInteger(a.account)&&(a.cursor===undefined||(typeof a.cursor==='string'&&a.cursor.length<=512))},
};
export const TOSS_RELAY_OPS=Object.freeze(Object.keys(OPS));

export function sign(key,ts,body){return createHmac('sha256',key).update(String(ts)+'\n'+body).digest('hex')}

export const DEFAULT_ORIGINS=Object.freeze(['https://kocoro97-corab.github.io']);
export function createRelayHandler({reader,sharedKey,now=Date.now,log=()=>{},allowOrigins=DEFAULT_ORIGINS}){
 if(!reader||typeof sharedKey!=='string'||sharedKey.length<32)throw TypeError('RELAY_CONFIG');
 const seen=new Map(),origins=new Set(allowOrigins);
 const send=(res,status,obj)=>{const b=JSON.stringify(obj);res.writeHead(status,{...(res.corsHeaders||{}),'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Content-Length':Buffer.byteLength(b)});res.end(b)};
 const verify=(ts,sig,body)=>{
  const t=Number(ts);if(!/^\d{10,16}$/.test(String(ts||''))||Math.abs(now()-t)>SKEW_MS)return 'RELAY_STALE';
  if(typeof sig!=='string'||!/^[0-9a-f]{64}$/.test(sig))return 'RELAY_AUTH';
  const want=Buffer.from(sign(sharedKey,ts,body),'hex');if(!timingSafeEqual(want,Buffer.from(sig,'hex')))return 'RELAY_AUTH';
  for(const [k,at] of seen)if(now()-at>SEEN_MS)seen.delete(k);
  if(seen.has(sig))return 'RELAY_REPLAY';seen.set(sig,now());return null;
 };
 return async function handle(req,res){
  try{
   const origin=req.headers.origin;let cors={};
   if(origin!==undefined){
    // 브라우저 요청은 허용한 화면 주소에서 온 것만 받는다.
    if(!origins.has(origin))return send(res,403,{ok:false,code:'RELAY_ORIGIN'});
    cors={'Access-Control-Allow-Origin':origin,Vary:'Origin'};res.corsHeaders=cors;
   }
   if(req.method==='OPTIONS'){
    // 사설망 접근(Private/Local Network Access) 사전 확인에도 응답해야 https 화면이 127.0.0.1을 부를 수 있다.
    res.writeHead(204,{...cors,'Access-Control-Allow-Methods':'GET, POST','Access-Control-Allow-Headers':'Content-Type, X-MyInvest-Ts, X-MyInvest-Sig',
     'Access-Control-Allow-Private-Network':'true','Access-Control-Max-Age':'600'});return res.end();
   }
   if(req.method==='GET'&&req.url==='/healthz')return send(res,200,{ok:true,service:'toss-readonly',ops:TOSS_RELAY_OPS});
   if(req.method!=='POST'||req.url!=='/v1/read')return send(res,404,{ok:false,code:'RELAY_NOT_FOUND'});
   if(!/^application\/json\b/i.test(req.headers['content-type']||''))return send(res,415,{ok:false,code:'RELAY_BAD_REQUEST'});
   const chunks=[];let size=0;
   for await(const c of req){size+=c.length;if(size>MAX_BODY)return send(res,413,{ok:false,code:'RELAY_TOO_LARGE'});chunks.push(c)}
   const body=Buffer.concat(chunks).toString('utf8');
   const bad=verify(req.headers['x-myinvest-ts'],req.headers['x-myinvest-sig'],body);
   if(bad)return send(res,401,{ok:false,code:bad});
   let msg;try{msg=JSON.parse(body)}catch{return send(res,400,{ok:false,code:'RELAY_BAD_REQUEST'})}
   const op=Object.hasOwn(OPS,msg?.op)?OPS[msg.op]:null,args=msg?.args&&typeof msg.args==='object'&&!Array.isArray(msg.args)?msg.args:{};
   if(!op||!op.check(args))return send(res,400,{ok:false,code:'RELAY_BAD_REQUEST'});
   const started=now();
   try{const data=await op.run(reader,args);log({op:msg.op,ok:true,ms:now()-started});return send(res,200,{ok:true,data})}
   catch(e){const code=SAFE_CODES.has(e?.code)?e.code:'TOSS_UPSTREAM';log({op:msg.op,ok:false,code,ms:now()-started});
    return send(res,code==='TOSS_BAD_REQUEST'||code==='TOSS_ACCOUNT_REQUIRED'?400:502,{ok:false,code,...(code==='TOSS_RATE_LIMITED'&&e.retryAfter?{retryAfter:e.retryAfter}:{})})}
  }catch{if(!res.headersSent)send(res,500,{ok:false,code:'RELAY_INTERNAL'})}
 };
}

export function startFromEnv(env=process.env){
 const reader=createTossReader({clientId:env.TOSS_CLIENT_ID,clientSecret:env.TOSS_CLIENT_SECRET});
 // 로그에는 조회 종류·성공 여부·소요 시간만 남긴다(종목·계좌·금액은 남기지 않음).
 const allowOrigins=env.ALLOW_ORIGINS?env.ALLOW_ORIGINS.split(',').map(x=>x.trim()).filter(Boolean):DEFAULT_ORIGINS;
 const handler=createRelayHandler({reader,sharedKey:env.RELAY_SHARED_KEY,allowOrigins,log:e=>console.log(JSON.stringify({at:new Date().toISOString(),...e}))});
 const port=Number(env.PORT||8787),host=env.HOST||'127.0.0.1';
 const server=http.createServer(handler);server.requestTimeout=30000;server.headersTimeout=10000;
 server.listen(port,host,()=>console.log(`토스 조회 중계 시작: ${host}:${port}`));
 return server;
}

// 설치 확인용: node server.mjs --check → 토큰 발급과 계좌 목록 조회만 해 보고 결과 코드만 출력한다.
export async function checkFromEnv(env=process.env){
 try{const reader=createTossReader({clientId:env.TOSS_CLIENT_ID,clientSecret:env.TOSS_CLIENT_SECRET});
  const list=await reader.accounts();console.log(`확인 성공: 토스 계좌 ${list.length}개 조회됨(허용 IP 등록 정상)`);return 0}
 catch(e){const hint={TOSS_IP_NOT_ALLOWED:'토스 Open API 설정의 허용 IP에 이 서버의 공인 IP가 등록돼 있는지 확인하세요.',
  TOSS_CLIENT_REJECTED:'Client ID·Secret 값을 다시 확인하세요.',TOSS_CONFIG:'환경 설정 파일에 TOSS_CLIENT_ID·TOSS_CLIENT_SECRET이 있는지 확인하세요.'}[e?.code||e?.message]||'잠시 뒤 다시 시도하세요.';
  console.log(`확인 실패: ${e?.code||e?.message||'알 수 없음'}. ${hint}`);return 1}
}

if(import.meta.url===pathToFileURL(process.argv[1]||'').href){
 if(process.argv.includes('--check'))checkFromEnv().then(c=>process.exit(c));else startFromEnv();
}
