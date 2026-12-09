// Counts actual D1 binding calls, not account-wide Cloudflare billing.
// This does not change query choice or make an extra database call.
export function meterQueries(db,{limit=50,tailReserve=24,observeRows=false,allowRun=false}={}){
 if(typeof allowRun!=='boolean'||typeof db?.prepare!=='function'||!Number.isInteger(limit)||limit<1||limit>50||!Number.isInteger(tailReserve)||tailReserve<1||tailReserve>limit)throw Error('QUERY_METER_CONFIG');
 let used=0,blocked=0,admitted=0,rowsRead=0,rowsWritten=0,measured=0,unknown=0,readCalls=0,writeCalls=0;
 const charge=()=>{if(used>=limit){blocked++;throw Error('D1_INVOCATION_BUDGET');}used++;};
 const integer=n=>Number.isSafeInteger(n)&&n>=0;
 const count=result=>{
   const r=result?.meta?.rows_read,w=result?.meta?.rows_written;
   if(result?.success===false||!integer(r)||!integer(w)||!integer(rowsRead+r)||!integer(rowsWritten+w)){unknown++;return;}
   rowsRead+=r;rowsWritten+=w;measured++;
 };
 const execute=async(p,method,a)=>{
   charge();
   if(method==='run')writeCalls++;else readCalls++;
   let result;
   try{result=await p[method](...a);}catch(error){if(observeRows)unknown++;throw error;}
   if(observeRows){if(method==='first')unknown++;else count(result);}
   return result;
 };
 const wrap=p=>({bind:(...a)=>wrap(p.bind(...a)),first:(...a)=>execute(p,'first',a),all:(...a)=>execute(p,'all',a),...(allowRun?{run:(...a)=>execute(p,'run',a)}:{})});
 return Object.freeze({db:Object.freeze({prepare:q=>wrap(db.prepare(q))}),admitPhysical:()=>{if(admitted>0||used+tailReserve>limit){blocked++;return false;}admitted++;return true;},view:()=>({used,limit,blocked,admitted,tailReserve,readCalls,writeCalls,...(observeRows?{d1Rows:{rowsRead,rowsWritten,measured,unknown,complete:unknown===0&&used===measured}}:{})})});
}
