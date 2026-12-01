/* Phase 2 dependency and recovery decisions. No I/O. */
(function(root){
'use strict';
const token = value => typeof value === 'string' && /^[A-Za-z0-9._:^=-]{1,96}$/.test(value);
const periods = new Set([1, 5, 20, 60]);
const markets = new Set(['KR', 'US']);
const groups = new Set(['industry', 'theme']);
const kinds = new Set(['series', 'benchmark', 'membership', 'analysis']);
const key = (...parts) => JSON.stringify(parts);
function assert(valid, message) {
 if (!valid) throw new TypeError(message);
}
function analysisKey(spec) {
 assert(spec && markets.has(spec.market) && groups.has(spec.group) &&
  token(spec.id) && spec.id.length <= 87 && token(spec.scope) && periods.has(spec.period), 'INVALID_ANALYSIS_SCOPE');
 return key(spec.market, spec.group, spec.id, spec.scope, spec.period);
}
function dependencyKey({market, kind, id, scope, period} = {}) {
 assert(markets.has(market) && kinds.has(kind) && token(id) && token(scope), 'INVALID_DEPENDENCY');
 const windowed = kind === 'series' || kind === 'benchmark';
 assert(windowed ? periods.has(period) : period === undefined, 'INVALID_DEPENDENCY_PERIOD');
 return windowed ? key(market, kind, id, scope, period) : key(market, kind, id, scope);
}
function dependencies(spec) {
 const {market, group, id, scope, period, benchmark, formula, members} = spec;
 const dep = (kind, depId, window) => dependencyKey({market,kind,id:depId,scope,period:window});
 assert(Array.isArray(members) && members.length > 0 && Array.from(members).every(token) &&
  new Set(members).size === members.length, 'INVALID_MEMBER_SET');
 return {
  benchmark: dep('benchmark', benchmark, period),
  membership: dep('membership', keyForGroup(group, id)),
  formula: dep('analysis', formula),
  rows: members.map(symbol => [symbol, dep('series', symbol, period)])
 };
}
function keyForGroup(group, id) {
 // Two fields remain injective even when the id itself contains punctuation.
 return group + ':' + id;
}
function buildIndex(specs) {
 const byInput = new Map();
 const analyses = new Set();
 for (const spec of specs) {
  const target = analysisKey(spec);
  assert(!analyses.has(target), 'DUPLICATE_ANALYSIS_SCOPE');
  analyses.add(target);
  const {benchmark,membership,formula,rows} = dependencies(spec);
  for (const id of [benchmark,membership,formula,...rows.map(([,dep])=>dep)]) {
   if (!byInput.has(id)) byInput.set(id, new Set());
   byInput.get(id).add(target);
  }
 }
 // A caller must supply accepted authoritative changes, not provider arrival times.
 return Object.freeze({
  impacted(changes) {
   const result = new Set();
   for (const {input, before, after} of changes) {
    const id = dependencyKey(input);
    assert((before === null || token(before)) && (after === null || token(after)), 'INVALID_REVISION');
    if (before !== after) for (const target of byInput.get(id) || []) result.add(target);
   }
   return [...result].sort();
  }
 });
}
// Map admitted daily corrections to the exact trading dates and fields used
// by each window. Inexact/unavailable lineage is conservative, never a hit.
function projectDailyChanges({market,id,scope,kind,windows,revisionDecision}={}){
 if(!['series','benchmark'].includes(kind)||!Array.isArray(windows))throw TypeError('INVALID_WINDOW_LINEAGE');
 if(!revisionDecision?.commit||revisionDecision.status==='metadata-only')return [];
 const affected=[];
 for(const window of windows){
  const {period,dates,fields,precise}=window;
  const input={market,id,scope,kind,period};
  dependencyKey(input);
  const exact=precise===true&&Array.isArray(dates)&&dates.length&&
   Array.from(dates).every(x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x))&&Array.isArray(fields)&&fields.length&&
   Array.from(fields).every(x=>['open','high','low','close','volume'].includes(x));
  // A first newly finalized date changes the right edge of each moving
  // window for this series or benchmark, even if not in its old lineage.
  const movingAppend=window.rolling!==false&&revisionDecision.changes.some(x=>x.kind==='append'&&
   (!exact||x.day>dates.reduce((max,day)=>day>max?day:max,'')));
  if(revisionDecision.basisChanged||movingAppend||!exact||revisionDecision.changes.some(change=>
    dates.includes(change.day)&&change.fields.some(field=>fields.includes(field))))affected.push(input);
 }
 return affected;
}
function planRecovery(spec, previous, observed, {cancelled=false}={}) {
 const target = analysisKey(spec);
 const {benchmark,membership,formula,rows} = dependencies(spec);
 assert(observed instanceof Map, 'INVALID_OBSERVATIONS');
 assert(token(spec.membershipRevision), 'UNVERSIONED_MEMBER_SET');
 const revision = id => {
  const entry = observed.get(id);
  return entry?.status === 'verified' && token(entry.revision) ? entry.revision : null;
 };
 const retained = new Map(previous?.key === target && previous.rows instanceof Map ? previous.rows : []);
 const shared = [membership, benchmark, formula];
 const membershipMatches = revision(membership) === spec.membershipRevision;
 const allSharedReady = membershipMatches && shared.every(id => revision(id) !== null);
 const fetch = new Set();
 const calculate = [], fresh = [], previousOnly = [], unavailable = [];
 if (revision(membership) === null) fetch.add(membership);
 if (revision(benchmark) === null) fetch.add(benchmark);
 for (const [symbol, rowDep] of rows) {
  const ids = [...shared,rowDep];
  const old = retained.get(symbol);
  const isVerified = old?.verified === true && token(old.resultId) &&
   Array.isArray(old.inputs) && old.inputs.length === ids.length &&
   Array.from(old.inputs).every(input=>input && typeof input.id === 'string' && token(input.revision));
  const currentInputRevisions = ids.map(revision);
  const canCompute = allSharedReady && currentInputRevisions[3] !== null;
  if (canCompute && isVerified && currentInputRevisions.every((v,i) =>
      ids[i] === old.inputs[i].id && v === old.inputs[i].revision)) {
   fresh.push(symbol);
   continue;
  }
  if (isVerified) previousOnly.push(symbol);
  else unavailable.push(symbol);
  if (canCompute) calculate.push({symbol, inputs:ids.map((id,i)=>({id,revision:currentInputRevisions[i]}))});
  if (membershipMatches && currentInputRevisions[3] === null) fetch.add(rowDep);
 }
 const status = cancelled?'cancelled':fresh.length === rows.length ? 'ready' :
  fresh.length ? 'partial' : previousOnly.length ? 'stale' : 'failed';
 return {key:target,status,fresh,previousOnly,unavailable,fetch:cancelled?[]:[...fetch].sort(),calculate:cancelled?[]:calculate,
  mayCommitComplete:status==='ready'&&fresh.length>0,
  reloadMembership:revision(membership) !== null && !membershipMatches,
  formulaUnavailable:revision(formula) === null};
}
// Call immediately before the synchronous commit with the current accepted inputs.
function isCurrentJob(spec, observed, job) {
 if (job?.key !== analysisKey(spec)) return false;
 const current = planRecovery(spec,null,observed).calculate.find(row=>row.symbol === job.symbol);
 return Boolean(current && Array.isArray(job.inputs) && job.inputs.length === current.inputs.length &&
  current.inputs.every((input,i)=>input.id === job.inputs[i]?.id && input.revision === job.inputs[i]?.revision));
}
const api=Object.freeze({analysisKey,dependencyKey,buildIndex,planRecovery,isCurrentJob,projectDailyChanges});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestPublicAnalysisDependencyV1=api;
})(globalThis);
