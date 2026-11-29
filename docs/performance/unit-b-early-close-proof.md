# Unit B: close reuse across NYSE early close and DST

A saved U.S. sector display must match the last expected NYSE core session
date/close. Reuse now also requires that its actual local bar timestamp is
inside the matching core window and its receipt was no earlier than five
minutes after the close. The five-minute threshold is the existing provider
observation settlement gate; it does not certify price corrections or final
OHLCV. Earlier receipts, incorrect clocks, missing evidence or unsupported
calendars retain the original request path. No market decision for Korea,
other venues, or overnight data changes.

The pinned schedule is based on the [NYSE published calendar and core
hours](https://www.nyse.com/trade/hours-calendars). Node tests cross six
separate before/after DST, normal close and early-close examples, including
November 27, 2026 and July 3, 2028. Using the New York local clock keeps
day/time comparisons away from hardcoded UTC offsets.

On the packaged synthetic browser the valid 13:00 close snapshot was
restored over the weekend with zero calls. A fixture carrying the same
date and clock but a receipt one millisecond before the five-minute threshold
previously suppressed all 12 U.S. industry reads; the candidate refuses the
snapshot and issues the ordinary 12 verification requests instead.

Run `node --test tests/sector-closed-preview-v1.test.cjs` and
`python tests/browser_unit_b_early_close_proof.py --chromium /path/to/chromium`.
No provider authentication, deployment, or final price approval is involved.
