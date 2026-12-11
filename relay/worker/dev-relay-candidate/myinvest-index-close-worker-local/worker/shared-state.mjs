// D1 optimistic shared state. Only replayable, storage-only callbacks allowed.
// Direct binding (no Sessions API) uses the primary for quota decisions.
export function createSharedState(db,{attempts=8}={}){
 if(typeof db?.prepare!=='function'||!Number.isInteger(attempts)||attempts<1||attempts>16)throw Error('STATE_CONFIG');
 const first=(sql,...args)=>db.prepare(sql).bind(...args).first();
 const validRev=r=>Number.isSafeInteger(r)&&r>=0&&r<Number.MAX_SAFE_INTEGER;
 const revision=async()=>{const r=await first('SELECT rev FROM ic6_state_clock WHERE id=1');if(!validRev(r?.rev))throw Error('STATE_CLOCK');return r.rev;};
 const key=k=>{if(typeof k!=='string'||k.length<1||k.length>512||! /^[A-Za-z0-9_.:|^/-]+$/.test(k))throw Error('STATE_KEY');return k;};
 let tail=Promise.resolve();const conflict=Symbol('state-conflict');
 async function execute(fn){for(let i=0;i<attempts;i++){
  let rev=null,changed=false;const cache=new Map(),writes=new Map();let open=true;const check=()=>{if(!open)throw Error('STATE_CLOSED');};
  let result;try{result=await fn({get:async k=>{check();key(k);if(writes.has(k))return JSON.parse(writes.get(k));if(!cache.has(k)){
   // Single statement reads both the global revision and the requested value.
   // Every distinct read must observe the same revision. No full-table scans.
   const r=await first('SELECT c.rev,s.v FROM ic6_state_clock c LEFT JOIN ic6_state s ON s.k=? WHERE c.id=1',k);if(!validRev(r?.rev))throw Error('STATE_CLOCK');if(rev!==null&&rev!==r.rev){changed=true;throw conflict;}rev=r.rev;cache.set(k,r.v===null?undefined:r.v);
  }const v=cache.get(k);return v===undefined?undefined:JSON.parse(v);},getMany:async keys=>{
   check();if(!Array.isArray(keys)||keys.length<1||keys.length>32)throw Error('STATE_KEYS');
   keys.forEach(key);const missing=[...new Set(keys)].filter(k=>!writes.has(k)&&!cache.has(k));
   if(missing.length){
    // One standard SQL statement observes one revision for every requested
    // key. Missing values are explicit and no number of provider keys can
    // inflate the size beyond this bounded list.
    const r=await first(`SELECT c.rev,(SELECT json_group_array(json_object('k',j.value,'v',s.v)) FROM json_each(?) j LEFT JOIN ic6_state s ON s.k=j.value) AS entries FROM ic6_state_clock c WHERE c.id=1`,JSON.stringify(missing));
    if(!validRev(r?.rev)||typeof r.entries!=='string')throw Error('STATE_CLOCK');if(rev!==null&&rev!==r.rev){changed=true;throw conflict;}rev=r.rev;
    const entries=JSON.parse(r.entries),expected=new Set(missing);if(!Array.isArray(entries)||entries.length!==missing.length)throw Error('STATE_BATCH_READ');
    for(const item of entries){if(!expected.delete(item.k)||!(item.v===null||typeof item.v==='string'))throw Error('STATE_BATCH_READ');cache.set(item.k,item.v===null?undefined:item.v);}
   }
   return keys.map(k=>{const v=writes.has(k)?writes.get(k):cache.get(k);return v===undefined?undefined:JSON.parse(v);});
  },put:async(k,v)=>{check();key(k);const s=JSON.stringify(v);if(typeof s!=='string'||new TextEncoder().encode(s).length>65536)throw Error('STATE_VALUE');writes.set(k,s);}});}catch(e){if(e!==conflict)throw e;}finally{open=false;}
  if(changed)continue;if(!writes.size)return result;
  // Blind writes linearize at the CAS; read/write transactions use the observed revision.
  if(rev===null)rev=await revision();const wire=JSON.stringify([...writes].map(([k,v])=>({k,v})));if(writes.size>128||new TextEncoder().encode(wire).length>262144)throw Error('STATE_BATCH_LIMIT');
  const r=await first('UPDATE ic6_state_clock SET rev=rev+1,writes=? WHERE id=1 AND rev=? RETURNING rev',wire,rev);
  if(r?.rev===rev+1)return result;if(r!==null)throw Error('STATE_COMMIT_UNKNOWN');
 }throw Error('STATE_CONTENTION');}
 return Object.freeze({transaction(fn){if(typeof fn!=='function')return Promise.reject(Error('STATE_CALLBACK'));const p=tail.then(()=>execute(fn));tail=p.catch(()=>{});return p;}});
}
