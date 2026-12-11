// Isolated provider adapter candidate. Do not register until the KRX sample
// and approved live response have confirmed the fixture contract. The existing
// router must authorize and reserve the shared physical-call budget before read.
const SOURCE = Object.freeze({
  '^KS11': ['KOSPI', 'kospi_dd_trd', '코스피'],
  '^KQ11': ['KOSDAQ', 'kosdaq_dd_trd', '코스닥'],
});
const EXACT = ['market','indexId','tradingDay','session','basis','closeAt','scheduleVersion','provider','originalSource','sourceSeriesId','rightsRef'];
const ORIGIN = 'https://data-dbg.krx.co.kr';
const MAX_BYTES = 128 * 1024;
const token = v => typeof v === 'string' && /^[A-Za-z0-9._:^/-]{1,128}$/.test(v);
const time = Number.isSafeInteger;
const transport = (stage,httpStatus=null) => ({status:'transport-error',diagnostic:{stage,httpStatus}});

async function readBytes(response) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('KRX_NO_BODY');
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if ((total += value.byteLength) > MAX_BYTES) throw Error('KRX_BODY_TOO_LARGE');
      chunks.push(value);
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  for (let i=0, at=0;i<chunks.length;at+=chunks[i++].length) bytes.set(chunks[i], at);
  return bytes;
}

function retryAt(value, at) {
  if (!value) return undefined;
  if (/^\d{1,8}$/.test(value)) return at + Number(value)*1000;
  if (!/^[A-Z][a-z]{2}, /.test(value)) return undefined;
  const parsed = Date.parse(value);
  return time(parsed) && parsed > at ? parsed : undefined;
}

