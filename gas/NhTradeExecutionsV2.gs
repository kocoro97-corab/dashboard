// NH domestic stock executions, inquiry only. Reads /krstock/inquiry/v1/dailyOrderExecution
// day by day for the owner's general accounts and returns reviewable ledger rows.
// Nothing is saved here: the browser shows a preview and the user saves through
// the existing trade ledger (revision check + confirm). Account numbers never
// leave the server; row ids carry only a short one-way account tag.
const NH_EXECUTION_LIMITS={days:31,pages:10,rows:2000};
const NH_EXECUTION_EMPTY_CODES=['13578','11512'];
function createNhTradeExecutionsV2_(io){
  const KST=9*3600000;
  const digits=v=>{const t=String(v==null?'':v).replace(/[,\s]/g,'');return /^\d+$/.test(t)?t:null};
  const whole=v=>{const t=digits(v);if(t===null)return null;const n=Number(t);return Number.isSafeInteger(n)?n:null};
  const decimal=v=>{const t=String(v==null?'':v).replace(/[,\s]/g,'');if(!/^\d+(?:\.\d+)?$/.test(t))return null;const n=Number(t);return Number.isFinite(n)?n:null};
  function ymd(text){
    if(typeof text!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(text))return null;
    const t=Date.parse(text+'T00:00:00Z');if(!Number.isFinite(t))return null;
    return new Date(t).toISOString().slice(0,10)===text?t:null;
  }
  // Inclusive KST date range, weekends skipped (no regular KRX session).
  function days(from,to){
    const a=ymd(from),b=ymd(to);if(a===null||b===null||a>b)throw Error('NH_EXEC_RANGE');
    const todayKst=Math.floor((io.clock()+KST)/86400000)*86400000;
    if(b>todayKst)throw Error('NH_EXEC_RANGE');
    const span=(b-a)/86400000+1;if(span>NH_EXECUTION_LIMITS.days)throw Error('NH_EXEC_RANGE');
    const out=[];for(let t=a;t<=b;t+=86400000){const w=new Date(t).getUTCDay();if(w!==0&&w!==6)out.push(new Date(t).toISOString().slice(0,10).replace(/-/g,''))}
    return out;
  }
  function pages(account,date){
    const rows=[];let cts='',partial=false;const seen=new Set();
    for(let p=0;p<NH_EXECUTION_LIMITS.pages;p++){
      const r=io.call('/krstock/inquiry/v1/dailyOrderExecution',{orr_dt:date,act_no:account,orr_mkt_cd:'00',ost_cns_dit:'0'},cts?{cts:cts,cts_flag:'Y'}:null);
      const code=String(r&&r.body&&r.body.rsp_cd||'');
      if(r&&r.http===200&&NH_EXECUTION_EMPTY_CODES.includes(code))return {rows:rows,partial:false};
      io.assert(r);
      const b=r.body,block=Array.isArray(b.Output_0)?b.Output_0:Array.isArray(b.Output_1)?b.Output_1:[];
      block.forEach(x=>{if(!x||typeof x!=='object'||Array.isArray(x))throw Error('NH_EXEC_FORMAT');rows.push(x)});
      const next=String(r.cts||'').trim(),flag=String(r.cts_flag||'').toUpperCase();
      if(!(next&&(flag==='Y'||code==='00218')))return {rows:rows,partial:false};
      if(seen.has(next))throw Error('NH_EXEC_FORMAT');seen.add(next);cts=next;
      if(p+1===NH_EXECUTION_LIMITS.pages)partial=true;
    }
    return {rows:rows,partial:partial};
  }
  // Each order row (original, correction child) carries its own filled quantity
  // and average fill price; cancel rows carry none and drop out.
  function normalize(row,date,tag){
    const side={'매수':'BUY','매도':'SELL'}[String(row.sby_dit_cd_nm||'').trim()];
    const qty=whole(row.tot_cns_qty),orderNo=digits(row.itg_orr_no)||digits(row.orr_no);
    let code=String(row.iem_cd||'').trim().toUpperCase();if(/^A[0-9A-Z]{6}$/.test(code))code=code.slice(1);
    if(!side||!qty||qty<1||!orderNo||!/^[0-9A-Z]{6}$/.test(code))return null;
    const price=decimal(row.cns_avg_uit_pr),amount=whole(row.cns_amt);
    const gross=amount&&amount>0?amount:price&&price>0?Math.round(price*qty):null;
    if(!gross)return null;
    const time=digits(row.cns_tm)||digits(row.orr_tm);
    const hms=time&&time.length>=6?time.slice(0,6):'153000';
    const h=Number(hms.slice(0,2)),m=Number(hms.slice(2,4)),s=Number(hms.slice(4,6));
    const base=Date.UTC(Number(date.slice(0,4)),Number(date.slice(4,6))-1,Number(date.slice(6,8)))-KST;
    const at=Math.min(io.clock(),base+((h<24&&m<60&&s<60)?(h*3600+m*60+s)*1000:(15*3600+30*60)*1000));
    return {id:'nh:'+tag+':'+date+':'+orderNo.replace(/^0+(?=\d)/,''),at:at,listingId:'KR:'+code,currency:'KRW',side:side,quantity:qty,
      priceMinor:price&&Number.isInteger(price)?String(price):null,grossMinor:String(gross),feeMinor:null,taxMinor:null,
      name:String(row.iem_nm||'').slice(0,40),date:date};
  }
  function read(accounts,from,to){
    const list=days(from,to),rows=[],seen=new Set(),notices=[];let partial=false,calls=0,skipped=0;
    accounts.forEach(account=>{
      const tag=io.hash(account).slice(0,8);
      list.forEach(date=>{
        if(rows.length>=NH_EXECUTION_LIMITS.rows){partial=true;return}
        const p=pages(account,date);calls++;if(p.partial){partial=true;notices.push(date+' 연속조회 제한')}
        p.rows.forEach(x=>{const n=normalize(x,date,tag);if(!n){skipped++;return}if(seen.has(n.id))return;seen.add(n.id);rows.push(n)});
      });
    });
    rows.sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
    return {success:true,schemaVersion:1,market:'KR',from:from,to:to,days:list.length,accounts:accounts.length,calls:calls,
      rows:rows.slice(0,NH_EXECUTION_LIMITS.rows),skipped:skipped,partial:partial||rows.length>NH_EXECUTION_LIMITS.rows,notices:notices.slice(0,5),asOf:io.clock()};
  }
  return {days:days,normalize:normalize,read:read};
}
function nhTradeExecutionsV2_(){
  return createNhTradeExecutionsV2_({
    call:(path,input,opt)=>nhCall_(path,input,opt),assert:r=>nhAssertResponse_(r),clock:()=>Date.now(),
    hash:text=>Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,'nh-exec|'+text).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('')
  });
}
// Owner only (same rule as NH balances). Domestic stocks only: the overseas
// execution inquiry contract has not been verified yet.
function handleNhTradeExecutionsV2_(token,from,to){
  if(!sessionUser_(token))return jsonResponse({success:false,code:'AUTH_REQUIRED',message:'다시 로그인하세요.'});
  if(!verifyAdmin(token))return jsonResponse({success:false,code:'NH_EXEC_FORBIDDEN',message:'증권사 체결 조회는 소유자 계정만 사용할 수 있습니다.'});
  try{
    const service=nhTradeExecutionsV2_();service.days(from,to);
    const r=nhCall_('/n2/acctinfo',{});nhAssertResponse_(r);
    const all=Array.isArray(r.body&&r.body.Output_0)?r.body.Output_0:[],seen={};
    const accounts=all.filter(a=>{const no=String(a.acct_no||''),type=String(a.acct_type||'');if(!no||!/^(01|02)$/.test(type)||seen[no])return false;seen[no]=true;return true}).map(a=>String(a.acct_no));
    return jsonResponse(service.read(accounts,from,to));
  }catch(e){
    const raw=String(e&&e.message||'');
    if(raw==='NH_EXEC_RANGE')return jsonResponse({success:false,code:raw,message:'조회 기간은 오늘까지 최대 31일입니다.'});
    if(raw==='NH_EXEC_FORMAT')return jsonResponse({success:false,code:raw,message:'증권사 응답 형식을 확인하지 못했습니다.'});
    return jsonResponse({success:false,code:nhSafeDiagnostic_(e).code,message:nhSafeErrorText_(e)});
  }
}
