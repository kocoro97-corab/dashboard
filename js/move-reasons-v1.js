/* MY INVEST V2 — '왜 움직였나': 종목 분석 차트에서 크게 움직인 날을 고르고, 그날 나온 공시와 뉴스를 나란히 보여 준다.
 * 같은 날 나온 자료일 뿐 움직임의 원인이라고 말하지 않는다. 자료는 중계(moveReasons)가 DART·SEC·Google 뉴스에서 읽는다.
 * 보유 여부와 상관없이 종목코드·종목명·날짜만 보내고, 계좌·수량·평단은 보내지 않는다. 브라우저에 저장하지 않는다.
 */
(function(root){
'use strict';
const RULE=Object.freeze({MAX:6,MIN_PCT:3,TIMES:2,BACK_DAYS:120,GAP_DAYS:15});
const DAY=/^\d{4}-\d\d-\d\d$/,fin=v=>typeof v==='number'&&Number.isFinite(v);
const kstDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
// 크게 움직인 날(순수): 하루 등락이 3% 이상이면서 이 구간 평균 등락폭의 2배 이상. 큰 순서로 최대 6일, 돌려줄 때는 최근 날짜부터.
// before: 첫 봉의 직전 봉(없으면 첫 봉은 판단하지 않음).
function pickDays(rows,before=null){
 const all=(before?[before]:[]).concat(Array.isArray(rows)?rows:[]),moves=[];
 for(let i=1;i<all.length;i++){const a=all[i-1],b=all[i];if(!fin(a?.c)||a.c<=0||!fin(b?.c)||!DAY.test(a.day||'')||!DAY.test(b.day||'')||!(a.day<b.day))continue;moves.push({day:b.day,prev:a.day,pct:(b.c/a.c-1)*100,...(b.prov?{prov:true}:{})})}
 if(moves.length<5)return [];
 const usual=moves.reduce((n,m)=>n+Math.abs(m.pct),0)/moves.length,line=Math.max(RULE.MIN_PCT,usual*RULE.TIMES);
 return moves.filter(m=>Math.abs(m.pct)>=line).sort((a,b)=>Math.abs(b.pct)-Math.abs(a.pct)||(a.day<b.day?1:-1)).slice(0,RULE.MAX).sort((a,b)=>a.day<b.day?1:-1);
}
const pctText=n=>(n>0?'+':'')+n.toFixed(1)+'%',dayText=d=>Number(d.slice(5,7))+'/'+Number(d.slice(8));
const markText=m=>dayText(m.day)+(m.prov?'(잠정)':'')+' '+pctText(m.pct)+' '+(m.pct>0?'크게 오른 날':'크게 내린 날')+', 누르면 그날 공시와 뉴스';
// 뉴스 검색에 쓸 이름들. 등록된 이름과 기사에 쓰는 이름이 다른 회사가 많아(NAVER와 네이버, POSCO홀딩스와 포스코홀딩스) 원래 이름과 기사 이름을 함께 찾는다.
// 코드:기사 이름(쉼표로 여러 개). 확실히 아는 것만 적고, 등록 이름 자료와의 짝과 다른 회사와 겹치지 않는지는 시험이 전체 목록으로 확인한다.
const table=s=>new Map(s.split(';').map(r=>{const i=r.indexOf(':');return [r.slice(0,i),r.slice(i+1)]})),split=s=>String(s||'').split(',').filter(Boolean);
const KR_ALSO=table("005490:포스코홀딩스;035420:네이버;010950:에쓰오일;010120:LS일렉트릭;035900:JYP엔터,JYP엔터테인먼트,JYP;035760:CJ이엔엠;079160:CGV;036570:엔씨소프트,엔씨;034310:NICE홀딩스,나이스홀딩스;030190:나이스평가정보;063570:나이스인프라;036800:NICE정보통신;130580:NICE디앤비;009160:심팩;001940:키스코홀딩스;024070:위스컴;015360:인베니;052220:아이엠비씨;035510:신세계아이앤씨;011080:형지아이앤씨;009580:무림피앤피;014790:HL디앤아이한라,HL디앤아이;016250:SGC이앤씨;028050:삼성이앤에이;294870:HDC현대산업개발,현대산업개발,아이파크현대산업개발;079550:LIG넥스원,LIG D&A;089230:더이앤엠;048550:SM컬처앤콘텐츠;063440:SM라이프디자인;037270:YG플러스;067160:아프리카TV;000660:하이닉스;005380:현대자동차;000270:기아차,기아자동차;015760:한전;036460:가스공사;071320:한국지역난방공사;047810:한국항공우주산업,KAI;033780:케이티앤지;017670:SKT;352820:HYBE;097950:제일제당;000120:대한통운;034220:LGD;003620:KGM;018260:삼성SDS;064400:LG CNS;032640:LG U+,LGU+;051900:LG생건;373220:LG엔솔;361610:SKIET;302440:SK바사;096770:SK이노;207940:삼성바이오;0126Z0:삼성에피스;012450:한화에어로;034020:두산에너빌;329180:현대중공업;009540:한국조선해양;267260:현대일렉트릭;443060:HD현대마린;047050:포스코인터;450080:에코프로머티;247540:에코프로BM;383310:에코프로HN;120110:코오롱인더스트리;020760:일진디스플레이;053210:KT스카이라이프;031430:신세계인터내셔널;090430:아모레;002790:아모레G,아모레퍼시픽그룹;081660:휠라홀딩스;091810:티웨이항공;298050:효성첨단소재;298020:효성TNC;004560:현대BNG스틸;005440:현대GF홀딩스;339770:교촌F&B;161390:한국타이어;028300:에이치엘비;105560:KB금융지주;055550:신한금융지주,신한금융;086790:하나금융;316140:우리금융;138930:BNK금융;175330:JB금융;139130:iM금융;138040:메리츠금융;071050:한국투자금융지주,한국금융;323410:카뱅;005830:DB손보;000370:한화손보;000400:롯데손보;031210:SGI서울보증;041510:SM엔터,SM엔터테인먼트,SM;122870:YG엔터,YG엔터테인먼트,YG;173940:FNC엔터,FNC엔터테인먼트;419530:SAMG엔터테인먼트;278470:APR;319660:PSK;031980:PSK홀딩스;036810:FST;064760:TCK;039440:STI;039030:EO테크닉스;101490:S&S텍;084850:ITM반도체;066970:L&F;290650:L&C바이오;347850:D&D파마텍;137310:SD바이오센서;217480:SD생명공학;237690:ST팜;298380:ABL바이오;112610:CS윈드;352480:C&C인터내셔널;263720:D&C미디어;036030:KT알파;194370:JS코퍼레이션;064850:FnGuide;418470:밀리의서재;043610:지니뮤직;089600:나스미디어;060250:NHN한국사이버결제;104200:벅스;035600:이니시스;418620:이에이트;476080:엠83;005250:GC;006280:GC녹십자;144510:GC셀;142280:GC녹십자MS;170900:동아ST;195870:해성DS;317400:자이S&D;378850:화승R&A;210980:SK D&D;044820:코스맥스BTI;222040:코스맥스NBT;200130:콜마BNH;075970:동국R&S;460850:동국CM;097870:효성O&B;069640:한세MK;035620:바른손E&A;214330:금호HT;039010:현대HT;032560:황금ST;268280:미원SC;023960:SC엔지니어링;482630:삼양NC켐;361670:삼영S&C;101970:우양HC;069460:대호AL;138070:신진SM;011930:신성ENG;011560:세보MEC;013700:까뮤E&C");
// 줄여 등록된 우선주: 떼고 남는 이름이 회사 이름과 다르다.
const KR_BASE=new Map([['007815','코리아써키트'],['008355','남선알미늄']]);
// 미국: 코드:한글 기사 이름|영문 기사 이름. 화면 이름이 한글이면 앞쪽, 영문이면 뒤쪽을 쓴다.
const US_ALSO=table("AMD:AMD,어드밴스드 마이크로 디바이시스|AMD;AMZN:아마존|Amazon;GOOG:알파벳,구글|Google;GOOGL:알파벳,구글|Google;COIN:코인베이스|;PLTR:팔란티어|;RKLB:로켓랩|;SPCX:스페이스X,스페이스엑스|SpaceX;CDNA:케어디엑스|;GH:가던트헬스,가던트 헬스|;TEM:템퍼스AI,템퍼스|;KTOS:크라토스|Kratos;TXG:10X지노믹스|;MU:마이크론|;U:유니티|Unity;TSM:TSMC|TSMC,Taiwan Semiconductor;LLY:일라이릴리,일라이 릴리|Lilly;IBM:IBM|IBM;MMM:|3M;HPE:|HPE;T:|AT&T;VZ:버라이즌|Verizon;PG:P&G|P&G;GS:골드만삭스|Goldman;MS:모건스탠리|;WFC:웰스파고|Wells Fargo;BAC:뱅크오브아메리카|BofA;C:씨티그룹|Citi;JNJ:존슨앤드존슨,존슨앤존슨|J&J;BMY:|Bristol Myers;TMUS:|T-Mobile;SMCI:슈퍼마이크로|Supermicro,Super Micro;GILD:길리어드|Gilead;TMO:써모피셔|Thermo Fisher;ANET:아리스타|Arista;ENPH:엔페이즈|Enphase;ACHR:아처|Archer Aviation,Archer;STX:씨게이트|Seagate;MSTR:스트래티지|MicroStrategy;UPS:UPS|UPS;LOW:로우스|Lowe's;KO:코카콜라|Coca-Cola;XOM:엑손모빌|Exxon Mobil,ExxonMobil,Exxon;OXY:옥시덴탈|Occidental;GM:GM|GM;F:포드|Ford;DE:디어|John Deere;LULU:룰루레몬|Lululemon;JPM:JP모건|JPMorgan,JP Morgan;DIS:디즈니|Disney;BRK.A:버크셔해서웨이,버크셔 해서웨이|Berkshire;BRK.B:버크셔해서웨이,버크셔 해서웨이|Berkshire;NVO:노보노디스크,노보 노디스크|Novo;TM:도요타,토요타|Toyota;HMC:혼다|Honda;BABA:알리바바|Alibaba;AAL:아메리칸항공|;DAL:델타항공|Delta;UAL:유나이티드항공|United Airlines;RGTI:리게티|Rigetti;QBTS:디웨이브|D-Wave;SMR:뉴스케일파워,뉴스케일|NuScale;AI:C3.ai|C3.ai;SOUN:사운드하운드|SoundHound;BBAI:빅베어AI|BigBear.ai;HIMS:힘스앤허스|Hims & Hers;BUD:|Anheuser-Busch,AB InBev;CDNS:케이던스|Cadence;MT:아르셀로미탈|ArcelorMittal;CART:인스타카트|Instacart;CMG:치폴레|Chipotle;EL:에스티로더|;PM:필립모리스|Philip Morris;KHC:크래프트하인즈|;B:배릭|Barrick;DD:듀폰|DuPont;GLW:코닝|;APO:|Apollo;CRCL:서클|Circle;HOOD:|Robinhood;RIVN:리비안|Rivian;LCID:루시드|Lucid;QCOM:퀄컴|;ON:온세미|onsemi;VRTX:버텍스|;AEP:|AEP;TTWO:테이크투|Take-Two;LYV:라이브네이션|Live Nation;BMNR:비트마인|BitMine;UNH:유나이티드헬스|UnitedHealth;ABT:애보트|Abbott;PLUG:플러그파워|Plug Power;KODK:코닥|Kodak;FIS:|FIS;AIG:AIG|AIG;ADP:|ADP;CAT:캐터필러|;CP:|CPKC;NOC:노스롭그루먼|Northrop;LMT:록히드마틴|Lockheed;NNE:나노뉴클리어|Nano Nuclear;SQM:|SQM;CHKP:체크포인트|Check Point;CPNG:쿠팡|;FMS:|Fresenius Medical;DB:도이체방크|");
const FIT=/[^0-9A-Za-z가-힣 .&'()\-·+]/g;
// 쓸 수 있는 글자만 남기고, 40자를 넘으면 낱말 사이에서 자른다.
function fit(v){
 let s=v.replace(FIT,' ').replace(/\s+/g,' ').replace(/^[^0-9A-Za-z가-힣]+/,'').trim();
 if(s.length>40){const i=s.lastIndexOf(' ',40);s=s.slice(0,i>=12?i:40).replace(/[\s&(.\-]+$/,'')}
 return s;
}
const LEGAL=/\s+(?:Inc|Incorporated|Corp|Corporation|Co|Company|Ltd|Limited|PLC|P\.?L\.?C|LLC|L\.?P|N\.?V|S\.?A|S\.?p\.?A|S\.?E|A\.?G|A\/S|A S|Holdings?|Group|and|&)\.?$/i;
// 기사에서 흔히 빼고 부르는 꼬리말(Micron Technology → Micron). 떼면 뜻이 달라지는 말(Networks, Energy, Financial 등)은 넣지 않는다.
const TAIL=/\s+(?:Technology|Technologies|Wholesale|Therapeutics|Biotherapeutics|Pharmaceuticals?|Biopharma|International|Industries|Global|Worldwide|Solutions|Services|Systems|Brands|Semiconductors?|Biosciences?|Biotech|Platforms|Markets|Laboratories|Labs|Software|Entertainment|Companies|Enterprises|Automotive|Athletica|Communications)$/i;
// 줄이면 다른 회사와 겹치거나 뜻이 없는 말이 되는 이름은 줄이지 않는다(전체 목록 점검 결과).
const KEEP=new Set("17 education|3 e network|60 degrees|a.k.a.|able view|acadia|acco|advanced energy|advantage|air|alliance|alpha|alpha and omega|ambitions enterprise management|amc|american|american battery|american outdoor|american shared hospital|applied industrial|array|ascent|assembly|aura|b.o.s. better online|bancorp|barrett business|beam|beta|black diamond|blackrock enhanced|bolt|boyd|caring|cartesian|castle|cbl|century|china|citius|citizens financial|city|clean energy|climb|cogent|compass|comstock|connect|consensus cloud|constellation|consumer portfolio|context|cooper|core|creative|creative medical|crescent|dare|defi|design|designer|digi|digital|digital currency x|distribution|drilling tools|driven|eagle financial|eastern|edison|electra|element|enterprise financial|establishment|evolution metals|fate|figure|finance of america|first business financial|first tracks|flexible|fort|forum|forum energy|forward|franklin financial|gain|global interactive|golden sun|grace|greenland|group 1|harmony|harvard|healthcare|heritage|high roller|high-trend|honest|hudson|indie|information|insight|inspire medical|inspired|integrated media|intelligent bio|intensity|janus|jazz|joint|k-tech|kelly|lakeland|lee|legend|liberty|lifetime|lincoln|loop|lucky strike|madison air|magnitude|mercury|mesa|miami|milestone|miller|mind|minerals|mobile-health network|mobility|modern mining|monte rosa|moving image|mueller|nano|natural alternatives|natural gas|natural resource partners|next|nexus advanced|northern|obsidian|ocean power|odyssey|oil states|one stop|outlook|oxford|par|patrick|perspective|pioneer power|planet image|poet|powell|power|precision|priority|progress|provident financial|ptc|pulse|purple|quantum|quantum x|ranger energy|reading|reliance|republic|research|restaurant|rhythm|rocket|rocky|rush|seaport|service|silence|silicon|smart logistics|solid|space exploration|spectrum|spire|sports entertainment gaming|spruce|structure|studio city|summit|sunshine|super hi|superior group of|synthetic fixed-income securities|tetra|titan|tower|treasure|trinity|turn|turning point|twist|tyler|ufp|united|unity|universal health|universe|venture|vera|versus|viking|vision marine|voyager|west|whitehawk|williams|work medical|worthington|wrap|xcel|yum|zeta".split('|'));
function plainUs(v){
 let s=v.replace(/\s[-–]\s.*$/,'').replace(/\s*\((?:The|DE|New|MD|NEW)\)\s*/gi,' ').replace(/,/g,' ').replace(/\b(?:Class|Series)\s+[A-Z]\b.*$/i,'').replace(/\b(?:NY|New York)\s+Registry\s+Shares.*$/i,'').replace(/\b(?:Common|Ordinary|American Depositary)\s+(?:Stock|Shares?|New)\b.*$/i,'').replace(/\s+/g,' ').trim();
 s=s.replace(/(\b(?:Inc|Corp|Co|Ltd|BanCorp|Bancorporation|S\.?A)\.?)\s+New$/i,'$1');
 for(let p='';p!==s;){p=s;s=s.replace(LEGAL,'').trim()}
 return s;
}
function shortUs(v){
 let s=v.replace(/^The\s+/i,'');for(let p='';p!==s;){p=s;s=s.replace(TAIL,'').replace(LEGAL,'').trim()}
 return s!==v&&s.replace(/[^A-Za-z0-9]/g,'').length>=3&&!KEEP.has(s.toLowerCase())?s:null;
}
const LETTER=Object.freeze({A:'에이',B:'비',C:'씨',D:'디',E:'이',F:'에프',G:'지',H:'에이치',I:'아이',J:'제이',K:'케이',L:'엘',M:'엠',N:'엔',O:'오',P:'피',Q:'큐',R:'알',S:'에스',T:'티',U:'유',V:'브이',W:'더블유',X:'엑스',Y:'와이',Z:'제트','&':'앤'});
// 영문 대문자로 등록된 국내 회사는 한글로 풀어 쓴 이름도 찾는다(SFA반도체 → 에스에프에이반도체). 숫자·소문자·부호가 섞였거나 영문이 길면 그대로 둔다. 지에스이·디지아이는 다른 상장사라 GS·DGI는, '이지'·'티피'는 흔한 말이라 EG·TP는 풀어 쓰지 않는다.
const spell=s=>!['GS','DGI','EG','TP'].includes(s)&&(/^[A-Z&]{2,5}[가-힣]*$/.test(s)||/^[가-힣]+[A-Z&]{2,4}$/.test(s))?s.replace(/[A-Z&]/g,c=>LETTER[c]):null;
// 찾을 이름 1~4개. 맨 앞이 원래 이름이고, 하나도 쓸 수 없으면 종목코드.
function searchNames(name,symbol,market){
 const code=String(symbol||''),out=[],add=v=>{const s=v?fit(v):'';if(s.length>=2&&out.length<4&&!out.some(x=>x.toLowerCase()===s.toLowerCase()))out.push(s)};
 let s=String(name||'').replace(/\s+/g,' ').trim();
 if(market==='US'){
  const [ko,en]=(US_ALSO.get(code)||'|').split('|');
  if(/[가-힣]/.test(s)){
   const pair=/^([^()]+?)\s*\(([^()]+)\)$/.exec(s),names=(pair?[pair[1],pair[2]]:[s]).map(x=>x.replace(/\s+(?:Class|클래스)?\s*[A-C]$/i,'').replace(/\s*ADR$/i,'').trim());
   names.forEach(add);split(ko).forEach(add);
   for(const x of names){let t=x;for(let p='';p!==t;){p=t;t=t.replace(/(?:닷컴|\s+(?:글로벌|테크놀로지스?|테크놀러지|홀딩스|그룹|코퍼레이션|인터내셔널|플랫폼스|파마슈티컬스?))$/,'').trim()}if(t!==x)add(t)}
  }else{
   // 등록 이름이 '한 낱말 + Holdings/Group/Companies'면 그 이름도 찾는다(Booking Holdings). 낱말만으로는 주식 이야기 제목만 고르기 때문이다.
   const full=s;s=plainUs(s);const known=split(en),firm=/^[A-Za-z]+$/.test(s)?new RegExp('^'+s+'\\s+(?:Holdings?|Group|Companies)\\b').exec(full)?.[0]:null;add(s);if(firm)add(firm);known.forEach(add);const t=shortUs(fit(s));if(t)add(t)}
 }else{
  // 우선주(코드 끝이 0이 아님)는 공시처럼 보통주 이름으로 찾는다. '가상전자우' '가상증권2우B' '가상건설3우(전환)'
  const pref=market==='KR'&&!/0$/.test(code);
  if(pref){const base=KR_BASE.get(code)||s.replace(/\s*\d?우(?:[BC]|선주)?(?:\(전환\))?$/,'').trim();if(base.length>=2)s=base}
  add(s);const also=split(KR_ALSO.get(pref?code.slice(0,5)+'0':code));also.forEach(add);if(!also.length)add(spell(s));
 }
 if(!out.length&&code.length>=2)out.push(code);
 return out;
}
const WHY=Object.freeze({KEY_MISSING:'DART 인증키를 아직 넣지 않아 공시는 확인하지 못했어요',KEY_INVALID:'DART 인증키가 맞지 않아 공시는 확인하지 못했어요',KEY_BLOCKED:'DART가 이 서버의 접속을 허용하지 않아 공시는 확인하지 못했어요',QUOTA:'DART 하루 조회 한도를 넘어 공시는 잠시 뒤 다시 확인해요',
 CONTACT_MISSING:'미국 공시(SEC)는 접속 연락처를 정하기 전이라 아직 조회하지 않아요',NO_COMPANY:'공시를 내는 회사로 찾지 못했어요(ETF 등)',TIMEOUT:'시간 안에 받지 못했어요',NETWORK:'연결하지 못했어요',FORMAT:'자료 형식이 바뀌어 읽지 못했어요',PART:'기사가 많아 이 날 것까지 받지 못했어요',TOO_LARGE:'자료가 너무 커서 읽지 못했어요',REDIRECT:'원천이 다른 주소로 넘겨서 읽지 못했어요'});
// 서버가 준 짧은 표시(넘겨준 곳의 호스트·경로나 갈래 이름)만 받는다. '?'가 든 주소처럼 정해 둔 모양이 아니면 버린다.
const DETAIL=Object.freeze({TLS:'보안 연결 실패',DNS:'주소 찾기 실패',CONNECTION:'연결 끊김',HTML:'자료 대신 안내 화면이 옴'});
const cleanDetail=x=>typeof x==='string'&&x.length<=100&&(Object.hasOwn(DETAIL,x)||/^(?:3\d\d)?(?:(?:^| )(?:http:\/\/)?[a-z0-9.-]{1,60}(?:\/[A-Za-z0-9…._~-]*)*)?$/.test(x))?x:'';
// 막힌 까닭을 우리말로(순수). 응답 번호와 넘겨준 곳까지 적어, 다음에 화면만 보고도 원인을 알 수 있게 한다.
function whyText(s,detail=''){
 const d=cleanDetail(detail),more=!d?'':'('+(Object.hasOwn(DETAIL,d)?DETAIL[d]:d.replace(/^(3\d\d)/,'응답 $1'))+')';
 return Object.hasOwn(WHY,String(s))?WHY[s]+(['NETWORK','FORMAT','REDIRECT'].includes(s)?more:''):/^HTTP_(?:403|429|503)$/.test(s)?'잠시 막혀 있어요(응답 '+String(s).slice(5)+')':/^HTTP_/.test(s)?'원천이 응답하지 않았어요('+String(s).slice(5)+')':'확인하지 못했어요';
}
const failed=s=>s!=='ok'&&s!=='NO_COMPANY';
// 한 날의 공시·뉴스 한 줄(순수). 둘 다 확인했는데 없을 때만 '확인된 이유 없음'이라고 한다.
// 이전에 받은 자료(stale)나 일부만 읽은 공시(discPart)가 비어 있는 것은 '없음'이 아니라 '확인하지 못함'이다.
// cut: 거래가 오래 멈췄다 열려 앞 15일치만 찾은 날. noName: 이름이 너무 짧아 뉴스를 찾지 못하는 종목. 이때도 비어 있다고 '이유 없음'이라고 하지 않는다.
// stockOnly: 이름이 흔한 말이라(대상, Target) 주식 이야기로 보이는 제목만 고른 종목. 그 밖의 기사가 있을 수 있어 역시 '이유 없음'이라고 하지 않는다.
function summary(d,discState,discStale=false,{cut=false,noName=false,stockOnly=false}={}){
 const disc=d.disclosures,news=d.news,discOff=failed(discState)||discStale||d.discPart===true,newsOff=d.newsState!=='ok'||d.newsStale===true||noName,none=cut?'앞 '+RULE.GAP_DAYS+'일치에는 없음':'없음';
 const lines={disclosure:disc.length?disc[0].t+(disc.length+(d.more||0)>1?' 외 '+(disc.length+(d.more||0)-1)+'건':''):discOff?'확인하지 못함':none,
  news:news.length?news[0].t+(news.length>1?' 외 '+(news.length-1)+'건':''):newsOff?'확인하지 못함':stockOnly?'주식 이야기 제목 중 없음':none};
 return {...lines,none:!disc.length&&!news.length&&!discOff&&!newsOff&&!cut&&!stockOnly};
}
// 응답 검사: 링크는 정해 둔 곳만, 나머지는 글자로만 쓴다.
const HOSTS=Object.freeze({disclosure:['dart.fss.or.kr','www.sec.gov'],news:['news.google.com']});
function safeUrl(u,kind){try{const x=new URL(String(u));return x.protocol==='https:'&&!x.username&&!x.port&&HOSTS[kind].includes(x.hostname)?x.href:null}catch{return null}}
const str=(v,n)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n):'';
function clean(v){
 if(v?.status!=='ok'||!Array.isArray(v.days))return null;
 const days=new Map();
 for(const d of v.days){if(!DAY.test(d?.day||''))continue;
  const disclosures=(Array.isArray(d.disclosures)?d.disclosures:[]).filter(r=>r&&DAY.test(r.d||'')&&str(r.t,1)).slice(0,6).map(r=>({d:r.d,t:str(r.t,140),u:safeUrl(r.u,'disclosure')}));
  const news=(Array.isArray(d.news)?d.news:[]).filter(r=>r&&str(r.t,1)).slice(0,4).map(r=>({t:str(r.t,140),s:str(r.s,20),at:fin(r.at)?r.at:null,u:safeUrl(r.u,'news')}));
  days.set(d.day,{day:d.day,disclosures,news,more:Number.isSafeInteger(d.more)&&d.more>0?d.more:0,newsState:str(d.newsState,20)||'NETWORK',newsStale:d.newsStale===true,newsWhy:str(d.newsWhy,20)||null,newsDetail:cleanDetail(d.newsDetail),discPart:d.discPart===true});
 }
 return {...(v.stockOnly===true?{stockOnly:true}:{}),disclosure:{state:str(v.disclosure?.state,20)||'NETWORK',stale:v.disclosure?.stale===true,why:str(v.disclosure?.why,20)||null,detail:cleanDetail(v.disclosure?.detail),base:/^[0-9A-Z]{6}$/.test(v.disclosure?.base||'')?v.disclosure.base:null},gas:str(v.gas?.why,20)||null,days};
}
// ── 차트 표시: 공시·뉴스·배당락이 있던 날 ──
// 응답 검사(순수). '왜 움직였나'와 달리 크게 움직이지 않은 날까지 최근 석 달을 한 번에 받는다.
function cleanEvents(v){
 if(v?.status!=='ok'||!v.disclosure||!v.news||!v.dividend)return null;
 const rows=(x,f)=>(Array.isArray(x?.rows)?x.rows:[]).filter(r=>r&&DAY.test(r.d||'')).map(f).filter(Boolean),state=x=>({state:str(x.state,20)||'NETWORK',stale:x.stale===true,why:str(x.why,20)||null,detail:cleanDetail(x.detail)});
 return {...(v.stockOnly===true?{stockOnly:true}:{}),
  disclosure:{...state(v.disclosure),since:DAY.test(v.disclosure.since||'')?v.disclosure.since:null,rows:rows(v.disclosure,r=>str(r.t,1)?{d:r.d,t:str(r.t,140),u:safeUrl(r.u,'disclosure'),z:str(r.z,20)||null}:null)},
  news:{...state(v.news),rows:rows(v.news,r=>str(r.t,1)?{d:r.d,t:str(r.t,140),s:str(r.s,20),at:fin(r.at)?r.at:null,u:safeUrl(r.u,'news'),n:Number.isSafeInteger(r.n)&&r.n>1?r.n:1}:null)},
  gas:str(v.gas?.why,20)||null,
  dividend:{...state(v.dividend),rows:rows(v.dividend,r=>fin(r.a)&&r.a>0?{d:r.d,a:r.a,c:str(r.c,3)}:null)}};
}
// 받은 자료를 차트의 봉에 붙인다(순수). 쉬는 날 것은 다음 봉에 붙이고, 마지막 봉보다 뒤의 것은 after로 센다. 첫 봉보다 앞의 것은 버린다.
function eventDays(v,days){
 const map=new Map(),first=days[0],last=days.at(-1);let after=0;
 const put=(kind,r)=>{if(r.d<first)return;if(r.d>last){after++;return}const day=days.find(d=>d>=r.d),x=map.get(day)||map.set(day,{day,disc:[],news:[],div:[]}).get(day);x[kind].push(r)};
 for(const r of v.disclosure.rows)put('disc',r);for(const r of v.news.rows)put('news',r);for(const r of v.dividend.rows)put('div',r);
 return {after,days:[...map.values()].sort((a,b)=>a.day<b.day?-1:1).map(x=>({...x,risk:x.disc.some(r=>r.z),kinds:['disc','news','div'].filter(k=>x[k].length)}))};
}
// 중계(EVENTS.NEWS_DAY_MAX)가 고르는 뉴스 날 수. 시험이 두 값을 맞춰 본다.
const NEWS_DAY_MAX=12;
const KIND=Object.freeze({disc:'공시',news:'뉴스',div:'배당락'});
const eventText=x=>dayText(x.day)+' '+x.kinds.map(k=>(k==='disc'&&x.risk?'위험 공시 포함 ':'')+KIND[k]+' '+(k==='news'?x.news.reduce((n,r)=>n+r.n,0):x[k].length)+'건').join(', ')+', 누르면 내용';
// 거래가 오래 멈췄다 다시 열린 날은 그날 앞 15일부터만 찾는다(중계가 받는 최대 폭).
const fromDay=d=>{const min=new Date(Date.parse(d.day)-RULE.GAP_DAYS*86400000).toISOString().slice(0,10);return d.prev<min?min:d.prev};
function create({post,now=()=>Date.now()}={}){
 const memo=new Map(),pending=new Map();let epoch=0;
 async function read({symbol,market,names,days},{force=false}={}){
  const back=new Date(Date.parse(kstDay(now()))-RULE.BACK_DAYS*86400000).toISOString().slice(0,10),want=days.map(d=>[fromDay(d),d.day]).filter(d=>d[0]>=back).slice(0,RULE.MAX);
  if(!want.length)return {ok:false,message:'차트 자료가 오래되어 공시·뉴스를 조회하지 않았어요.'};
  if(root.DashboardTransport?.isRelay?.()===false)return {ok:false,message:'공시·뉴스는 개발 중계로 연결했을 때만 볼 수 있어요.'};
  if(!names?.length)return {ok:false,message:'종목 이름을 확인하지 못해 조회하지 않았어요.'};
  const body={symbol,market,names,days:want},key=JSON.stringify(body),hit=memo.get(key);
  // 받은 답은 일부를 못 받았어도 10분 동안 다시 묻지 않는다(서버도 막힌 곳은 10분 쉼). 답 자체를 못 받았을 때만 1분.
  if(!force&&hit&&now()-hit.at<(hit.value.ok?10*60000:60000))return hit.value;
  if(pending.has(key))return pending.get(key);
  const job=(async()=>{
   let value;
   try{const d=await (post||(typeof extPost==='function'?extPost:root.extPost))('moveReasons',force?{...body,force:true}:body),v=clean(d);
    if(v)value={ok:true,...v};
    else value={ok:false,message:'공시·뉴스를 받지 못했어요. 잠시 뒤 다시 확인해 주세요.'};
   }catch(e){const c=String(e?.diagnostic?.code||e?.code||e?.message||'');value={ok:false,message:/SCOPE_BLOCKED/.test(c)?'서버(중계)에 이 기능이 아직 배포되지 않았어요.':/BAD_REQUEST/.test(c)?'이 종목의 조회 내용을 서버(중계)가 받아들이지 않아 공시·뉴스를 확인하지 못했어요.':/AUTH/.test(c)?'로그인 확인이 필요해요.':'공시·뉴스를 받지 못했어요. 잠시 뒤 다시 확인해 주세요.'}}
   if(memo.size>40)memo.clear();memo.set(key,{at:now(),value});return value;
  })().finally(()=>pending.delete(key));
  pending.set(key,job);return job;
 }
 // 차트 표시용 석 달 자료. 같은 종목은 10분 동안 다시 부르지 않는다(답을 못 받았으면 1분).
 async function events({symbol,market,names},{force=false}={}){
  if(root.DashboardTransport?.isRelay?.()===false||!names?.length)return {ok:false};
  const body={symbol,market,names,events:true},key=JSON.stringify(body),hit=memo.get(key);if(!force&&hit&&now()-hit.at<(hit.value.ok?10*60000:60000))return hit.value;if(pending.has(key))return pending.get(key);
  const n=epoch,job=(async()=>{let value={ok:false};
   try{const v=cleanEvents(await (post||(typeof extPost==='function'?extPost:root.extPost))('moveReasons',force?{...body,force:true}:body));if(v)value={ok:true,...v}}catch{}
   if(n===epoch){if(memo.size>40)memo.clear();memo.set(key,{at:now(),value})}return value})().finally(()=>{if(pending.get(key)===job)pending.delete(key)});
  pending.set(key,job);return job;
 }
 return Object.freeze({read,events,clear(){memo.clear();pending.clear();epoch++}});
}
const shared=create();
const CSS='.mvr{margin-top:10px}.mvr h4{margin:0 0 2px;font-size:14px}.mvr-day{border-top:1px solid #94a3b833}.mvr-day>summary{cursor:pointer;padding:9px 2px;min-height:44px;box-sizing:border-box;display:grid;grid-template-columns:78px minmax(0,1fr);gap:2px 10px;list-style:none}.mvr-day>summary::-webkit-details-marker{display:none}.mvr-date{font-weight:700;font-variant-numeric:tabular-nums}.mvr-date b{display:block;font-size:15px}.mvr-date.up b{color:#ef4444}.mvr-date.down b{color:#3b82f6}.mvr-line{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}.mvr-line i{font-style:normal;opacity:.7;margin-right:6px}.mvr-day[data-on="1"]{background:#94a3b81f}.mvr-body{padding:0 2px 10px}.mvr-body p{margin:6px 0 2px;font-size:12px;opacity:.8}.mvr-body ul{margin:0;padding-left:18px}.mvr-body li{margin:4px 0;font-size:13px;overflow-wrap:anywhere}.mvr-body small{opacity:.7}.mvr-note{font-size:12px;opacity:.75;margin:4px 0}.mvr button{min-height:40px}.mve{margin-top:4px}.mve-head{display:flex;gap:10px;align-items:center;justify-content:space-between}.mve button{min-height:40px}.mve ul{margin:4px 0;padding-left:18px}.mve li{margin:4px 0;font-size:13px;overflow-wrap:anywhere}.mve small{opacity:.7}.mve-risk{color:#ef4444}';
// 칸 그리기. symbol·name·days는 종목 분석이 이미 받아 둔 차트에서 온다. reader는 시험용으로 바꿔 끼울 수 있다.
const OLD='이전에 받은 자료에는 없어요. 새로 확인하지 못했어요.';
function panel(doc,{symbol,market,name,reader=shared,opened:before=[]}={}){
 const node=(t,x,c)=>{const e=doc.createElement(t);if(x!==undefined)e.textContent=x;if(c)e.className=c;return e};
 const box=node('section',undefined,'mvr'),style=node('style',CSS),state=node('p','','mvr-note'),list=node('div'),foot=node('p','','mvr-note');
 box.dataset.module='move-reasons-v1';state.setAttribute('aria-live','polite');
 box.append(style,node('h4','왜 움직였나'),node('p','그날(직전 거래일 마감 뒤부터) 나온 공시와 뉴스를 나란히 보여 줍니다. 움직임의 원인으로 확인된 것은 아닙니다.','mvr-note'),state,list,foot);
 const names=searchNames(name,symbol,market),noName=names.length===1&&names[0]===symbol&&market==='KR';let alive=true,serial=0,days=[],result=null,picked=null;const rows=new Map();
 const stamp=ms=>{const d=new Date(ms+9*3600000).toISOString();return Number(d.slice(5,7))+'/'+Number(d.slice(8,10))+' '+d.slice(11,16)};
 function links(items,kind,text){const ul=node('ul');for(const r of items){const li=node('li');if(r.u){const a=node('a',r.t);a.href=r.u;a.target='_blank';a.rel='noopener noreferrer';li.append(a)}else li.append(node('span',r.t));li.append(node('small',' '+text(r)));ul.append(li)}return ul}
 const openDays=()=>[...rows].filter(([,e])=>e.open).map(([d])=>d);
 function draw(){
  const opened=new Set(rows.size?openDays():before);rows.clear();
  const v=result?.ok?result:null;
  list.replaceChildren(...days.map(m=>{
   const item=node('details',undefined,'mvr-day'),sum=node('summary'),date=node('span',dayText(m.day)+(m.prov?' 잠정':''),'mvr-date '+(m.pct>0?'up':'down')),text=node('span'),d=v?.days.get(m.day);
   item.dataset.day=m.day;item.open=opened.has(m.day);if(picked===m.day)item.dataset.on='1';
   date.append(node('b',pctText(m.pct)));sum.append(date,text);item.append(sum);rows.set(m.day,item);
   const line=(k,t)=>{const s=node('span',undefined,'mvr-line');s.append(node('i',k),node('span',t));text.append(s)};
   if(!d){const t=result?'확인하지 못함':'확인 중';line('공시',t);line('뉴스',t);return item}
   const cut=fromDay(m)!==m.prev,s=summary(d,v.disclosure.state,v.disclosure.stale,{cut,noName,stockOnly:v.stockOnly===true});
   if(s.none)line('','확인된 이유 없음');else{line('공시',s.disclosure);line('뉴스',s.news)}
   const body=node('div',undefined,'mvr-body');
   if(cut)body.append(node('p','거래가 오래 멈췄던 날이라 앞 '+RULE.GAP_DAYS+'일치('+dayText(fromDay(m))+'부터)만 찾았어요.'));
   body.append(node('p','공시'+(v.disclosure.base?' (보통주 '+v.disclosure.base+' 회사 기준)':'')));
   if(d.disclosures.length){body.append(links(d.disclosures,'disclosure',r=>dayText(r.d)+(r.d<m.day?' 접수(움직인 날 전)':' 접수')));if(d.more)body.append(node('p','이 밖에 '+d.more+'건이 더 있어요.'));if(d.discPart)body.append(node('p','공시가 많은 회사라 이 날 것은 일부만 읽었어요.'))}
   else body.append(node('p',v.disclosure.state!=='ok'?whyText(v.disclosure.state,v.disclosure.detail)+'.':d.discPart?'공시가 많은 회사라 이 날까지 읽지 못했어요.':v.disclosure.stale?OLD:'이 날 확인된 공시가 없어요.'));
   body.append(node('p','뉴스'));
   if(d.news.length)body.append(links(d.news,'news',r=>[r.s,r.at===null?'':stamp(r.at)].filter(Boolean).join(' · ')));
   else body.append(node('p',d.newsState==='ok'?d.newsStale?OLD:noName?'종목 이름이 너무 짧아 뉴스를 찾지 못해요.':v.stockOnly?'이름이 흔한 말이라 주식 이야기가 있는 제목만 찾았고, 그중에는 없었어요. 다른 기사가 있을 수 있어요.':'제목에 종목 이름이 들어간 뉴스를 찾지 못했어요.':'뉴스는 '+whyText(d.newsState,d.newsDetail)+'.'));
   item.append(body);return item;
  }));
  const notes=[];
  if(v){
   // 까닭은 날마다 같은 때가 많으므로 처음 막힌 날의 것만 적는다.
   const all=[...v.days.values()],bad=all.filter(d=>d.newsState!=='ok'),old=all.filter(d=>d.newsStale),again=(s,x)=>s?'(새로 받지 못한 까닭: '+whyText(s,x)+')':'';
   if(failed(v.disclosure.state))notes.push((Object.hasOwn(WHY,v.disclosure.state)&&/공시/.test(WHY[v.disclosure.state])?'':'공시는 ')+whyText(v.disclosure.state,v.disclosure.detail)+'.');
   if(v.disclosure.stale)notes.push('공시는 이전에 받은 자료예요'+again(v.disclosure.why,v.disclosure.detail)+'.');
   if(bad.length)notes.push((bad.length<all.length?'일부 뉴스는 ':'뉴스는 ')+whyText(bad[0].newsState,bad[0].newsDetail)+'.');
   if(bad.some(d=>d.newsState==='PART'))notes.push('다시 확인을 누르면 그날 것만 따로 찾아요.');
   if(v.gas&&bad.length)notes.push('구글 스크립트로도 받지 못했어요.');
   if(old.length)notes.push('일부 뉴스는 이전에 받은 자료예요'+again(old[0].newsWhy,old[0].newsDetail)+'.');
  }
  else if(result)notes.push(result.message);else if(days.length)notes.push('공시와 뉴스를 확인하고 있어요.');
  state.textContent=notes.join(' ');state.hidden=!notes.length;
  const retry=result&&(!v||notes.length>0&&(failed(v.disclosure.state)&&!['KEY_MISSING','KEY_INVALID','CONTACT_MISSING'].includes(v.disclosure.state)||v.disclosure.stale||[...v.days.values()].some(d=>d.newsState!=='ok'||d.newsStale)));
  if(retry){const b=node('button','다시 확인');b.type='button';b.addEventListener('click',()=>{void load(true)});list.append(b)}
  foot.textContent=days.length?'고른 기준: 하루 3% 이상이면서 이 기간 평균 등락폭의 2배 이상인 날(최대 '+RULE.MAX+'일). 출처: '+(market==='KR'?'DART 전자공시':'미국 SEC')+', Google 뉴스 검색.'+(noName||!names.length?'':' 뉴스에서 찾은 이름: '+names.join(', ')+(market==='KR'&&!/0$/.test(symbol)&&names[0]!==name?'(보통주 이름)':'')+'.'):'이 기간에는 평소보다 크게 움직인 날(하루 3% 이상이면서 평균 등락폭의 2배 이상)이 없어요.';
 }
 async function load(force=false){
  if(!alive||!days.length)return;const n=++serial;if(force){result=null;draw()}
  const v=await reader.read({symbol,market,names,days},{force});
  if(!alive||n!==serial)return;result=v;draw();
 }
 return Object.freeze({element:box,symbol,opened:openDays,
  // 차트가 정해진 뒤 한 번 부른다(잠정 봉이 붙으면 그 뒤).
  show(next){if(!alive)return Promise.resolve();days=next.slice();result=null;draw();return load()},
  mark(next){if(!alive)return;days=next.slice();result=null;draw()},
  pick(day){picked=day;for(const [d,e] of rows){const on=d===day;if(on){e.open=true;e.dataset.on='1'}else delete e.dataset.on}const e=rows.get(day);if(e){e.scrollIntoView?.({block:'nearest',behavior:'smooth'});e.children[0]?.focus?.({preventScroll:true})}},
  destroy(){alive=false;serial++}});
}
// 차트 아래 표시 줄의 설명과 누른 날의 내용. onReady(rows)로 차트에 그릴 날을 넘긴다.
function eventsPanel(doc,{symbol,market,name,reader=shared,onReady=()=>{}}={}){
 const node=(t,x,c)=>{const e=doc.createElement(t);if(x!==undefined)e.textContent=x;if(c)e.className=c;return e};
 const box=node('section',undefined,'mve'),state=node('p','','mvr-note'),body=node('div'),names=searchNames(name,symbol,market),noName=names.length===1&&names[0]===symbol&&market==='KR';
 box.dataset.module='chart-events-v1';box.append(state,body);let alive=true,serial=0,days=[],value=null,got={days:[],after:0},picked=null;
 const money=r=>r.c==='KRW'?r.a.toLocaleString('ko-KR',{maximumFractionDigits:2})+'원':r.a.toLocaleString('en-US',{maximumFractionDigits:4})+(r.c?' '+r.c:'');
 function text(){
  if(!value){state.textContent='공시·뉴스·배당락이 있던 날을 확인하고 있어요.';return}
  if(!value.ok){state.textContent='공시·뉴스·배당락이 있던 날을 확인하지 못해 차트에 표시하지 않았어요.';return}
  // 받은 것이 없어도 확인하지 못했으면 '표시 없음 = 없음'으로 읽히지 않게 적는다.
  const off=[];if(value.disclosure.state==='NO_COMPANY'){}else if(value.disclosure.state!=='ok')off.push((Object.hasOwn(WHY,value.disclosure.state)&&/공시/.test(WHY[value.disclosure.state])?'':'공시는 ')+whyText(value.disclosure.state,value.disclosure.detail));else if(value.disclosure.stale)off.push('공시는 이전에 받은 자료예요');else if(value.disclosure.since&&value.disclosure.since>days[0])off.push('공시는 '+dayText(value.disclosure.since)+'부터만 읽었어요');
  if(noName)off.push('종목 이름이 짧아 뉴스는 찾지 못해요');else if(value.news.state!=='ok')off.push('뉴스는 '+whyText(value.news.state,value.news.detail));else if(value.news.stale)off.push('뉴스는 이전에 받은 자료예요');
  if(!noName&&value.news.state==='ok'&&value.stockOnly)off.push('이름이 흔한 말이라 뉴스는 주식 이야기가 있는 제목만 찾았어요');
  if(value.dividend.state==='NO_COMPANY')off.push('배당락은 이 종목의 최근 자료를 찾지 못해 확인하지 못했어요');else if(value.dividend.state!=='ok')off.push('배당락은 '+whyText(value.dividend.state,value.dividend.detail));else if(value.dividend.stale)off.push('배당락은 이전에 받은 자료예요');
  const legend=got.days.length?'차트 아래 표시: ■ 공시(빨강은 위험 공시) · ● 뉴스 · ◆ 배당락. 공시는 중요하거나 위험한 것만, 뉴스는 기사가 많은 날부터 최대 '+NEWS_DAY_MAX+'일만 표시해요. 누르면 그날 내용이 보여요.':off.length?'차트에 표시할 날이 없어요.':'이 기간에 표시할 중요·위험 공시, 뉴스, 배당락이 없어요.';
  state.textContent=legend+(off.length?' '+off.join('. ')+'.':'')+(got.after?' 마지막 봉 뒤에 나온 것이 '+got.after+'건 있어요.':'');
 }
 function draw(){
  text();const i=got.days.findIndex(x=>x.day===picked),x=got.days[i];if(!x){body.replaceChildren();return}
  const head=node('div',undefined,'mve-head'),go=(label,to)=>{const b=node('button',label);b.type='button';b.disabled=!to;b.addEventListener('click',()=>pick(to.day));return b};
  head.append(go('이전 날',got.days[i-1]),node('b',dayText(x.day)),go('다음 날',got.days[i+1]));
  const ul=node('ul'),add=(kind,t,u,small,risk)=>{const li=node('li');li.append(node('b',kind+' ',risk?'mve-risk':''));if(u){const a=node('a',t);a.href=u;a.target='_blank';a.rel='noopener noreferrer';li.append(a)}else li.append(node('span',t));if(small)li.append(node('small',' '+small));ul.append(li)};
  for(const r of [...x.disc].sort((a,b)=>(a.z?0:1)-(b.z?0:1)))add(r.z?'위험 · '+r.z:'공시',r.t,r.u,dayText(r.d)+' 접수',!!r.z);
  for(const r of x.div)add('배당락',(r.a>0?'1주에 '+money(r):''),null,r.d===x.day?'':dayText(r.d));
  for(const r of x.news)add('뉴스',r.t,r.u,[r.s,r.d===x.day?'':dayText(r.d),r.n>1?'그날 관련 기사 '+r.n+'건':''].filter(Boolean).join(' · '));
  body.replaceChildren(head,ul);
 }
 const rows=()=>got.days.map(x=>({day:x.day,kinds:x.kinds,risk:x.risk,on:x.day===picked,text:eventText(x)}));
 function pick(day){if(!alive)return;picked=picked===day?null:day;draw();onReady(rows())}
 text();
 return Object.freeze({element:box,pick,rows,
  async show(next){
   if(!alive||!next.length)return;days=next.slice();const n=++serial,v=await reader.events({symbol,market,names});if(!alive||n!==serial)return;
   value=v;got=v?.ok?eventDays(v,days):{days:[],after:0};draw();onReady(rows());
  },destroy(){alive=false;serial++}});
}
const api=Object.freeze({RULE,NEWS_DAY_MAX,pickDays,markText,searchNames,ALSO_CODES:Object.freeze({KR:[...KR_ALSO.keys(),...KR_BASE.keys()],US:[...US_ALSO.keys()]}),summary,whyText,cleanDetail,clean,cleanEvents,eventDays,eventText,create,shared,panel,eventsPanel});
if(typeof module==='object'&&module.exports)module.exports=api;
root.MYInvestMoveReasonsV1=api;
})(typeof globalThis!=='undefined'?globalThis:this);
