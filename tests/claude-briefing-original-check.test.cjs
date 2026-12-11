'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const C = require(path.join(__dirname, '../tools/claude-briefing/briefing-original-check.cjs'));
const codec = require(path.join(__dirname, '../server/private-briefing/briefing-multi-contract.cjs'));

const D = '2026-12-11';
const chart = (rows = 3, type = 'bar') => `<Chart content={${JSON.stringify({ chartType: type, xKey: 'k', valueSuffix: '%', series: [{ dataKey: 'v', label: '등락' }], data: Array.from({ length: rows }, (_, i) => ({ k: 'A' + i, v: i - 1 })) })}} />`;
const svg = (n = 3) => `<svg viewBox="0 0 100 40">${'<rect x="1" y="1" width="10" height="10" fill="#334455" />'.repeat(n - 1)}</svg>`;
function body({ charts = 1, svgs = 1, urls = 10, pad = 7600, extra = '' } = {}) {
  const lines = ['# 투자 브리핑', 'KOSPI 2,500.00pt (2026-12-10 15:30 KST 기준, 출처 https://example.com/kospi)'];
  for (let i = 0; i < charts; i++) lines.push(chart());
  for (let i = 0; i < svgs; i++) lines.push(svg());
  for (let i = 0; i < urls; i++) lines.push(`- 뉴스 ${i} https://news.example.com/a${i}`);
  lines.push(extra);
  let b = lines.join('\n');
  while (b.length < pad) b += '\n분석 문장입니다. 미확인 항목은 미확인으로 표시합니다.';
  return b;
}
const wrap = (b, d = D) => `MYINVEST_BRIEFING_BEGIN ${d}\n${b}\nMYINVEST_BRIEFING_END ${d}`;

test('valid published original passes and body excludes markers', () => {
  const r = C.checkOriginal(wrap(body()), { date: D });
  assert.equal(r.ok, true, r.errors.join());
  assert.equal(r.state, 'published');
  assert.ok(!r.body.includes('MYINVEST_BRIEFING'));
  assert.equal(r.stats.charts, 1); assert.equal(r.stats.svgs, 1);
  assert.deepEqual(r.warnings, []);
});

test('marker position, count and date are enforced', () => {
  assert.ok(C.checkOriginal(wrap(body(), '2026-12-10'), { date: D }).errors.includes('MARKER_POSITION'));
  assert.ok(C.checkOriginal(' ' + wrap(body()), { date: D }).errors.includes('MARKER_POSITION'));
  assert.ok(C.checkOriginal(wrap(body({ extra: 'MYINVEST_BRIEFING_END ' + D })), { date: D }).errors.includes('MARKER_COUNT'));
  assert.ok(C.checkOriginal(wrap(body()), { date: '2026-02-30' }).errors.includes('DATE'));
  assert.ok(C.checkOriginal(wrap(body()) + '\n', { date: D }).errors.includes('MARKER_POSITION'));
});

test('incomplete generation is never treated as published', () => {
  const ok = C.checkOriginal('MYINVEST_GENERATION_INCOMPLETE\n웹 검색 실패: 미국 금리·VIX 조회 불가', { date: D });
  assert.equal(ok.state, 'incomplete'); assert.equal(ok.body, null);
  assert.equal(C.checkOriginal('MYINVEST_GENERATION_INCOMPLETE\n', { date: D }).ok, false);
  const mixed = C.checkOriginal('MYINVEST_GENERATION_INCOMPLETE 사유\n' + wrap(body()), { date: D });
  assert.ok(mixed.errors.includes('INCOMPLETE_HAS_SUCCESS_MARKER'));
  assert.ok(C.checkOriginal(wrap(body({ extra: 'MYINVEST_GENERATION_INCOMPLETE' })), { date: D }).errors.includes('INCOMPLETE_MARKER_MISPLACED'));
});

test('length limit is hard, target range is only a warning', () => {
  assert.ok(C.checkOriginal(wrap(body({ pad: 10100 })), { date: D }).errors.includes('TOO_LONG'));
  const short = C.checkOriginal(wrap(body({ pad: 3000 })), { date: D });
  assert.equal(short.ok, true); assert.ok(short.warnings.includes('OUTSIDE_TARGET_LENGTH'));
});

