'use strict';
// Offline checker for Claude-generated briefing originals (PR #85 contract v1).
// Pure functions only: no network, credentials, Sheets/Drive/GAS/Worker writes.
// Reuses the deployed viewer parser and the existing Archive body codec so the
// checker cannot drift from what the dashboard actually renders and stores.
const path = require('node:path');
const { createHash } = require('node:crypto');
const viewer = require(path.join(__dirname, '../../js/private-briefing-viewer.js'));
const codec = require(path.join(__dirname, '../../server/private-briefing/briefing-multi-contract.cjs'));

// Owner decision 2026-12-11: up to 10 charts (12 rows x 2 series each) and one
// static SVG, inside the unchanged 10,000 UTF-16 limit; charts only where data
// exists. PR #85 and the stored 07:00 prompt limits remain selectable profiles.
const BASE = { maxUtf16: 10000, targetMin: 7500, targetMax: 9000, chartRows: 12, chartSeries: 2, pieItems: 12, svgElements: 15, svgTargetChars: 700, minSourceUrls: 10 };
const PROFILES = Object.freeze({
  pr85: Object.freeze({ ...BASE, charts: 3, chartCells: 72, svgs: 1 }),
  task0700: Object.freeze({ ...BASE, charts: 6, chartCells: 144, svgs: 3 }),
  owner20261211: Object.freeze({ ...BASE, charts: 10, chartCells: 240, svgs: 1 }),
});
const DEFAULT_PROFILE = 'owner20261211';
const LIMITS = PROFILES[DEFAULT_PROFILE];
const BEGIN = 'MYINVEST_BRIEFING_BEGIN', END = 'MYINVEST_BRIEFING_END', INCOMPLETE = 'MYINVEST_GENERATION_INCOMPLETE';
const FORBIDDEN = /<(?:script|iframe|img|image|form|button|input|object|embed|foreignObject|link|style|video|audio)\b|\son[a-z]+\s*=|(?:xlink:)?href\s*=|javascript:/i;
const SVG_TAGS = /<(svg|line|rect|path|circle|polyline|polygon|g|text|title)\b/gi;
const sha256 = s => createHash('sha256').update(s, 'utf8').digest('hex');
const isDay = s => typeof s === 'string' && /^20\d\d-\d\d-\d\d$/.test(s) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const kstDay = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);

function wellFormedUnicode(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) { const n = s.charCodeAt(++i); if (!(n >= 0xdc00 && n <= 0xdfff)) return false; }
    else if (c >= 0xdc00 && c <= 0xdfff) return false;
  }
  return true;
}

function checkVisuals(body, errors, warnings, stats, LIMITS) {
  const charts = body.match(/<Chart\b[\s\S]*?\/\s*>/g) || [];
  stats.charts = charts.length; stats.chartCells = 0;
  if ((body.match(/<Chart\b/g) || []).length !== charts.length) errors.push('CHART_UNTERMINATED');
  if (charts.length > LIMITS.charts) errors.push('CHART_COUNT');
  charts.forEach((t, i) => {
    const c = viewer.parseChart(t);
    if (!c) { errors.push(`CHART_INVALID_${i + 1}`); return; }
    stats.chartCells += c.rows.length * c.series.length;
    if (c.series.length > LIMITS.chartSeries) errors.push(`CHART_SERIES_${i + 1}`);
    if (c.type === 'pie' ? c.rows.length > LIMITS.pieItems : c.rows.length > LIMITS.chartRows) errors.push(`CHART_ROWS_${i + 1}`);
  });
  // Redundant by construction (count x rows x series), kept as a defensive bound.
  if (stats.chartCells > LIMITS.chartCells) errors.push('CHART_CELLS');
  const svgs = body.match(/<svg\b[\s\S]*?<\/svg>/gi) || [];
  stats.svgs = svgs.length; stats.svgElements = 0; stats.svgChars = 0;
  if ((body.match(/<svg\b/gi) || []).length !== svgs.length) errors.push('SVG_UNTERMINATED');
  if (svgs.length > LIMITS.svgs) errors.push('SVG_COUNT');
  for (const s of svgs) {
    stats.svgElements += (s.match(SVG_TAGS) || []).length; stats.svgChars += s.length;
    // Any brace expression other than a literal number marks the SVG dynamic in the viewer.
    if (/\{/.test(s.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\{\s*-?\d+(?:\.\d+)?\s*\}/g, ''))) errors.push('SVG_DYNAMIC');
  }
  if (svgs.some(x => (x.match(SVG_TAGS) || []).length > LIMITS.svgElements)) errors.push('SVG_ELEMENTS');
  if (stats.svgChars > LIMITS.svgTargetChars) warnings.push('SVG_OVER_TARGET_CHARS');
  if (FORBIDDEN.test(body)) errors.push('FORBIDDEN_MARKUP');
  try { viewer.parse(body); } catch { errors.push('VIEWER_PARSE'); }
}

