// Add the isolated KRX scheduler to the approved relay without rewriting HTTP
// routing/auth, Calendar or RelayGate. Caller must supply the verified runtime.
export function attachCloseScheduler(activeRelay, runClose) {
  if (!activeRelay || typeof activeRelay.fetch !== 'function' ||
      Reflect.has(activeRelay, 'scheduled') || typeof runClose !== 'function') {
    throw new TypeError('ACTIVE_RELAY_CLOSE_CONTRACT');
  }
  const descriptors = Object.getOwnPropertyDescriptors(activeRelay);
  return Object.freeze(Object.create(Object.getPrototypeOf(activeRelay), {
    ...descriptors,
    scheduled: {
      enumerable: true,
      value: async (event, env) => {
        if (env?.MYINVEST_INDEX_CLOSE_ENABLED !== 'true') return {status:'disabled'};
        if (event?.cron !== '*/5 * * * *' || !Number.isSafeInteger(event.scheduledTime) ||
            typeof env.MARKET_D1?.prepare !== 'function' ||
            typeof env.KRX_API_KEY !== 'string' || !/^[!-~]{1,256}$/.test(env.KRX_API_KEY)) {
          return {status:'held'};
        }
        // The existing runtime owns per-market authorization, lease and quota
        // gates. Never create an HTTP route or a client-visible secret here.
        return runClose(event, env);
      }
    }
  }));
}
