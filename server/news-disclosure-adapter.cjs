'use strict';
// Offline normalization boundary: transport, scheduling and persistence are owned by the existing system.
const MAX_ROWS = 5000;
const PROVIDERS = Object.freeze({ NEWS: 'NAVER_NEWS', DISCLOSURE: 'DART' });
const clean = (v, max) => typeof v === 'string' && v.trim() && v.trim().length <= max && !/[\x00-\x1f\x7f]/.test(v) ? v.trim() : null;
function url(v) {
  try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password && !u.port ? u.href : null; } catch { return null; }
}
function dateOnly(v) {
  if (typeof v !== 'string' || !/^\d{8}$/.test(v)) return null;
  const d = `${v.slice(0,4)}-${v.slice(4,6)}-${v.slice(6,8)}`;
  const t = Date.parse(d+'T00:00:00Z');
  return Number.isFinite(t) && new Date(t).toISOString().slice(0,10) === d ? d : null;
}
function newsTime(v) {
  if (typeof v !== 'string' || !/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} [+-]\d{4}$/.test(v)) return null;
  const m = v.match(/^[A-Za-z]{3}, (\d{2}) ([A-Za-z]{3}) (\d{4}) (\d{2}):(\d{2}):(\d{2}) [+-](\d{2})(\d{2})$/);
  const month = String(['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(m[2])+1).padStart(2,'0');
  if (!dateOnly(m[3]+month+m[1]) || +m[4]>23 || +m[5]>59 || +m[6]>59 || +m[7]>23 || +m[8]>59) return null;
  const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
function stripHighlight(v) { return typeof v === 'string' ? v.replace(/<\/?b>/gi, '') : v; }
function normalizeNews(row) {
  const title = clean(stripHighlight(row.title), 1000), publishedAt = newsTime(row.pubDate);
  const link = url(row.originallink) || url(row.link);
  if (!title || !publishedAt || !link) return null;
  return { key: `NAVER_NEWS:${link}`, provider: PROVIDERS.NEWS, type: 'NEWS', title, url: link, publishedAt, publishedDate: null, precision: 'instant', symbol: null };
}
function normalizeDart(row) {
  const receipt = clean(row.rcept_no,14), title = clean(row.report_nm,1000), publishedDate = dateOnly(row.rcept_dt);
  const corp = clean(row.corp_code,8), symbol = clean(row.stock_code,6);
  if (!receipt || !/^\d{14}$/.test(receipt) || !title || !publishedDate || !corp || !/^\d{8}$/.test(corp)) return null;
  return { key:`DART:${receipt}`, provider:PROVIDERS.DISCLOSURE, type:'DISCLOSURE', title, url:`https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${receipt}`, publishedAt:null, publishedDate, precision:'date', symbol: symbol && /^\d{6}$/.test(symbol) ? symbol : null, corpCode:corp };
}
function normalizeBatch(provider, response) {
  if (!Object.values(PROVIDERS).includes(provider)) return { status:'UNSUPPORTED_PROVIDER', records:[], rejected:0, complete:false };
  const fail = status => ({status,records:[],rejected:0,complete:false});
  if (!response || typeof response !== 'object' || Array.isArray(response)) return fail('INVALID_RESPONSE');
  if (provider === PROVIDERS.NEWS && ('errorCode' in response || 'errorMessage' in response)) return fail('PROVIDER_ERROR');
  if (provider === PROVIDERS.DISCLOSURE && response.status === '013') return {status:'EMPTY',records:[],rejected:0,complete:false};
  if (provider === PROVIDERS.DISCLOSURE && response.status !== '000') return fail('PROVIDER_ERROR');
  const rows = provider === PROVIDERS.NEWS ? response.items : response.list;
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) return fail('INVALID_RESPONSE');
  const unique = new Map(), quarantined = new Set(); let rejected=0, duplicate=0, conflict=0;
  for (const row of rows) {
    const record = row && typeof row === 'object' && !Array.isArray(row) ? (provider === PROVIDERS.NEWS ? normalizeNews(row) : normalizeDart(row)) : null;
    if (!record) { rejected++; continue; }
    if (quarantined.has(record.key)) { conflict++; continue; }
    if (unique.has(record.key)) {
      if (JSON.stringify(unique.get(record.key)) !== JSON.stringify(record)) { conflict++; unique.delete(record.key); quarantined.add(record.key); }
      else duplicate++;
      continue;
    }
    unique.set(record.key,record);
  }
  // Never assert full pagination or advance a collection watermark here.
  return {status:rejected || conflict ? 'PARTIAL' : unique.size ? 'OK' : 'EMPTY',records:[...unique.values()],rejected,duplicate,conflict,complete:false};
}
function retryAfterMs(value, nowMs) {
  if (typeof value !== 'string' || !Number.isFinite(nowMs)) return null;
  if (/^\d+$/.test(value)) { const n=Number(value)*1000; return Number.isSafeInteger(n) ? n : null; }
  if (!/^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) return null;
  const t=Date.parse(value); return Number.isFinite(t) ? Math.max(0,t-nowMs) : null;
}
module.exports = {PROVIDERS, normalizeBatch, retryAfterMs};