// Returns {ok, state:'published'|'incomplete'|'invalid', body, errors, warnings, stats}.
// body is the text between the markers, i.e. what the existing Archive codec stores.
function checkOriginal(text, { date, profile = DEFAULT_PROFILE } = {}) {
  const LIMITS = PROFILES[profile];
  if (!LIMITS) throw Error('UNKNOWN_PROFILE');
  const errors = [], warnings = [], stats = {};
  if (typeof text !== 'string' || !text.length) return { ok: false, state: 'invalid', errors: ['EMPTY'], warnings, stats };
  if (!wellFormedUnicode(text)) errors.push('UNICODE');
  if (!isDay(date)) errors.push('DATE');
  stats.utf16 = text.length; stats.utf8Bytes = Buffer.byteLength(text, 'utf8');
  const lines = text.split('\n');
  const count = p => lines.filter(l => l.startsWith(p)).length;
  if (text.startsWith(INCOMPLETE)) {
    if (count(BEGIN) || count(END)) errors.push('INCOMPLETE_HAS_SUCCESS_MARKER');
    if (lines[0].trim() === INCOMPLETE && lines.slice(1).join('').trim().length < 10) errors.push('INCOMPLETE_REASON_MISSING');
    return { ok: !errors.length, state: errors.length ? 'invalid' : 'incomplete', body: null, errors, warnings, stats };
  }
  if (text.includes(INCOMPLETE)) errors.push('INCOMPLETE_MARKER_MISPLACED');
  if (lines[0] !== `${BEGIN} ${date}` || lines.at(-1) !== `${END} ${date}`) errors.push('MARKER_POSITION');
  if (count(BEGIN) !== 1 || count(END) !== 1) errors.push('MARKER_COUNT');
  if (text.length > LIMITS.maxUtf16) errors.push('TOO_LONG');
  else if (text.length < LIMITS.targetMin || text.length > LIMITS.targetMax) warnings.push('OUTSIDE_TARGET_LENGTH');
  const body = lines.length > 2 ? lines.slice(1, -1).join('\n') : '';
  if (!body.trim()) errors.push('EMPTY_BODY');
  const urls = new Set(body.match(/https:\/\/[^\s)<>"'\]|]+/g) || []);
  stats.sourceUrls = urls.size;
  if (urls.size < LIMITS.minSourceUrls) errors.push('TOO_FEW_SOURCES');
  // Numbers need an as-of time; a briefing with no explicit KST/ET time is rejected.
  stats.asOfMentions = (body.match(/(?:KST|ET|EST|EDT|UTC|기준)/g) || []).length;
  if (!stats.asOfMentions) errors.push('NO_AS_OF_TIME');
  stats.unverifiedMentions = (body.match(/미확인|확인 불가|확인불가/g) || []).length;
  checkVisuals(body, errors, warnings, stats, LIMITS);
  if (!errors.length) {
    try { codec.encodeBody(body); } catch (e) { errors.push('ARCHIVE_' + e.message); }
  }
  stats.bodySha256 = body ? sha256(body) : null;
  return { ok: !errors.length, state: errors.length ? 'invalid' : 'published', body: errors.length ? null : body, errors, warnings, stats };
}

// Regular Archive row (18 columns) as PENDING, using the existing codec unchanged.
function archiveRow(body, { date, savedAtMs }) {
  if (!isDay(date) || !Number.isSafeInteger(savedAtMs) || kstDay(savedAtMs) !== date) throw Error('INVALID_ARCHIVE_METADATA');
  return [date, 'PENDING', new Date(savedAtMs).toISOString(), ...codec.encodeBody(body)];
}

// Compare what was written with what a separate read returned. Never trusts the writer's report.
function verifyReadback(expectedRow, readbackRow) {
  const same = Array.isArray(readbackRow) && readbackRow.length === expectedRow.length && readbackRow.every((v, i) => v === expectedRow[i]);
  let content = null, shaMatch = false;
  try { content = codec.decodeBody(readbackRow.slice(3)); shaMatch = sha256(content) === expectedRow[4]; } catch { /* reported below */ }
  return { rowIdentical: same, shaMatch, readbackSha256: content === null ? null : sha256(content) };
}

// v1 read response the dashboard validates (PR #85 section 2). Shape only; serving it is the reader's job.
function readPayload(body, { date, savedAtMs, dates }) {
  if (!isDay(date) || !Number.isSafeInteger(savedAtMs)) throw Error('INVALID_PAYLOAD_METADATA');
  const list = [...new Set([date, ...(dates || [])])].filter(isDay).sort().reverse().slice(0, 90);
  return { success: true, schemaVersion: 1, private: true, cacheable: false, dates: list, latestVerifiedDate: list[0],
    report: { date, content: body, contentSha256: sha256(body), origin: 'scheduled-task-archive-unverified', format: 'verbatim-text', savedAt: savedAtMs } };
}

module.exports = { LIMITS, PROFILES, DEFAULT_PROFILE, checkOriginal, archiveRow, verifyReadback, readPayload, sha256 };

if (require.main === module) {
  // Never prints the original itself; only verdicts, counts and hashes.
  const fs = require('node:fs');
  const [cmd, ...args] = process.argv.slice(2);
  const out = o => console.log(JSON.stringify(o, null, 1));
  if (cmd === 'row') {
    // row <original> <date> <savedAtMs> <rowOut.json>: checked Archive PENDING row for the connector write.
    const [file, date, savedAt, rowOut] = args;
    const r = checkOriginal(fs.readFileSync(file, 'utf8'), { date });
    if (!r.ok) { out({ ok: false, state: r.state, errors: r.errors }); process.exitCode = 1; }
    else {
      const row = archiveRow(r.body, { date, savedAtMs: Number(savedAt) });
      fs.writeFileSync(rowOut, JSON.stringify(row), { mode: 0o600 });
      out({ ok: true, date, status: row[1], savedAt: row[2], utf8Bytes: Number(row[3]), sha256: row[4], parts: Number(row[5]), warnings: r.warnings });
    }
  } else if (cmd === 'readback') {
    // readback <expectedRow.json> <readbackRow.json>: compares a separate read with what was written.
    const [a, b] = args.map(f => JSON.parse(fs.readFileSync(f, 'utf8')));
    const v = verifyReadback(a, b);
    out({ ...v, expectedSha256: a[4] }); process.exitCode = v.rowIdentical && v.shaMatch ? 0 : 1;
  } else {
    // check <original> <date> [profile]
    const [file, date, profile] = cmd === 'check' ? args : [cmd, ...args];
    const r = checkOriginal(fs.readFileSync(file, 'utf8'), { date, profile: profile || DEFAULT_PROFILE });
    out({ ok: r.ok, state: r.state, errors: r.errors, warnings: r.warnings, stats: r.stats });
    process.exitCode = r.ok ? 0 : 1;
  }
}
