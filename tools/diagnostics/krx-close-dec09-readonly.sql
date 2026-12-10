-- Existing development MARKET_D1 only. Read-only evidence; no source fetches.
WITH
 expected(id,series,basis) AS (
  VALUES ('^KS11','kospi_dd_trd','INDEX:KOSPI'),('^KQ11','kosdaq_dd_trd','INDEX:KOSDAQ')
 ), targets AS (
  SELECT *,json_array('KR',id,'2026-12-09','REGULAR_CLOSE') AS k FROM expected
 ), decoded AS (
  SELECT t.*,j.state AS job_state,j.attempt AS job_attempt,j.fence AS job_fence,
   h.rev,v.fence AS write_fence,v.economic,v.evidence,
   CASE WHEN json_valid(v.record) THEN v.record END AS doc,v.k AS version_key,
   r.scope AS display_scope,r.display,r.valid_until,
   CASE WHEN json_valid(o.v) THEN CASE WHEN json_type(o.v)='array' THEN o.v ELSE '[]' END ELSE '[]' END AS observations
  FROM targets t
  LEFT JOIN ic5_jobs j ON j.k=t.k
  LEFT JOIN ic5_heads h ON h.k=t.k
  LEFT JOIN ic5_versions v ON v.k=h.k AND v.rev=h.rev
  LEFT JOIN ic5_rights r ON r.scope=v.scope AND r.epoch=v.epoch
  LEFT JOIN ic6_state o ON o.k='index-close-observation-v1:krx:KR:'||t.id
 ), checked AS (
  SELECT d.*,(SELECT x.value FROM json_each(d.observations) x
    WHERE CASE WHEN x.type='object' THEN json_extract(x.value,'$.day') END='2026-12-09' LIMIT 1) AS tick
  FROM decoded d
 )
SELECT id AS index_id,'2026-12-09' AS trading_day,job_state,job_attempt,
 json_extract(tick,'$.collectionEvidence.fetchInvoked') AS fetch_observed,
 json_extract(tick,'$.collectionEvidence.httpResponse') AS response_observed,
 json_extract(tick,'$.collectionEvidence.validatedResponse') AS validation_observed,
 json_extract(tick,'$.collectionEvidence.stored') AS stored_observed,
 rev AS revision,json_extract(doc,'$.closeAt') AS observed_at_ms,
 json_extract(doc,'$.receivedAt') AS received_at_ms,
 CASE
  WHEN rev IS NULL THEN 'NO_PUBLISHED_HEAD'
  WHEN version_key IS NULL OR job_state IS NOT 'complete' OR job_fence IS NOT write_fence THEN 'HEAD_NOT_LINKED'
  WHEN doc IS NULL OR json_extract(doc,'$.market') IS NOT 'KR'
    OR json_extract(doc,'$.indexId') IS NOT id OR json_extract(doc,'$.tradingDay') IS NOT '2026-12-09'
    OR json_extract(doc,'$.session') IS NOT 'REGULAR_CLOSE' OR json_extract(doc,'$.unit') IS NOT 'INDEX_POINTS'
    OR json_extract(doc,'$.provider') IS NOT 'krx' OR json_extract(doc,'$.originalSource') IS NOT 'KRX'
    OR json_extract(doc,'$.sourceSeriesId') IS NOT series OR json_extract(doc,'$.basis') IS NOT basis
    OR COALESCE(CAST(json_extract(doc,'$.closeValue') AS REAL),0)<=0
    OR length(COALESCE(evidence,''))<>64 OR json_extract(doc,'$.evidenceHash') IS NOT evidence
    OR length(COALESCE(economic,''))<>64 OR json_extract(doc,'$.economicHash') IS NOT economic THEN 'CONTRACT_MISMATCH'
  WHEN display_scope IS NULL OR display IS NOT 1 OR valid_until IS NULL
    OR valid_until<=unixepoch('now')*1000 THEN 'DISPLAY_HELD'
  ELSE 'LINKED_METADATA_ONLY'
 END AS storage_readback
FROM checked ORDER BY id;