export function createKrxCloseReader({ readKey, now = Date.now, fetchImpl = globalThis.fetch, timeoutMs = 5000 } = {}) {
  if (typeof readKey !== 'function' || typeof fetchImpl !== 'function' || !time(timeoutMs) || timeoutMs < 1 || timeoutMs > 15000)
    throw Error('KRX_READ_CONFIG');

  return async function read(p, signal, onTrace) {
    const trace = { phase:'preflight', startedAt:null, stoppedAt:null, headersMs:null, bodyMs:null, validationMs:null,
      fetchInvoked:false, httpStatus:null, bodyComplete:false, validated:false, timeout:false };
    const tick=()=>performance.now(), ms=t=>Math.max(0,Math.round(tick()-t));
    let origin, headers, bodyEnd, deadline;
    try {
    const at = now();
    const series = p && Object.hasOwn(SOURCE,p.indexId) ? SOURCE[p.indexId] : null;
    if (!series || !time(at) || signal?.aborted || p.market !== 'KR' ||
        p.session !== 'REGULAR_CLOSE' || p.basis !== 'INDEX:'+series[0] ||
        p.provider !== 'krx' || p.originalSource !== 'KRX' || p.sourceSeriesId !== series[1] ||
        typeof p.tradingDay !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(p.tradingDay) ||
        !time(p.closeAt) || !time(p.dueAt) || p.dueAt < p.closeAt || p.dueAt > at ||
        !time(p.scheduleValidUntil) || p.scheduleValidUntil <= at ||
        !time(p.rightsValidUntil) || p.rightsValidUntil <= at ||
        !token(p.rightsRef) || !token(p.scheduleVersion) ||
        !['readAllowed','automationAllowed','storageAllowed','analysisAllowed'].every(k => p[k] === true))
      return {status:'denied'};
    const localDay = new Date(p.closeAt + 9 * 3600000);
    if (!Number.isFinite(localDay.valueOf()) || localDay.toISOString().slice(0,10)!==p.tradingDay)
      return {status:'denied'};

    let key;
    try { key = await readKey(); } catch { return {status:'denied'}; }
    const stillValid = t => !signal?.aborted && time(t) && t >= at &&
      t < p.rightsValidUntil && t < p.scheduleValidUntil;
    if (typeof key !== 'string' || !/^[!-~]{1,256}$/.test(key) || !stillValid(now())) return {status:'denied'};
    const url = new URL('/svc/apis/idx/'+series[1], ORIGIN);
    const requestDate = p.tradingDay.replaceAll('-','');
    url.searchParams.set('basDd',requestDate);
    let combined;
    try {
      trace.startedAt=now(); origin=tick();
      deadline = AbortSignal.timeout(timeoutMs);
      combined = signal ? AbortSignal.any([signal,deadline]) : deadline;
    } catch { return transport('signal-setup'); }
    let response, bytes;
    try {
      if(combined.aborted) return transport(deadline.aborted?'deadline':'cancelled');
      trace.phase='awaiting-headers'; trace.fetchInvoked=true;
      response = await fetchImpl(url,{method:'GET',redirect:'manual',cache:'no-store',signal:combined,
        headers:{AUTH_KEY:key,Accept:'application/json'}});
      headers=tick(); trace.headersMs=ms(origin); trace.httpStatus=response.status; trace.phase='response';
      if (response.status===429)
        return {status:'rate-limited',retryAfterAt:retryAt(response.headers.get('retry-after'),now())};
      if ([401,403].includes(response.status)) return {status:'denied'};
      if (response.status >= 500 && response.status <= 599) return transport('http-5xx',response.status);
      if (response.status!==200 || response.redirected ||
          !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??''))
        return {status:'invalid'};
      trace.phase='reading-body'; bytes = await readBytes(response);
      bodyEnd=tick(); trace.bodyMs=ms(headers); trace.bodyComplete=true;
    } catch (err) {
      if(err?.message==='KRX_BODY_TOO_LARGE')return {status:'invalid'};
      if(deadline.aborted)return transport('deadline');
      if(signal?.aborted)return transport('cancelled');
      return transport(response?'body-read':err?.name==='TypeError'?'fetch-type-error':'fetch-rejected');
    } finally {
      if (response?.body && !response.bodyUsed) void response.body.cancel().catch(()=>{});
    }

    trace.phase='validating';
    const receivedAt = now();
    if (!stillValid(receivedAt)) return {status:'denied'};
    let payload;
    try { payload = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); }
    catch { return {status:'invalid'}; }
    const rows = payload?.OutBlock_1;
    if (!Array.isArray(rows) || Object.keys(payload).length!==1 || rows.length > 512 ||
        rows.some(r => !r || r.BAS_DD !== requestDate || typeof r.IDX_NM !== 'string'))
      return {status:'invalid'};
    if (!rows.length) return {status:'not-published'};
    const matching = rows.filter(r => r.IDX_NM===series[2]);
    if (matching.length!==1) return {status:'invalid'};
    const value = matching[0].CLSPRC_IDX;
    if (typeof value!=='string' || !/^(?:\d{1,12}|\d{1,3}(?:,\d{3}){1,3})(?:\.\d{1,6})?$/.test(value) ||
        !/[1-9]/.test(value)) return {status:'invalid'};
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    const sha256 = Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('');
    if (deadline.aborted) return transport('deadline');
    if (!stillValid(now())) return {status:'denied'};
    trace.validated=true;
    return {status:'observation',raw:{
      ...Object.fromEntries(EXACT.map(k=>[k,p[k]])),
      unit:'INDEX_POINTS',closeValue:value.replaceAll(',',''),receivedAt,publishedAt:null,
      sourceRevision:null,proofRef:'krx-daily-v1:'+series[1]+':'+requestDate,sha256,
    }};
    } finally {
      if(origin!==undefined){trace.stoppedAt=now();trace.timeout=deadline?.aborted===true;if(trace.phase==='awaiting-headers')trace.headersMs=ms(origin);if(trace.phase==='reading-body')trace.bodyMs=ms(headers);if(trace.phase==='validating')trace.validationMs=ms(bodyEnd);}
      try{onTrace?.(trace);}catch{}
    }
  };
}
