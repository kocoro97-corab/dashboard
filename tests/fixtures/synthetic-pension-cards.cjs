// NH 퇴직연금 '잔고·매도' 카드형 캡처를 흉내 낸 가짜 OCR 단어 좌표. 이름·코드·숫자는 모두 형식만 같은 가짜 값이다.
'use strict';
const w=(text,x,y,width,h=34)=>({text,bbox:{x0:x,x1:x+width,y0:y,y1:y+h}});
// top: 카드 이름 줄 y. 왼쪽 열 이름표 x=172, 오른쪽 열 이름표 x=922. cut: 'top'(이름·잔고 줄 없음) 또는 'bottom'(매입가 줄 없음).
function card(top,{badge='ETF',name,code,risk='위험자산',left,right,priceLabel='현재가',cut}){
  const out=[];
  if(cut!=='top'){
    out.push(w(badge,190,top+15,50,30));
    let x=318;for(const part of name.split(' ')){out.push(w(part,x,top,part.length*36,44));x+=part.length*36+14}
    out.push(w(code,318,top+56,94),w('|',420,top+56,6),w(risk,437,top+56,100));
  }
  const rows=[['잔고',left[0],'손익',right[0]],['평가금액',left[1],'수익률',right[1]],['매입가',left[2],priceLabel,right[2]]];
  rows.forEach((r,i)=>{if(cut==='top'&&i===0)return;if(cut==='bottom'&&i===2)return;const y=top+140+i*62;
    out.push(w(r[0],172,y,r[0].length*30),w(r[1],800-r[1].length*20,y,r[1].length*20),w(r[2],922,y,r[2].length*30),w(r[3],1545-r[3].length*20,y,r[3].length*20))});
  return out;
}
const header=[w('퇴직연금',600,120,180,44),w('잔고·매도',800,120,180,44),w('000-00-000000',140,262,300,40),w('[개인형IRP]테스트',140,310,260,34),w('현금성',1370,280,90,34),w('자산',1465,280,60,34),w('퇴직연금',360,400,140,40),w('실시간',1200,400,100,40),w('ETF',1310,400,70,40)];
const A={name:'가상테스트 반도체ETF',code:'900010',left:['120','1,260,000원','12,000원'],right:['-180,000원','-12.50%','10,500원']};
const B={name:'가상 배당 ETF',code:'900020',left:['3','24,000원','7,000원'],right:['3,000원','14.29%','8,000원']};
const F={badge:'펀드',name:'가상자산운용테스트퇴직연금증권자1호[채권혼합]',code:'ZFND01',risk:'비위험자산',left:['2,000,000좌','2,100,000원','1,000.00원'],right:['100,000원','5.00%','1,050.00원'],priceLabel:'기준가'};
const cash=top=>[w('현금',190,top,50,30),w('현금성자산',318,top,180,44),w('123,456원',1400,top,170,40)];
const instruments=[{name:'가상테스트 반도체ETF',code:'900010',type:'ETF'},{name:'가상 배당 ETF',code:'900020',type:'ETF'},{name:'가상 로봇 ETF',code:'900030',type:'ETF'}];
module.exports={w,card,header,A,B,F,cash,instruments};