test('sources and as-of times are required', () => {
  assert.ok(C.checkOriginal(wrap(body({ urls: 5 })), { date: D }).errors.includes('TOO_FEW_SOURCES'));
  const noTime = wrap(body().replace(/KST|기준/g, ''));
  assert.ok(C.checkOriginal(noTime, { date: D }).errors.includes('NO_AS_OF_TIME'));
});

test('default owner profile: 10 charts, 1 svg, 15 elements, 10,000 limit', () => {
  assert.equal(C.DEFAULT_PROFILE, 'owner20261211');
  assert.equal(C.checkOriginal(wrap(body({ charts: 10, pad: 8000 })), { date: D }).ok, true);
  assert.ok(C.checkOriginal(wrap(body({ charts: 11, pad: 8000 })), { date: D }).errors.includes('CHART_COUNT'));
  assert.ok(C.checkOriginal(wrap(body({ svgs: 2 })), { date: D }).errors.includes('SVG_COUNT'));
  assert.ok(C.checkOriginal(wrap(body({ svgs: 0, extra: svg(16) })), { date: D }).errors.includes('SVG_ELEMENTS'));
  assert.ok(C.checkOriginal(wrap(body({ charts: 0, extra: chart(13) })), { date: D }).errors.includes('CHART_ROWS_1'));
  assert.equal(C.PROFILES.owner20261211.maxUtf16, 10000);
});

test('pr85 profile still caps at 3 charts', () => {
  assert.equal(C.checkOriginal(wrap(body({ charts: 3 })), { date: D, profile: 'pr85' }).ok, true);
  assert.ok(C.checkOriginal(wrap(body({ charts: 4 })), { date: D, profile: 'pr85' }).errors.includes('CHART_COUNT'));
});

test('task0700 profile allows 6 charts and 3 svgs but not 7', () => {
  const six = wrap(body({ charts: 6, svgs: 3, pad: 8800 }));
  assert.ok(C.checkOriginal(six, { date: D }).errors.includes('SVG_COUNT'));
  assert.equal(C.checkOriginal(six, { date: D, profile: 'task0700' }).ok, true);
  assert.ok(C.checkOriginal(wrap(body({ charts: 7 })), { date: D, profile: 'task0700' }).errors.includes('CHART_COUNT'));
  assert.throws(() => C.checkOriginal(six, { date: D, profile: 'x' }), /UNKNOWN_PROFILE/);
});

test('invalid charts, dynamic svg and active markup are rejected', () => {
  assert.ok(C.checkOriginal(wrap(body({ extra: '<Chart content={{"chartType":"bar"}} />' })), { date: D }).errors.some(e => e.startsWith('CHART_INVALID')));
  assert.ok(C.checkOriginal(wrap(body({ extra: '<Chart content={{}}' })), { date: D }).errors.includes('CHART_UNTERMINATED'));
  assert.ok(C.checkOriginal(wrap(body({ svgs: 0, extra: '<svg viewBox="0 0 9 9"><rect width={w} /></svg>' })), { date: D }).errors.includes('SVG_DYNAMIC'));
  for (const bad of ['<script>x</script>', '<img src="https://e.com/a.png">', '<svg><a href="https://e.com">x</a></svg>', '<p onclick="x">a</p>', '<iframe src="https://e.com"></iframe>'])
    assert.ok(C.checkOriginal(wrap(body({ svgs: 0, extra: bad })), { date: D }).errors.includes('FORBIDDEN_MARKUP'), bad);
});

test('broken surrogate pairs are rejected', () => {
  assert.ok(C.checkOriginal(wrap(body({ extra: '\ud83d' })), { date: D }).errors.includes('UNICODE'));
});

test('archive row round-trips through the existing codec with emoji at part boundaries', () => {
  const r = C.checkOriginal(wrap(body()), { date: D });
  const saved = Date.parse('2026-12-10T22:10:00Z');
  const row = C.archiveRow(r.body, { date: D, savedAtMs: saved });
  assert.equal(row.length, 18); assert.equal(row[1], 'PENDING');
  assert.equal(row[4], C.sha256(r.body)); assert.equal(row[3], String(Buffer.byteLength(r.body)));
  const v = C.verifyReadback(row, row.slice());
  assert.deepEqual(v, { rowIdentical: true, shaMatch: true, readbackSha256: row[4] });
  const emoji = '가'.repeat(23999) + '😀' + '나'.repeat(10);
  const er = C.archiveRow(emoji, { date: D, savedAtMs: saved });
  assert.equal(codec.decodeBody(er.slice(3)), emoji);
});

