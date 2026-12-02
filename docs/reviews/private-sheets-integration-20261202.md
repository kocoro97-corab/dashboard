# Private briefing TXT + Sheets integration (development only)

## Provenance and preserved work

Supplied ZIP `MY-INVEST-sheets-worker-deadline-local.zip` SHA-256:
`8877c96b7e936a6b2973c15d266e74cc78b1098eb3cd12be24aed169c80a9612`.
All 15 members passed path/symlink checks and every listed integration checksum matched.
The package's three Git blob pins match source `200b4c07fa98be7a905e6b05d45835b134e3fcdc`, tree `342c0540fbfa443ef8a93fade63d3f06abe0163d`. Prepared using its existing script in a separate directory. Supplied Node 50/50 and Python 4/4 tests were reexecuted. Package document dates and statements about live execution were not treated as deployment evidence.

Work uses isolated branch `fix/private-briefing-sheets-20261202`, based on the actual development-site source, preserving coach, strategy and market modules. No market-data collection, primary Worker, D1, GAS, Sheets data, ACL or reservation changes. The existing publisher was extended only for this exact branch, requiring an unmerged Draft PR against the existing integration branch and both exact-SHA synthetic CI runs. No production branch is publishable through that extension.

## Integration

Reuses the supplied contract, reader and 25-second archive deadline. Existing GAS owner authority and server-side login binding run before the archive reader. Existing dedicated account/key and `drive.readonly` token provider are reused. Sheets API must be enabled in the existing Google project; the owner tool checks and, only if needed, enables that exact free API without changing OAuth/IAM roles.

The server-only switch is `MYINVEST_NEWS_SHEETS_ENABLED=true`; `MYINVEST_NEWS_ARCHIVE_SHEET_ID` is a secret binding. The owner tool requires its input to match the SHA-256 pin of the approved real archive. The identifier and credentials are never embedded into Pages. Wrong/malformed flags fail closed. `--disable-sheets` disables this reader independently and preserves existing keys and TXT access.

Only VERIFIED records with exact row metadata, UTF-8 length and SHA-256 are served. Numeric/formula cells, duplicates (including pending collisions), changed manifests, invalid timestamps and damaged parts fail closed. PENDING rows reserve dates without entering the visible list. The actual archive is not used for synthetic tests. A VERIFIED status/hash proves stored-byte integrity, not independently the authorship or automatic scheduled-save provenance.

Both Sheets and TXT list snapshots are reused within one authorized request. Only the selected body is downloaded. TXT snapshot selection is one-shot and never shared between requests. Shared service-token minting remains server-only. Safe diagnostics expose only a fixed API stage and HTTP status to the attested owner. No arbitrary provider bodies, IDs, credentials or cursors are exposed. Metadata `archiveStorage` distinguishes selected TXT from Sheets without exposing identifiers.

News and strategy reuse the same private renderer and raw-source hash verifier. The strategy mount refreshes the archive through its normal page-refresh lifecycle; unmount/logout destroys the reader. Past verified content shows its date and an explicit missing-today notice. No original HTML or arbitrary JS is executed. Raw original text is not normalized or placed in persistent browser storage.

## Existing Worker upgrade / recovery

`tools/upgrade_private_sheets_reader.py --environment OWNER_PRIVATE_ENV`:

- Requires clean source and green exact-SHA synthetic push CI before hidden prompts.
- Reads only the existing private-reader script. Requires its reviewed modules, role, isolated flags, namespace, logging-off state and existing secret bindings.
- Refuses unrelated pending versions or code. Inherits every old binding; changes only the opt-in flag and approved archive-ID secret through the candidate version. No key create/rotate/retrieve and no secret-management write API.
- Checks owner login and the existing 2026-11-27 recovered TXT bytes/hash before upload; that recovered file is never claimed as an automatic-save success.
- Verifies uploaded module bytes and lineage. Cloudflare may expose pending-version bindings in settings: the two reviewed overrides are permitted at that point; unrelated setting changes still stop activation.
- Activates only its own candidate, checks the combined list/selected original, existing TXT hash, isolation capabilities and logout denial. Failed checks restore the previous version only if no third-party changes intervened. A private recovery journal records metadata, never report bodies or credentials.
- Reports actual selected storage, date, bytes, hash and elapsed read time. If no Sheets report exists, Sheets original verification stays NOT_RUN even when its API/list succeeds. General-member live verification and scheduled-save evidence remain separate.

