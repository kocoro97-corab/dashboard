// Counts actual D1 binding calls made by this candidate, not Cloudflare billing.
// All host DB reads during this invocation must use this wrapper as well.
export function meterQueries(db,{limit=50,tailReserve=24}={}){
 if(typeof db?.prepare!=='function'||!Number.isInteger(limit)||limit<1||limit>50||!Number.isInteger(tailReserve)||tailReserve<1||tailReserve>limit)throw Error('QUERY_METER_CONFIG');
 let used=0,blocked=0,admitted=0;const charge=()=>{if(used>=limit){blocked++;throw Error('D1_INVOCATION_BUDGET');}used++;};
 const wrap=p=>({bind:(...a)=>wrap(p.bind(...a)),first:async(...a)=>{charge();return p.first(...a);},all:async(...a)=>{charge();return p.all(...a);}});
 return Object.freeze({db:Object.freeze({prepare:q=>wrap(db.prepare(q))}),admitPhysical:()=>{if(admitted>0||used+tailReserve>limit){blocked++;return false;}admitted++;return true;},view:()=>({used,limit,blocked,admitted,tailReserve})});
}
