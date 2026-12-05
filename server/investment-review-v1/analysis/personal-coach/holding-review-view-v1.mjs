// Conditional holding evidence, independent of new-candidate selection and sizing.
// No private references, position sizes, raw quotes, account identifiers or orders.
const stamp=x=>Number.isSafeInteger(x)&&x>0;
const labels=['추가매수 검토 조건','보유 검토 조건','비중축소·손절 재검토','현재 분석 기준'];
const identity=(id,c)=>typeof id==='string'&&(c==='KRW'?/^KR:[A-Z0-9._-]{1,24}:\d{6}$/.test(id):c==='USD'&&/^US:[A-Z0-9._-]{1,24}:[A-Z][A-Z0-9.-]{0,14}$/.test(id));
export function projectHoldingReview(v,now,revision){
 try{
  if(v?.source!=='actual'||v.revision!==revision||!/^[a-f0-9]{64}$/.test(revision)||!stamp(v.asOf)||!stamp(v.expiresAt)||v.asOf>now||v.expiresAt<=now||v.expiresAt<=v.asOf||!Number.isSafeInteger(v.total)||v.total<0||v.total>2000||!Array.isArray(v.items)||v.items.length!==Math.min(v.total,100))return null;
  const seen=new Set();const items=v.items.map(h=>{
   if(!identity(h.listingId,h.currency)||seen.has(h.listingId)||!Array.isArray(h.conditions)||!(h.conditions.length===1&&h.conditions[0]?.label==='검토 보류'||h.conditions.length===4&&h.conditions.every((c,i)=>c?.label===labels[i])))throw Error('HOLDING');
   seen.add(h.listingId);return {listingId:h.listingId,currency:h.currency,conditions:h.conditions.map(c=>{if(typeof c.text!=='string'||!c.text.length||c.text.length>400||/[\x00-\x1f<>]/.test(c.text))throw Error('CONDITION');return {label:c.label,text:c.text}})};
  });
  return {source:'actual',revision,asOf:v.asOf,expiresAt:v.expiresAt,total:v.total,items};
 }catch{return null;}
}
