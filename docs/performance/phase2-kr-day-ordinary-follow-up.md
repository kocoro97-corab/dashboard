# Phase 2 fourth-candidate follow-up: KR 1-day Naver display reuse

Scope: the actual packaged development dashboard's Korea one-day sector and theme views. This does not deploy, change production behavior, enable any new data source, change the investment formulas, or certify an exchange close.

- Two separate same-origin IndexedDB display-only slots (industry and theme, max 256 KiB each), outside the canonical OHLCV entry/rate budget. Existing verified storage and rollback remain unaffected. Cross-tab conditional writes require a newer request start and nondecreasing receive time.
- Reuse only with a signed-in, public-connected development shell; KR clock/day bucket and the approved one-minute TTL must match. Age is based on the original request start, with the actual receive time shown. A market clock bucket is not holiday/close proof. Refresh bypasses disk and expiry falls back to the same network path. A hash detects accidental corruption and is not provider authenticity or protection from same-origin code.
- The sector list must fully parse with matching provider total. The theme candidate list must match the recognized public schema; all participating constituent requests must complete, and normalization rejects invalid/duplicate identities or inconsistent aggregates. New partial/unknown data are not saved; the old network display remains available when appropriate. Returning to a swing analysis uses the normal source, not stale day display as its selection input.
- Read-back projects only public data used for display. Current quote fields from the persisted theme overview are intentionally absent from its member details, with no link to personal accounts. The app does not globally publish restored rankings or use them to feed strategy; selecting a stock still uses the existing independently verified stock path.
- Synthetic packaging and execution:
  `python tests/browser_phase2_kr_day.py --chromium /path/to/chromium`
  The report distinguishes Naver relay actions/fixture footprints, local restores, total relay actions, chart actions, display timing and real provider requests (zero in the isolated fixture). Scope is list/overview render, not clicking member detail, background benchmark jobs, or authenticated application setup.
- This follow-up does not implement canonical 401st-bar retention, true vendor delta/change proofs, or real-device/market performance verification.

## Browser return without a full reload

The signed-in development KR day overview checks expiry when the tab becomes visible, or when a persisted history page is shown. Still-valid results require no requests. Expired data keep their original receipt and immediately show that a refresh is pending; repeating return signals while a refresh is in flight does not create a second request. Hidden/signed-out/expired sessions and non-overview flows do not start this refresh. There is no polling timer or change to the global login checks.

`python tests/browser_phase2_kr_day_resume.py --chromium /path/to/chromium` verifies the application callbacks at receipt age 59 s (0 Naver reads) and 61 s (one normal theme or industry refresh), repeated events, as well as ordinary history return and backing out after logout. The synthetic callbacks are not proof of actual freezing or history document reuse. The tested headless browser reported BackForwardCacheDisabledForDelegate for the native history returns even after removing the Playwright launch switch. Real browser BFCache and Fold6 behavior remain unverified. No live account or provider is contacted.
