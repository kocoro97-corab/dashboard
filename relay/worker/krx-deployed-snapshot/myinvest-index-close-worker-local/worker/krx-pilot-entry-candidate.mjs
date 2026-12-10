// Two verified KRX closes only. Existing relay fetch and named exports stay intact.
import active from '../../active-worker-1fd5de3a.mjs';
export * from '../../active-worker-1fd5de3a.mjs';
import {composeKrxCloseRelay} from './krx-close-relay-entry.mjs';
import {createKrxPilotHost} from './krx-pilot-host.mjs';

export function readDeploymentInputs(env) {
 try {
  if (env?.MYINVEST_KRX_PERIODIC_MODE !== 'verified-krx-free-v1' ||
      env.MYINVEST_KRX_ONE_SHOT_JSON != null ||
      typeof env.MYINVEST_KRX_PILOT_POLICY_JSON !== 'string' ||
      env.MYINVEST_KRX_PILOT_POLICY_JSON.length > 12000) return null;
  const p=JSON.parse(env.MYINVEST_KRX_PILOT_POLICY_JSON);
  if (p?.rights?.ref!=='krx-approval-20261202' || p.rights.epoch!==1 ||
      p?.budget?.platform?.mode!=='cloudflare-free-hard-cap') return null;
  return {calendar:p.calendar,rights:p.rights,budget:p.budget};
 } catch { return null; }
}
export default composeKrxCloseRelay(active,{
 buildHost:(_,env)=> {
  const input=readDeploymentInputs(env);
  return input ? createKrxPilotHost(input) : null;
 },
});
