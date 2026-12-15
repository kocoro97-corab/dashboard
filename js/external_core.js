/* Pure OCR/identity/review logic. No network, credentials, DOM, or private fixtures. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ExternalCore=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const TYPES=new Set(['ISA','PENSION','IRP','GENERAL']);
  const PURCHASE=new Set(['현금','신용','미수','대출']);
  const MENU=new Set(['종목명','종목코드','수량','잔고수량','보유수량','평균매입가','평균매수가','매입가','평단가','현재가','평가금액','평가손익','평가손익률','주식잔고손익','수익률','합계','총자산','예수금','조회','일괄매도','자산현황','평생우대','비용포함','국내잔고','주식잔고','매매손익','국내주식','해외주식','ISA','연금저축','IRP','매도','매수','원화','평가','전체','선택','정렬','총매입금액','원','KRW']);
  const norm=v=>String(v==null?'':v).normalize('NFKC').replace(/[\u200b-\u200d\ufeff\s]/g,'').toUpperCase();
  function number(v){if(v==null||String(v).trim()==='')return null;const s=String(v).trim();if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s))return null;const n=Number(s.replace(/,/g,''));return Number.isFinite(n)?n:null}
  function master(document){
    if(!document||document.schema!==1||!document.source||!Array.isArray(document.instruments))throw Error('마스터 형식 오류');
    const byName=new Map(),byCode=new Map();
    document.instruments.forEach(row=>{
      if(!row||!/^[A-Z0-9]{6}$/.test(row.code)||typeof row.name!=='string'||!row.name||!['STOCK','ETF'].includes(row.type))throw Error('마스터 종목 형식 오류');
      if(byCode.has(row.code))throw Error('마스터 코드 중복');
      byCode.set(row.code,row);const name=norm(row.name);if(!byName.has(name))byName.set(name,[]);byName.get(name).push(row);
    });
    return {byName,byCode,source:document.source};
  }
  function match(row,index){
    const supplied=String(row.code||'').trim(),name=norm(row.name);
    if(PURCHASE.has(name))return {status:'invalid',reason:'매수구분 — 종목이 아님',code:null};
    if(!index)return {status:'unavailable',reason:'종목 마스터를 불러오지 못함 — 확인 필요',code:null};
    const candidates=index.byName.get(name)||[];
    if(candidates.length!==1)return {status:candidates.length?'ambiguous':'unmatched',reason:candidates.length?'이름 중복 — 확인 필요':'마스터 이름 불일치 — 확인 필요',code:null};
    const item=candidates[0];
    if(supplied&&supplied!==item.code)return {status:'conflict',reason:'저장 코드와 마스터 불일치 — 확인 필요',code:null,proposedCode:item.code,canonicalName:item.name};
    return {status:supplied?'matched':'proposal',reason:supplied?'KRX 상장 마스터 확인':'정확한 이름 일치 — 코드 적용 확인 필요',code:supplied?item.code:null,proposedCode:item.code,canonicalName:item.name,type:item.type};
  }
  function words(data){
    const out=[],seen=new Set();
    function add(w){if(!w||!w.bbox||!String(w.text||'').trim())return;const b=w.bbox;if(!['x0','x1','y0','y1'].every(k=>Number.isFinite(b[k]))||b.x1<=b.x0||b.y1<=b.y0)return;const key=[w.text,b.x0,b.y0,b.x1,b.y1].join('|');if(!seen.has(key)){seen.add(key);out.push({text:String(w.text).trim(),bbox:b,x:(b.x0+b.x1)/2,y:(b.y0+b.y1)/2,h:b.y1-b.y0})}}
    function visit(node){if(!node||typeof node!=='object')return;if(Array.isArray(node.words))node.words.forEach(add);for(const k of ['blocks','paragraphs','lines'])if(Array.isArray(node[k]))node[k].forEach(visit)}
    visit(data);return out;
  }
  const symbols=data=>(data&&data.words||[]).flatMap(w=>w.symbols||[]).filter(s=>s.bbox&&
    ['x0','x1','y0','y1'].every(k=>Number.isFinite(s.bbox[k]))&&s.bbox.x1>s.bbox.x0&&s.bbox.y1>s.bbox.y0&&Number.isFinite(s.confidence));
  function mixedPrefixRegion(korean){
    const hangul=symbols(korean).filter(s=>/^[가-힣]$/.test(s.text)).sort((a,b)=>a.bbox.x0-b.bbox.x0);
    if(hangul.length<2||hangul.some(s=>s.confidence<80))return null;
    const boundary=Math.floor(hangul[0].bbox.x0);
    return boundary>0?{x0:0,x1:boundary}:null;
  }
  function mixedName(korean,english,index){
    const hangul=symbols(korean).filter(s=>/^[가-힣]$/.test(s.text)).sort((a,b)=>a.bbox.x0-b.bbox.x0);
    if(hangul.length<2||hangul.some(s=>s.confidence<80))return null;
    const boundary=hangul[0].bbox.x0;
    const prefix=symbols(english).filter(s=>s.bbox.x1<=boundary).sort((a,b)=>a.bbox.x0-b.bbox.x0);
    if(!prefix.length||prefix.some(s=>!/^[A-Za-z0-9&.-]$/.test(s.text)||s.confidence<90))return null;
    const joined=prefix.concat(hangul),height=Math.max(...joined.map(s=>s.bbox.y1-s.bbox.y0));
    for(let i=1;i<joined.length;i++)if(joined[i].bbox.x0-joined[i-1].bbox.x1>height*.7||Math.min(joined[i].bbox.y1,joined[i-1].bbox.y1)<=Math.max(joined[i].bbox.y0,joined[i-1].bbox.y0))return null;
    const name=joined.map(s=>s.text).join(''),found=match({name,code:''},index);
    return found.status==='proposal'?found.canonicalName:null;
  }
  function replaceName(data,region,name){
    const flat=words(data).filter(w=>!(w.x>=region.x0&&w.x<region.x1&&w.y>=region.y0&&w.y<=region.y1));
    flat.push({text:name,bbox:region.bbox});return {text:data.text||'',words:flat};
  }
  function replaceHeaderRegion(data,reading,region,scale){
    if(!region||!['x0','x1','y0','y1'].every(k=>Number.isFinite(region[k]))||region.x1<=region.x0||region.y1<=region.y0||!Number.isFinite(scale)||scale<=0)throw Error('OCR_HEADER_REGION_INVALID');
    const kept=words(data).filter(w=>!(w.x>=region.x0&&w.x<region.x1&&w.y>=region.y0&&w.y<region.y1));
    const recovered=words(reading).map(w=>({text:w.text,bbox:{x0:region.x0+w.bbox.x0/scale,x1:region.x0+w.bbox.x1/scale,y0:region.y0+w.bbox.y0/scale,y1:region.y0+w.bbox.y1/scale}}))
      .filter(w=>w.bbox.x0>=region.x0&&w.bbox.x1<=region.x1&&w.bbox.y0>=region.y0&&w.bbox.y1<=region.y1);
    return {text:data.text||'',words:kept.concat(recovered)};
  }
  function offsetReading(reading,x,y){
    if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('OCR_OFFSET_INVALID');
    const move=b=>b&&({x0:b.x0+x,x1:b.x1+x,y0:b.y0+y,y1:b.y1+y});
    return {words:(reading&&reading.words||[]).map(w=>({text:w.text,confidence:w.confidence,bbox:move(w.bbox),
      symbols:(w.symbols||[]).map(s=>({text:s.text,confidence:s.confidence,bbox:move(s.bbox)}))}))};
  }
  function refinedName(korean,english,index,prefixReading,suffixReading){
    // Full crop readings may fix Korean-only names too. Never use fuzzy aliases
    // or pick between disagreeing exact names from the two language workers.
    const names=new Set();
    for(const reading of [korean,english]){
      const items=reading&&reading.words||[];
      if(!items.length||items.some(w=>!w.bbox||!['x0','x1','y0','y1'].every(k=>Number.isFinite(w.bbox[k]))||w.bbox.x1<=w.bbox.x0||w.bbox.y1<=w.bbox.y0||!Number.isFinite(w.confidence)||w.confidence<90))continue;
      if(Math.min(...items.map(w=>w.bbox.y1))<=Math.max(...items.map(w=>w.bbox.y0)))continue;
      const name=items.slice().sort((a,b)=>a.bbox.x0-b.bbox.x0).map(w=>w.text).join('');
      const found=match({name,code:''},index);if(found.status==='proposal')names.add(found.canonicalName);
    }
    const mixed=mixedName(korean,english,index);if(mixed)names.add(mixed);
    const separated=mixedName(korean,prefixReading,index);if(separated)names.add(separated);
    for(const latin of [english,prefixReading]){const recovered=mixedName(suffixReading,latin,index);if(recovered)names.add(recovered)}
    return names.size===1?[...names][0]:null;
  }
  function parse(data,accountType,index){
    if(!TYPES.has(accountType))throw Error('알 수 없는 계좌 구분');
    const all=words(data),rejected=[],warnings=[];
    if(!all.length)return {holdings:[],rejected,layoutVerified:false,headerChecks:{name:false,quantity:false,avgPrice:false},warnings:['좌표가 포함된 OCR 결과가 필요합니다. 원문만으로 수량을 추측하지 않습니다.']};
    const heights=all.map(w=>w.h).sort((a,b)=>a-b),height=heights[Math.floor(heights.length/2)],tolerance=Math.max(2,height*.45);
    // A reproduced label-only OCR confusion. This never normalizes a holding's
    // name/code and still requires separate quantity/price headers + geometry.
    const headerText=w=>norm(w.text).replace(/[.:·ㆍ;>＊*]/g,'').replace(/^송목명$/,'종목명');
    const isName=w=>/^(종목명|상품명|종명)$/.test(headerText(w));
    const isQty=w=>/^(잔고수량|보유수량|수량)$/.test(headerText(w));
    const isAvg=w=>/^(평균매입가|평균매수가|평균매입단가|평단가|매입가)$/.test(headerText(w));
    // Korean labels are often emitted as individual glyphs. Join only spatially
    // adjacent header fragments; never use this to invent a stock name or value.
    const headerWords=all.slice();
    for(const first of all){
      const line=all.filter(w=>Math.abs(w.y-first.y)<=tolerance&&w.bbox.x0>=first.bbox.x0).sort((a,b)=>a.bbox.x0-b.bbox.x0);
      let text='',right=first.bbox.x0;
      for(const w of line.slice(0,8)){
        if(w.bbox.x0-right>height*1.3)break;
        text+=w.text;right=Math.max(right,w.bbox.x1);
        const candidate={text,x:(first.bbox.x0+right)/2,y:first.y,h:height,bbox:{x0:first.bbox.x0,x1:right,y0:first.bbox.y0,y1:first.bbox.y1}};
        if(isName(candidate)||isQty(candidate)||isAvg(candidate)||/^(현재가|평가금액|평가손익|수익률|구분|종목코드)$/.test(headerText(candidate)))headerWords.push(candidate);
      }
    }
    let headers=null;
    for(const n of headerWords.filter(isName)){
      const nearby=headerWords.filter(w=>Math.abs(w.y-n.y)<=height*2.5).sort((a,b)=>(b.bbox.x1-b.bbox.x0)-(a.bbox.x1-a.bbox.x0));
      const q=nearby.find(isQty),a=nearby.find(isAvg);
      if(q&&a&&q.x!==a.x&&n.x<q.x&&n.x<a.x){headers={name:n,quantity:q,avgPrice:a};break}
    }
    const headerChecks={name:headerWords.some(isName),quantity:headerWords.some(isQty),avgPrice:headerWords.some(isAvg)};
    if(!headers){
      let headerRetryRegion=null;
      // Two actual same-row numeric-column labels can locate pixels to reread.
      // They never stand in for the missing name label or authorize parsing.
      for(const q of headerWords.filter(isQty)){
        const a=headerWords.find(w=>isAvg(w)&&w.x>q.x&&Math.abs(w.y-q.y)<=height*.6);
        if(!a)continue;
        const rowY=(q.y+a.y)/2;
        const others=headerWords.filter(w=>Math.abs(w.y-rowY)<=height*.6&&
          (isQty(w)||isAvg(w)||/^(평가손익|평가금액|수익률|현재가)$/.test(headerText(w))));
        const right=Math.min(...others.map(w=>w.bbox.x0));
        if(right>0){headerRetryRegion={x0:0,x1:right,y0:Math.max(0,Math.min(q.bbox.y0,a.bbox.y0)-height*.5),y1:Math.max(q.bbox.y1,a.bbox.y1)+height*.5};break}
      }
      return {holdings:[],rejected,layoutVerified:false,headerChecks,headerRetryRegion,warnings:['종목명·수량·평균매입가 머리글을 확인하지 못했습니다. 행을 추측하지 않습니다.']};
    }
    const headerY=Math.max(...Object.values(headers).map(w=>w.y));
    const codeHeader=all.find(w=>norm(w.text)==='종목코드'&&Math.abs(w.y-headerY)<=height*2.5);if(codeHeader)headers.code=codeHeader;
    const knownHeader=w=>isName(w)||isQty(w)||isAvg(w)||/^(종목코드|현재가|평가금액|평가손익|수익률|매수구분|구분)$/.test(headerText(w));
    const candidates=headerWords.filter(w=>knownHeader(w)&&Math.abs(w.y-headerY)<=height*2.5).sort((a,b)=>(b.bbox.x1-b.bbox.x0)-(a.bbox.x1-a.bbox.x0));
    const columns=Object.values(headers).slice();for(const w of candidates)if(!columns.some(c=>Math.abs(c.x-w.x)<height*1.5))columns.push(w);columns.sort((a,b)=>a.x-b.x);
    const centers=[...new Set(columns.map(w=>w.x))];
    const bounds={};Object.entries(headers).forEach(([key,w])=>{const i=centers.indexOf(w.x);bounds[key]=[i?(centers[i-1]+w.x)/2:-Infinity,i<centers.length-1?(w.x+centers[i+1])/2:Infinity]});
    const grouped=[];
    all.filter(w=>w.y>headerY+height*.6).sort((a,b)=>a.y-b.y).forEach(w=>{
      // Mixed scripts often have different box centers on the same printed row.
      // Require actual vertical overlap for the extra allowance; never borrow
      // numbers from a nearby cash/subtotal line based on distance alone.
      const matches=grouped.filter(g=>Math.abs(g.y-w.y)<=tolerance||g.bottom>g.top&&
        Math.min(g.bottom,w.bbox.y1)-Math.max(g.top,w.bbox.y0)>=Math.min(g.bottom-g.top,w.h)*.35);
      let group=matches.length===1?matches[0]:null;
      if(!group){group={y:w.y,top:w.bbox.y0,bottom:w.bbox.y1,parts:[]};grouped.push(group)}
      group.parts.push(w);group.top=Math.max(group.top,w.bbox.y0);group.bottom=Math.min(group.bottom,w.bbox.y1);
    });
    const holdings=[],regions=[];
    for(const group of grouped){
      const cell=key=>group.parts.filter(w=>w.x>=bounds[key][0]&&w.x<bounds[key][1]).sort((a,b)=>a.x-b.x);
      const rawTokens=cell('name'),rawName=rawTokens.map(w=>w.text).join(' ').trim();
      const fullMatch=match({name:rawName,code:''},index);
      // Preserve an actual cash-like product only when its entire name is verified.
      const nameTokens=fullMatch.status==='proposal'?rawTokens:rawTokens.filter(w=>!PURCHASE.has(norm(w.text)));
      const name=nameTokens.map(w=>w.text).join(' ').trim(),n=norm(name);
      if(!name||MENU.has(n)||/^(계좌|고객번호|합계|총자산|예수금)/.test(n)||!/[가-힣A-Z]/.test(n)||/^[-\d,.%]+$/.test(n)){rejected.push({reason:'매수구분·메뉴·숫자 잡음',row:grouped.indexOf(group)});continue}
      const quantity=number(cell('quantity').map(w=>w.text).join(''));
      const avgPrice=number(cell('avgPrice').map(w=>w.text).join(''));
      const observedCode=headers.code?cell('code').map(w=>w.text).join('').trim():'';
      const result=match({name,code:observedCode},index);
      if(quantity===null&&avgPrice===null&&result.status!=='proposal'){rejected.push({reason:'동일 행에 수량·매입가 없음',row:grouped.indexOf(group)});continue}
      const code=['proposal','matched'].includes(result.status)?result.proposedCode:'';
      if(!code&&rawTokens.length&&quantity!==null&&avgPrice!==null&&Number.isFinite(bounds.name[1])){
        const box={x0:Math.min(...rawTokens.map(w=>w.bbox.x0)),x1:Math.max(...rawTokens.map(w=>w.bbox.x1)),y0:Math.min(...rawTokens.map(w=>w.bbox.y0)),y1:Math.max(...rawTokens.map(w=>w.bbox.y1))};
        regions.push({x0:Math.max(0,Number.isFinite(bounds.name[0])?bounds.name[0]:0),x1:bounds.name[1],y0:Math.max(0,Math.floor(box.y0-height*.75)),y1:Math.ceil(box.y1+height*.75),bbox:box});
      }
      if(result.status==='conflict')warnings.push('OCR 종목코드와 종목명 불일치 — 원문과 마스터를 확인하세요.');
      holdings.push({accountType,name:code?result.canonicalName:name,code,quantity,avgPrice,source:'OCR',needsReview:quantity===null||avgPrice===null||!code});
    }
    const plan=merge([],holdings);
    if(plan.conflicts.length){
      warnings.push('같은 종목의 서로 다른 OCR 값이 있습니다. 수량·평균매입가를 직접 확인하세요.');
      plan.conflicts.forEach(conflict=>{const row=plan.rows.find(x=>key(x)===key(conflict.after));if(row){row.quantity=null;row.avgPrice=null;row.needsReview=true}});
    }
    return {holdings:plan.rows,rejected,warnings,conflicts:plan.conflicts,regions,layoutVerified:true,headerChecks};
  }
  // ---- 카드형 잔고 화면(NH 퇴직연금 '잔고·매도' 등) --------------------------------
  // 표 머리글이 없고 종목마다 카드 안에 '잔고/평가금액/매입가 | 손익/수익률/현재가(기준가)'가 있다.
  // 값은 같은 줄에서 이름표 바로 오른쪽 숫자만 쓴다. 카드끼리 숫자가 맞는지(수량×현재가=평가금액,
  // 매입가↔손익·수익률) 확인해 안 맞으면 저장 전 확인을 받는다. 종목코드는 화면에 적힌 코드가
  // 상장 종목표에 있을 때만 후보로 보여 주고, 이름이 정확히 맞을 때만 붙인다(추측 금지).
  const CARD_LABELS=Object.freeze({'잔고':'qty','보유수량':'qty','평가금액':'value','매입가':'avg','평균매입가':'avg','손익':'pl','평가손익':'pl','수익률':'rate','현재가':'price','기준가':'price'});
  const CARD_BADGES=Object.freeze({'ETF':'ETF','펀드':'FUND','주식':'STOCK','ETN':'ETN','현금':'CASH'});
  function cardValue(text){
    const s=String(text==null?'':text).normalize('NFKC').replace(/[−–—]/g,'-').replace(/\s/g,'');
    const m=/^([+-]?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(원|좌|주|%)?$/.exec(s);if(!m)return null;
    const n=number(m[2]);if(n===null)return null;const dot=m[2].indexOf('.');
    // step: 화면에 찍힌 마지막 자리 단위(반올림 오차 계산용).
    return {n:m[1]==='-'?-n:n,unit:m[3]||'',step:dot<0?1:10**-(m[2].length-dot-1)};
  }
  function cardLines(all,height){
    const lines=[],tol=Math.max(2,height*.5);
    all.slice().sort((a,b)=>a.y-b.y).forEach(w=>{
      let line=null,best=Infinity;for(const l of lines){const d=Math.abs(l.y-w.y);if(d<=tol&&d<best){best=d;line=l}}
      if(!line){line={y:w.y,parts:[]};lines.push(line)}
      line.parts.push(w);line.y=line.parts.reduce((s,p)=>s+p.y,0)/line.parts.length;
    });
    lines.sort((a,b)=>a.y-b.y);
    for(const line of lines){
      line.parts.sort((a,b)=>a.bbox.x0-b.bbox.x0);const segs=[];
      for(const w of line.parts){
        const last=segs[segs.length-1],h=Math.max(height,w.h);
        if(last&&w.bbox.x0-last.x1<=h*1.0){last.parts.push(w);last.x1=Math.max(last.x1,w.bbox.x1);last.tight+=w.text;last.spaced+=(w.bbox.x0-last.prevX1>h*.25?' ':'')+w.text;last.prevX1=w.bbox.x1}
        else segs.push({parts:[w],x0:w.bbox.x0,x1:w.bbox.x1,prevX1:w.bbox.x1,tight:w.text,spaced:w.text});
      }
      segs.forEach(s=>{s.tight=norm(s.tight);s.label=CARD_LABELS[s.tight.replace(/[.:·ㆍ;]/g,'')]||null;s.value=s.label?null:cardValue(s.tight)});
      line.segs=segs;line.tight=norm(line.parts.map(p=>p.text).join(''));
      line.x0=Math.min(...line.parts.map(p=>p.bbox.x0));line.h=Math.max(...line.parts.map(p=>p.h));
    }
    return lines;
  }
  // 화면에 적힌 종목코드 줄: '900010 | 위험자산' 처럼 6자리 코드 뒤에 (비)위험자산 표시가 붙는다.
  function cardIdentity(line){
    for(let i=0;i<line.parts.length;i++){
      const t=norm(line.parts[i].text).replace(/[|¦]/g,'');
      // 토큰 전체가 코드(+구분선·위험자산 표시)일 때만 코드로 본다. 'TEST20가상' 같은 이름 앞부분은 코드가 아니다.
      if(!/^[A-Z0-9]{6}(?:[Il1:]|비?위험자산)?$/.test(t))continue;
      const rest=norm(line.parts.slice(i).map(p=>p.text).join('')).replace(/[|¦]/g,'');
      const m=/^([A-Z0-9]{6})[Il1:]?(비?위험자산)?/.exec(rest);if(!m||!/\d/.test(m[1]))continue;
      return {code:m[1],risk:m[2]||'',x0:line.parts[i].bbox.x0};
    }
    return null;
  }
  function cardCheck(c){
    const q=c.qty&&c.qty.n,a=c.avg&&c.avg.n,p=c.price&&c.price.n,v=c.value&&c.value.n,pl=c.pl&&c.pl.n,r=c.rate&&c.rate.n;
    const fundLike=c.qty&&c.qty.unit==='좌'||c.priceLabel==='기준가'||c.kind==='FUND';
    const reasons=[];let scale=null,mismatch=false;
    if(q>0&&p>0&&Number.isFinite(v)){
      // 허용 오차: 평가금액 반올림(2원)과 현재가·기준가 표시 자리의 반올림만큼. 수량 1주(좌)가 달라도 잡히게 한 주 값의 절반보다 작게 둔다.
      const pStep=c.price.step||1;
      for(const s of fundLike?[1,1000]:[1]){const tol=Math.max(2,q*pStep*.5/s+1,Math.min(Math.abs(v)*.003,p/s*.5));if(Math.abs(q*p/s-v)<=tol){scale=s;break}}
      if(scale===null){mismatch=true;reasons.push('수량×'+(c.priceLabel||'현재가')+'가 평가금액과 안 맞아요')}
    }else reasons.push('평가금액·'+(c.priceLabel||'현재가')+'를 읽지 못해 수량을 확인하지 못했어요');
    if(scale!==null&&a>0){
      // 손익 = 평가금액 − 매입금액. 매입가는 표시 자리에서 끊겨 보이므로 그 폭(수량×한 자리)과
      // 여러 번 나눠 산 펀드의 원 단위 끝수(매입금액의 0.002%)만 봐 준다. 매입가 한 자리 오독은 잡힌다.
      // 수익률은 손익을 읽지 못했을 때만 쓴다(수익률은 매입가 오독에 둔감하다).
      const aStep=c.avg.step||1,base=Number.isFinite(v)?v:q*p/scale,cost=Math.abs(q*a/scale);
      const plOk=Number.isFinite(pl)?Math.abs(base-cost-pl)<=Math.max(2,q*aStep/scale+2+cost*2e-5):null;
      const rateOk=plOk===null&&Number.isFinite(r)?Math.abs((p-a)/a*100-r)<=.006+50*aStep*p/(a*a):null;
      if(plOk===false||rateOk===false){mismatch=true;reasons.push('매입가가 손익·수익률과 안 맞아요')}
      else if(plOk===null&&rateOk===null)reasons.push('손익·수익률을 읽지 못해 매입가를 확인하지 못했어요');
    }
    if(scale===null&&fundLike&&!mismatch)reasons.push('펀드 기준가가 1좌 값인지 1,000좌 값인지 확인하지 못했어요');
    return {scale,status:!reasons.length?'ok':mismatch?'mismatch':'unchecked',reasons};
  }
  function parseCards(data,accountType,index){
    if(!TYPES.has(accountType))throw Error('알 수 없는 계좌 구분');
    const all=words(data),none={layout:null,holdings:[],cards:[],cash:[],warnings:[],regions:[],skipped:{top:0,bottom:0}};
    if(!all.length)return none;
    const heights=all.map(w=>w.h).sort((a,b)=>a-b),height=heights[Math.floor(heights.length/2)];
    const lines=cardLines(all,height);
    // 줄마다 이름표→값 짝. 값은 그 이름표 오른쪽, 다음 이름표 앞의 첫 숫자.
    const entries=[];
    for(const line of lines){
      const labels=line.segs.filter(s=>s.label);
      labels.forEach((lab,i)=>{const stop=i+1<labels.length?labels[i+1].x0:Infinity;const val=line.segs.find(s=>s.value&&s.x0>lab.x1&&s.x0<stop);
        entries.push({line,field:lab.label,label:lab.tight,value:val?val.value:null})});
    }
    let ids=lines.map(line=>({line,id:cardIdentity(line)})).filter(x=>x.id);
    // 한 캡처에 (비)위험자산 표시가 붙은 코드 줄이 있으면, 표시 없는 줄(영문·숫자로 시작하는 종목명 등)은 코드 줄로 보지 않는다.
    if(ids.some(x=>x.id.risk))ids=ids.filter(x=>x.id.risk);
    const idLines=new Set(ids.map(x=>x.line));
    const cashLines=lines.filter(line=>{const i=line.segs.findIndex(s=>/^현금성?자산$/.test(s.tight));return i>=0&&line.segs.slice(i+1).some(s=>s.value&&s.value.unit==='원')});
    if(!ids.length&&!cashLines.length||!entries.some(e=>e.field==='qty')&&!cashLines.length)return none;
    // 코드 줄 바로 아래에 이름표 줄이 없으면(위험자산 표시도 없으면) 카드로 보지 않는다.
    const cards=[];
    ids.forEach(({line,id})=>{
      // (비)위험자산 표시가 없으면 바로 아래(4줄 안)에 '잔고' 줄이 있고, 코드 줄에 다른 숫자가 없을 때만 카드로 본다.
      const below=entries.filter(e=>e.field==='qty'&&e.line.y>line.y&&e.line.y-line.y<=Math.max(height,line.h)*4);
      if(!id.risk&&(!below.length||line.segs.some(s=>s.value||s.label)))return;
      cards.push({idLine:line,id});
    });
    if(!cards.length&&!cashLines.length)return none;
    const boundaries=[...cards.map(c=>c.idLine.y),...cashLines.map(l=>l.y)].sort((a,b)=>a-b);
    const holdings=[],metas=[],regions=[],warnings=[],skipped={top:0,bottom:0};let prevBottom=-Infinity;
    // 맨 위 카드보다 위에 있는 숫자 줄은 위가 잘린 카드다(다른 캡처에서 읽는다).
    const first=boundaries.length?boundaries[0]:Infinity;
    if(entries.some(e=>e.line.y<first&&e.value)){const ys=new Set(entries.filter(e=>e.line.y<first).map(e=>e.line));if(ys.size)skipped.top++}
    cards.forEach((card,ci)=>{
      const top=card.idLine.y,next=boundaries.find(y=>y>top)??Infinity,codeX0=card.id.x0;
      // 이름: 코드 줄 바로 위 줄(길면 두 줄). 왼쪽 동그라미(ETF·펀드 표시)는 빼고 읽는다.
      const above=lines.filter(l=>l.y<top&&l.y>prevBottom&&top-l.y<=Math.max(height,card.idLine.h)*4&&!l.segs.some(s=>s.label)&&l!==card.idLine);
      const nameParts=[];let nameLines=[];
      for(let i=above.length-1;i>=0&&nameLines.length<2;i--){
        const l=above[i],parts=l.parts.filter(p=>p.bbox.x1>codeX0-height*.5);
        if(!parts.length)continue;
        if(nameLines.length&&nameLines[0].y-l.y>Math.max(l.h,height)*2.2)break;
        if(idLines.has(l))break;
        nameLines.unshift(l);nameParts.unshift(...parts);
      }
      let kind='';
      for(const l of lines)if(l.y>=(nameLines[0]?nameLines[0].y:top)-height*2&&l.y<=top+height)for(const p of l.parts)if(p.bbox.x1<=codeX0-height*.3){const b=CARD_BADGES[norm(p.text)];if(b)kind=b}
      // 한글 낱자 사이 작은 틈은 붙이고, 글자 높이의 절반보다 넓은 틈만 띄어 쓴다(표시용, 비교는 공백 무시).
      const name=nameLines.map(l=>{const ps=l.parts.filter(p=>p.bbox.x1>codeX0-height*.5);let t='',r=null;for(const p of ps){t+=(r!==null&&p.bbox.x0-r>Math.max(p.h,height)*.5?' ':'')+p.text;r=p.bbox.x1}return t}).join(' ').replace(/\s+/g,' ').trim();
      // 카드 한 장의 이름표 줄은 3줄(잔고·평가금액·매입가 / 손익·수익률·현재가). 다음 카드 코드를 못 읽어도 그 값을 빌려 오지 않게 3줄까지만 본다.
      const ownLines=[...new Set(entries.filter(e=>e.line.y>top&&e.line.y<next).map(e=>e.line))].sort((x,y)=>x.y-y.y).slice(0,3);
      const own=entries.filter(e=>ownLines.includes(e.line)),c={kind};
      for(const e of own){if(c[e.field]===undefined){c[e.field]=e.value;if(e.field==='price')c.priceLabel=e.label}}
      prevBottom=own.length?Math.max(...own.map(e=>e.line.y)):top;
      if(!name||!/[가-힣A-Z]/.test(norm(name))){skipped.top++;return}
      if(!c.qty||!c.avg){skipped.bottom++;return}
      if(c.qty.n<=0||c.avg.n<0||c.qty.unit&&!['주','좌'].includes(c.qty.unit)||c.avg.unit&&c.avg.unit!=='원'){skipped.bottom++;return}
      const check=cardCheck(c);
      const observed=card.id.code,inMaster=!!(index&&index.byCode&&index.byCode.has(observed));
      const result=match({name,code:inMaster?observed:''},index);
      const code=['proposal','matched'].includes(result.status)?result.proposedCode:'';
      const reasons=check.reasons.slice();
      if(result.status==='conflict'){reasons.push('화면의 종목코드와 이름이 가리키는 종목이 달라요');warnings.push('OCR 종목코드와 종목명 불일치 — 원문과 마스터를 확인하세요.')}
      const hint=!code&&inMaster&&result.status!=='conflict'?{code:observed,name:index.byCode.get(observed).name}:null;
      const avg=check.scale?Math.round(c.avg.n/check.scale*1e9)/1e9:c.avg.n;
      // 이름 칸만 다시 읽기: 화면 코드가 종목표에 없는 6자리 숫자일 때만(코드 오독 가능성). 펀드 코드·후보가 있는 종목은 건너뛰어 빠르게.
      if(!code&&!hint&&/^\d{6}$/.test(observed)&&nameLines.length===1){
        const box={x0:Math.min(...nameParts.map(w=>w.bbox.x0)),x1:Math.max(...nameParts.map(w=>w.bbox.x1)),y0:Math.min(...nameParts.map(w=>w.bbox.y0)),y1:Math.max(...nameParts.map(w=>w.bbox.y1))},pad=(box.y1-box.y0)*.35;
        regions.push({x0:Math.max(0,Math.floor(box.x0-pad)),x1:Math.ceil(box.x1+pad*4),y0:Math.max(0,Math.floor(box.y0-pad)),y1:Math.ceil(box.y1+pad),bbox:box});
      }
      // 두 줄짜리 펀드 이름처럼 60자가 넘으면 앞 60자만 넣고 확인 대상으로 둔다(통째로 버리지 않게).
      const shown=code?result.canonicalName:name.length>60?name.slice(0,60).trim():name;if(shown!==name&&!code)warnings.push('이름이 60자가 넘는 종목은 앞 60자만 넣었어요(필요하면 이름 칸에서 고쳐 주세요).');
      const holding={accountType,name:shown,code,quantity:c.qty.n,avgPrice:avg,source:'OCR',needsReview:check.status!=='ok'||!code||reasons.length>0};
      holdings.push(holding);
      metas.push({ocrName:name,observedCode:observed,inMaster,kind:kind||(c.priceLabel==='기준가'?'FUND':''),unit:c.qty.unit||'',priceLabel:c.priceLabel||'현재가',
        quantity:c.qty.n,shownAvg:c.avg.n,price:c.price?c.price.n:null,value:c.value?c.value.n:null,pl:c.pl?c.pl.n:null,rate:c.rate?c.rate.n:null,
        scale:check.scale,status:reasons.length&&check.status==='ok'?'mismatch':check.status,reasons,hint});
    });
    const cash=cashLines.map(l=>{const i=l.segs.findIndex(s=>/^현금성?자산$/.test(s.tight));return l.segs.slice(i+1).find(s=>s.value&&s.value.unit==='원').value.n}).filter(n=>Number.isFinite(n)&&n>=0);
    if(skipped.top)warnings.push('위가 잘린 카드 '+skipped.top+'개는 건너뛰었어요(다른 캡처에 온전히 있으면 거기서 읽어요).');
    if(skipped.bottom)warnings.push('아래가 잘린 카드 '+skipped.bottom+'개는 건너뛰었어요(다른 캡처에 온전히 있으면 거기서 읽어요).');
    return {layout:'card',layoutVerified:true,holdings,cards:metas,cash,warnings,regions,skipped,rejected:[],headerChecks:{name:true,quantity:true,avgPrice:true}};
  }
  // 카드형이면 카드로, 아니면 기존 표 머리글 방식으로 읽는다.
  function parseAny(data,accountType,index){const c=parseCards(data,accountType,index);return c.layout==='card'?c:parse(data,accountType,index)}
  // 여러 장 캡처 합치기: 겹친 종목은 한 번만. 값이 같으면 하나만 두고, 다르면 숫자가 서로 맞는 쪽을 쓰되
  // 둘 다 맞거나 둘 다 안 맞으면 앞의 것을 두고 '두 캡처의 값이 달라요'로 확인을 받는다.
  function mergeCards(list){
    const out=[],dup={same:0,differ:0};
    const id=x=>x.holding.accountType+'|'+(x.meta.observedCode||x.holding.code||norm(x.holding.name));
    for(const item of list){
      const i=out.findIndex(o=>id(o)===id(item));
      if(i<0){out.push({holding:{...item.holding},meta:{...item.meta,reasons:item.meta.reasons.slice()}});continue}
      const o=out[i];
      // 한 번 '두 캡처 값이 다름'이 된 종목은 뒤에 같은 값이 또 와도 다시 '맞음'으로 돌리지 않는다.
      const take=()=>{out[i]={holding:{...item.holding},meta:{...item.meta,reasons:item.meta.reasons.slice()}}};
      if(number(o.holding.quantity)===number(item.holding.quantity)&&number(o.holding.avgPrice)===number(item.holding.avgPrice)){dup.same++;if(!o.meta.conflict&&o.meta.status!=='ok'&&item.meta.status==='ok')take();continue}
      dup.differ++;
      if(!o.meta.conflict&&o.meta.status!=='ok'&&item.meta.status==='ok'){take();continue}
      if(o.meta.status==='ok'&&item.meta.status!=='ok'&&!o.meta.conflict)continue;
      if(!o.meta.conflict){o.meta.status='mismatch';o.meta.conflict=true;o.meta.reasons.push('두 캡처의 수량·매입가가 서로 달라요');o.holding.needsReview=true}
    }
    return {items:out,duplicates:dup};
  }
  const accountKey=row=>row.accountId&&!row.accountId.startsWith('legacy-')?row.accountId:row.accountType;
  const key=row=>accountKey(row)+'|'+(row.code&&/^[A-Z0-9]{6}$/.test(row.code)?row.code:norm(row.name));
  const comparable=row=>JSON.stringify([accountKey(row),norm(row.name),String(row.code||''),number(row.quantity),number(row.avgPrice)]);
  function merge(base,added){
    const rows=base.map(x=>({...x})),changes=[],conflicts=[],duplicates=[];
    for(const item of added){
      const i=rows.findIndex(row=>accountKey(row)===accountKey(item)&&(key(row)===key(item)||norm(row.name)===norm(item.name)));
      if(i<0){rows.push({...item});changes.push({kind:'add',after:{...item}});continue}
      if(comparable(rows[i])===comparable(item)){duplicates.push({...item});continue}
      const change={kind:'replace',before:{...rows[i]},after:{...item}};changes.push(change);conflicts.push(change);rows[i]={...rows[i],...item};
    }
    return {rows,changes,conflicts,duplicates};
  }
  function validate(rows){
    const seen=new Set();
    for(const row of rows){
      if(!TYPES.has(row.accountType)||!norm(row.name)||PURCHASE.has(norm(row.name))||String(row.name).length>60||/^\s*[=+@-]/.test(row.name)||row.code&&!/^[A-Z0-9]{6}$/.test(row.code)||number(row.quantity)===null||number(row.avgPrice)===null)throw Error('종목명·코드·수량·평균매입가 확인 필요');
      if(row.accountId!==undefined&&(typeof row.accountId!=='string'||!/^(?:legacy-(?:ISA|PENSION|IRP|GENERAL)|ext-[A-Za-z0-9-]{8,48})$/.test(row.accountId)))throw Error('종목명·코드·수량·평균매입가 확인 필요');
      const k=key(row);if(seen.has(k))throw Error('같은 계좌에 중복 종목이 있습니다.');seen.add(k);
    }
    return rows;
  }
  return {norm,number,master,match,parse,parseCards,parseAny,mergeCards,cardValue,merge,key,comparable,validate,mixedName,mixedPrefixRegion,refinedName,replaceName,replaceHeaderRegion,offsetReading};
});
