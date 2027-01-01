import {createKrxSavedCloseRead} from "./myinvest-index-close-worker-local/worker/krx-saved-close-read.mjs";
import {createKrxStockDailyRead, krxLatestCandidate} from "./myinvest-index-close-worker-local/worker/krx-stock-daily-read.mjs";
import {createKrxStockHistory} from "./myinvest-index-close-worker-local/worker/krx-stock-history.mjs";
import {createIntradayCollector} from "./myinvest-index-close-worker-local/worker/krx-intraday-collect.mjs";
import {createAlerts, storeProblem} from "./myinvest-index-close-worker-local/worker/krx-alerts.mjs";
import {createKrxEtfDaily} from "./myinvest-index-close-worker-local/worker/krx-etf-daily.mjs";
// 진단 화면 '서버 자동 수집' 표시용: 시세 값 없이 날짜·건수·상태 이름·시각만 돌려준다.
async function collectStatus(env, history) {
  const out = { etf: null, runs: {} };
  try { const e = await createKrxEtfDaily({db:env.MARKET_D1}).status(); out.etf = { days: e.days, keepDays: e.keepDays, latest: e.latest, oldest: e.oldest, skipped: e.skipped, key: e.key }; } catch {}
  try { for (const r of await history.runs()) if (r.k === "store" || r.k === "pending") { let v = r.v; if (r.k === "store") try { v = JSON.parse(r.v); } catch { v = null; } out.runs[r.k] = { v, at: r.at, okAt: r.ok_at ?? null }; } } catch {}
  try { const m = await env.MARKET_D1.prepare("SELECT (SELECT calls FROM krx_stock_daily_meter_v1 WHERE day=?1) AS krx, (SELECT calls FROM krx_etf_meter_v1 WHERE day=?1) AS etf").bind(new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)).first(); out.calls = { krx: m?.krx ?? 0, etf: m?.etf ?? 0 }; } catch {}
  return out;
}
import {createPublicSnap, createFutureClose, snapKey} from "./myinvest-index-close-worker-local/worker/public-snap.mjs";
import {createUsDaily, usDailyKey} from "./myinvest-index-close-worker-local/worker/us-daily.mjs";
import {createAiMarketBrief, egressCaller, geminiEgressOp, aiBriefGateOp, newsOp, newsCaller, outlookShape, OUTLOOK_MISSING} from "./myinvest-index-close-worker-local/worker/ai-market-brief.mjs";
import {createReview} from "./myinvest-index-close-worker-local/worker/review-notes.mjs";
import {createUsTop, usTopGateOp} from "./myinvest-index-close-worker-local/worker/us-top.mjs";
import {moveReasonsOp, reasonsCaller, withGas, dividendsShape, eventsShape, reasonsShape} from "./myinvest-index-close-worker-local/worker/move-reasons.mjs";
import { fillNews, myNewsOp, newsCallerFor, newsShape } from './myinvest-index-close-worker-local/worker/my-stock-news.mjs';
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __reExport = (target, mod, secondTarget) => (__copyProps(target, mod, "default"), secondTarget && __copyProps(secondTarget, mod, "default"));
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// ../../tmp/myinvest-calendar.ZaC0JO/source/tools/calendar-worker-node-globals.mjs
import { Buffer as Buffer2 } from "node:buffer";
var init_calendar_worker_node_globals = __esm({
  "../../tmp/myinvest-calendar.ZaC0JO/source/tools/calendar-worker-node-globals.mjs"() {
  }
});

// calendar-native:crypto
var crypto_exports = {};
import * as node_crypto_star from "node:crypto";
const KRX_SESSION_OK = new Map();
// Public market/news/KRX-close reads only: reuse a positive GAS session check for 60s in this
// isolate (keyed by token SHA-256, bounded). Login, sessionInfo, private and account reads never use it.
const hex64 = async (text) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)))), (x) => x.toString(16).padStart(2, "0")).join("");
async function memoGet(gate, keys, session = false) {
  try { const r = await gate.fetch("https://gate/memo-get", { method: "POST", body: JSON.stringify({ keys, ...(session ? { session: true } : {}) }) }); if (!r.ok) return {}; const j = await r.json(); return { ...(j.values || {}), ...(j.reuseOff === true ? { __reuseOff: true } : {}) }; } catch { return {}; }
}
async function memoPut(gate, key, ttl, value, extra = {}) {
  try { const r = await gate.fetch("https://gate/memo-put", { method: "POST", body: JSON.stringify({ key, ttl, value, ...extra }) }); return r.ok ? await r.json() : null; } catch { return null; }
}
// Logout through this relay revokes the token's public-read reuse at once, in every isolate:
// a durable "revoked" key (120s, longer than any positive entry written by a check already in
// flight) is stored in the gate before the logout reaches GAS, and the positive entry is dropped.
const PUBLIC_REVOKE_MS = 12e4;
async function publicSessionKeys(token) {
  const key = await hex64(String(token));
  return { key, skey: await hex64("public-session-v1|" + key), rkey: await hex64("public-revoked-v1|" + key) };
}
// Isolate-local revocations: used only when the gate could not store one (both attempts failed).
const PUBLIC_REVOKED_LOCAL = new Map();
async function revokePublicSession(token, gate) {
  const { key, skey, rkey } = await publicSessionKeys(token);
  KRX_SESSION_OK.delete(key);
  KRX_SESSION_OK.delete(key + "|owner");
  let r = await memoPut(gate, rkey, PUBLIC_REVOKE_MS, true, { revoke: true });
  if (r?.revoked !== true) r = await memoPut(gate, rkey, PUBLIC_REVOKE_MS, true, { revoke: true });
  const okey = await hex64("owner-session-v1|" + key);
  const forgot = (await Promise.all([skey, okey].map((k) => memoPut(gate, k, 1, null, { forget: true })))).every(Boolean);
  if (r?.revoked === true) return "ok";
  // Gate unreachable: no isolate can reuse a check without the gate, so only this isolate's own
  // record matters; keep it, and report the residual (a gate that recovers with an old positive).
  if (PUBLIC_REVOKED_LOCAL.size >= 1024) PUBLIC_REVOKED_LOCAL.clear();
  PUBLIC_REVOKED_LOCAL.set(key, Date.now() + PUBLIC_REVOKE_MS);
  return forgot ? "forgot" : "fail";
}
// owner: AI 뉴스(정기 뉴스의 전망이 섞임)는 대시보드 주인만. GAS가 소유자 계좌를 보여 주는 조건(관리자)과 같고, GAS가 정기 뉴스
// 주인 여부를 따로 알려 주면 그것까지 맞아야 한다. 재사용 키가 공개 읽기와 달라, 다른 계정의 확인 결과로는 통과하지 못한다.
// 세션은 맞지만 주인이 아니면 "NOT_OWNER"를 돌려주므로 부르는 쪽은 반드시 === true로 비교한다.
async function publicSessionOk(token, post, marks = null, shared = null, owner = false) {
  const { key: base, skey: pkey, rkey } = await publicSessionKeys(token), now = Date.now();
  const okey = await hex64("owner-session-v1|" + base), key = owner ? base + "|owner" : base, skey = owner ? okey : pkey;
  if ((PUBLIC_REVOKED_LOCAL.get(base) || 0) > now) { marks?.push("sess;desc=revoked;dur=0"); return false; }
  // A request is authorised at one point: a shared positive read without a revoke key, or a GAS
  // check whose positive entry the gate accepted. Requests authorised before a revoke complete;
  // every decision after it is refused.
  if (shared) {
    // With the shared gate there is no isolate-local reuse: every reuse also reads the revoke key.
    const v = await memoGet(shared, [skey, rkey], true);
    if (v[rkey] === true) { marks?.push("sess;desc=revoked;dur=" + (Date.now() - now)); return false; }
    if (v[skey] === true && v.__reuseOff !== true) { marks?.push("sess;desc=shared;dur=" + (Date.now() - now)); return true; }
  } else if ((KRX_SESSION_OK.get(key) || 0) > now) { marks?.push("sess;desc=hit;dur=0"); return true; }
  const t0 = Date.now(), r = await post({ action: "sessionInfo", token });
  marks?.push("sess;desc=gas;dur=" + (Date.now() - t0));
  const valid = r?.success === true && !r.mustChangePassword, own = valid && r.isAdmin === true && r.canReadPrivateBriefing !== false, ok = valid && (!owner || own);
  if (valid && !ok) return "NOT_OWNER";
  if (ok) {
    if (shared) {
      // Revoked while GAS was being asked: the gate refuses the entry, and so does this request.
      // 주인이면 이 답 하나로 두 확인(로그인, 주인)을 함께 남긴다: 주인만 쓰는 읽기가 GAS에 한 번 더 묻지 않는다.
      const put = await Promise.all((own ? [pkey, okey] : [skey]).map((k) => memoPut(shared, k, 6e4, true, { unlessRevoked: rkey })));
      if (put.some((x) => x?.refused === true)) { marks?.push("sess;desc=revoked-late;dur=0"); return false; }
    } else { if (KRX_SESSION_OK.size >= 256) KRX_SESSION_OK.clear(); for (const k of own ? [base, base + "|owner"] : [key]) KRX_SESSION_OK.set(k, now + 6e4); }
  } else KRX_SESSION_OK.delete(key);
  return ok;
}
var init_crypto = __esm({
  "calendar-native:crypto"() {
    init_calendar_worker_node_globals();
    __reExport(crypto_exports, node_crypto_star);
  }
});

