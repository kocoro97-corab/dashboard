'use strict';
// Process-local advisory breaker. Only a real, authorized data read can prove
// recovery. Never creates timers, grants permission, or releases a physical slot.
const int=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
function createRecovery({now=Date.now,threshold=3,cooldownMs=300000,idleMs=3600000}={}){
 if(typeof now!=='function'||!int(threshold,1)||threshold>20||!int(cooldownMs,1)||!int(idleMs,1))throw Error('RECOVERY_CONFIG');
 const states=new Map();const state=n=>{if(!states.has(n))states.set(n,{failures:0,until:0,epoch:0,probe:false,last:null});return states.get(n);};
 function available(n){const s=state(n);return !s.probe&&now()>=s.until;}
 function begin(n,{probe=false}={}){const s=state(n);if(!available(n)||probe&&s.last!==null&&s.until===0&&now()-s.last<idleMs)return null;
  const half=s.until>0||probe;if(half){s.probe=true;s.epoch++;}const epoch=s.epoch;s.last=now();let done=false;
  return outcome=>{if(done)return;done=true;if(s.epoch!==epoch)return;if(half)s.probe=false;
   if(outcome==='valid'){s.failures=0;s.until=0;return;}
   if(outcome==='failure'||half){s.failures++;if(half||s.failures>=threshold){s.until=now()+cooldownMs;s.epoch++;}}
  };
 }
 function due(n){const s=state(n);return available(n)&&(s.until>0||s.last===null||now()-s.last>=idleMs);}
 function inspect(n){return {...state(n)};}
 return Object.freeze({available,begin,due,inspect});
}
export {createRecovery};
export default Object.freeze({createRecovery});
