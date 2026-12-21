(function(root){
  'use strict';
  const finite=value=>Number.isFinite(value)?value:null;
  const sum=values=>values.some(value=>!Number.isFinite(value))?null:finite(values.reduce((total,value)=>total+value,0));
  // GAS는 'yyyy-MM-dd HH:mm:ss'(한국 시각, 시간대 표시 없음)로 준다. 기기 시간대와 상관없이 한국 시각으로 읽는다.
  const KST_TEXT=/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/;
  function time(value){const kst=typeof value==='string'&&KST_TEXT.exec(value.trim()),n=typeof value==='number'?value:kst?Date.parse(kst[1]+'T'+kst[2]+'+09:00'):typeof value==='string'?Date.parse(value):NaN,date=new Date(n);return Number.isFinite(date.getTime())&&n>0&&n<=Date.now()+60000?date.toISOString():null}
  // 시세 후보 고르기: 시각이 확인된 값만, 가장 새 시각 우선(같으면 관측 시각이 수신 시각보다 우선).
  // 수신 시각은 관측 시각으로 바꿔 적지 않고 priceBasis로 구분한다.
  function priceCandidates(row){
    const list=[];
    if(Number.isFinite(row.currentPrice)&&row.currentPrice>0){
      if(row.observedAt)list.push({price:row.currentPrice,at:row.observedAt,basis:'observed',source:row.quoteSource||row.source||null});
      else if(row.priceReceivedAt)list.push({price:row.currentPrice,at:row.priceReceivedAt,basis:'received',source:row.quoteSource||row.source||null});
    }
    const q=row.sharedQuote;if(q&&Number.isFinite(q.price)&&q.price>0&&q.at)list.push(q);
    return list;
  }
  function pickPrice(items){
    let best=null;
    for(const x of items)for(const c of priceCandidates(x.row)){const t=Date.parse(c.at),b=best?Date.parse(best.at):-Infinity;if(t>b||t===b&&c.basis==='observed'&&best.basis!=='observed')best=c}
    return best;
  }
  function consolidate(details,analysis){
    const grouped=new Map();
    details.forEach((row,i)=>{
      const identity=analysis[i].identity,currency=analysis[i].currency;
      // Unknown overseas exchange/identity must never be inferred from a ticker.
      const key=identity&&currency?JSON.stringify([identity,row.market,currency]):'unknown-'+i;
      if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push({row,calculated:analysis[i]});
    });
    return [...grouped.values()].map(items=>{
      const {row,calculated}=items[0],quantity=sum(items.map(x=>x.row.quantity>=0?x.row.quantity:null)),nativeCost=sum(items.map(x=>Number.isFinite(x.row.quantity)&&x.row.quantity>=0&&Number.isFinite(x.row.avgPrice)&&x.row.avgPrice>=0?finite(x.row.quantity*x.row.avgPrice):null));
      const best=pickPrice(items);
      const valueKrw=sum(items.map(x=>x.calculated.valueKrw)),costKrw=sum(items.map(x=>x.calculated.costKrw)),profitKrw=sum(items.map(x=>x.calculated.profitKrw));
      return {identity:calculated.identity,code:row.code,name:row.name,market:row.market,currency:calculated.currency,country:typeof row.country==='string'&&row.country?row.country:null,quantity,
        avgPrice:quantity>0&&nativeCost!==null?finite(nativeCost/quantity):null,
        currentPrice:best?.price??null,observedAt:best?.basis==='observed'?best.at:null,priceAt:best?.at??null,priceBasis:best?.basis??null,priceSource:best?.source??null,
        valueKrw,costKrw,profitKrw,returnPct:costKrw>0&&profitKrw!==null?finite(profitKrw/costKrw*100):null,
        accountCount:new Set(items.map(x=>x.row.accountKey)).size,verified:!!calculated.identity,partial:items.some(x=>x.calculated.valueKrw===null),draft:items.some(x=>x.row.draft)};
    });
  }
  function build({accounts=[],external=[],prices={},catalog=[],nhLoaded=false,nhPartial=false,nhReceivedAt=null,nhFetchedAt=null,receivedFresh=null,externalLoaded=false,externalUpdatedAt=null,externalPartial=false,draft=false,analyze}){
    let partial=!nhLoaded||nhPartial||!externalLoaded||externalPartial||draft;const rows=[],details=[],testRows=external.filter(row=>row.source==='synthetic-test');
    // Build one lookup per snapshot, retaining the first catalog record just
    // as Array.find did. Never change the underlying account catalog.
    const catalogById=new Map();
    for(const account of catalog)if(!catalogById.has(account.id))catalogById.set(account.id,account);
    // 수신 시각 기준 현재가는 신선도 기준(장중 5분·장 밖 12시간 등, 호출 쪽이 시장별로 넘김)을 넘으면 쓰지 않는다.
    const usableReceipt=(at,market='domestic')=>!!at&&(typeof receivedFresh!=='function'||receivedFresh(Date.parse(at),market)===true)?at:null;
    const nhTime=time(nhReceivedAt)||time(nhFetchedAt),externalTime=time(externalUpdatedAt);
    accounts.forEach((account,i)=>{
      if(account.errors?.length)partial=true;
      for(const market of ['domestic','overseas']){
        const data=account[market];if(!data){partial=true;continue}
        if(data.partial||data.stale)partial=true;
        for(const h of data.holdings||[]){
          const validCode=typeof h.code==='string'&&(market==='domestic'?/^[A-Z0-9]{6}$/:/^[A-Za-z0-9][A-Za-z0-9._-]{0,14}$/).test(h.code);
          const row={...h,code:validCode?h.code:null,instrumentId:market==='domestic'?null:h.instrumentId,accountKey:'nh-'+i,market,source:'NH',draft:false,receivedAt:nhTime,observedAt:time(h.observedAt)};
          // NH 보유 행에는 관측 시각이 없다. 현재가는 NH 조회 시각(수신)으로 표시하고,
          // 공용 시세에 관측 시각이 더 새로운 같은 종목 값이 있으면 합친 현재가는 그 값을 쓴다(계좌 원본 행은 그대로).
          // 이전 조회값을 유지한 시장(stale)은 언제 받은 값인지 모르므로 수신 시각을 붙이지 않는다.
          row.priceReceivedAt=row.observedAt||data.stale?null:usableReceipt(nhTime,market);
          const shared=market==='domestic'&&validCode?prices[h.code]:null,sharedAt=time(shared?.observedAt);
          if(sharedAt&&Number.isFinite(shared.price)&&shared.price>0)row.sharedQuote={price:shared.price,at:sharedAt,basis:'observed',source:shared.source||null};
          rows.push(row);
          details.push({...row,broker:'NH나무증권',accountType:'GENERAL',accountLabel:'일반계좌 '+(i+1),valuationCurrency:'KRW'});
        }
      }
    });
    external.filter(row=>row.source!=='synthetic-test').forEach(h=>{
      const account=catalogById.get(h.accountId||'legacy-'+h.accountType);
      const matched=h.match?.status==='matched'&&/^[A-Z0-9]{6}$/.test(h.code),quote=matched?prices[h.code]:null;
      const currentPrice=Number.isFinite(quote?.price)&&quote.price>0?quote.price:null;
      const row={...h,code:matched?h.code:null,accountKey:h.accountId&&!h.accountId.startsWith('legacy-')?h.accountId:'external-'+h.accountType,market:'domestic',currency:'KRW',currentPrice,
        evalAmount:null,profit:null,source:({ocr:'OCR',drive:'Drive',manual:'수동',file:'파일'})[String(h.source||'').toLowerCase()]||'저장자료 · 입력방식 미확인',draft,storedAt:externalTime,
        quoteSource:quote?.source||null,receivedAt:time(quote?.updatedAt),observedAt:time(quote?.observedAt)};
      // NH 현재가 조회 결과에도 관측 시각이 없다. 조회(수신) 시각이 확인되면 그 시각을 기준으로 표시한다.
      row.priceReceivedAt=row.observedAt?null:usableReceipt(row.receivedAt||time(quote?.receivedMs));
      rows.push(row);details.push({...row,broker:account?.broker||'증권사 미지정',accountLabel:account?.accountName||({ISA:'ISA',PENSION:'연금저축',IRP:'IRP',GENERAL:'일반 외부계좌'})[h.accountType]||'외부계좌',valuationCurrency:'KRW'});
    });
    const result=analyze({holdings:rows,partial});
    const known=result.rows.filter(r=>r.valueKrw!==null),confirmedEmpty=!partial&&rows.length===0;
    const subtotal=known.length?sum(known.map(r=>r.valueKrw)):confirmedEmpty?0:null;
    const incomplete=partial||known.length!==rows.length;
    if(!rows.length&&!confirmedEmpty)result.summary={valueKrw:null,costKrw:null,profitKrw:null,returnPct:null};
    const marketRows={domestic:[],overseas:[]};result.rows.forEach((r,i)=>marketRows[details[i].market].push(r));
    const byMarket=['domestic','overseas'].map(market=>{const values=marketRows[market],valueKrw=values.length||confirmedEmpty?sum(values.map(r=>r.valueKrw)):null;return {key:market==='domestic'?'국내':'해외',valueKrw,profitKrw:values.length||confirmedEmpty?sum(values.map(r=>r.profitKrw)):null,weight:!incomplete&&result.summary.valueKrw>0&&valueKrw!==null?valueKrw/result.summary.valueKrw:null}});
    return {result,details,testRows,combined:consolidate(details,result.rows),byMarket,knownSubtotal:subtotal,complete:!incomplete,
      status:rows.length?(incomplete?'partial':result.status):confirmedEmpty?'empty':'unqueried',nhLoaded,externalLoaded,draft};
  }
  const api=Object.freeze({build});if(typeof module==='object'&&module.exports)module.exports=api;else root.AccountOverview=api;
})(globalThis);
