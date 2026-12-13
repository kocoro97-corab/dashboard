// NH domestic daily bars (read-only quote inquiry). Owner only, at most 5 codes and 260 days.
// Uses the inquiry route /krstock/quote/v1/period; there is no order path here.
function nhStockDailyRows_(body,code){
  const block=body&&body.Output_1;if(!Array.isArray(block))return null;
  const num=v=>{const n=Number(String(v==null?'':v).replace(/,/g,'').trim());return Number.isFinite(n)?n:null};
  const rows=[];
  for(const r of block){
    const d=String(r&&r.bsop_date||'').trim();if(!/^\d{8}$/.test(d))continue;
    const o=num(r.stck_oprc),h=num(r.stck_hgpr),l=num(r.stck_lwpr),c=num(r.stck_prpr),v=num(r.tr_pbmn);
    if(!(c>0))continue;
    rows.push([d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6),o>0?o:null,h>0?h:null,l>0?l:null,c,null,v!=null&&v>=0?v:null]);
  }
  rows.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  const out=[];for(const r of rows)if(!out.length||out[out.length-1][0]!==r[0])out.push(r);
  return out;
}
function handleNhStockDailyV2_(token,codes,days){
  if(!verifyAdmin(token))return jsonResponse({success:false,code:'NH_DAILY_OWNER_ONLY',layer:'gas',message:'NH 일봉은 소유자만 조회할 수 있습니다.'});
  if(!Array.isArray(codes)||!codes.length||codes.length>5||codes.some(c=>typeof c!=='string'||!/^[0-9][0-9A-Z]{5}$/.test(c)))
    return jsonResponse({success:false,code:'INVALID_CODES',layer:'gas',message:'종목코드는 1~5개까지 요청할 수 있습니다.'});
  const n=Math.max(5,Math.min(260,Math.floor(Number(days)||130)));
  const edate=Utilities.formatDate(new Date(),'Asia/Seoul','yyyyMMdd');
  const series=Object.create(null),errors=Object.create(null);
  for(const code of codes){
    if(series[code]||errors[code])continue;
    try{
      const r=nhCall_('/krstock/quote/v1/period',{market_cd:'UNT',iem_cd:code,edate:edate,array_cnt:('0000'+n).slice(-4),maxavg:'000',gubun:'1',xtick:'000',today_cls_code:'0',fake_tick:'1',sur_flag:'0',out1_scale_change:'0',out2_scale_change:'0',view_main_yn:'Y'});
      const body=r.body||{},rsp=nhRspCode_(String(body.rsp_cd==null?'':body.rsp_cd).trim());
      if(r.http!==200){errors[code]='NH_HTTP';continue}
      if(rsp==='PARSE'){errors[code]='GAS_UPSTREAM_JSON';continue}
      if(rsp&&!/^0+$/.test(rsp)&&rsp!=='00166'){errors[code]='NH_RSP';continue}
      const rows=nhStockDailyRows_(body,code);
      if(!rows||!rows.length){errors[code]='NH_NO_ROWS';continue}
      series[code]=rows.slice(-n);
    }catch(error){
      // Upstream exceptions can carry credentials in URLs. Classify only.
      errors[code]=/토큰|TOKEN|APP_KEY|APP_SECRET|oauth/i.test(String(error&&error.message||''))?'GAS_TOKEN':'GAS_UPSTREAM';
    }
  }
  return jsonResponse({success:true,fields:['day','open','high','low','close','rate','value'],series:series,errors:errors,
    updatedAt:Utilities.formatDate(new Date(),'Asia/Seoul','yyyy-MM-dd HH:mm:ss')});
}
