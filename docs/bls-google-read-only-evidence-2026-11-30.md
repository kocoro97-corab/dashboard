# Existing Google connection → BLS read-only evidence

User confirmed that the development dashboard displays “연결됨 / 읽기 전용 연결 확인”. This is user-observed consent evidence, not an independently observed BLS server read.

## What this change does

Reuses the current OAuth service, encrypted per-user account store, isolated GAS identity verification, quota gate and BLS parser/reconciler. `googleCalendarBlsEvidence` authenticates the session and permits only the SHA-256-pinned, user-confirmed official BLS URL subscription. It makes one complete read followed by one cursor-based incremental read, each capped at four pages / 2,400 rows. Failed/incomplete reads never produce a partial success. A cursor reset is reported separately from successful cursor use.

Only supported public economic event fields, hashed UIDs and provider update times are returned. Access/refresh tokens, page/sync cursors, calendar IDs and unrelated personal calendars are excluded. The verification journal is request-local memory, not a persisted event feed. Existing normal snapshots are not replaced. Google read time is not BLS freshness; upstream refresh time remains unknown. Actual future additions, modifications and cancellations still require subsequent real observations. Synthetic tests alone do not establish these live behaviors.

Node-only snapshot file validation was separated from the Worker-safe reconciler. Packaging initially caught a real `node:fs` dependency incompatibility; the split fixes that incompatibility while preserving the existing subscription module's exports.

## One owner run

`tools/calendar_bls_evidence.py --environment /home/kocoro97/myinvest-v2-fresh-private-r2`:

1. Requires successful synthetic CI for this exact clean source SHA before requesting credentials.
2. Requires current active/latest version `5687c074-e99d-4083-8473-29d1edea9915`, and exact bytes matching the existing private checkpoint.
3. Verifies the existing owner, original-reader receipt and Google read-only connection.
4. Builds the new overlay from the existing original legacy module. Does not wrap an overlay inside another overlay.
5. Uploads code with strict inheritance of every existing binding; verifies provider bytes, lineage and unchanged settings before activation.
6. Verifies preserved capabilities, Google linkage, BLS full/incremental evidence, original-reader hash and anonymous denial. Failed verification rolls back only its own version. A concurrent third-party change stops automatic recovery.
7. Logs out the temporary session and checks denial. Records a private recovery journal with no credentials or original body.

No GAS, Properties, secret, Drive, event, Pages, NH, account or order changes. Does not replay `calendar_connection_resume.py`, create keys, modify subscriptions or enable automatic publishing. OAuth token refresh, if necessary, uses the existing encrypted-account CAS mechanism.

Cloud Shell ownership and its existing private checkout are required. Codex has neither that directory nor Cloudflare credentials. Do not put credentials in chat; enter them only in the procedure's hidden prompts. A successful source CI is not runtime activation evidence.

## Verification

- Full Node suite: 1,444 passed, zero failed, synthetic.
- Related calendar/BLS subset: 94 passed, synthetic; included in full count.
- Full Python suite: 585 passed, zero failed, synthetic. New transaction tests: six passed, including rollback and concurrent-change refusal; included in that count.
- Synthetic Worker compilation/import/legacy behavior: PASS.
- Offline OAuth browser flow: PASS at 1440, 690 and 344 pixels, zero real Google/NH calls. This is not a physical Fold6 or actual login test.
- Initial sandbox runs hit local socket/child-process restrictions; permitted local reruns are recorded separately.
- Actual server full/incremental BLS read: NOT_RUN until owner procedure returns evidence.
- Automated publication / future real cancellation observation / upstream refresh SLA: not verified or activated.

No production changes. BLS direct GitHub runner collection remains blocked separately; this evidence path does not silently relocate the scheduled collector.

## Preflight HTTP rejection follow-up

Owner run stopped before upload, `BLS_PRIVATE_REQUEST_UNCONFIRMED`, deploymentAttempted false; temporary session logout passed. Independent credential-free appVersion requests reproduced Python's default request receiving HTTP 403 while the existing identified MYInvest owner client header received HTTP 200 with the read-only capability. The new tool had omitted that established User-Agent header; it now reuses it and requests JSON explicitly. This is an honest application client identifier, not browser impersonation or an access-control bypass.

HTTP status, a fixed request action, response format and allowlisted backend codes now survive the failure report. Response bodies, credentials, arbitrary provider messages and untrusted codes are not logged. Network failures, malformed JSON, excessive response size and HTTP rejections are distinguished. Full read and live incremental proof remain NOT_RUN until a successful owner run; the public capability probe is not Google authentication evidence.

Scoped regression rerun: 37 Python tests pass (12 BLS operator/transport tests plus existing connection and news preservation tests). The prior source CI at 6cd0695 passed. The earlier full Node/Python and browser evidence remains applicable to unchanged runtime modules; new-source CI runs the complete regression workflow again.
