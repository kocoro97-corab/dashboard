// NH overseas quotes for US stocks (read-only inquiry). Owner only: at most 5 codes for prices, 1 code for daily bars.
// Uses /gbstock/quote/v1/current and /gbstock/quote/v1/period; there is no order path here.
// Backup source for the dashboard when the usual public source fails. Anything unverified is an error code, never a 0.
const NH_US_IDENTITY_TTL=21600; // CacheService maximum (6 hours)
function nhUsNumber_(v){const t=String(v==null?'':v).replace(/,/g,'').trim();if(!/^[+-]?\d+(?:\.\d+)?$/.test(t))return null;const n=Number(t);return Number.isFinite(n)?n:null}
// Share classes: the dashboard writes BRK-B, exchanges write BRK.B or BRK/B. Only the class separator may differ.
function nhUsAliases_(code){return code.indexOf('-')<0&&code.indexOf('.')<0?[code]:['-','.','/',' '].map(s=>code.replace(/[-.]/g,s))}
// The official master is up to 8 MB, so a verified identity is kept for 6 hours. Public listing fields only.
function nhUsIdentities_(codes){
  const cache=CacheService.getScriptCache(),key=c=>'nhus_id1_'+c,out=Object.create(null),need=[];
  for(const code of codes){
    let row=null;try{row=JSON.parse(cache.get(key(code))||'null')}catch(e){row=null}
    if(row&&typeof row.symbol==='string'&&row.symbol&&row.currency==='USD'&&typeof row.exchange==='string'&&typeof row.gic==='string'&&typeof row.isin==='string')out[code]=row;else need.push(code);
  }
  if(!need.length)return out;
  const reference=nhForeignReferenceV2_([].concat.apply([],need.map(nhUsAliases_)));
  for(const code of need)for(const alias of nhUsAliases_(code)){
    let row;try{row=reference.resolve(alias,'USD').row}catch(e){continue}
    out[code]={gic:row.gic,symbol:row.symbol,isin:row.isin,exchange:row.exchange,currency:row.currency};
    try{cache.put(key(code),JSON.stringify(out[code]),NH_US_IDENTITY_TTL)}catch(e){}
    break;
  }
  return out;
}
function nhUsSame_(identity,code){const t=typeof code==='string'?code.replace(/ +$/,''):'';return !!t&&[identity.gic,identity.symbol,identity.isin].filter(Boolean).indexOf(t)>=0}
// New York trade date + clock (HHMMSS, may pass 24h) -> ISO time. Unknown shapes stay null.
function nhUsTime_(date,clock){
  const d=String(date==null?'':date).trim(),t=String(clock==null?'':clock).replace(/:/g,'').trim();
  if(!/^20\d{6}$/.test(d)||!/^\d{6}$/.test(t))return null;
  const h=Number(t.slice(0,2)),m=Number(t.slice(2,4)),s=Number(t.slice(4));if(h>35||m>59||s>59)return null;
  try{
    const day=Utilities.parseDate(d+' 12','America/New_York','yyyyMMdd HH').getTime();
    return new Date(day+((h-12)*3600+m*60+s)*1000).toISOString();
  }catch(e){return null}
}
function nhUsFailure_(error){
  // Upstream exceptions can carry credentials in URLs. Classify only.
  const code=String(error&&error.safeCode||'');if(/^NH_[A-Z_]{2,40}$/.test(code))return code;
  return /토큰|TOKEN|APP_KEY|APP_SECRET|oauth/i.test(String(error&&error.message||''))?'GAS_TOKEN':'GAS_UPSTREAM';
}
function nhUsReply_(r){
  const body=r&&r.body||{},rsp=String(body.rsp_cd==null?'':body.rsp_cd).trim();
  if(!r||r.http!==200)return {error:'NH_HTTP'};
  if(rsp==='PARSE')return {error:'GAS_UPSTREAM_JSON'};
  if(rsp&&!/^0+$/.test(rsp)&&rsp!=='00166'&&rsp!=='00218')return {error:'NH_RSP'};
  return {body:body};
}
function nhUsHead_(body,identity){const b=body.Output_0;return Array.isArray(b)?b.find(x=>x&&nhUsSame_(identity,x.iem_cd))||null:b&&nhUsSame_(identity,b.iem_cd)?b:null}
function nhUsCodes_(codes,max){return Array.isArray(codes)&&codes.length>0&&codes.length<=max&&codes.every((c,i)=>typeof c==='string'&&/^[A-Z][A-Z0-9.-]{0,9}$/.test(c)&&codes.indexOf(c)===i)}
function nhUsStart_(token,codes,max){
  if(!verifyAdmin(token))return {stop:jsonResponse({success:false,code:'NH_US_OWNER_ONLY',layer:'gas',message:'NH 미국 시세는 소유자만 조회할 수 있습니다.'})};
  if(!nhUsCodes_(codes,max))return {stop:jsonResponse({success:false,code:'INVALID_CODES',layer:'gas',message:'종목코드를 확인하세요.'})};
  try{return {ids:nhUsIdentities_(codes)}}
  catch(error){return {failed:nhUsFailure_(error)}}
}
function handleNhUsQuotesV2_(token,codes){
  const start=nhUsStart_(token,codes,5);if(start.stop)return start.stop;
  const prices={},errors={};
  for(const code of codes){
    const id=start.ids&&start.ids[code];if(!id){errors[code]=start.failed||'NH_IDENTITY_UNVERIFIED';continue}
    try{
      const reply=nhUsReply_(nhCall_('/gbstock/quote/v1/current',{iem_cd:id.symbol}));if(reply.error){errors[code]=reply.error;continue}
      const o=nhUsHead_(reply.body,id);if(!o){errors[code]='NH_SYMBOL_MISMATCH';continue}
      if(String(o.currency_unit||'').trim()!=='USD'){errors[code]='NH_CURRENCY_MISMATCH';continue}
      const price=nhUsNumber_(o.trdprc),prev=nhUsNumber_(o.hst_trdprc);
      if(!(price>0)||!(prev>0)){errors[code]='NH_NO_PRICE';continue}
      prices[code]={price:price,prev:prev,currency:'USD',exchange:id.exchange,observedAt:nhUsTime_(o.trade_date,o.quote_time)};
    }catch(error){errors[code]=nhUsFailure_(error)}
  }
  return jsonResponse({success:true,prices:prices,errors:errors,source:'NH'});
}
function nhUsDailyRows_(block){
  if(!Array.isArray(block))return null;
  const by=Object.create(null);
  for(const r of block){
    const d=String(r&&r.trade_date||'').trim();if(!/^20\d{6}$/.test(d))continue;
    const o=nhUsNumber_(r.open_prc),h=nhUsNumber_(r.high),l=nhUsNumber_(r.low),c=nhUsNumber_(r.close_prc),v=nhUsNumber_(r.movolume);
    if(!(o>0&&h>0&&l>0&&c>0)||h<Math.max(o,c,l)||l>Math.min(o,c))continue;
    by[d]=[d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6),o,h,l,c,v!=null&&v>=0?v:null];
  }
  return Object.keys(by).sort().map(k=>by[k]);
}
function handleNhUsDailyV2_(token,codes,days){
  const start=nhUsStart_(token,codes,1);if(start.stop)return start.stop;
  const n=Math.max(5,Math.min(260,Math.floor(Number(days)||130))),code=codes[0],series={},errors={},id=start.ids&&start.ids[code];
  if(!id)errors[code]=start.failed||'NH_IDENTITY_UNVERIFIED';
  else try{
    const end=Utilities.formatDate(new Date(),'America/New_York','yyyyMMdd');
    const reply=nhUsReply_(nhCall_('/gbstock/quote/v1/period',{iem_cd:id.symbol,end_dt:end,count:('0000'+n).slice(-4),maxavg:'000',gubun:'3',xtick:'0001',today_cls:'0',market_cls:'1'}));
    if(reply.error)errors[code]=reply.error;
    else if(!nhUsHead_(reply.body,id))errors[code]='NH_SYMBOL_MISMATCH';
    else{const rows=nhUsDailyRows_(reply.body.Output_1);if(rows&&rows.length)series[code]=rows.slice(-n);else errors[code]='NH_NO_ROWS'}
  }catch(error){errors[code]=nhUsFailure_(error)}
  // Whether these bars are split-adjusted is not documented; the page says so and keeps them out of strategy math.
  return jsonResponse({success:true,fields:['day','open','high','low','close','volume'],series:series,errors:errors,source:'NH',adjusted:null});
}