Current Codex Cloud has no bound Cloudflare credential or owner Cloud Shell private directory. The deployment procedure therefore needs one execution in that existing owner environment; it never requests secrets in chat. Pages can be built/published here with existing GitHub authorization. Do not run the older provisioning tool for this upgrade; its module-packaging helper is reused, not its key/project creation procedure.

## Validation

- Supplied isolated Node tests: 50 PASS; supplied Python preparation tests: 4 PASS.
- Integrated reader/Worker suite: 57 PASS, synthetic (the supplied 50 plus 7 integration/snapshot tests).
- Full local Node regression: 2,110 PASS / 0 FAIL; full Python: 553 PASS / 0 FAIL.
- Last safe-diagnostic cleanup: integrated 57 and operator 15 rerun PASS.
- Headless Chromium: news→strategy→home→strategy→logout at 1440/690/344 px, same raw hash, no horizontal overflow, missing-today notice and data cleanup PASS. These are simulated viewports, not a physical Fold6.
- Existing component visualization: 369/905/1440 px PASS, static charts/tables and malicious-markup rejection, no external page requests.
- Existing packaging and minimal-window test harness failures were fixed and regression suites rerun. Initial failed runs remain in external evidence logs.
- Live preflight: actual archive structure/header/owner-viewer ACL matched, with no stored index rows at inspection; this was connected-user OAuth, not service-account verification. Live Pages marker matched base `200b4c0`; private Worker capability and anonymous denial passed. No Sheets bytes or full scheduled briefing were fabricated.

## Capacity, concurrency and cost

The current header + 90 rows remains unchanged. Nothing is deleted or overwritten. At capacity, the reader fails closed rather than silently dropping history or conflicting dates. Expansion plan: keep existing Archive immutable and add explicitly configured yearly/monthly archive tabs in the same spreadsheet; use a bounded date→tab/row manifest and read only the selected row. A future compatible reader change and reviewed writer migration are required before increasing capacity; merely resizing this fixed-grid sheet will correctly fail validation. No new paid service is needed. No automatic expansion/retention job is enabled here.

Manifest and body readback are checked for changes, but Google/Drive cross-store reads are not atomic. A single trusted writer must reserve dates across TXT/Sheets and keep VERIFIED rows immutable. Do not treat absence of a file as a cancellation or automatically switch away from a failed configured source.

The deadline is 25 seconds for archive retrieval only; preceding GAS authentication/queue time is separate. Request counts from package tests are synthetic and do not establish live latency, free-tier usage or future Google refresh behavior. Google API and Cloudflare quotas still apply; no unlimited retry or perpetual polling was added.

## Completion accounting

Worker version, Sheets service-account live result, real stored-original hash, Pages published SHA and final CI links must be supplied from completed runs, not inferred from these local tests. Automatic 07:00 full-report storage remains a separate live requirement and the existing reservation is not modified by this change.

## Publication expiry regression follow-up

The first Pages attempt stopped before any push: `DEV_PUBLIC_DATA_OVERLAY_UNVERIFIED`. Reproduction against pinned dev-pages `f276868` identified `ACTIVE_CALENDAR_WOULD_BE_DROPPED`: the normal export converted the existing Nov-30 BLS snapshot (102 events) to an empty unavailable file after its 48-hour validity expired.

The Sheets branch's frontend-only export now explicitly permits preserving that previously published BLS file only after full structural/privacy validation at its original observation time. Its bytes and retrieval time remain unchanged; export status is EXPIRED (or the previous FAILED collection status), and the unchanged runtime validator still rejects it as fresh. Private fields, corrupt rows and future timestamps are not admitted. This is limited to the exact Sheets development branch and pinned public-data overlay; it does not change the BLS collector, the market-data Worker, ordinary exports or runtime freshness rules. All five prior raw calendar files remain preserved. Three additional regressions and the actual pinned-data artifact gates passed; Push/PR CI is rerun for this follow-up commit.