test('archive row rejects a save time from another KST day', () => {
  assert.throws(() => C.archiveRow('x', { date: D, savedAtMs: Date.parse('2026-12-11T15:00:00Z') }), /INVALID_ARCHIVE_METADATA/);
  assert.doesNotThrow(() => C.archiveRow('x', { date: D, savedAtMs: Date.parse('2026-12-10T15:00:00Z') }));
});

test('readback detects any altered cell, truncation or newline normalization', () => {
  const b = body();
  const row = C.archiveRow(b, { date: D, savedAtMs: Date.parse('2026-12-10T22:10:00Z') });
  const changed = row.slice(); changed[6] = changed[6].replace('\n', '\r\n');
  const v = C.verifyReadback(row, changed);
  assert.equal(v.rowIdentical, false); assert.equal(v.shaMatch, false);
  assert.equal(C.verifyReadback(row, row.slice(0, 17)).rowIdentical, false);
  assert.equal(C.verifyReadback(row, null).shaMatch, false);
});

test('readback of a different but self-consistent body fails the hash match', () => {
  const at = Date.parse('2026-12-10T22:10:00Z');
  const row = C.archiveRow(body(), { date: D, savedAtMs: at });
  const other = C.archiveRow(body() + '!', { date: D, savedAtMs: at });
  const v = C.verifyReadback(row, other);
  assert.equal(v.rowIdentical, false); assert.equal(v.shaMatch, false); assert.equal(v.readbackSha256, other[4]);
});

test('v1 read payload matches the PR #85 contract', () => {
  const b = body();
  const p = C.readPayload(b, { date: D, savedAtMs: 1797000000000, dates: ['2026-12-07', D, 'bad', '2026-12-04'] });
  assert.deepEqual(Object.keys(p), ['success', 'schemaVersion', 'private', 'cacheable', 'dates', 'latestVerifiedDate', 'report']);
  assert.deepEqual(p.dates, [D, '2026-12-07', '2026-12-04']);
  assert.equal(p.latestVerifiedDate, D);
  assert.equal(p.report.contentSha256, C.sha256(b));
  assert.equal(p.report.origin, 'scheduled-task-archive-unverified');
  assert.equal(p.report.format, 'verbatim-text');
  assert.equal(p.private, true); assert.equal(p.cacheable, false);
});

test('CLI row/readback never print the original and detect a changed readback', () => {
  const { execFileSync } = require('node:child_process'), fs = require('node:fs'), os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-')), cli = path.join(__dirname, '../tools/claude-briefing/briefing-original-check.cjs');
  const marker = 'UNIQUE-BODY-MARKER-7f3';
  fs.writeFileSync(path.join(dir, 'o.txt'), wrap(body({ extra: marker })));
  const r = execFileSync('node', [cli, 'row', path.join(dir, 'o.txt'), D, String(Date.parse('2026-12-10T22:10:00Z')), path.join(dir, 'row.json')], { encoding: 'utf8' });
  assert.ok(!r.includes(marker)); const meta = JSON.parse(r);
  assert.equal(meta.ok, true); assert.equal(meta.status, 'PENDING');
  const row = JSON.parse(fs.readFileSync(path.join(dir, 'row.json'), 'utf8'));
  assert.equal(row[4], meta.sha256); assert.equal((fs.statSync(path.join(dir, 'row.json')).mode & 0o777), 0o600);
  fs.writeFileSync(path.join(dir, 'same.json'), JSON.stringify(row));
  assert.equal(JSON.parse(execFileSync('node', [cli, 'readback', path.join(dir, 'row.json'), path.join(dir, 'same.json')], { encoding: 'utf8' })).shaMatch, true);
  row[6] = row[6].slice(0, -1); fs.writeFileSync(path.join(dir, 'cut.json'), JSON.stringify(row));
  assert.throws(() => execFileSync('node', [cli, 'readback', path.join(dir, 'row.json'), path.join(dir, 'cut.json')], { stdio: 'pipe' }));
  fs.writeFileSync(path.join(dir, 'bad.txt'), 'MYINVEST_GENERATION_INCOMPLETE\n검색 실패 사유 기록');
  assert.throws(() => execFileSync('node', [cli, 'row', path.join(dir, 'bad.txt'), D, '1', path.join(dir, 'x.json')], { stdio: 'pipe' }));
  assert.ok(!fs.existsSync(path.join(dir, 'x.json')));
});
