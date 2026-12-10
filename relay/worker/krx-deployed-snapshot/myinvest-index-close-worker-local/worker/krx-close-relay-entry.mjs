// Composition only: the deployed app supplies verified rights, calendar,
// current platform use and shared budget windows. No placeholder grants.
import {attachCloseScheduler} from './active-relay-close-overlay.mjs';
import {createWorkerClose} from './runtime.mjs';
import {createKrxCloseReader} from '../krx-close-read.mjs';

export function composeKrxCloseRelay(active, {buildHost, now = Date.now, fetchImpl = globalThis.fetch} = {}) {
  if (typeof buildHost !== 'function') throw TypeError('KRX_HOST_BUILDER_REQUIRED');
  return attachCloseScheduler(active, async (event, env) => {
    const host = await buildHost(event, env);
    const names = Object.keys(host?.providers ?? {});
    const routes = Object.entries(host?.routes ?? {});
    if (names.length !== 1 || names[0] !== 'krx' || routes.length !== 2 ||
        !['KR:^KS11','KR:^KQ11'].every(route =>
          Object.hasOwn(host.routes,route) && Array.isArray(host.routes[route]) &&
          host.routes[route].length === 1 && host.routes[route][0] === 'krx')) {
      return {status:'held',reason:'KRX_SCOPE'};
    }
    const getClose = createKrxCloseReader({readKey:()=>env.KRX_API_KEY,now,fetchImpl,timeoutMs:12000});
    const evidence = new Set();
    const read = async (p, signal, trace) => {
      const result = await getClose(p, signal, trace);
      if (result.status === 'observation') {
        const raw = result.raw;
        let [whole, fraction=''] = raw.closeValue.split('.');
        whole = whole.replace(/^0+(?=\d)/,'');
        fraction = fraction.replace(/0+$/,'');
        evidence.add(JSON.stringify({...raw, closeValue: whole + (fraction ? '.'+fraction : '')}));
      }
      return result;
    };
    const scheduled = createWorkerClose({host:{
      ...host,
      krxAccountAtDispatch:true,
      attest:async (raw, policy)=>evidence.has(JSON.stringify(raw)) && await host.attest(raw, policy)===true,
      providers:{krx:{windowsFor:host.providers.krx.windowsFor,read}},
    },now});
    return scheduled(event,env);
  });
}