// ../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-http.cjs
var require_google_calendar_http = __commonJS({
  "../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-http.cjs"(exports, module) {
    "use strict";
    init_calendar_worker_node_globals();
    var ACTIONS = /* @__PURE__ */ new Set(["googleCalendarStatus", "googleCalendarBegin", "googleCalendarList", "googleCalendarEvents", "googleCalendarRevoke"]);
    var CODES = /* @__PURE__ */ new Set(["AUTH_REQUIRED", "CALENDAR_ACCESS_DENIED", "CALENDAR_RANGE_INVALID", "GOOGLE_NOT_CONNECTED", "GOOGLE_CONNECTION_CHANGED", "GOOGLE_CALENDAR_LIMIT", "GOOGLE_EVENT_LIMIT", "GOOGLE_PAGINATION_INCOMPLETE", "OAUTH_ACCOUNT_MISMATCH", "OAUTH_STATE_REPLAY_OR_EXPIRED", "OAUTH_STATE_EXPIRED"]);
    function calendarHttp({ backend, origin, callbackPath = "/oauth/google/callback", callbackSession } = {}) {
      if (!backend?.handle || !backend?.callback || new URL(origin).protocol !== "https:") throw Error("CALENDAR_HTTP_CONFIGURATION_REQUIRED");
      const headers = { "Access-Control-Allow-Origin": origin, "Vary": "Origin", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Type": "application/json", "X-Content-Type-Options": "nosniff" };
      const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
      return async (request) => {
        const u = new URL(request.url);
        if (u.protocol !== "https:") return reply({ success: false, code: "HTTPS_REQUIRED" }, 400);
        if (request.method === "GET" && u.pathname === callbackPath) {
          if (typeof callbackSession !== "function") return reply({ success: false, code: "CALLBACK_AUTH_CONFIGURATION_REQUIRED" }, 503);
          try {
            const token = await callbackSession(request);
            await backend.callback({ state: u.searchParams.get("state"), code: u.searchParams.get("code") }, token);
            return reply({ success: true, connected: true });
          } catch {
            return reply({ success: false, code: "OAUTH_CALLBACK_REJECTED" }, 403);
          }
        }
        if (request.headers.get("Origin") !== origin || u.search) return reply({ success: false, code: "ORIGIN_OR_ROUTE_DENIED" }, 403);
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...headers, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" } });
        if (request.method !== "POST" || !["/api", callbackPath].includes(u.pathname)) return reply({ success: false, code: "ROUTE_DENIED" }, 405);
        if (!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type") || "")) return reply({ success: false, code: "JSON_REQUIRED" }, 400);
        try {
          const text = await request.text();
          if (text.length > 16384) throw Error("BODY_INVALID");
          const p = JSON.parse(text);
          if (!p || typeof p !== "object" || Array.isArray(p)) throw Error("BODY_INVALID");
          if (u.pathname === callbackPath) {
            if (Object.keys(p).some((k) => !["token", "state", "code"].includes(k))) throw Error("BODY_INVALID");
            return reply(await backend.callback({ state: p.state, code: p.code }, p.token));
          }
          if (!ACTIONS.has(p.action) || Object.keys(p).some((k) => !["action", "token", "year", "month", "calendarIds"].includes(k))) throw Error("ACTION_UNSUPPORTED");
          return reply(await backend.handle(p.action, p.token, { year: p.year, month: p.month, calendarIds: p.calendarIds }));
        } catch (e) {
          const code = CODES.has(e?.code) ? e.code : "CALENDAR_REQUEST_REJECTED";
          return reply({ success: false, code }, code === "AUTH_REQUIRED" ? 401 : 400);
        }
      };
    }
    module.exports = { calendarHttp, ACTIONS };
  }
});

// ../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-settings.cjs
var require_google_calendar_settings = __commonJS({
  "../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-settings.cjs"(exports, module) {
    "use strict";
    init_calendar_worker_node_globals();
    function calendarSettings(env = {}) {
      if (env.GOOGLE_CALENDAR_ENABLED !== "true") return null;
      const fail = () => {
        throw Error("CALENDAR_SETTINGS_INCOMPLETE");
      };
      const key = (name) => {
        const value = env[name];
        if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) return fail();
        return Buffer2.from(value, "hex");
      };
      const clientId = env.GOOGLE_CALENDAR_CLIENT_ID, clientSecret = env.GOOGLE_CALENDAR_CLIENT_SECRET;
      if (typeof clientId !== "string" || !/^[A-Za-z0-9_-]{5,200}\.apps\.googleusercontent\.com$/.test(clientId) || typeof clientSecret !== "string" || clientSecret.length < 16 || clientSecret.length > 512 || /[^\x21-\x7e]/.test(clientSecret)) return fail();
      let metadata;
      try {
        metadata = JSON.parse(env.MYINVEST_EXPECTED_METADATA);
      } catch {
        return fail();
      }
      if (!metadata || metadata.freshTestEnvironment !== true || metadata.testEnvironment !== "nh-staging" || ![metadata.scriptHash, metadata.sheetHash].every((v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v))) return fail();
      return { clientId, clientSecret, bridgeKey: key("CALENDAR_IDENTITY_BRIDGE_KEY"), encryptionKey: key("GOOGLE_CALENDAR_ENCRYPTION_KEY"), scriptHash: metadata.scriptHash, sheetHash: metadata.sheetHash };
    }
    module.exports = { calendarSettings };
  }
});

// ../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-session-authority.cjs
var require_google_calendar_session_authority = __commonJS({
  "../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-session-authority.cjs"(exports, module) {
    "use strict";
    init_calendar_worker_node_globals();
    var crypto2 = (init_crypto(), __toCommonJS(crypto_exports));
    var AUDIENCE = "myinvest-calendar-private-v1";
    var ACTION = "calendarPrivateIdentityV1";
    var fail = () => Object.assign(new Error("AUTH_REQUIRED"), { code: "AUTH_REQUIRED" });
    var hash = (value) => crypto2.createHash("sha256").update(value).digest("hex");
    var mac = (key, value) => crypto2.createHmac("sha256", key).update(value).digest("hex");
    var responseText = (r) => ["MYINVEST_CALENDAR_IDENTITY_V1", r.audience, r.scriptHash, r.sheetHash, r.subject, r.challenge, r.issuedAt, r.expiresAt].join("\n");
    function sessionAuthority({ gateway, bridgeKey, scriptHash, sheetHash, now = () => Date.now(), random = () => crypto2.randomBytes(32).toString("hex") } = {}) {
      if (!gateway || typeof gateway.verify !== "function" || typeof gateway.post !== "function" || !Buffer2.isBuffer(bridgeKey) || bridgeKey.length !== 32 || ![scriptHash, sheetHash].every((v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v))) throw Error("CALENDAR_AUTHORITY_CONFIG_REQUIRED");
      return async (token) => {
        if (typeof token !== "string" || !token || token.length > 2048 || /[\u0000-\u0020\u007f]/.test(token)) throw fail();
        try {
          const metadata = await gateway.verify();
          if (metadata?.freshTestEnvironment !== true || metadata.testEnvironment !== "nh-staging" || metadata.scriptHash !== scriptHash || metadata.sheetHash !== sheetHash) throw fail();
          const challenge = random(), issuedAt = Math.floor(now() / 1e3);
          if (!/^[a-f0-9]{64}$/.test(challenge)) throw fail();
          const proof = mac(bridgeKey, ["MYINVEST_CALENDAR_REQUEST_V1", AUDIENCE, scriptHash, sheetHash, challenge, issuedAt, hash(token)].join("\n"));
          const result = await gateway.post({ action: ACTION, token, identityAudience: AUDIENCE, identityChallenge: challenge, identityIssuedAt: issuedAt, identityProof: proof });
          const r = result?.identity, fields = ["schemaVersion", "audience", "scriptHash", "sheetHash", "subject", "challenge", "issuedAt", "expiresAt", "signature"];
          if (result?.success !== true || !r || Array.isArray(r) || Object.keys(r).length !== fields.length || Object.keys(r).some((k) => !fields.includes(k))) throw fail();
          const receivedAt = Math.floor(now() / 1e3);
          if (r.schemaVersion !== 1 || r.audience !== AUDIENCE || r.scriptHash !== scriptHash || r.sheetHash !== sheetHash || r.challenge !== challenge || !/^[a-f0-9]{64}$/.test(r.subject) || !/^[a-f0-9]{64}$/.test(r.signature) || !Number.isInteger(r.issuedAt) || !Number.isInteger(r.expiresAt) || r.issuedAt < issuedAt - 30 || r.issuedAt > receivedAt + 30 || r.expiresAt <= receivedAt || r.expiresAt - r.issuedAt !== 60) throw fail();
          const expected = Buffer2.from(mac(bridgeKey, responseText(r)), "hex"), actual = Buffer2.from(r.signature, "hex");
          if (actual.length !== expected.length || !crypto2.timingSafeEqual(actual, expected)) throw fail();
          return r.subject;
        } catch {
          throw fail();
        }
      };
    }
    module.exports = { sessionAuthority, AUDIENCE, ACTION };
  }
});

// ../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-oauth-service.cjs
var require_google_calendar_oauth_service = __commonJS({
  "../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-oauth-service.cjs"(exports, module) {
    "use strict";
    init_calendar_worker_node_globals();
    var crypto2 = (init_crypto(), __toCommonJS(crypto_exports));
    var SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
    var MAX_EVENTS = 300;
    var MAX_CALENDARS = 30;
    var STATE_TTL = 600;
    var fail = (code) => {
      const error = new Error(code);
      error.code = code;
      return error;
    };
    var hexHash = (s) => crypto2.createHash("sha256").update(s).digest("hex");
    var safeDate = (s) => {
      if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
      const d = /* @__PURE__ */ new Date(s + "T00:00:00Z");
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
    };
    var identityHash = (s) => hexHash("MYINVEST_GCAL_IDENTITY|" + s);
    var allowedId = (s) => typeof s === "string" && s.length > 0 && s.length <= 200 && /^[\w.@+#-]+$/.test(s);
    function service({ verifySession, store, google, clientId, redirectUri, secretKey, now = () => Date.now() }) {
      if (typeof verifySession !== "function" || !store || !google || typeof clientId !== "string" || !clientId.trim()) throw fail("CONFIG_INVALID");
      if (!/^https:\/\//.test(redirectUri || "")) throw fail("REDIRECT_INVALID");
      if (!Buffer2.isBuffer(secretKey) || secretKey.length !== 32) throw fail("ENCRYPTION_KEY_INVALID");
      for (const m of ["putPending", "takePending", "getAccount", "putAccount", "deleteAccount", "compareAccount"]) if (typeof store[m] !== "function") throw fail("STORE_CONTRACT_INVALID");
      for (const m of ["exchange", "refresh", "revoke", "calendars", "events"]) if (typeof google[m] !== "function") throw fail("GOOGLE_CONTRACT_INVALID");
      const encrypt = (obj) => {
        const iv = crypto2.randomBytes(12), cipher = crypto2.createCipheriv("aes-256-gcm", secretKey, iv);
        const raw = Buffer2.from(JSON.stringify(obj), "utf8"), body = Buffer2.concat([cipher.update(raw), cipher.final()]);
        return Buffer2.concat([iv, cipher.getAuthTag(), body]).toString("base64");
      };
      const decrypt = (value) => {
        if (typeof value !== "string") throw fail("STORE_INVALID");
        const raw = Buffer2.from(value, "base64");
        if (raw.length < 29) throw fail("STORE_INVALID");
        const decipher = crypto2.createDecipheriv("aes-256-gcm", secretKey, raw.subarray(0, 12));
        decipher.setAuthTag(raw.subarray(12, 28));
        return JSON.parse(Buffer2.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8"));
      };
      if (decrypt(encrypt({ privateRuntimeCheck: true })).privateRuntimeCheck !== true) throw fail("CONFIG_INVALID");
      const principal = async (token) => {
        if (typeof token !== "string" || !token) throw fail("AUTH_REQUIRED");
        const id = await verifySession(token);
        if (typeof id !== "string" || !id || id.length > 200) throw fail("AUTH_REQUIRED");
        return identityHash(id);
      };
      const checkedToken = async (user) => {
        const stored = await store.getAccount(user);
        if (!stored) throw fail("GOOGLE_NOT_CONNECTED");
        const record = decrypt(stored);
        if (record.user !== user) throw fail("GOOGLE_ACCOUNT_BINDING_INVALID");
        if (record.scope !== SCOPE || typeof record.accessToken !== "string" || typeof record.refreshToken !== "string") throw fail("GOOGLE_SCOPE_INVALID");
        if (record.expiresAt > now() + 6e4) return record.accessToken;
        const updated = await google.refresh(record.refreshToken);
        if (!updated || typeof updated.accessToken !== "string" || !Number.isFinite(updated.expiresIn) || updated.expiresIn <= 60) throw fail("GOOGLE_REFRESH_FAILED");
        if (updated.scope && updated.scope !== SCOPE) throw fail("GOOGLE_SCOPE_INVALID");
        const newRecord = { ...record, accessToken: updated.accessToken, refreshToken: updated.refreshToken || record.refreshToken, expiresAt: now() + updated.expiresIn * 1e3 };
        if (!await store.compareAccount(user, stored, encrypt(newRecord))) throw fail("GOOGLE_CONNECTION_CHANGED");
        return newRecord.accessToken;
      };
      async function begin(token) {
        const user = await principal(token), state = crypto2.randomBytes(32).toString("base64url"), verifier = crypto2.randomBytes(32).toString("base64url");
        const challenge = crypto2.createHash("sha256").update(verifier).digest("base64url");
        await store.putPending(hexHash(state), encrypt({ user, verifier, expiresAt: now() + STATE_TTL * 1e3 }), STATE_TTL);
        const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
        u.searchParams.set("client_id", clientId);
        u.searchParams.set("redirect_uri", redirectUri);
        u.searchParams.set("response_type", "code");
        u.searchParams.set("scope", SCOPE);
        u.searchParams.set("state", state);
        u.searchParams.set("code_challenge", challenge);
        u.searchParams.set("code_challenge_method", "S256");
        u.searchParams.set("access_type", "offline");
        u.searchParams.set("prompt", "consent");
        return { success: true, authorizationUrl: u.href };
      }
      async function callback({ state, code }, sessionToken) {
        const user = await principal(sessionToken);
        if (typeof state !== "string" || state.length > 256 || typeof code !== "string" || !code || code.length > 2048) throw fail("OAUTH_CALLBACK_INVALID");
        const saved = await store.takePending(hexHash(state));
        if (!saved) throw fail("OAUTH_STATE_REPLAY_OR_EXPIRED");
        const pending = decrypt(saved);
        if (pending.user !== user) throw fail("OAUTH_ACCOUNT_MISMATCH");
        if (pending.expiresAt <= now() || typeof pending.user !== "string" || typeof pending.verifier !== "string") throw fail("OAUTH_STATE_EXPIRED");
        const data = await google.exchange({ code, codeVerifier: pending.verifier, redirectUri });
        if (!data || data.scope !== SCOPE || typeof data.accessToken !== "string" || typeof data.refreshToken !== "string" || !Number.isFinite(data.expiresIn) || data.expiresIn <= 60) throw fail("OAUTH_SCOPE_OR_TOKEN_INVALID");
        await store.putAccount(pending.user, encrypt({ user: pending.user, scope: SCOPE, accessToken: data.accessToken, refreshToken: data.refreshToken, expiresAt: now() + data.expiresIn * 1e3 }));
        return { success: true };
      }
      async function status(token) {
        const user = await principal(token), stored = await store.getAccount(user);
        if (!stored) return { success: true, connected: false, readOnly: true, scopes: [] };
        const record = decrypt(stored);
        if (record.user !== user) throw fail("GOOGLE_ACCOUNT_BINDING_INVALID");
        const ok = record.scope === SCOPE;
        return { success: true, connected: ok, readOnly: ok, scopes: ok ? [SCOPE] : [] };
      }
      async function calendars(token) {
        const user = await principal(token), accessToken = await checkedToken(user);
        const raw = await google.calendars(accessToken);
        if (!Array.isArray(raw)) throw fail("GOOGLE_RESPONSE_INVALID");
        const seen = /* @__PURE__ */ new Set(), result = [];
        for (const r of raw) {
          if (!r || !allowedId(r.id) || seen.has(r.id)) continue;
          if (result.length >= MAX_CALENDARS) throw fail("GOOGLE_CALENDAR_LIMIT");
          seen.add(r.id);
          result.push({ id: r.id, name: typeof r.name === "string" ? r.name.slice(0, 70) : "\uB0B4 \uCE98\uB9B0\uB354", primary: r.primary === true });
        }
        return { success: true, calendars: result };
      }
      async function events(token, { year, month, calendarIds } = {}) {
        if (!Number.isInteger(year) || year < 2020 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12 || !Array.isArray(calendarIds) || calendarIds.length > MAX_CALENDARS || calendarIds.some((id) => !allowedId(id))) throw fail("CALENDAR_RANGE_INVALID");
        const user = await principal(token), accessToken = await checkedToken(user);
        const available = await google.calendars(accessToken);
        if (!Array.isArray(available)) throw fail("GOOGLE_RESPONSE_INVALID");
        const allowed = new Set(available.filter((c) => allowedId(c?.id)).map((c) => c.id));
        if (calendarIds.some((id) => !allowed.has(id))) throw fail("CALENDAR_ACCESS_DENIED");
        const months = String(year) + "-" + String(month).padStart(2, "0"), unique = /* @__PURE__ */ new Map();
        for (const calendarId of new Set(calendarIds)) {
          const data = await google.events(accessToken, { calendarId, year, month, maxResults: MAX_EVENTS });
          if (!Array.isArray(data)) throw fail("GOOGLE_RESPONSE_INVALID");
          for (const e of data) {
            if (!e || !allowedId(e.id) || !safeDate(e.date) || e.date.slice(0, 7) !== months || typeof e.title !== "string" || !e.title.trim()) continue;
            const key = calendarId + "|" + e.id;
            if (!unique.has(key)) {
              if (unique.size >= MAX_EVENTS) throw fail("GOOGLE_EVENT_LIMIT");
              unique.set(key, { id: e.id, date: e.date, title: e.title.trim().slice(0, 100), calendarId });
            }
          }
        }
        return { success: true, events: [...unique.values()].sort((a, b) => a.date.localeCompare(b.date)) };
      }
      async function revoke(token) {
        const user = await principal(token), stored = await store.getAccount(user);
        await store.deleteAccount(user);
        if (stored) {
          try {
            const record = decrypt(stored);
            if (record.user === user) await google.revoke(record.accessToken);
          } catch {
          }
        }
        return { success: true };
      }
      async function handle(action, token, payload = {}) {
        switch (action) {
          case "googleCalendarStatus":
            return status(token);
          case "googleCalendarBegin":
            return begin(token);
          case "googleCalendarList":
            return calendars(token);
          case "googleCalendarEvents":
            return events(token, payload);
          case "googleCalendarRevoke":
            return revoke(token);
          default:
            throw fail("ACTION_UNSUPPORTED");
        }
      }
      return Object.freeze({ handle, callback });
    }
    module.exports = { service, SCOPE };
  }
});

// ../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-google-api.cjs
var require_google_calendar_google_api = __commonJS({
  "../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-google-api.cjs"(exports, module) {
    "use strict";
    init_calendar_worker_node_globals();
    var ENDPOINT = "https://oauth2.googleapis.com/token";
    var CALENDAR = "https://www.googleapis.com/calendar/v3";
    var READ_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
    var failure2 = (code) => Object.assign(new Error(code), { code });
    function googleApi({ clientId, clientSecret, fetchImpl = globalThis.fetch, timeoutMs = 1e4 }) {
      if (typeof clientId !== "string" || !clientId || typeof clientSecret !== "string" || !clientSecret || typeof fetchImpl !== "function") throw failure2("GOOGLE_CONFIG_INVALID");
      const read = async (url, options = {}) => {
        const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          const response = await fetchImpl(url, { ...options, signal: ctrl.signal, redirect: "manual", cache: "no-store" });
          if (response.type === "opaqueredirect" || response.status >= 300 && response.status <= 399) throw failure2("GOOGLE_REDIRECT_DENIED");
          if (!response.ok) throw failure2("GOOGLE_HTTP_" + (response.status >= 400 && response.status <= 599 ? response.status : "ERROR"));
          const text = await response.text();
          if (text.length > 2e6) throw failure2("GOOGLE_RESPONSE_TOO_LARGE");
          let data;
          try {
            data = JSON.parse(text);
          } catch {
            throw failure2("GOOGLE_JSON_INVALID");
          }
          if (!data || typeof data !== "object" || Array.isArray(data)) throw failure2("GOOGLE_RESPONSE_INVALID");
          return data;
        } catch (error) {
          if (error?.name === "AbortError") throw failure2("GOOGLE_TIMEOUT");
          throw error;
        } finally {
          clearTimeout(timer);
        }
      };
      const token = (body) => read(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body).toString() });
      const headers = (accessToken) => ({ Authorization: "Bearer " + accessToken, Accept: "application/json" });
      const kstDate = (datetime) => {
        if (typeof datetime !== "string" || !Number.isFinite(Date.parse(datetime))) return null;
        return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(datetime));
      };
      return Object.freeze({
        exchange: async ({ code, codeVerifier, redirectUri }) => {
          const d = await token({ code, code_verifier: codeVerifier, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" });
          return { accessToken: d.access_token, refreshToken: d.refresh_token, expiresIn: d.expires_in, scope: d.scope };
        },
        refresh: async (refreshToken) => {
          const d = await token({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" });
          return { accessToken: d.access_token, refreshToken: d.refresh_token || null, expiresIn: d.expires_in, scope: d.scope || null };
        },
        revoke: async (accessToken) => {
          if (typeof accessToken !== "string" || !accessToken) return;
          const response = await fetchImpl("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: accessToken }).toString(), redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
          if (!response.ok) throw failure2("GOOGLE_REVOKE_FAILED");
        },
        calendars: async (accessToken) => {
          const results = [], seen = /* @__PURE__ */ new Set(), tokens = /* @__PURE__ */ new Set();
          let pageToken = "";
          for (let page = 0; page < 4; page++) {
            const u = new URL(CALENDAR + "/users/me/calendarList");
            u.searchParams.set("maxResults", "100");
            if (pageToken) u.searchParams.set("pageToken", pageToken);
            const d = await read(u.href, { headers: headers(accessToken) });
            if (!Array.isArray(d.items)) throw failure2("GOOGLE_RESPONSE_INVALID");
            for (const it of d.items) {
              if (typeof it?.id !== "string" || seen.has(it.id)) continue;
              if (results.length >= 30) throw failure2("GOOGLE_CALENDAR_LIMIT");
              seen.add(it.id);
              results.push({ id: it.id, name: typeof it.summary === "string" ? it.summary : "\uB0B4 \uCE98\uB9B0\uB354", primary: it.primary === true });
            }
            if (d.nextPageToken != null && typeof d.nextPageToken !== "string") throw failure2("GOOGLE_RESPONSE_INVALID");
            if (!d.nextPageToken) return results;
            if (tokens.has(d.nextPageToken) || page === 3) throw failure2("GOOGLE_PAGINATION_INCOMPLETE");
            tokens.add(d.nextPageToken);
            pageToken = d.nextPageToken;
          }
        },
        events: async (accessToken, { calendarId, year, month, maxResults = 300 }) => {
          if (typeof calendarId !== "string" || !calendarId || !Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) throw failure2("GOOGLE_RANGE_INVALID");
          const pad = (n) => String(n).padStart(2, "0"), ym = year + "-" + pad(month), next = new Date(Date.UTC(year, month, 1));
          const beginning = ym + "-01T00:00:00+09:00", end = next.toISOString().slice(0, 7) + "-01T00:00:00+09:00";
          const u = new URL(CALENDAR + "/calendars/" + encodeURIComponent(calendarId) + "/events");
          u.searchParams.set("timeMin", beginning);
          u.searchParams.set("timeMax", end);
          u.searchParams.set("timeZone", "Asia/Seoul");
          u.searchParams.set("singleEvents", "true");
          u.searchParams.set("orderBy", "startTime");
          u.searchParams.set("maxResults", String(Math.min(300, Math.max(1, maxResults))));
          const results = [], seen = /* @__PURE__ */ new Set(), tokens = /* @__PURE__ */ new Set(), limit = Math.min(300, Math.max(1, maxResults));
          for (let page = 0; page < 4; page++) {
            const d = await read(u.href, { headers: headers(accessToken) });
            if (!Array.isArray(d.items)) throw failure2("GOOGLE_RESPONSE_INVALID");
            for (const item of d.items) {
              if (item?.status === "cancelled") continue;
              const start = item?.start?.date || kstDate(item?.start?.dateTime);
              if (typeof item?.id !== "string" || typeof start !== "string" || start.slice(0, 7) !== ym || seen.has(item.id)) continue;
              if (results.length >= limit) throw failure2("GOOGLE_EVENT_LIMIT");
              seen.add(item.id);
              results.push({ id: item.id, date: start, title: item.summary || "\uC77C\uC815", calendarId });
            }
            if (d.nextPageToken != null && typeof d.nextPageToken !== "string") throw failure2("GOOGLE_RESPONSE_INVALID");
            if (!d.nextPageToken) return results;
            if (tokens.has(d.nextPageToken) || page === 3) throw failure2("GOOGLE_PAGINATION_INCOMPLETE");
            tokens.add(d.nextPageToken);
            u.searchParams.set("pageToken", d.nextPageToken);
          }
        }
      });
    }
    module.exports = { googleApi, READ_SCOPE };
  }
});

// ../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-durable-store.cjs
var require_google_calendar_durable_store = __commonJS({
  "../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-durable-store.cjs"(exports, module) {
    "use strict";
    init_calendar_worker_node_globals();
    function durableStore(storage, { now = () => Date.now() } = {}) {
      if (!storage || typeof storage.transaction !== "function") throw Error("PRIVATE_DURABLE_STORAGE_REQUIRED");
      const key = (kind, id) => {
        if (typeof id !== "string" || !/^\w{64}$/.test(id)) throw Error("PRIVATE_STORAGE_KEY_INVALID");
        return "calendar-private:" + kind + ":" + id;
      };
      return Object.freeze({
        putPending: async (id, value, ttl) => {
          if (typeof value !== "string" || !Number.isFinite(ttl) || ttl <= 0 || ttl > 600) throw Error("PRIVATE_PENDING_INVALID");
          await storage.put(key("pending", id), { value, expires: now() + ttl * 1e3 });
        },
        takePending: (id) => storage.transaction(async (tx) => {
          const k = key("pending", id), row = await tx.get(k);
          await tx.delete(k);
          return row && row.expires > now() ? row.value : null;
        }),
        getAccount: (id) => storage.get(key("account", id)),
        putAccount: (id, value) => storage.put(key("account", id), value),
        deleteAccount: (id) => storage.delete(key("account", id)),
        compareAccount: (id, previous, value) => storage.transaction(async (tx) => {
          const k = key("account", id);
          if (await tx.get(k) !== previous) return false;
          await tx.put(k, value);
          return true;
        })
      });
    }
    module.exports = { durableStore };
  }
});

// ../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-callback-session.cjs
var require_google_calendar_callback_session = __commonJS({
  "../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-callback-session.cjs"(exports, module) {
    "use strict";
    init_calendar_worker_node_globals();
    var crypto2 = (init_crypto(), __toCommonJS(crypto_exports));
    var NAME = "__Host-myInvestCalendarCallback";
    var AAD = Buffer2.from("MYINVEST_CALENDAR_CALLBACK_V1");
    function callbackSessions({ key, now = () => Date.now() } = {}) {
      if (!Buffer2.isBuffer(key) || key.length !== 32) throw Error("CALENDAR_CALLBACK_KEY_REQUIRED");
      const clear = () => NAME + "=; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=0";
      function issue(token) {
        if (typeof token !== "string" || !token || token.length > 2048 || /[\u0000-\u0020\u007f]/.test(token)) throw Error("AUTH_REQUIRED");
        const iv = crypto2.randomBytes(12), cipher = crypto2.createCipheriv("aes-256-gcm", key, iv);
        cipher.setAAD(AAD);
        const body = Buffer2.concat([cipher.update(JSON.stringify({ token, expiresAt: now() + 6e5 }), "utf8"), cipher.final()]);
        const value = Buffer2.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
        return NAME + "=" + value + "; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=600";
      }
      function resolve(request) {
        try {
          const cookies = (request.headers.get("Cookie") || "").split(";").map((s) => s.trim()).filter((s) => s.startsWith(NAME + "="));
          if (cookies.length !== 1) throw Error();
          const value = cookies[0].slice(NAME.length + 1);
          if (!/^[A-Za-z0-9_-]{40,3500}$/.test(value)) throw Error();
          const raw = Buffer2.from(value, "base64url"), decipher = crypto2.createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
          decipher.setAAD(AAD);
          decipher.setAuthTag(raw.subarray(12, 28));
          const r = JSON.parse(Buffer2.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8"));
          if (typeof r.token !== "string" || !r.token || !Number.isFinite(r.expiresAt) || r.expiresAt <= now() || r.expiresAt > now() + 6e5) throw Error();
          return r.token;
        } catch {
          throw Object.assign(new Error("AUTH_REQUIRED"), { code: "AUTH_REQUIRED" });
        }
      }
      return { issue, resolve, clear };
    }
    module.exports = { callbackSessions, NAME };
  }
});

// ../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-runtime.cjs
var require_google_calendar_runtime = __commonJS({
  "../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-runtime.cjs"(exports, module) {
    "use strict";
    init_calendar_worker_node_globals();
    var { sessionAuthority } = require_google_calendar_session_authority();
    var { service } = require_google_calendar_oauth_service();
    var { googleApi } = require_google_calendar_google_api();
    var { durableStore } = require_google_calendar_durable_store();
    var { calendarHttp } = require_google_calendar_http();
    var { callbackSessions } = require_google_calendar_callback_session();
    function calendarRuntime({ gateway, storage, bridgeKey, encryptionKey, scriptHash, sheetHash, clientId, clientSecret, fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
      const cookies = callbackSessions({ key: encryptionKey, now });
      const verifySession = sessionAuthority({ gateway, bridgeKey, scriptHash, sheetHash, now });
      const backend = service({ verifySession, store: durableStore(storage, { now }), google: googleApi({ clientId, clientSecret, fetchImpl }), clientId, redirectUri: "https://myinvest-v2-dev-relay.kocoro97.workers.dev/oauth/google/callback", secretKey: encryptionKey, now });
      const origin = "https://kocoro97-corab.github.io", handler = calendarHttp({ backend, origin, callbackSession: cookies.resolve });
      return async (request) => {
        const url = new URL(request.url), headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
        if (url.origin !== "https://myinvest-v2-dev-relay.kocoro97.workers.dev") return new Response(JSON.stringify({ success: false, code: "ROUTE_DENIED" }), { status: 403, headers });
        if (url.pathname === "/oauth/google/start") {
          if (request.method !== "POST" || request.headers.get("Origin") !== origin || url.search || !/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get("Content-Type") || "")) return new Response(JSON.stringify({ success: false, code: "OAUTH_START_REJECTED" }), { status: 403, headers });
          try {
            const text = await request.text();
            if (text.length > 4096) throw Error();
            const form = new URLSearchParams(text);
            if ([...form.keys()].length !== 1 || !form.has("token")) throw Error();
            const token = form.get("token"), result = await backend.handle("googleCalendarBegin", token);
            return new Response(null, { status: 303, headers: { ...headers, Location: result.authorizationUrl, "Set-Cookie": cookies.issue(token) } });
          } catch {
            return new Response(JSON.stringify({ success: false, code: "OAUTH_START_REJECTED" }), { status: 403, headers });
          }
        }
        if (url.pathname === "/oauth/google/callback" && request.method === "GET") {
          const result = await handler(request), copy = new Headers(result.headers);
          copy.set("Set-Cookie", cookies.clear());
          if (result.status === 200) {
            copy.set("Location", "https://kocoro97-corab.github.io/dashboard-v2-dev/index.html#/news");
            return new Response(null, { status: 303, headers: copy });
          }
          return new Response(result.body, { status: result.status, headers: copy });
        }
        return handler(request);
      };
    }
    function calendarRuntimeFromSettings({ env, gateway, storage, fetchImpl, now } = {}) {
      const settings = require_google_calendar_settings().calendarSettings(env);
      if (!settings) return null;
      return calendarRuntime({ ...settings, gateway, storage, fetchImpl, now });
    }
    module.exports = { calendarRuntime, calendarRuntimeFromSettings };
  }
});

// ../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-relay-overlay.cjs
var require_google_calendar_relay_overlay = __commonJS({
  "../../tmp/myinvest-calendar.ZaC0JO/source/server/google-calendar-relay-overlay.cjs"(exports, module) {
    "use strict";
    init_calendar_worker_node_globals();
    var crypto2 = (init_crypto(), __toCommonJS(crypto_exports));
    var { ACTIONS } = require_google_calendar_http();
    var { calendarSettings } = require_google_calendar_settings();
    var { calendarRuntimeFromSettings } = require_google_calendar_runtime();
    var ORIGIN2 = "https://kocoro97-corab.github.io";
    var HOST = "https://myinvest-v2-dev-relay.kocoro97.workers.dev";
    var PRIVATE_OBJECT = "isolated-calendar-private-v1";
    var QUOTA_OBJECT = "isolated-relay-gate-v1";
    var oauthPaths = /* @__PURE__ */ new Set(["/oauth/google/start", "/oauth/google/callback"]);
    async function bodyText(request, max) {
      const reader = request.body?.getReader();
      if (!reader) return "";
      const chunks = [];
      let size = 0;
      try {
        for (; ; ) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > max) throw Error("BODY_LIMIT");
          chunks.push(Buffer2.from(value));
        }
        return Buffer2.concat(chunks).toString("utf8");
      } catch (e) {
        reader.cancel().catch(() => {
        });
        throw e;
      }
    }
    function createCalendarRelayOverlay({ legacy, runtimeFactory = calendarRuntimeFromSettings } = {}) {
      if (typeof legacy?.default?.fetch !== "function" || typeof legacy.RelayGate !== "function" || typeof legacy.configuration !== "function" || typeof legacy.createGateway !== "function") throw Error("CURRENT_WORKER_EXPORTS_REQUIRED");
      class RelayGate3 extends legacy.RelayGate {
        constructor(state, env) {
          super(state, env);
          this.calendarStorage = state.storage;
          this.calendarEnv = env;
          this.calendarProof = {};
        }
        async fetch(request) {
          if (new URL(request.url).origin !== HOST) return super.fetch(request);
          if (this.calendarEnv.GOOGLE_CALENDAR_ENABLED !== "true") return new Response(null, { status: 503 });
          try {
            const config = legacy.configuration(this.calendarEnv), gateway = legacy.createGateway(config, fetch, this.calendarProof, AbortSignal.timeout(1e4));
            const handler = runtimeFactory({ env: this.calendarEnv, gateway, storage: this.calendarStorage });
            if (!handler) throw Error();
            return await handler(request);
          } catch {
            return new Response(JSON.stringify({ success: false, code: "CALENDAR_RUNTIME_UNAVAILABLE" }), { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": ORIGIN2, "Vary": "Origin" } });
          }
        }
      }
      const serve = async (request, env, ctx) => {
        const enabled = env.GOOGLE_CALENDAR_ENABLED === "true";
        const url = new URL(request.url);
        let body = null;
        if (url.pathname === "/api" && request.method === "POST") {
          try {
            body = JSON.parse(await bodyText(request.clone(), 16384));
          } catch {
          }
        }
        const privateRequest = enabled && (oauthPaths.has(url.pathname) || body && ACTIONS.has(body.action));
        if (!privateRequest) {
          const response = await legacy.default.fetch(request, env, ctx);
          if (url.origin === HOST && body?.action === "appVersion" && response.ok) {
            try {
              const data = await response.clone().json();
              if (data.success === true) {
                let ready = false;
                try {
                  ready = enabled && !!calendarSettings(env) && data.calendarIdentityVersion === 1 && data.calendarIdentityConfigured === true;
                } catch {
                }
                const headers2 = new Headers(response.headers);
                headers2.delete("Content-Length");
                headers2.delete("ETag");
                return new Response(JSON.stringify({ ...data, developmentGoogleCalendarOverlayVersion: 1, developmentGoogleCalendarReadOnly: ready }), { status: response.status, headers: headers2 });
              }
            } catch {
            }
          }
          return response;
        }
        const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin", "Referrer-Policy": "no-referrer" };
        if (request.headers.get("Origin") === ORIGIN2) headers["Access-Control-Allow-Origin"] = ORIGIN2;
        const reply = (code, status) => new Response(JSON.stringify({ success: false, code }), { status, headers });
        let gate, lease;
        try {
          if (url.origin !== HOST) return reply("RELAY_PATH_DENIED", 403);
          const config = legacy.configuration(env);
          if (config.host !== new URL(HOST).hostname) throw Error();
          calendarSettings(env);
          let forwarded = request;
          if (url.pathname === "/api") {
            if (url.search || request.headers.get("Origin") !== ORIGIN2 || request.headers.get("X-MyInvest-Dev-Client") !== "dashboard-v2-dev") return reply("DEV_PAGE_REQUIRED", 403);
            if (!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type") || "")) return reply("JSON_REQUIRED", 400);
            if (!body || Array.isArray(body) || typeof body !== "object" || "token" in body) return reply("RELAY_BAD_REQUEST", 400);
            const bearer = request.headers.get("Authorization");
            if (!/^Bearer [a-fA-F0-9]{64}$/.test(bearer || "")) return reply("AUTH_REQUIRED", 401);
            const copy = new Headers(request.headers);
            copy.delete("Content-Length");
            copy.delete("Authorization");
            forwarded = new Request(request.url, { method: "POST", headers: copy, body: JSON.stringify({ ...body, token: bearer.slice(7) }) });
          } else if (url.pathname === "/oauth/google/start") {
            if (request.method !== "POST" || url.search || request.headers.get("Origin") !== ORIGIN2) return reply("OAUTH_START_REJECTED", 403);
            if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get("Content-Type") || "")) return reply("OAUTH_START_REJECTED", 403);
            try {
              await bodyText(request.clone(), 4096);
            } catch {
              return reply("RELAY_REQUEST_SIZE", 413);
            }
          } else if (request.method !== "GET") return reply("OAUTH_CALLBACK_REJECTED", 403);
          const ip = request.headers.get("CF-Connecting-IP");
          if (!ip) throw Error();
          const ipHash = crypto2.createHash("sha256").update(config.expected.scriptHash + "|" + ip).digest("hex");
          gate = env.GATE.get(env.GATE.idFromName(QUOTA_OBJECT));
          const quota = await gate.fetch("https://gate/acquire", { method: "POST", body: JSON.stringify({ ipHash, login: false }) });
          if (!quota.ok) return reply(quota.status === 429 ? "RELAY_RATE_LIMIT" : "RELAY_BUSY", quota.status === 429 ? 429 : 503);
          lease = (await quota.json()).lease;
          if (typeof lease !== "string" || !lease) throw Error();
          const target = env.GATE.get(env.GATE.idFromName(PRIVATE_OBJECT));
          return await target.fetch(forwarded);
        } catch {
          return reply("CALENDAR_RUNTIME_UNAVAILABLE", 503);
        } finally {
          if (gate && lease) await gate.fetch("https://gate/release", { method: "POST", body: JSON.stringify({ lease }) }).catch(() => {
          });
        }
      };
      const worker = { fetch(request, env, ctx) {
        const running = serve(request, env, ctx);
        ctx?.waitUntil?.(running.then(() => {}, () => {}));
        return running;
      } };
      return { worker, RelayGate: RelayGate3 };
    }
    module.exports = { createCalendarRelayOverlay, PRIVATE_OBJECT, QUOTA_OBJECT };
  }
});

// ../../tmp/myinvest-calendar.ZaC0JO/source/private-calendar-entry.mjs
init_calendar_worker_node_globals();

// myinvest-v2-fresh-private-r2/calendar-connect-052d6adaeb99/legacy-worker.mjs
var legacy_worker_exports = {};
__export(legacy_worker_exports, {
  RelayGate: () => RelayGate,
  allowedMarketUrl: () => allowedMarketUrl,
  configuration: () => configuration,
  createGateway: () => createGateway,
  createHandler: () => createHandler,
  default: () => legacy_worker_default
});
init_calendar_worker_node_globals();
var policy = { "auth": ["appVersion", "login", "logout", "sessionInfo"], "newsQueries": ["(\uC0BC\uC131\uC804\uC790 OR SK\uD558\uC774\uB2C9\uC2A4 OR \uD55C\uBBF8\uBC18\uB3C4\uCCB4 OR \uC54C\uD14C\uC624\uC820) when:2d", "\uCF54\uC2A4\uD53C OR \uC99D\uC2DC OR \uB098\uC2A4\uB2E5 when:2d"], "productionDeployment": "AKfycbxySfUKUai418Ar7C8RI6gwBJpjSZXH4y8EX2JhJZG9nGz7RVB0WCZGl3H1wHxOWGVd", "productionSheetHash": "a151f7f6339a9f699aa24cc0d8b968e7c11777c374942250dda33bed11a52c95", "reads": ["assetDailyRead", "cashLedgerAll", "cashLedgerState", "externalAccounts", "externalHistory", "externalHoldings", "nhAccounts", "nhExternalQuotes", "nhStockDaily", "nhUsDaily", "nhUsQuotes", "nhTradeExecutions", "importPatternsRead", "tradeLedgerAll", "tradeLedgerRead", "tradeLedgerState", "userLayoutRead", "userLayoutState"], "writes": ["assetDailySave", "cashLedgerSave", "cashLedgerUndo", "importPatternsSave", "restoreExternalHoldings", "saveExternalAccounts", "saveExternalHoldings", "tradeLedgerSave", "tradeLedgerUndo", "userLayoutSave"] };
var ORIGIN = "https://kocoro97-corab.github.io";
var TOKEN = /^[a-fA-F0-9]{64}$/;
var MAX_RESPONSE = 2 * 1024 * 1024;
// publicFetchBatch (candidate 2026-12-11): one relay request for up to 12 allow-listed public URLs.
// One session check, gate units = URL count, per-provider parallelism, total size and deadline caps.
var PUBLIC_BATCH_MAX = 12, PUBLIC_BATCH_PARALLEL = 6, PUBLIC_BATCH_BYTES = 4 * 1024 * 1024, PUBLIC_BATCH_DEADLINE = 22e3;
var PUBLIC_BATCH_LANES = { "news.google.com": 2, "query1.finance.yahoo.com": 2, "finance.daum.net": 1, "polling.finance.naver.com": 3, "stock.naver.com": 3, "m.stock.naver.com": 3, "api.stock.naver.com": 2 };
var failure = (code, status = 502) => Object.assign(new Error(code), { code, status });
var auth = new Set(policy.auth);
var reads = new Set(policy.reads);
var writes = new Set(policy.writes);
var safeMessages = /* @__PURE__ */ new Set(["\uB85C\uADF8\uC778 \uC815\uBCF4 \uB610\uB294 \uACC4\uC815 \uC2B9\uC778 \uC0C1\uD0DC\uB97C \uD655\uC778\uD558\uC138\uC694.", "\uC18C\uC720\uC790 NH \uACC4\uC88C \uC794\uACE0\uB294 \uAD00\uB9AC\uC790\uB9CC \uC870\uD68C\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4.", "12\uC790 \uC774\uC0C1 \uBE44\uBC00\uBC88\uD638\uB85C \uBCC0\uACBD\uD55C \uD6C4 \uC774\uC6A9\uD558\uC138\uC694.", "\uB85C\uADF8\uC778 \uC2DC\uB3C4\uAC00 \uB9CE\uC2B5\uB2C8\uB2E4. 15\uBD84 \uD6C4 \uB2E4\uC2DC \uC2DC\uB3C4\uD558\uC138\uC694.", "\uACC4\uC815 \uC815\uBCF4\uAC00 \uBCC0\uACBD\uB410\uC2B5\uB2C8\uB2E4. \uB2E4\uC2DC \uB85C\uADF8\uC778\uD558\uC138\uC694.", "\uB2E4\uC2DC \uB85C\uADF8\uC778\uD558\uC138\uC694."]);
var safeCode = /* @__PURE__ */ new Set(["AUTH_REQUIRED", "STORE_CONFLICT", "STORE_CONFIRM", "STORE_INVALID", "STORE_DUPLICATE", "STORE_NOT_FOUND", "STORE_SCHEMA", "STORE_WRITE_FAILED", "STORE_RECOVERY_REQUIRED", "STORE_ACCOUNT_IN_USE", "STORE_CATALOG_LIMIT", "STORE_CLIENT_UPGRADE_REQUIRED", "KRX_NOT_PUBLISHED", "KRX_EMPTY", "KRX_UNCONFIGURED", "KRX_KEY_DENIED", "KRX_BUDGET", "KRX_RATE_LIMITED", "KRX_TIMEOUT", "KRX_UPSTREAM"]);
var publicCodes = /* @__PURE__ */ new Set(["AUTH_REQUIRED", "DEV_PAGE_REQUIRED", "INVALID_CODES", "RELAY_ACCESS_CLOSED", "RELAY_BAD_REQUEST", "RELAY_BAD_RESPONSE", "RELAY_BUSY", "RELAY_CONFIG_INVALID", "RELAY_CONTENT_TYPE", "RELAY_GAS_ACCESS_REQUIRED", "RELAY_HTTPS_REQUIRED", "RELAY_ISOLATION_REQUIRED", "RELAY_METHOD_DENIED", "RELAY_NON_JSON", "RELAY_ORIGIN_DENIED", "RELAY_PATH_DENIED", "RELAY_PREFLIGHT_DENIED", "RELAY_PUBLIC_FAILED", "RELAY_PUBLIC_URL_DENIED", "RELAY_RATE_LIMIT", "RELAY_REDIRECT_DENIED", "RELAY_REQUEST_SIZE", "RELAY_RESPONSE_INVALID", "RELAY_RESPONSE_TOO_LARGE", "RELAY_SCOPE_BLOCKED", "RELAY_TARGET_MISMATCH", "RELAY_UPSTREAM_HTTP", "RELAY_UPSTREAM_NETWORK", "RELAY_WRITE_OUTCOME_UNKNOWN", "STORE_CONFIRM"]);
function equalKeys(value, keys) {
  return Object.keys(value).sort().join("|") === [...keys].sort().join("|");
}
function configuration(env) {
  if (env.MYINVEST_ENABLED !== "true") throw failure("RELAY_ACCESS_CLOSED", 503);
  let expected;
  try {
    expected = JSON.parse(env.MYINVEST_EXPECTED_METADATA);
  } catch {
    throw failure("RELAY_CONFIG_INVALID", 503);
  }
  const match = /^https:\/\/script\.google\.com\/macros\/s\/([A-Za-z0-9_-]+)\/exec$/.exec(env.MYINVEST_GAS_URL || "");
  if (!match || match[1] === policy.productionDeployment || expected.freshTestEnvironment !== true || expected.testEnvironment !== "nh-staging" || expected.gatewayVersion !== 2 || expected.storeEngine !== "account-store-v2" || expected.sheetHash === policy.productionSheetHash || ["scriptHash", "sheetHash", "sourceDigest"].some((k) => !TOKEN.test(expected[k]))) throw failure("RELAY_ISOLATION_REQUIRED", 503);
  if (!/^[a-z0-9][a-z0-9-]{0,62}\.[a-z0-9][a-z0-9-]{0,62}\.workers\.dev$/.test(env.MYINVEST_PUBLIC_HOST || "")) throw failure("RELAY_CONFIG_INVALID", 503);
  for (const k of ["MYINVEST_PUBLIC_MARKET", "MYINVEST_ACCOUNT_READS", "MYINVEST_EXTERNAL_STORE"]) if (!["true", "false"].includes(env[k])) throw failure("RELAY_CONFIG_INVALID", 503);
  if (env.MYINVEST_EXTERNAL_STORE === "true" && env.MYINVEST_ACCOUNT_READS !== "true" || !env.GATE) throw failure("RELAY_CONFIG_INVALID", 503);
  return { upstream: env.MYINVEST_GAS_URL, host: env.MYINVEST_PUBLIC_HOST, expected, market: env.MYINVEST_PUBLIC_MARKET === "true", futures: env.MYINVEST_PUBLIC_MARKET === "true" && env.MYINVEST_PUBLIC_FUTURES === "true", accounts: env.MYINVEST_ACCOUNT_READS === "true", store: env.MYINVEST_EXTERNAL_STORE === "true" };
}
function allowedMarketUrl(value) {
  if (value === "https://query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=5m&range=1d") return true;
  if (typeof value !== "string" || value.length > 2048 || !/^https:\/\/[^/?#]+\//i.test(value) || /[\x00-\x20\\]/.test(value) || /%(?![a-fA-F0-9]{2})/.test(value)) return false;
  try {
    const u = new URL(value);
    const rawPath = value.match(/^https:\/\/[^/?#]+([^?#]*)/i)?.[1] || "/";
    if (decodeURIComponent(rawPath).split("/").some((x) => x === "." || x === "..") || /(?:&&|&$|^\?&)/.test(u.search)) return false;
    if (u.protocol !== "https:" || u.port || u.username || u.password || u.hash) return false;
    const entries = [...u.searchParams];
    if (new Set(entries.map((x) => x[0])).size !== entries.length) return false;
    const q = Object.fromEntries(entries), p = decodeURIComponent(u.pathname), host = u.hostname;
    if (/[%\\?#\x00-\x20]/.test(p)) return false;
    const shape = (expected) => JSON.stringify(Object.entries(q).sort()) === JSON.stringify(Object.entries(expected).sort());
    if (host === "polling.finance.naver.com") return !entries.length && /^\/api\/realtime\/domestic\/(?:index\/(?:KOSPI|KOSDAQ)|stock\/[0-9][0-9A-Z]{5}(?:,[0-9][0-9A-Z]{5}){0,19})$/.test(p);
    if (host === "stock.naver.com") {
      if (p === "/api/polling/worldstock/index") return equalKeys(q, ["reutersCodes"]) && /^\.(?:INX|IXIC|DJI|SOX|VIX)(?:,\.(?:INX|IXIC|DJI|SOX|VIX)){0,4}$/.test(q.reutersCodes);
      if (["/api/securityService/marketindex/majors/rpc", "/api/securityService/marketindex/majors/bond", "/api/securityService/marketindex/energy", "/api/securityFe/api/index/KOSPI/integration"].includes(p)) return !entries.length;
      if (p === "/api/domestic/market/theme/list") return shape({ startIdx: "0", pageSize: "100", sortType: "changeRate" });
      if (/^\/api\/domestic\/market\/theme\/[0-9]{1,6}\/stocklist$/.test(p)) return shape({ marketType: "ALL", orderType: "priceTop", startIdx: "0", pageSize: "100" });
    }
    if (host === "m.stock.naver.com") {
      // The theme list has more than 100 entries (263 on 2026-12-10): pages 1..5 of 100.
      if (p === "/api/stocks/theme") return equalKeys(q, ["page", "pageSize"]) && q.pageSize === "100" && /^[1-5]$/.test(q.page);
      if (p === "/api/stocks/industry") return shape({ page: "1", pageSize: "100" });
      if (/^\/api\/(?:stock\/[0-9][0-9A-Z]{5}|index\/(?:KOSPI|KOSDAQ))\/price$/.test(p)) return equalKeys(q, ["pageSize", "page"]) && q.pageSize === "60" && /^(?:[1-9]|1[0-2])$/.test(q.page);
      if (/^\/api\/stocks\/(?:theme|industry)\/[0-9]{1,6}$/.test(p)) return shape({ page: "1", pageSize: "100" });
    }
    // 미국 종목 예비 조회처(네이버): 현재가 /stock/AAPL.O/basic, 일봉 /chart/foreign/item/AAPL.O/day?startDateTime=202512230000&endDateTime=202612230000
    if (host === "api.stock.naver.com") {
      if (/^\/(?:stock|etf)\/[A-Z][A-Z0-9]{0,6}[a-z]?(?:\.[OKNPAZ])?\/basic$/.test(p)) return !entries.length;
      return /^\/chart\/foreign\/item\/[A-Z][A-Z0-9]{0,6}[a-z]?(?:\.[OKNPAZ])?\/day$/.test(p) && equalKeys(q, ["startDateTime", "endDateTime"]) && [q.startDateTime, q.endDateTime].every((x) => /^20[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])0000$/.test(x)) && q.startDateTime < q.endDateTime;
    }
    if (host === "query1.finance.yahoo.com") return /^\/v8\/finance\/chart\/[A-Za-z0-9^=.-]{1,32}$/.test(p) && equalKeys(q, ["interval", "range"]) && ["1d", "1wk", "1mo"].includes(q.interval) && ["1d", "3mo", "1y", "2y", "5y", "10y", "max"].includes(q.range);
    if (host === "news.google.com" && p === "/rss/search") return equalKeys(q, ["q", "hl", "gl", "ceid"]) && policy.newsQueries.includes(q.q) && q.hl === "ko" && q.gl === "KR" && q.ceid === "KR:ko";
    // 국내 종목 현재가(조회처 후보, 쿼리 없음): /api/quotes/A005930
    if (host === "finance.daum.net" && !entries.length && /^\/api\/quotes\/A[0-9][0-9A-Z]{5}$/.test(p)) return true;
    // 국내 종목 일봉(조회처 후보): /api/charts/A005930/days?limit=130&adjusted=true
    if (host === "finance.daum.net" && /^\/api\/charts\/A[0-9][0-9A-Z]{5}\/days$/.test(p)) return equalKeys(q, ["limit", "adjusted"]) && /^(?:[5-9]|[1-9][0-9]|1[0-9][0-9]|2[0-5][0-9]|260)$/.test(q.limit) && q.adjusted === "true";
    return host === "finance.daum.net" && p === "/api/home/sec" && equalKeys(q, ["path"]) && /^\/api\/futures\/KR[A-Z0-9]{10}$/.test(q.path);
  } catch {
    return false;
  }
}
async function bounded(response, limit = MAX_RESPONSE) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw failure("RELAY_RESPONSE_TOO_LARGE");
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {
    });
    throw error;
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw failure("RELAY_RESPONSE_INVALID");
  }
}
function createGateway(config, fetcher = fetch, proof = {}, readSignal = null, marks = null, shared = null, snap = null, daily = null) {
  async function post(payload) {
    let url = config.upstream, options = { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8", "Accept": "application/json" }, body: JSON.stringify({ ...payload, stagingBinding: config.expected.sheetHash }), redirect: "manual", signal: readSignal || AbortSignal.timeout(12e4) };
    for (let hop = 0; hop < 4; hop++) {
      let response;
      try {
        response = await fetcher(url, options);
      } catch {
        throw failure("RELAY_UPSTREAM_NETWORK");
      }
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("Location");
        response.body?.cancel().catch(() => {
        });
        let next;
        try {
          next = new URL(location);
        } catch {
          throw failure("RELAY_REDIRECT_DENIED");
        }
        if (next.hostname === "accounts.google.com") throw failure("RELAY_GAS_ACCESS_REQUIRED");
        if (![301, 302, 303].includes(response.status) || hop === 3 || next.protocol !== "https:" || next.hostname !== "script.googleusercontent.com" || next.pathname !== "/macros/echo" || next.username || next.password || next.port || next.hash) throw failure("RELAY_REDIRECT_DENIED");
        url = location;
        options = { method: "GET", headers: { Accept: "application/json" }, redirect: "manual", signal: readSignal || AbortSignal.timeout(12e4) };
        continue;
      }
      if (response.status !== 200) throw failure("RELAY_UPSTREAM_HTTP");
      if (response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw failure("RELAY_NON_JSON");
      let result;
      try {
        result = JSON.parse(await bounded(response));
      } catch (error) {
        if (error.code) throw error;
        throw failure("RELAY_RESPONSE_INVALID");
      }
      if (!result || Array.isArray(result) || typeof result.success !== "boolean") throw failure("RELAY_RESPONSE_INVALID");
      return result;
    }
    throw failure("RELAY_REDIRECT_DENIED");
  }
  return { post, async verify() {
    const key = config.upstream + "|" + JSON.stringify(config.expected);
    if (proof.key === key && proof.until > Date.now()) return proof.data;
    if (proof.key === key && proof.pending) return proof.pending;
    const memoKey = shared ? await hex64("gas-proof-v1|" + key) : null;
    if (shared) {
      const hit = (await memoGet(shared, [memoKey]))[memoKey];
      if (hit && typeof hit === "object" && Object.entries(config.expected).every(([k, v]) => hit[k] === v)) { proof.key = key; proof.data = hit; proof.until = Date.now() + 3e4; return hit; }
    }
    proof.key = key;
    proof.pending = (async () => {
      const data = await post({ action: "appVersion" });
      if (data.success !== true || Object.entries(config.expected).some(([k, v]) => data[k] !== v)) throw failure("RELAY_TARGET_MISMATCH", 503);
      proof.data = data;
      proof.until = Date.now() + 3e4;
      if (shared) await memoPut(shared, memoKey, 12e4, data);
      return data;
    })();
    try {
      return await proof.pending;
    } finally {
      proof.pending = null;
    }
  }, async public(url, token, info = {}) {
    if (!allowedMarketUrl(url)) throw failure("RELAY_PUBLIC_URL_DENIED", 403);
    return readPublic(url, token, marks, info, await publicReader([url], token));
  }, async publicBatch(urls, token) {
    if (!Array.isArray(urls) || urls.length < 1 || urls.length > PUBLIC_BATCH_MAX || new Set(urls).size !== urls.length || !urls.every((u) => allowedMarketUrl(u))) throw failure("RELAY_PUBLIC_URL_DENIED", 403);
    const saved = await publicReader(urls, token), b0 = Date.now(), out = urls.map(() => void 0), lanes = {}, queue = urls.map((url, i) => ({ url, i, host: new URL(url).hostname }));
    let active = 0, bytes = 0, closed = false, finish;
    const done = new Promise((resolve) => { finish = resolve; });
    const timer = setTimeout(() => { closed = true; finish(); }, PUBLIC_BATCH_DEADLINE);
    const settle = (item, value) => { if (out[item.i] === void 0) out[item.i] = value; };
    const pump = () => {
      if (closed) return;
      if (!queue.length && !active) { closed = true; finish(); return; }
      for (let k = 0; k < queue.length && active < PUBLIC_BATCH_PARALLEL; ) {
        const item = queue[k], lane = PUBLIC_BATCH_LANES[item.host] || 1;
        if ((lanes[item.host] || 0) >= lane) { k++; continue; }
        queue.splice(k, 1); active++; lanes[item.host] = (lanes[item.host] || 0) + 1;
        const info = {};
        readPublic(item.url, token, null, info, saved).then((text) => {
          if (bytes + text.length > PUBLIC_BATCH_BYTES) settle(item, { url: item.url, ok: false, code: "RELAY_RESPONSE_TOO_LARGE" });
          else { bytes += text.length; settle(item, { url: item.url, ok: true, text, source: info.source || "direct", receivedAt: info.source === "snap" ? info.at : (/* @__PURE__ */ new Date()).toISOString(), ...(info.stale ? { stale: true } : {}) }); }
        }, (error) => settle(item, { url: item.url, ok: false, code: publicCodes.has(error.code) ? error.code : "RELAY_PUBLIC_FAILED", ...(Number.isInteger(error.upstreamHttp) && error.upstreamHttp >= 100 && error.upstreamHttp <= 599 ? { upstreamHttp: error.upstreamHttp } : {}) })).finally(() => { active--; lanes[item.host]--; pump(); });
      }
    };
    pump();
    await done;
    clearTimeout(timer);
    marks?.push("batch;desc=n" + urls.length + ";dur=" + (Date.now() - b0));
    // Unfinished reads at the deadline fail on their own; finished ones are kept.
    return urls.map((url, i) => out[i] ?? { url, ok: false, code: "RELAY_UPSTREAM_NETWORK" });
  } };
  // 공개 읽기의 로그인 확인. 미국 일봉 저장본은 주인의 보유·관심 종목에서 나온 것이라, 다른 계정에 저장본으로 답하면 무엇을 저장했는지
  // 짐작할 수 있다. 그래서 주인일 때만 저장본을 돌려주고, 다른 로그인 계정은 늘 원천에서 읽게 한다.
  async function publicReader(urls, token) {
    const who = daily && urls.some((u) => usDailyKey(u)) ? await publicSessionOk(token, post, marks, shared, true) : "NOT_OWNER";
    if (who === true) return daily;
    if (who !== "NOT_OWNER" || !await publicSessionOk(token, post, marks, shared)) throw failure("AUTH_REQUIRED", 401);
    return null;
  }
  async function readPublic(url, token, marks, info = {}, saved = null) {
    // Approved 2026-12-10: Google News answers Cloudflare with intermittent 429/503, so a TEST GAS
    // that advertises developmentNewsRss fetches it (UrlFetchApp). Any GAS-side failure falls back
    // to the direct read once; the query was already checked by allowedMarketUrl.
    const target = new URL(url);
    if (target.hostname === "news.google.com" && proof.data?.developmentNewsRss === 1) {
      const g0 = Date.now();
      let viaGas = null;
      try {
        viaGas = await post({ action: "devNewsRss", token, q: target.searchParams.get("q") });
      } catch {
        viaGas = null;
      }
      marks?.push("src;desc=gas;dur=" + (Date.now() - g0));
      if (viaGas?.success === true && typeof viaGas.body === "string" && viaGas.body.length > 0 && viaGas.body.length <= MAX_RESPONSE) { info.source = "gas"; return viaGas.body; }
      if (viaGas?.code === "DEV_NEWS_UPSTREAM_HTTP") marks?.push("gasnews;desc=http" + (Number.isInteger(viaGas.upstreamHttp) ? viaGas.upstreamHttp : 0));
    }
    // 서버 우선: 60초 안의 저장본이 있으면 외부 조회 없이 쓴다. 외부 실패 때는 12시간 안의 저장본으로 대신한다.
    // 미국 종목 일봉(1년·3개월)은 확정 저장본(us-daily)이 같은 일을 한다. 그 저장본은 예약 실행만 쓴다.
    const snapOk = snap && snapKey(url), held = snapOk ? snap : saved && usDailyKey(url) ? saved : null;
    if (held) { const hit = await held.fresh(url); if (hit) { info.source = "snap"; info.at = hit.at; marks?.push("snap;desc=fresh"); return hit.body; } }
    try {
      const text = await readUpstream(url, marks, info);
      if (snapOk) await snap.put(url, text).catch(() => false);
      return text;
    } catch (error) {
      if (held) { const old = await held.fallback(url); if (old) { info.source = "snap"; info.at = old.at; info.stale = true; marks?.push("snap;desc=stale"); return old.body; } }
      throw error;
    }
  }
  async function readUpstream(url, marks, info) {
    let r;
    try {
      const host = new URL(url).hostname, referer = host === "news.google.com" ? "https://news.google.com/" : host === "query1.finance.yahoo.com" ? "https://finance.yahoo.com/" : host === "finance.daum.net" ? "https://finance.daum.net/" : "https://stock.naver.com/";
      const u0 = Date.now();
      r = await fetcher(url, { method: "GET", headers: { Accept: "*/*", "User-Agent": "Mozilla/5.0", "Referer": referer }, redirect: "manual", signal: readSignal ? AbortSignal.any([readSignal, AbortSignal.timeout(2e4)]) : AbortSignal.timeout(2e4) });
      marks?.push("src;dur=" + (Date.now() - u0));
    } catch {
      throw failure("RELAY_UPSTREAM_NETWORK");
    }
    if (r.status >= 300 && r.status < 400) throw failure("RELAY_REDIRECT_DENIED");
    if (r.status !== 200) throw Object.assign(failure("RELAY_PUBLIC_FAILED"), { upstreamHttp: r.status });
    info.source = "direct";
    return bounded(r);
  }
}
function validatePayload(body) {
  const action = body.action, keys = ["action"];
  if (action === "login") {
    keys.push("user", "pass");
    if (typeof body.user !== "string" || body.user.length > 64 || typeof body.pass !== "string" || body.pass.length > 256) throw failure("RELAY_BAD_REQUEST", 400);
  } else if (!["appVersion"].includes(action)) keys.push("token");
  if (action === "publicFetch") {
    keys.push("url");
    if (!allowedMarketUrl(body.url)) throw failure("RELAY_PUBLIC_URL_DENIED", 403);
  }
  if (action === "publicFetchBatch") {
    keys.push("urls");
    if (!Array.isArray(body.urls) || body.urls.length < 1 || body.urls.length > PUBLIC_BATCH_MAX || new Set(body.urls).size !== body.urls.length) throw failure("RELAY_BAD_REQUEST", 400);
    if (!body.urls.every((u) => allowedMarketUrl(u))) throw failure("RELAY_PUBLIC_URL_DENIED", 403);
  }
  if (action === "krxSavedClose") {
    keys.push("tradingDay", "indexIds");
    if (typeof body.tradingDay !== "string" || !Array.isArray(body.indexIds) || body.indexIds.length < 1 || body.indexIds.length > 2) throw failure("RELAY_BAD_REQUEST", 400);
  }
  if (action === "krxStockDaily") {
    // All optional; the reader validates values. Only these names may appear.
    for (const k of ["tradingDay", "top", "codes", "sort"]) if (k in body) keys.push(k);
  }
  // 주도주 지표 목록·종목별 일봉: 값 검사는 보관 모듈이 한다. 이 이름만 허용.
  if (action === "krxLeaders") for (const k of ["minValue", "filter", "top"]) if (k in body) keys.push(k);
  if (action === "krxStockSeries") { keys.push("codes"); if ("days" in body) keys.push("days"); }
  // 장중 5분 흐름 읽기·관심 종목·매매일 고정(공개 종목 코드만, 계좌 자료 없음).
  if (action === "krxIntraday") { keys.push("codes"); if ("day" in body) keys.push("day"); }
  if (action === "krxWatch" && "codes" in body) keys.push("codes");
  // 서버에 일봉을 저장해 둘 미국 종목 코드(보유·관심). 코드만 받는다.
  if (action === "usWatch") keys.push("codes");
  if (action === "krxIntradayTop" && "top" in body) keys.push("top");
  if (action === "krxIntradayPin") keys.push("day", "codes");
  // 테마 일별 요약 저장(산업·테마 화면이 보냄)·추이 읽기.
  if (action === "krxThemeSave") keys.push("day", "themes");
  if (action === "dailyBarSave") {
    keys.push("items");
    if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 20 || JSON.stringify(body.items).length > 120e3) throw failure("RELAY_BAD_REQUEST", 400);
  }
  if (action === "sectorPreviewSave") {
    keys.push("key", "wire", "received");
    if (typeof body.wire !== "string" || body.wire.length > 9e3) throw failure("RELAY_BAD_REQUEST", 400);
  }
  if (action === "sectorPreviewRead") keys.push("key");
  if (action === "leaderReview") for (const k of ["market", "days", "before", "results"]) if (k in body) keys.push(k);
  if (action === "krxThemes") for (const k of ["days", "no", "top"]) if (k in body) keys.push(k);
  // 기간별 후보(5d·20d·60d)·단타 재료·과거 채우기 진행률·텔레그램 알림 규칙. 값 검사는 각 모듈이 한다.
  if (action === "krxPeriodTop") for (const k of ["period", "minCap", "minValue", "near", "hiPct", "loPct", "rsPct", "top"]) if (k in body) keys.push(k);
  if (action === "krxDayTop") {
    if ("codes" in body) keys.push("codes");
    if ("lead" in body) { keys.push("lead"); if (body.lead !== true) throw failure("RELAY_BAD_REQUEST", 400); }
  }
  if (action === "publicSnapshot") { keys.push("urls"); if (!Array.isArray(body.urls) || body.urls.length < 1 || body.urls.length > 40 || !body.urls.every((u) => snapKey(u))) throw failure("RELAY_BAD_REQUEST", 400); }
  if (action === "krxEtfTop") for (const k of ["period", "minNet", "maxGap", "top", "sort"]) if (k in body) keys.push(k);
  // AI 지금 장 뉴스: 저장본 읽기(기본), generate:true 로 새로 만들기, read 로 90일 안의 지난 글 하나. 다른 키는 받지 않는다.
  // 만들 때는 정기 뉴스에서 추린 시장 전망(outlook, 모양 고정)이나 보내지 못한 까닭(noOutlook) 중 하나만 함께 받는다. 내용 검사는 만드는 쪽이 한다.
  if (action === "aiMarketBrief" && "read" in body) {
    keys.push("read");
    if (!Number.isSafeInteger(body.read) || body.read < 1.7e12 || body.read > 4e12) throw failure("RELAY_BAD_REQUEST", 400);
  } else if (action === "aiMarketBrief" && "generate" in body) {
    keys.push("generate");
    if (body.generate !== true) throw failure("RELAY_BAD_REQUEST", 400);
    if ("outlook" in body) {
      keys.push("outlook");
      if (!outlookShape(body.outlook)) throw failure("RELAY_BAD_REQUEST", 400);
    } else if ("noOutlook" in body) {
      keys.push("noOutlook");
      if (!OUTLOOK_MISSING.includes(body.noOutlook)) throw failure("RELAY_BAD_REQUEST", 400);
    }
  }
  if (action === "moveReasons" && "dividends" in body) {
    // 배당 캘린더 재료: 종목코드와 시장만 1~5개. 수량·계좌는 받지 않는다.
    keys.push("dividends");
    if (!dividendsShape({ dividends: body.dividends })) throw failure("RELAY_BAD_REQUEST", 400);
  } else if (action === "moveReasons") {
    // events:true 는 차트 아래 '공시·뉴스·배당락' 줄(최근 석 달치), days 는 크게 움직인 날. 둘 중 하나만 받는다.
    const ev = "events" in body, base = { symbol: body.symbol, market: body.market, names: body.names };
    keys.push("symbol", "market", "names", ev ? "events" : "days");
    // force:true 는 '다시 확인'을 눌렀다는 표시.
    if ("force" in body) { keys.push("force"); base.force = body.force; }
    if (!(ev ? eventsShape({ ...base, events: body.events }) : reasonsShape({ ...base, days: body.days }))) throw failure("RELAY_BAD_REQUEST", 400);
  }
  // 내 종목 소식(주인 전용): 읽기·켜기(종목코드와 이름만)·끄기. 정해 둔 값 말고는 받지 않는다.
  if (action === "stockNews") {
    const { op, code, alert, list } = body, q = { op, ...("code" in body ? { code } : {}), ...("alert" in body ? { alert } : {}), ...("list" in body ? { list } : {}) };
    keys.push(...Object.keys(q));
    if (!newsShape(q)) throw failure("RELAY_BAD_REQUEST", 400);
  }
  if (action === "alertRules") { for (const k of ["rules", "cfg"]) if (k in body) keys.push(k); if (JSON.stringify(body.rules ?? null).length > 16e3) throw failure("RELAY_BAD_REQUEST", 400); }
  if (action === "nhQuotes") {
    keys.push("items");
    if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 2 || new Set(body.items.map((x) => x?.k)).size !== body.items.length || body.items.some((x) => !x || !equalKeys(x, ["k", "t", "c"]) || x.t !== "fut" || !{ k3: "A01", k4: "A06" }[x.k] || x.c !== { k3: "A01", k4: "A06" }[x.k])) throw failure("RELAY_BAD_REQUEST", 403);
  }
  if (action === "nhExternalQuotes") {
    keys.push("codes");
    if (!Array.isArray(body.codes) || body.codes.length < 1 || body.codes.length > 40 || body.codes.some((x) => typeof x !== "string" || !/^[A-Z0-9]{6}$/.test(x))) throw failure("INVALID_CODES", 403);
  }
  if (action === "nhStockDaily") {
    keys.push("codes");
    if ("days" in body) keys.push("days");
    if (!Array.isArray(body.codes) || body.codes.length < 1 || body.codes.length > 5 || body.codes.some((x) => typeof x !== "string" || !/^[0-9][0-9A-Z]{5}$/.test(x))) throw failure("INVALID_CODES", 403);
    if ("days" in body && (!Number.isInteger(body.days) || body.days < 5 || body.days > 260)) throw failure("RELAY_BAD_REQUEST", 400);
  }
  // 미국 종목 예비 조회(소유자 NH, 조회만): 현재가 최대 5종목, 일봉 1종목.
  if (action === "nhUsQuotes" || action === "nhUsDaily") {
    keys.push("codes");
    if (action === "nhUsDaily" && "days" in body) keys.push("days");
    if (!Array.isArray(body.codes) || body.codes.length < 1 || body.codes.length > (action === "nhUsDaily" ? 1 : 5) || new Set(body.codes).size !== body.codes.length || body.codes.some((x) => typeof x !== "string" || !/^[A-Z][A-Z0-9.-]{0,9}$/.test(x))) throw failure("INVALID_CODES", 403);
    if (action === "nhUsDaily" && "days" in body && (!Number.isInteger(body.days) || body.days < 5 || body.days > 260)) throw failure("RELAY_BAD_REQUEST", 400);
  }
  if (action === "saveExternalAccounts") keys.push("accounts", "brokers", "expectedRevision", "confirmReplace");
  if (action === "saveExternalHoldings") {
    keys.push("holdings", "expectedRevision", "confirmReplace");
    if (body.externalAccountsVersion === 1) keys.push("externalAccountsVersion");
  }
  if (action === "restoreExternalHoldings") keys.push("snapshotId", "expectedRevision", "confirmReplace");
  if (action === "tradeLedgerSave") {
    keys.push("trades", "expectedRevision", "confirmReplace");
    if (!Array.isArray(body.trades) || body.trades.length < 1 || body.trades.length > 200) throw failure("RELAY_BAD_REQUEST", 400);
  }
  if (action === "tradeLedgerUndo") keys.push("importId", "expectedRevision", "confirmReplace");
  if (action === "userLayoutSave") {
    keys.push("layout", "expectedRevision", "confirmReplace");
    if (!body.layout || typeof body.layout !== "object" || Array.isArray(body.layout) || JSON.stringify(body.layout).length > 16e3) throw failure("RELAY_BAD_REQUEST", 400);
  }
  // 하루 1회 계좌 평가액 기록(합계·시장별 합계만, 계좌번호·종목 목록 없음). 값 검사는 GAS가 한다.
  if (action === "assetDailyRead" && "days" in body) {
    keys.push("days");
    if (!Number.isInteger(body.days) || body.days < 1 || body.days > 4e3) throw failure("RELAY_BAD_REQUEST", 400);
  }
  if (action === "assetDailySave") {
    keys.push("snapshot", "expectedRevision", "confirmReplace");
    if (!body.snapshot || typeof body.snapshot !== "object" || Array.isArray(body.snapshot) || JSON.stringify(body.snapshot).length > 600) throw failure("RELAY_BAD_REQUEST", 400);
  }
  // 입출금·배당 장부(매매 장부와 같은 모양)·업로드 형식 패턴(규칙만, 계좌 값 없음). 값 검사는 GAS가 한다.
  if (action === "cashLedgerSave") {
    keys.push("events", "expectedRevision", "confirmReplace");
    if (!Array.isArray(body.events) || body.events.length < 1 || body.events.length > 200) throw failure("RELAY_BAD_REQUEST", 400);
  }
  if (action === "cashLedgerUndo") keys.push("importId", "expectedRevision", "confirmReplace");
  if (action === "importPatternsSave") {
    keys.push("patterns", "expectedRevision", "confirmReplace");
    if (!Array.isArray(body.patterns) || body.patterns.length > 30 || JSON.stringify(body.patterns).length > 6e4) throw failure("RELAY_BAD_REQUEST", 400);
  }
  if (action === "nhTradeExecutions") {
    keys.push("from", "to");
    if (![body.from, body.to].every((d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)) || body.from > body.to) throw failure("RELAY_BAD_REQUEST", 400);
  }
  if (action === "tradeLedgerRead") {
    keys.push("offset", "pageSize", "filters");
    if ("revision" in body) keys.push("revision");
    if (!Number.isSafeInteger(body.offset) || body.offset < 0 || body.pageSize !== 25 || !body.filters || typeof body.filters !== "object" || Array.isArray(body.filters)) throw failure("RELAY_BAD_REQUEST", 400);
  }
  if (!equalKeys(body, keys)) throw failure("RELAY_BAD_REQUEST", 400);
  if (writes.has(action) && (body.confirmReplace !== true || typeof body.expectedRevision !== "string" || !body.expectedRevision)) throw failure("STORE_CONFIRM", 403);
}
function futureExpiry(q) {
  if (!/^\d{8}$/.test(q?.expiry || "")) return false;
  const y = Number(q.expiry.slice(0, 4)), m = Number(q.expiry.slice(4, 6)), d = Number(q.expiry.slice(6, 8)), date = new Date(Date.UTC(y, m - 1, d)), today = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10).replace(/-/g, "");
  return date.toISOString().slice(0, 10).replace(/-/g, "") === q.expiry && q.expiry >= today && String(y % 10) === q.code?.[3] && "123456789ABC"[m - 1] === q.code?.[4];
}
// NH names the KOSPI200 front contract in a short form ("선물 2703월(kp)"). Accept it for A01 only
// when its YYMM equals the verified expiry (TEST GAS v16 applies the same rule before this check).
function futureNameOk(prefix, name, expiry) {
  if (prefix === "A06") return /코스닥150|KOSDAQ150/i.test(name);
  if (/코스피200|KOSPI200/i.test(name)) return true;
  const m = /^선물(\d{4})월(?:kp|\(kp\)|\[kp\])$/i.exec(name);
  return !!m && /^\d{8}$/.test(expiry || "") && m[1] === expiry.slice(2, 6);
}
function futureResult(result, items) {
  if (result?.success !== true) return result;
  const data = {}, errors = {};
  for (const item of items) {
    const q = result.data?.[item.k], prefix = item.c, name = String(q?.name || "").replace(/\s/g, "");
    const observed = Number.isFinite(q?.observedAt) && q.observedAt > 0 && q.observedAt <= Date.now() + 3e5 && Date.now() - q.observedAt <= 4 * 864e5 ? q.observedAt : null;
    if (q && (item.k !== "k4" || observed !== null) && q.contractVerified === true && futureExpiry(q) && Number.isFinite(q.p) && q.p > 0 && Number.isFinite(q.prev) && q.prev > 0 && new RegExp("^" + prefix + "[0-9][1-9ABC]000$").test(q.code || "") && futureNameOk(prefix, name, q.expiry)) {
      data[item.k] = { p: q.p, prev: q.prev, basis: Number.isFinite(q.basis) ? q.basis : null, code: q.code, name: prefix === "A06" ? "\uCF54\uC2A4\uB2E5150 \uC120\uBB3C" : "\uCF54\uC2A4\uD53C200 \uC120\uBB3C", t: /^[0-9:]{6,8}$/.test(q.t || "") ? q.t : "", expiry: /^\d{8}$/.test(q.expiry || "") ? q.expiry : null, contractVerified: q.contractVerified === true && futureExpiry(q), observedAt: observed, observationKind: observed ? "trade" : null, marketState: "UNVERIFIED", delayStatus: "UNVERIFIED", receivedAt: (/* @__PURE__ */ new Date()).toISOString(), volume: Number.isFinite(q.volume) ? q.volume : null, turnover: Number.isFinite(q.turnover) ? q.turnover : null };
    } else {
      const raw = String(result.errors?.[item.k] || ""), match = /^(NH_(?:TOKEN|CONFIG|NETWORK|JSON|HTTP|RSP|NO_PRICE|CONTRACT|CONTRACT_CODE|CONTRACT_NAME|CONTRACT_EXPIRY|OBSERVATION|STALE|UNSUPPORTED|UPSTREAM|SYMBOL_MISMATCH))(?: \/ HTTP ([1-5][0-9]{2}))?$/.exec(raw);
      errors[item.k] = match ? match[1] + (match[2] ? " / HTTP " + match[2] : "") : q && !futureNameOk(prefix, name, q.expiry) ? "NH_CONTRACT_NAME" : "NH_NO_PRICE";
    }
  }
  return { success: true, data, errors };
}
// 국내 지수 선물: 휴장일에는 로그인만 확인하고 저장해 둔 낮 장의 마지막 값을 먼저 쓴다. 모자랄 때만 GAS(NH)에 묻는다.
// 휴장 뒤 첫 개장 전에는 평소처럼 묻되, NH 쪽 4일 제한으로 빠진 종목을 저장본으로 채운다. 저장본이 없거나 못 읽으면 예전과 같다.
async function readFutures(body, { post, store, session, later }) {
  const ids = body.items.map((x) => x.k), rest = store?.resting() === true;
  let held = {};
  if (rest && await session() === true) {
    held = await store.read(ids);
    if (ids.every((k) => held[k])) return { success: true, data: held, errors: {} };
  }
  const result = futureResult(await post(body), body.items);
  if (!store || result?.success !== true) return result;
  later(store.save(result.data));
  if (!rest && ids.some((k) => !result.data[k])) held = await store.read(ids);
  for (const k of ids) if (held[k] && (rest || !result.data[k])) { result.data[k] = held[k]; delete result.errors[k]; }
  return result;
}
async function readWithin(operation, signal) {
  if (!signal) return operation();
  if (signal.aborted) throw failure("RELAY_UPSTREAM_NETWORK");
  return new Promise((resolve, reject) => {
    const abort = () => reject(failure("RELAY_UPSTREAM_NETWORK"));
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve().then(() => {
      if (signal.aborted) throw failure("RELAY_UPSTREAM_NETWORK");
      return operation();
    }).then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}
function createHandler({ fetcher = fetch, gatewayFactory = createGateway, readDeadline = () => AbortSignal.timeout(25e3) } = {}) {
  const proof = {};
  const run = async function(request, env, ctx) {
    let lease = null, gate = null, attemptedWrite = false;
    const origin = request.headers.get("Origin") === ORIGIN;
    const headers = { "Content-Type": "application/json;charset=utf-8", "Cache-Control": "no-store", "Pragma": "no-cache", "Vary": "Origin", "X-Content-Type-Options": "nosniff", "Strict-Transport-Security": "max-age=31536000" };
    if (origin) {
      headers["Access-Control-Allow-Origin"] = ORIGIN;
      headers["Access-Control-Expose-Headers"] = "Retry-After, Server-Timing";
    }
    // Diagnostics: durations only (ms), no identifiers or payload data.
    const marks = [], started = Date.now();
    const reply = (status, value) => { if (status !== 204) headers["Server-Timing"] = [...marks, "total;dur=" + (Date.now() - started)].join(", "); return new Response(status === 204 ? null : JSON.stringify(value), { status, headers }); };
    try {
      const url = new URL(request.url);
      if (url.protocol !== "https:") throw failure("RELAY_HTTPS_REQUIRED", 403);
      const config = configuration(env);
      if (url.hostname !== config.host || url.pathname !== "/api" || url.search) throw failure("RELAY_PATH_DENIED", 404);
      if (!origin) throw failure("RELAY_ORIGIN_DENIED", 403);
      if (request.method === "OPTIONS") {
        const requested = (request.headers.get("Access-Control-Request-Headers") || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
        if (request.headers.get("Access-Control-Request-Method") !== "POST" || requested.some((x) => !["authorization", "content-type", "x-myinvest-dev-client"].includes(x))) throw failure("RELAY_PREFLIGHT_DENIED", 403);
        headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
        headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-MyInvest-Dev-Client";
        return reply(204, {});
      }
      if (request.method !== "POST") throw failure("RELAY_METHOD_DENIED", 405);
      if (request.headers.get("X-MyInvest-Dev-Client") !== "dashboard-v2-dev") throw failure("DEV_PAGE_REQUIRED", 403);
      if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw failure("RELAY_CONTENT_TYPE", 415);
      const declared = request.headers.get("Content-Length");
      if (declared && (!/^\d+$/.test(declared) || Number(declared) > 65536)) throw failure("RELAY_REQUEST_SIZE", 413);
      let raw;
      try {
        raw = await bounded(request, 65536);
      } catch (error) {
        if (error.code === "RELAY_RESPONSE_TOO_LARGE") throw failure("RELAY_REQUEST_SIZE", 413);
        throw error;
      }
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        throw failure("RELAY_BAD_REQUEST", 400);
      }
      if (!body || Array.isArray(body) || typeof body !== "object" || ["token", "backendUrl", "gasUrl", "targetUrl", "stagingBinding"].some((k) => k in body)) throw failure("RELAY_BAD_REQUEST", 400);
      const action = body.action, allowed = auth.has(action) || config.market && (action === "publicFetch" || action === "publicFetchBatch" || env.MYINVEST_KRX_DISPLAY_ENABLED === "true" && (action === "krxSavedClose" || action === "krxStockDaily" || action === "krxLeaders" || action === "krxStockSeries" || action === "krxIntraday" || action === "krxIntradayTop" || action === "krxWatch" || action === "usWatch" || action === "krxIntradayPin" || action === "krxThemeSave" || action === "krxThemes" || action === "dailyBarSave" || action === "sectorPreviewSave" || action === "sectorPreviewRead" || action === "krxPeriodTop" || action === "krxLeaderChange" || action === "krxDayTop" || action === "krxBackfillStatus" || action === "alertRules" || action === "alertTest" || action === "krxEtfTop" || action === "publicSnapshot" || action === "aiMarketBrief" || action === "usTop" || action === "moveReasons" || action === "stockNews" || action === "leaderReview")) || config.futures && action === "nhQuotes" || config.accounts && reads.has(action) || config.store && writes.has(action);
      if (!allowed) throw failure("RELAY_SCOPE_BLOCKED", 403);
      const bearer = request.headers.get("Authorization");
      if (["appVersion", "login"].includes(action)) {
        if (bearer) throw failure("RELAY_BAD_REQUEST", 400);
      } else {
        if (!/^Bearer [a-fA-F0-9]{64}$/.test(bearer || "")) throw failure("AUTH_REQUIRED", 401);
        body.token = bearer.slice(7);
      }
      validatePayload(body);
      gate = env.GATE.get(env.GATE.idFromName("isolated-relay-gate-v1"));
      const ip = request.headers.get("CF-Connecting-IP");
      if (!ip) throw failure("RELAY_CONFIG_INVALID", 503);
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(config.expected.scriptHash + "|" + ip));
      const ipHash = Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, "0")).join("");
      const g0 = Date.now(), quota = await gate.fetch("https://gate/acquire", { method: "POST", body: JSON.stringify({ ipHash, login: action === "login", ...(action === "publicFetchBatch" ? { units: body.urls.length } : {}) }) });
      marks.push("gate;dur=" + (Date.now() - g0));
      if (!quota.ok) {
        headers["Retry-After"] = quota.status === 429 ? "60" : "5";
        throw failure(quota.status === 429 ? "RELAY_RATE_LIMIT" : "RELAY_BUSY", quota.status);
      }
      lease = (await quota.json()).lease;
      if (typeof lease !== "string") throw failure("RELAY_CONFIG_INVALID", 503);
      const readSignal = (action === "publicFetch" || action === "publicFetchBatch" || action === "krxSavedClose" || action === "krxStockDaily" || action === "krxLeaders" || action === "krxStockSeries" || action === "krxIntraday" || action === "krxIntradayTop" || action === "krxWatch" || action === "usWatch" || action === "krxIntradayPin" || action === "krxThemeSave" || action === "krxThemes" || action === "dailyBarSave" || action === "sectorPreviewSave" || action === "sectorPreviewRead" || action === "krxPeriodTop" || action === "krxLeaderChange" || action === "krxDayTop" || action === "krxBackfillStatus" || action === "alertRules" || action === "alertTest" || action === "krxEtfTop" || action === "publicSnapshot" || action === "aiMarketBrief" || action === "usTop" || action === "moveReasons" || action === "stockNews" || action === "leaderReview") ? readDeadline() : null, gateway = gatewayFactory(config, fetcher, proof, readSignal, marks, gate, (action === "publicFetch" || action === "publicFetchBatch") && env.MYINVEST_KRX_DISPLAY_ENABLED === "true" && typeof env.MARKET_D1?.prepare === "function" ? createPublicSnap({db:env.MARKET_D1}) : null, (action === "publicFetch" || action === "publicFetchBatch") && env.MYINVEST_KRX_DISPLAY_ENABLED === "true" && typeof env.MARKET_D1?.prepare === "function" ? createUsDaily({db:env.MARKET_D1}) : null), v0 = Date.now(), metadata = await readWithin(() => gateway.verify(), readSignal);
      marks.push("verify;dur=" + (Date.now() - v0));
      let result;
      if (action === "appVersion") result = { ...metadata, relayProfile: "persistent", developmentUserLayout: !!(config.accounts && config.store), developmentPublicMarket: config.market, developmentPublicFutures: config.futures, developmentIndustryMarket: config.market, developmentFuturesReadVersion: 2, developmentReadResilienceVersion: 1, developmentFiveMinuteReferenceVersion: config.market ? 1 : 0, developmentPublicBatchVersion: config.market ? 1 : 0, developmentPublicBatchMax: config.market ? PUBLIC_BATCH_MAX : 0, developmentAccountReads: config.accounts, developmentExternalStore: config.store, developmentExternalTestStore: false };
      else if (action === "krxSavedClose") {
        const read = createKrxSavedCloseRead({db:env.MARKET_D1, authorizeSession: (token) => publicSessionOk(token, gateway.post, marks, gate)});
        const value = await readWithin(() => read(body.token, body), readSignal);
        if (value.status === "denied") throw failure("AUTH_REQUIRED", 401);
        if (value.status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
        if (value.status !== "ok") throw failure("RELAY_BUSY", 503);
        result = { success: true, items: value.items };
      }
      else if (action === "krxStockDaily") {
        const history = createKrxStockHistory({db:env.MARKET_D1});
        // 하루치를 읽은 뒤 일봉 보관에 없으면 응답과 별도로 막대로 옮긴다(D1 내부 처리).
        const read = createKrxStockDailyRead({db:env.MARKET_D1, readKey:() => env.KRX_API_KEY, authorizeSession: (token) => publicSessionOk(token, gateway.post, marks, gate),
          onDay: (day) => ctx?.waitUntil?.(history.hasDay(day).then((has) => has ? null : history.ingest(day)).catch(() => {}))});
        const { token: _t, action: _a, ...query } = body;
        const value = await readWithin(() => read(body.token, query, readSignal), readSignal);
        if (value.status === "denied") throw failure("AUTH_REQUIRED", 401);
        if (value.status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
        if (value.status === "ok") result = { success: true, tradingDay: value.tradingDay, source: value.source, fields: value.fields, counts: value.counts, storedAt: value.storedAt, rows: value.rows };
        else result = { success: false, code: "KRX_" + ({ "not-published": "NOT_PUBLISHED", empty: "EMPTY", unconfigured: "UNCONFIGURED", "key-denied": "KEY_DENIED", budget: "BUDGET", "rate-limited": "RATE_LIMITED", timeout: "TIMEOUT" }[value.status] || "UPSTREAM"), layer: "krx", ...(value.tradingDay ? { tradingDay: value.tradingDay } : {}) };
      }
      else if (action === "krxLeaders" || action === "krxStockSeries") {
        if (await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate), readSignal) !== true) throw failure("AUTH_REQUIRED", 401);
        const history = createKrxStockHistory({db:env.MARKET_D1});
        const value = action === "krxLeaders" ? await readWithin(() => history.leaders({ ...("minValue" in body ? { minValue: body.minValue } : {}), ...("filter" in body ? { filter: body.filter } : {}), ...("top" in body ? { top: body.top } : {}) }), readSignal)
          : await readWithin(() => history.series(body.codes, "days" in body ? { days: body.days } : {}), readSignal);
        if (value.status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
        // 과거 일봉 채우기: 요청마다 최대 하루치, 하루 10일 한도. 응답을 기다리게 하지 않는다.
        if (action === "krxLeaders") ctx?.waitUntil?.((async () => {
          const reader = createKrxStockDailyRead({db:env.MARKET_D1, readKey:() => env.KRX_API_KEY, authorizeSession: async () => true});
          // 최신 공개일부터 거꾸로 비어 있는 날 하나(휴장일 기록은 건너뜀). 새 영업일이 먼저 채워진다.
          // 예약 실행이 미뤄 둔 날(아직 공개 전·빈 응답)은 2시간 동안 묻지 않고 그 앞 날을 채운다.
          const pend = await history.runGet("pending"), t = Date.now();
          const [day] = (await history.missing(krxLatestCandidate(t), { limit: 2 })).filter(d => !(pend?.v === d && t - pend.at < 7200000));
          if (!day || !await history.takeBackfill()) return;
          const got = await reader.loadDay(day);
          // 예약 실행과 같은 하루 한도에 함께 센다(D1 쓰기 한도 보호).
          if (got.status === "ok") { const r = await history.ingest(day); if (r?.status === "ok") await history.chargeBackfill(r.count); }
        })().catch(() => {}));
        if (value.status === "empty") result = { success: false, code: "KRX_EMPTY", layer: "krx" };
        else result = action === "krxLeaders" ? { success: true, tradingDay: value.day, storedDays: value.storedDays, source: "KRX", fields: value.fields, rows: value.rows }
          : { success: true, source: "KRX", from: value.from, to: value.to, fields: value.fields, series: value.series };
      }
      else if (action === "dailyBarSave" || action === "sectorPreviewSave" || action === "sectorPreviewRead") {
        if (await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate), readSignal) !== true) throw failure("AUTH_REQUIRED", 401);
        const history = createKrxStockHistory({db:env.MARKET_D1});
        const value = await readWithin(() => action === "dailyBarSave" ? history.saveBars(body.items) : action === "sectorPreviewSave" ? history.savePreview(body.key, body.wire, body.received) : history.readPreview(body.key), readSignal);
        if (value.status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
        if (value.status === "budget") result = { success: false, code: "DAILY_BAR_BUDGET", layer: "relay" };
        else result = action === "dailyBarSave" ? { success: true, saved: value.saved } : action === "sectorPreviewSave" ? { success: true } : { success: true, wire: value.wire, received: value.received };
      }
      else if (action === "krxThemeSave" || action === "krxThemes") {
        if (await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate), readSignal) !== true) throw failure("AUTH_REQUIRED", 401);
        const history = createKrxStockHistory({db:env.MARKET_D1});
        const value = await readWithin(() => action === "krxThemeSave" ? history.saveThemes(body.day, body.themes) : history.themes({ ...("days" in body ? { days: body.days } : {}), ...("no" in body ? { no: body.no } : {}), ...("top" in body ? { top: body.top } : {}) }), readSignal);
        if (value.status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
        result = action === "krxThemeSave" ? { success: true, saved: value.saved } : { success: true, days: value.days, fields: value.fields, rows: value.rows };
      }
      else if (action === "leaderReview") {
        // 복기: 주도주·대장주 선정 기록과 마감 뒤 채점 읽기(공개 시세만, 쓰기 없음).
        if (await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate), readSignal) !== true) throw failure("AUTH_REQUIRED", 401);
        const { status, ...value } = await readWithin(() => createReview({ db: env.MARKET_D1 }).read({ ...("market" in body ? { market: body.market } : {}), ...("days" in body ? { days: body.days } : {}), ...("before" in body ? { before: body.before } : {}), ...("results" in body ? { results: body.results } : {}) }), readSignal);
        if (status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
        result = { success: true, ...value };
      }
      else if (action === "krxPeriodTop" || action === "krxBackfillStatus") {
        if (await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate), readSignal) !== true) throw failure("AUTH_REQUIRED", 401);
        const history = createKrxStockHistory({db:env.MARKET_D1});
        const opts = {}; for (const k of ["period", "minCap", "minValue", "near", "hiPct", "loPct", "rsPct", "top"]) if (k in body) opts[k] = body[k];
        const value = await readWithin(() => action === "krxPeriodTop" ? history.period(opts) : history.backfillStatus(), readSignal);
        if (value.status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
        if (value.status === "empty") result = { success: false, code: "KRX_EMPTY", layer: "krx" };
        else result = action === "krxPeriodTop" ? { success: true, day: value.day, days: value.days, fields: value.fields, rows: value.rows }
          : { success: true, storedDays: value.storedDays, keepDays: value.keepDays, latest: value.latest, oldest: value.oldest, todayRows: value.todayRows, rowCap: value.rowCap, rowUnit: value.rowUnit, stat: value.stat, ...(await readWithin(() => collectStatus(env, history), readSignal)) };
      }
      else if (action === "krxLeaderChange") {
        // 기간별 상위 20의 전날 대비 변화(저장된 공개 종목 목록만).
        if (await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate), readSignal) !== true) throw failure("AUTH_REQUIRED", 401);
        const value = await readWithin(() => createKrxStockHistory({db:env.MARKET_D1}).leaderChange(), readSignal);
        result = { success: true, day: value.day, items: value.items };
      }
      else if (action === "publicSnapshot") {
        // 저장된 공개 시세 묶음(외부 조회 없음). 화면 첫 그리기용.
        if (await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate), readSignal) !== true) throw failure("AUTH_REQUIRED", 401);
        const value = await readWithin(() => createPublicSnap({db:env.MARKET_D1}).snapshot(body.urls), readSignal);
        if (value.status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
        result = { success: true, items: value.items };
      }
      else if (action === "krxEtfTop") {
        // ETF 기간 순위는 저장된 KRX ETF 일별만 읽는다(외부 호출 없음). 키 미승인이면 KRX_KEY_DENIED.
        if (await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate), readSignal) !== true) throw failure("AUTH_REQUIRED", 401);
        const opts = {}; for (const k of ["period", "minNet", "maxGap", "top", "sort"]) if (k in body) opts[k] = body[k];
        const value = await readWithin(() => createKrxEtfDaily({db:env.MARKET_D1}).top(opts), readSignal);
        if (value.status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
        result = value.status === "empty" ? { success: false, code: value.key === "denied" ? "KRX_KEY_DENIED" : "KRX_EMPTY", layer: "krx" }
          : { success: true, day: value.day, base: value.base, netDay: value.netDay, netBase: value.netBase, days: value.days, bench: value.bench, rows: value.rows };
      }
      else if (action === "krxDayTop") {
        if (await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate), readSignal) !== true) throw failure("AUTH_REQUIRED", 401);
        const value = await readWithin(() => createIntradayCollector({db:env.MARKET_D1}).dayTop("codes" in body ? body.codes : [], { lead: body.lead === true }), readSignal);
        if (value.status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
        result = value.status === "empty" ? { success: false, code: "KRX_EMPTY", layer: "krx" } : { success: true, day: value.day, fields: value.fields, rows: value.rows };
      }
      else if (action === "alertRules" || action === "alertTest") {
        // 알림 규칙(종목·목표가·손절가)은 AI 뉴스와 같이 주인 계정만 읽고 바꾼다. 다른 계정에는 규칙도 설정 여부도 주지 않는다.
        // 비밀값(토큰·대화 번호)은 응답에 넣지 않고 설정 여부만 알린다.
        const who = await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate, true), readSignal);
        if (who === "NOT_OWNER") result = { success: true, status: "failed", sent: false, reason: "OWNER_ONLY" };
        else {
        if (who !== true) throw failure("AUTH_REQUIRED", 401);
        const ready = typeof env.TELEGRAM_BOT_TOKEN === "string" && typeof env.TELEGRAM_CHAT_ID === "string";
        // 저장소(D1) 문제는 502 대신 종류만 알려 준다(메시지·값은 돌려주지 않음).
        try {
        const alerts = createAlerts({db:env.MARKET_D1});
        // 결과는 항상 success:true로 돌려주고 sent·reason으로 구분한다(화면 오류 정리 단계가 낯선 코드를 지우지 않도록).
        if (action === "alertTest") { const v = await readWithin(() => alerts.test(env), readSignal); result = { success: true, sent: v.status === "ok", reason: v.reason, telegram: ready, ...(v.status === "failed" ? { tgHttp: v.http, tgDesc: v.desc } : {}) }; }
        else {
          const v = await readWithin(() => "rules" in body ? alerts.save(body.rules, body.cfg) : alerts.readAll(), readSignal);
          if (v.status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
          result = { success: true, rules: v.rules, cfg: v.cfg, telegram: ready };
        }
        } catch (e) {
          if (e?.code) throw e;
          result = { success: true, sent: false, reason: storeProblem(e), telegram: ready, store: false };
        }
        }
      }
      else if (action === "aiMarketBrief") {
        // 공개 자료만 모아 Gemini 무료 API로 요약한다. 키는 비밀값(GEMINI_API_KEY)으로만 읽고 응답에 넣지 않는다.
        // 최근 것·목록·지난 글·생성 모두 주인 계정만. 다른 계정에는 내용도 목록도 횟수도 주지 않는다.
        const who = await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate, true), readSignal);
        if (who === "NOT_OWNER") result = { success: true, status: "failed", reason: "OWNER_ONLY" };
        else {
        if (who !== true) throw failure("AUTH_REQUIRED", 401);
        const gateOp = async (op) => { const r = await gate.fetch("https://gate/ai-brief", { method: "POST", body: JSON.stringify(op) }); if (!r.ok) throw Error("AI_GATE"); return r.json(); };
        // 미국 종목은 미국 TOP20 화면이 받아 둔 저장본만 읽는다(새로 받지 않음).
        const usRows = async () => { const r = await gate.fetch("https://gate/us-top", { method: "POST", body: JSON.stringify({ op: "get" }) }); return r.ok ? (await r.json()).last : null; };
        const ai = createAiMarketBrief({ db: env.MARKET_D1, env, gateOp, callModel: egressCaller(env.GATE), readNews: newsCaller(env.GATE), usRows, deadline: started + 23e3 });
        let v;
        try { v = body.generate === true ? await ai.generate({ outlook: body.outlook, missing: body.noOutlook }) : body.read ? await ai.read(body.read) : await ai.latest(); } catch { v = { status: "failed", reason: "STORE" }; }
        result = { success: true, ...v, ai: typeof env.GEMINI_API_KEY === "string" && env.GEMINI_API_KEY.length >= 20 };
        }
      }
      else if (action === "usTop") {
        // 미국 TOP20 재료. 다른 키는 받지 않는다(validatePayload). 실패해도 502 대신 사유만 돌려준다(화면이 안내).
        if (await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate), readSignal) !== true) throw failure("AUTH_REQUIRED", 401);
        const gateOp = async (op) => { const r = await gate.fetch("https://gate/us-top", { method: "POST", body: JSON.stringify(op) }); if (!r.ok) throw Error("US_TOP_GATE"); return r.json(); };
        let v;
        try { v = await createUsTop({ gateOp, deadline: started + 20e3 }).read(); } catch { v = { status: "failed", reason: "STORE" }; }
        result = { success: true, ...v };
      }
      else if (action === "moveReasons") {
        // 크게 움직인 날의 공시·뉴스. 외부 읽기와 저장은 별도 이름 객체가 맡고, 실패해도 사유만 돌려준다.
        if (await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate), readSignal) !== true) throw failure("AUTH_REQUIRED", 401);
        if ("dividends" in body) result = { success: true, ...await reasonsCaller(env.GATE)({ dividends: body.dividends }) };
        else {
        // 뉴스가 막히면 이 기능을 아는 TEST GAS로 한 번 대신 읽는다(검색말은 객체가 만들고, TEST GAS가 형식을 다시 검사한다).
        const readGas = metadata?.developmentNewsRss === 1 ? (a) => gateway.post({ action: "devNewsRss", token: body.token, q: a.q, stock: a.lang }) : null;
        result = { success: true, ...await withGas({ call: reasonsCaller(env.GATE), readGas, left: () => started + 22e3 - Date.now() })({ symbol: body.symbol, market: body.market, names: body.names, ...(body.events === true ? { events: true } : { days: body.days }), ...(body.force === true ? { force: true } : {}) }) };
        }
      }
      else if (action === "stockNews") {
        // 보유 종목 이름이 들어 있어 읽기·켜기·끄기 모두 주인 계정만. 다른 계정에는 켰는지도 알려 주지 않는다.
        const who = await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate, true), readSignal);
        if (who === "NOT_OWNER") result = { success: true, status: "failed", reason: "OWNER_ONLY" };
        else {
          if (who !== true) throw failure("AUTH_REQUIRED", 401);
          const call = newsCallerFor(env.GATE);
          // fill: 막힌 종목 뉴스를 TEST GAS로 대신 읽어 채운다(최대 3종목). 이 기능을 모르는 TEST GAS면 읽기와 같다.
          if (body.op === "fill") result = { success: true, ...await fillNews({ call, readGas: metadata?.developmentNewsRss === 1 ? (a) => gateway.post({ action: "devNewsRss", token: body.token, q: a.q, stock: a.lang }) : null, left: () => started + 22e3 - Date.now() }) };
          else result = { success: true, ...await call({ op: body.op, ...("code" in body ? { code: body.code } : {}), ...("list" in body ? { alert: body.alert, list: body.list } : {}) }) };
        }
      }
      else if (action === "krxIntradayTop") {
        if (await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate), readSignal) !== true) throw failure("AUTH_REQUIRED", 401);
        const value = await readWithin(() => createIntradayCollector({db:env.MARKET_D1}).top("top" in body ? body.top : 100), readSignal);
        if (value.status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
        result = value.status === "empty" ? { success: false, code: "KRX_EMPTY", layer: "krx" } : { success: true, day: value.day, t: value.t, fields: value.fields, rows: value.rows };
      }
      else if (action === "krxIntraday" || action === "krxWatch" || action === "krxIntradayPin") {
        if (await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate), readSignal) !== true) throw failure("AUTH_REQUIRED", 401);
        const store = createIntradayCollector({db:env.MARKET_D1});
        const value = await readWithin(() => action === "krxIntraday" ? store.series(body.codes, body.day) : action === "krxWatch" ? store.watch(body.codes) : store.pin(body.day, body.codes), readSignal);
        if (value.status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
        if (value.status === "empty") result = { success: false, code: "KRX_EMPTY", layer: "krx" };
        else result = action === "krxIntraday" ? { success: true, day: value.day, fields: value.fields, series: value.series } : action === "krxWatch" ? { success: true, codes: value.codes } : { success: true };
      }
      else if (action === "usWatch") {
        // 주인만 보낼 수 있다(다른 계정이 표를 채우지 못하게).
        const who = await readWithin(() => publicSessionOk(body.token, gateway.post, marks, gate, true), readSignal);
        if (who === "NOT_OWNER") result = { success: true, status: "failed", reason: "OWNER_ONLY" };
        else {
          if (who !== true) throw failure("AUTH_REQUIRED", 401);
          const value = await readWithin(() => createUsDaily({db:env.MARKET_D1}).watch(body.codes), readSignal);
          if (value.status === "invalid") throw failure("RELAY_BAD_REQUEST", 400);
          // 보낸 것 가운데 표에 실제로 있는 개수만 돌려준다.
          result = { success: true, count: value.count };
        }
      }
      else if (action === "publicFetch") {
        const info = {}, text = await readWithin(() => gateway.public(body.url, body.token, info), readSignal);
        // 외부가 실패해 저장본을 대신 준 경우만 표시한다(화면이 예비 조회처로 넘어갈 수 있게).
        result = { success: true, text, ...(info.stale ? { stale: true } : {}) };
      }
      else if (action === "publicFetchBatch") result = { success: true, items: await gateway.publicBatch(body.urls, body.token) };
      else if (action === "nhQuotes") result = await readFutures(body, { post: gateway.post, session: () => publicSessionOk(body.token, gateway.post, marks, gate), later: (p) => ctx?.waitUntil?.(p),
        store: env.MYINVEST_KRX_DISPLAY_ENABLED === "true" && typeof env.MARKET_D1?.prepare === "function" ? createFutureClose({db:env.MARKET_D1}) : null });
      else {
        attemptedWrite = writes.has(action);
        if (action === "logout") marks.push("revoke;desc=" + await revokePublicSession(body.token, gate));
        result = await gateway.post(body);
      }
      if (result.success !== true) result = { success: false, code: safeCode.has(result.code) ? result.code : "GAS_REJECTED", layer: ["gas", "storage", "nh", "krx"].includes(result.layer) ? result.layer : "gas", ...safeMessages.has(result.message) ? { message: result.message } : {}, ...(result.layer === "krx" && typeof result.tradingDay === "string" && /^\d{4}-\d\d-\d\d$/.test(result.tradingDay) ? { tradingDay: result.tradingDay } : {}), mustChangePassword: result.mustChangePassword === true };
      return reply(200, result);
    } catch (error) {
      const code = attemptedWrite ? "RELAY_WRITE_OUTCOME_UNKNOWN" : publicCodes.has(error.code) ? error.code : "RELAY_BAD_RESPONSE";
      return reply(Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 502, { success: false, code, layer: "relay", ...(code === "RELAY_PUBLIC_FAILED" && Number.isInteger(error.upstreamHttp) && error.upstreamHttp >= 100 && error.upstreamHttp <= 599 ? { upstreamHttp: error.upstreamHttp } : {}) });
    } finally {
      if (lease && gate) await gate.fetch("https://gate/release", { method: "POST", body: JSON.stringify({ lease }) }).catch(() => {
      });
    }
  };
  // 폰이 응답 전에 연결을 끊어도 (최대 30초) 마저 실행해 자리(lease)를 돌려준다. 안 그러면 만료(130초)까지 자리가 묶인다.
  return function(request, env, ctx) {
    const running = run(request, env, ctx);
    ctx?.waitUntil?.(running.then(() => {}, () => {}));
    return running;
  };
}
var RelayGate = class {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }
  async fetch(request) {
    let input;
    try {
      input = await request.json();
    } catch {
      return new Response(null, { status: 400 });
    }
    const memoPath = new URL(request.url).pathname;
    // AI 지금 장 요약의 하루 횟수·간격·저장본(한 칸). 이 문지기 안에서 차례대로 처리된다.
    // 미국 TOP20 재료(Yahoo 무료 목록) 저장본 한 칸과 받는 중 잠금.
    if (memoPath === "/us-top") return new Response(JSON.stringify(await usTopGateOp(this.state.storage, input)), { headers: { "Content-Type": "application/json" } });
    // 크게 움직인 날의 공시·뉴스(별도 이름 객체와 그 저장소에서만). 키는 이 객체의 env에서 읽고 응답에 넣지 않는다.
    if (memoPath === "/move-reasons") return new Response(JSON.stringify(await moveReasonsOp({ storage: this.state.storage, env: this.env, input, inflight: this.reasonJobs ??= new Map() })), { headers: { "Content-Type": "application/json" } });
    // 내 종목 소식(별도 이름 객체와 그 저장소에서만). run은 5분 예약 실행만 부른다(중계 요청 검사에서 막음).
    if (memoPath === "/my-news") return new Response(JSON.stringify(await myNewsOp({ storage: this.state.storage, env: this.env, input, lock: this.newsLock ??= {} })), { headers: { "Content-Type": "application/json" } });
    // Gemini만 미국 쪽 별도 이름 객체에서 부른다(고정 주소, 키는 이 객체의 env에서). 문지기 저장소는 쓰지 않는다.
    if (memoPath === "/gemini") return new Response(JSON.stringify(await geminiEgressOp(this.env, input)), { headers: { "Content-Type": "application/json" } });
    // 공개 뉴스 읽기·묶기(고정 주소·고정 검색어). 별도 이름 객체에서 돌려 Worker 처리시간을 아낀다. 저장소는 쓰지 않는다.
    if (memoPath === "/news") return new Response(JSON.stringify(await newsOp(input)), { headers: { "Content-Type": "application/json" } });
    if (memoPath === "/ai-brief") return new Response(JSON.stringify(await aiBriefGateOp(this.state.storage, input)), { headers: { "Content-Type": "application/json" } });
    if (memoPath === "/memo-get" || memoPath === "/memo-put") {
      // Shared short-lived memo for all isolates: GAS identity proof and positive public-read
      // session checks. In-memory only (lost on eviction = safe miss), bounded, hex64 keys.
      this.memo ??= new Map();
      const t = Date.now();
      for (const [k, v] of this.memo) if (v.until <= t) this.memo.delete(k);
      const json = (v) => new Response(JSON.stringify(v), { headers: { "Content-Type": "application/json" } });
      // Revocations are durable (survive eviction); everything else in the memo is a safe miss.
      if (!this.revoked) { this.revoked = await this.state.storage.get("public-revoked-v1") || {}; this.reuseOffUntil = await this.state.storage.get("public-reuse-off-v1") || 0; }
      for (const k of Object.keys(this.revoked)) if (this.revoked[k] <= t) delete this.revoked[k];
      const reuseOff = this.reuseOffUntil > t;
      if (memoPath === "/memo-get") {
        if (!Array.isArray(input?.keys) || input.keys.length > 4 || !input.keys.every((k) => /^[a-f0-9]{64}$/.test(k))) return new Response(null, { status: 400 });
        const values = {};
        for (const k of input.keys) if (this.revoked[k] > t) values[k] = true; else if (this.memo.has(k)) values[k] = this.memo.get(k).value;
        return json({ values, ...(input.session === true && reuseOff ? { reuseOff: true } : {}) });
      }
      const raw = JSON.stringify(input?.value ?? null);
      if (!/^[a-f0-9]{64}$/.test(input?.key || "") || !Number.isSafeInteger(input?.ttl) || input.ttl < 1 || input.ttl > 3e5 || raw.length > 8192 || input.unlessRevoked !== void 0 && !/^[a-f0-9]{64}$/.test(input.unlessRevoked)) return new Response(null, { status: 400 });
      if (input.revoke === true) {
        if (Object.keys(this.revoked).length >= 4096) {
          // Cap reached: stop all public-session reuse for the revoke window instead of dropping a
          // revocation. Every public read then asks GAS, which already refuses the token.
          this.reuseOffUntil = Math.max(this.reuseOffUntil || 0, t + input.ttl);
          await this.state.storage.put("public-reuse-off-v1", this.reuseOffUntil);
          for (const [k, v] of this.memo) if (v.value === true) this.memo.delete(k);
          return json({ revoked: true, reuseOff: true });
        }
        this.revoked[input.key] = Math.max(this.revoked[input.key] || 0, t + input.ttl);
        await this.state.storage.put("public-revoked-v1", this.revoked);
        return json({ revoked: true });
      }
      if (input.unlessRevoked && this.revoked[input.unlessRevoked] > t) return json({ refused: true });
      if (input.unlessRevoked && reuseOff) return json({ skipped: true });
      if (input.forget === true) this.memo.delete(input.key);
      else { if (this.memo.size >= 512) this.memo.clear(); this.memo.set(input.key, { until: t + input.ttl, value: input.value ?? null }); }
      return json({});
    }
    const now = Date.now(), release = new URL(request.url).pathname === "/release";
    return this.state.storage.transaction(async (tx) => {
      let state = await tx.get("quota") || { start: now, total: 0, login: 0, ips: {}, leases: {} };
      if (now - state.start >= 6e4) state = { ...state, start: now, total: 0, login: 0, ips: {} };
      for (const [id, expiry] of Object.entries(state.leases)) if (expiry <= now) delete state.leases[id];
      if (release) {
        if (typeof input.lease === "string") delete state.leases[input.lease];
        await tx.put("quota", state);
        return new Response("{}", { headers: { "Content-Type": "application/json" } });
      }
      if (!/^[a-f0-9]{64}$/.test(input.ipHash) || typeof input.login !== "boolean" || input.units !== void 0 && (!Number.isInteger(input.units) || input.units < 1 || input.units > 12 || input.login)) return new Response(null, { status: 400 });
      const units = input.units ?? 1;
      if (state.total + units > 240 || input.login && state.login >= 30) return new Response("{}", { status: 429 });
      const ip = state.ips[input.ipHash] || { total: 0, login: 0 };
      state.total += units;
      ip.total += units;
      if (input.login) {
        state.login++;
        ip.login++;
      }
      state.ips[input.ipHash] = ip;
      let status = 200;
      if (state.total > 240 || ip.total > 120 || state.login > 30 || ip.login > 6) status = 429;
      else if (Object.keys(state.leases).length >= 4) status = 503;
      const lease = status === 200 ? crypto.randomUUID() : null;
      if (lease) state.leases[lease] = now + 13e4;
      await tx.put("quota", state);
      return new Response(JSON.stringify({ lease }), { status, headers: { "Content-Type": "application/json" } });
    });
  }
};
var legacy_worker_default = { fetch: createHandler() };

// ../../tmp/myinvest-calendar.ZaC0JO/source/private-calendar-entry.mjs
var import_google_calendar_relay_overlay = __toESM(require_google_calendar_relay_overlay(), 1);
var applied = import_google_calendar_relay_overlay.default.createCalendarRelayOverlay({ legacy: legacy_worker_exports });
var RelayGate2 = applied.RelayGate;
var private_calendar_entry_default = applied.worker;
export {
  RelayGate2 as RelayGate,
  allowedMarketUrl,
  configuration,
  createGateway,
  createHandler,
  private_calendar_entry_default as default
};
