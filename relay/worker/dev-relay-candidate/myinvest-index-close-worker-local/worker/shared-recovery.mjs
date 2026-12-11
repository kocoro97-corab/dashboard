// Persistent transport breaker across isolates. Half-open claim expires; no extra probes.
export function createSharedRecovery(storage,{now=Date.now,threshold=3,cooldownMs=300000,probeLeaseMs=30000}={}){
 if(typeof storage?.transaction!=='function'||![threshold,cooldownMs,probeLeaseMs].every(x=>Number.isSafeInteger(x)&&x>0))throw Error('RECOVERY_CONFIG');
 const key=n=>{if(!/^[A-Za-z0-9_-]{1,48}$/.test(n))throw Error('RECOVERY_PROVIDER');return 'ic6-recovery:'+n;};
 const decode=value=>{const s=value??{epoch:0,failures:0,until:0,probeUntil:0};if(!['epoch','failures','until','probeUntil'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0))throw Error('RECOVERY_CORRUPT');return s;};
 const read=async(tx,k)=>decode(await tx.get(k));
 return Object.freeze({async begin(n,{checkProviderLimit=false}={}){const k=key(n);const claim=await storage.transaction(async tx=>{
 const rk='index-close-retry-v1:'+n;
 const [value,retryAt]=checkProviderLimit?(typeof tx.getMany==='function'?await tx.getMany([k,rk]):[await tx.get(k),await tx.get(rk)]):[await tx.get(k),undefined];
 const s=decode(value),t=now();
 if(retryAt!==undefined&&(!Number.isSafeInteger(retryAt)||retryAt<0||t<retryAt))return null;
 if(t<s.until||t<s.probeUntil)return null;const half=s.until>0;if(half){s.epoch++;s.probeUntil=t+probeLeaseMs;await tx.put(k,s);}return {epoch:s.epoch,half};});if(!claim)return null;let done=false;return async outcome=>{if(done)return;done=true;await storage.transaction(async tx=>{const s=await read(tx,k);if(s.epoch!==claim.epoch)return;if(!claim.half&&(outcome!=='failure'&&outcome!=='valid'||outcome==='valid'&&s.failures===0&&s.until===0))return;if(claim.half){s.probeUntil=0;s.epoch++;}if(outcome==='valid'){s.failures=0;s.until=0;}else if(outcome==='failure'){s.failures++;if(claim.half||s.failures>=threshold){s.until=now()+cooldownMs;if(!claim.half)s.epoch++;}}else if(claim.half){s.until=now()+cooldownMs;}await tx.put(k,s);});};},inspect:n=>storage.transaction(tx=>read(tx,key(n)))});
}
