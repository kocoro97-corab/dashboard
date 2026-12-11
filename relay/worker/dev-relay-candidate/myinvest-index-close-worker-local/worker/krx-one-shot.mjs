// Compose around the existing verified KRX host. No public endpoint or new
// provider. An ambiguous/failed execution consumes its slot, never refunds it.
const ids = new Set(['^KS11','^KQ11']);
const atMost = 15 * 60 * 1000;
const utcDay = 24 * 60 * 60 * 1000;
const claimSql = `INSERT OR IGNORE INTO ic7_krx_pilot_attempt(trading_day,index_id,reserved_at)
 SELECT ?,?,? WHERE ? <= CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)
 AND ? > CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)
 RETURNING index_id`;
function validDate(s) {
 if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
 const t = Date.parse(s);
 return Number.isFinite(t) && new Date(t).toISOString().slice(0,10) === s;
}
export function bindKrxOneShot(host, plan, now=Date.now) {
 if (!host || typeof host.loadDue !== 'function' || typeof host.authorizeJob !== 'function' ||
     typeof now !== 'function' || !validDate(plan?.tradingDay) ||
     !Number.isSafeInteger(plan?.startsAt) || !Number.isSafeInteger(plan?.stopsAt) ||
     plan.startsAt < 1 || plan.stopsAt <= plan.startsAt || plan.stopsAt-plan.startsAt > atMost ||
     Math.floor(plan.startsAt/utcDay) !== Math.floor((plan.stopsAt-1)/utcDay)) return null;
 const {startsAt,stopsAt,tradingDay}=plan;
 const open=t=>Number.isSafeInteger(t) && t>=startsAt && t<stopsAt;
 const allowed=j=>j?.target?.market==='KR' && j.target.tradingDay===tradingDay &&
    j.target.session==='REGULAR_CLOSE' && j.target.originalSource==='KRX' &&
    ids.has(j.target.indexId) && j.mode==='missing';
 return Object.freeze({
  ...host,
  authorizeJob:(j,t)=>open(t) && allowed(j) && host.authorizeJob(j,t)===true,
  async loadDue(market,args) {
   if (market!=='KR' || !open(now()) || typeof args?.db?.prepare!=='function') return [];
   const candidates=await host.loadDue(market,args);
   if (!Array.isArray(candidates) || candidates.length>2) return [];
   for (const j of candidates) {
    const t=now();
    if (!open(t)) return [];
    if (!allowed(j) || host.authorizeJob(j,t)!==true) continue;
    const row=await args.db.prepare(claimSql).bind(tradingDay,j.target.indexId,t,startsAt,stopsAt).first();
    if (row===null) continue;
    if (row?.index_id!==j.target.indexId) return [];
    return [j];
   }
   return [];
  },
 });
}

// Test builds must call this rather than exposing the normal scheduled host as
// fallback. The caller's verified policy/time-window checks still apply.
export function createKrxOneShotHostBuilder(buildHost, now=Date.now) {
 if (typeof buildHost !== 'function' || typeof now !== 'function') throw TypeError('PILOT_HOST_CONFIG');
 return async (event,env)=>{
  const raw=env?.MYINVEST_KRX_ONE_SHOT_JSON;
  if (typeof raw!=='string' || raw.length>256) return null;
  let plan;
  try { plan=JSON.parse(raw); } catch { return null; }
  if (!plan || typeof plan!=='object' || Object.keys(plan).sort().join(',')!=='startsAt,stopsAt,tradingDay') return null;
  return bindKrxOneShot(await buildHost(event,env),plan,now);
 };
}
