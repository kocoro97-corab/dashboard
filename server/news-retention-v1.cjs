'use strict';
// Local candidate defaults. Retention is based on original publication, not retrieval or correction time.
const DAY=86400000, KST=9*3600000, NEWS_RETENTION_MS=21*DAY, STRATEGY_NEWS_MS=2*DAY;
const validClock=n=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000-KST;
function eligible(publishedAt,now,age=NEWS_RETENTION_MS){return validClock(now)&&Number.isSafeInteger(publishedAt)&&publishedAt>0&&publishedAt<=now&&now-publishedAt<age;}
function fullDayStart(now){if(!validClock(now))throw Error('NEWS_CLOCK');const cutoff=now-NEWS_RETENTION_MS+KST;return new Date(Math.floor(cutoff/DAY)*DAY+DAY).toISOString().slice(0,10);}
function pruneArchive(stream,now){if(!validClock(now))throw Error('NEWS_CLOCK');if(!stream||stream.provider!=='NAVER_NEWS')return stream;const keep=r=>r?.provider==='NAVER_NEWS'&&r.precision==='instant'&&eligible(Date.parse(r.publishedAt),now);const records=stream.records.filter(keep),keys=new Set(records.map(r=>r.key));const m=stream.coverageV1;if(!m)return {...stream,records};return {...stream,records,coverageV1:{...m,variants:m.variants.filter(v=>keys.has(v.record?.key)&&keep(v.record)),windows:m.windows.filter(w=>w.start>=fullDayStart(now))}};}
function pruneFeed(snapshot,now){if(!validClock(now))throw Error('NEWS_CLOCK');return snapshot?.kind==='news'?{...snapshot,items:snapshot.items.filter(r=>eligible(r.publishedAt,now))}:snapshot;}
module.exports=Object.freeze({NEWS_RETENTION_MS,STRATEGY_NEWS_MS,eligible,fullDayStart,pruneArchive,pruneFeed});
