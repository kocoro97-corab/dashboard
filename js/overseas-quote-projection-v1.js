/* Offline candidate contract; not loaded by any dashboard or transport. */
(function(root){
 'use strict';
 const QUOTE_MAX_AGE_MS=30*1000;
 const listing=/^[A-Z]{2}:[A-Z0-9]{4}:[A-Z0-9][A-Z0-9._-]{0,14}$/;
 const currencyCode=/^[A-Z]{3}$/;
 const positive=value=>typeof value==='number'&&Number.isFinite(value)&&value>0;
 const timestamp=value=>Number.isSafeInteger(value)&&value>0;
 const currency=value=>typeof value==='string'&&currencyCode.test(value)&&!['KRW','XXX','XTS'].includes(value);
 const accountValue=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
 function project({holding,quote,now}={}){
  const brokerBalance=Object.freeze({
   valuationKrw:accountValue(holding?.evalAmount),
   profitKrw:accountValue(holding?.profit),
   returnPct:accountValue(holding?.returnRate),
   receivedAt:timestamp(holding?.receivedAt)?holding.receivedAt:null
  });
  const fail=reason=>Object.freeze({status:'withheld',reason,brokerBalance,estimate:null});
  if(!timestamp(now)||holding?.market!=='overseas'||holding.positionVerified!==true||holding.positionFresh!==true||
     !timestamp(holding.receivedAt)||holding.receivedAt>now||holding.draft===true||holding.partial===true||holding.stale===true)
   return fail('POSITION_UNVERIFIED');
  const id=holding.instrumentId;
  if(typeof id!=='string'||!listing.test(id)||id.split(':')[2]!==holding.code||
     quote?.identity?.verified!==true||quote.identity.instrumentId!==id||quote.provider!=='NH')
   return fail('LISTING_UNVERIFIED');
  if(!currency(holding.currency)||quote.currency!==holding.currency)return fail('CURRENCY_MISMATCH');
  if(!timestamp(quote.observedAt)||!timestamp(quote.receivedAt)||quote.observedAt>quote.receivedAt||quote.receivedAt>now)
   return fail('QUOTE_TIME_UNVERIFIED');
  if(now-quote.observedAt>=QUOTE_MAX_AGE_MS||quote.delayed===true||quote.refreshFailed===true)return fail('QUOTE_NOT_CURRENT');
  if(!positive(quote.price)||!positive(holding.quantity)||!positive(holding.avgPrice))return fail('ESTIMATE_INPUT_UNVERIFIED');
  const valuation=quote.price*holding.quantity,cost=holding.avgPrice*holding.quantity;
  const profit=valuation-cost,returnPct=(quote.price/holding.avgPrice-1)*100;
  if(!positive(valuation)||!positive(cost)||![profit,returnPct].every(Number.isFinite))return fail('ESTIMATE_OUT_OF_RANGE');
  const estimate=Object.freeze({kind:'native-currency-estimate',provider:'NH',instrumentId:id,currency:quote.currency,
   valuation,profit,returnPct,quoteObservedAt:quote.observedAt,quoteReceivedAt:quote.receivedAt,
   positionReceivedAt:holding.receivedAt});
  return Object.freeze({status:'estimate',brokerBalance,estimate});
 }
 const api=Object.freeze({project});
 if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestOverseasQuoteProjectionV1=api;
})(globalThis);
