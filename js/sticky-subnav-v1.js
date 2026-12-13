(function(root){
'use strict';
/* 메뉴별 세부 메뉴 고정: 상단 메뉴 바로 밑(화면 영역 맨 위)에 붙어 스크롤해도 보이게 한다.
 * 화면 영역(#pageViewport)이 자체 스크롤하므로 position:sticky;top:0 으로 충분하다.
 * 고정하려면 세부 메뉴가 화면 최상위 묶음의 바로 아래 자식이어야 한다(부모 높이 안에서만 붙어 있음).
 * 새 화면은 아래 선택자 목록에 한 줄 추가하거나 요소에 data-subnav="sticky" 를 붙이면 된다. */
const SELECTORS=[
 '.homev4>.homev4-strip','.miv-market>.miv-top','.ldt>.ldt-controls','.stv2 .stv2-toolbar','.sva>.sva-tabs','.nev5>.nev5-nav',
 '.str4>.str4-links','.page-content>.account-nav','.icv1>a:first-child','.spv1>a:first-child','[data-subnav="sticky"]'
];
const list=SELECTORS.map(s=>'#pageViewport '+s).join(',');
const CSS=list+'{position:sticky!important;top:0;z-index:6;background:var(--bg,#0b1220);box-shadow:0 6px 6px -6px rgba(0,0,0,.65);padding-top:3px;padding-bottom:3px}'+
 // 화면 안 스크롤(#pageViewport)이 끝에 닿아도 문서 전체로 넘기지 않는다: 문서가 밀려 올라가면 주소창·최상단 메뉴가 다시 안 나오던 문제.
 '#pageViewport{overscroll-behavior-y:contain}'+
 // 산업·테마: 제목·도구·안내를 감싼 묶음을 풀어 도구 줄의 부모를 화면 최상위 묶음으로 만든다.
 '#pageViewport .stv2>div:has(>.stv2-toolbar){display:contents}'+
 '#pageViewport .str4>.str4-links{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center}'+
 // 좁은 화면: 고정 띠가 화면을 많이 가리지 않게 시장주도 목록 설정을 3칸 격자로 줄인다.
 '@media(max-width:519px){#pageViewport .ldt>.ldt-controls{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}#pageViewport .ldt>.ldt-controls label{font-size:11px}#pageViewport .ldt>.ldt-controls select{min-height:34px;width:100%;padding:3px 4px;font-size:12px}'+
 // 좁은 화면: 버튼·칩이 여러 줄로 쌓이지 않게 한 줄 가로 밀기로 만든다(항목은 그대로, 옆으로 밀어서 보기).
 '#pageViewport :is(.homev4>.homev4-strip,.homev4-strip .homev4-switch,.miv-top .miv-controls,.stv2 .stv2-toolbar,.str4>.str4-links,.page-content>.account-nav){flex-wrap:nowrap!important;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;overscroll-behavior-x:contain}'+
 '#pageViewport :is(.homev4>.homev4-strip,.homev4-strip .homev4-switch,.miv-top .miv-controls,.stv2 .stv2-toolbar,.str4>.str4-links,.page-content>.account-nav)>*{flex:0 0 auto!important;width:auto!important}'+
 '#pageViewport .homev4-strip .homev4-switch{overflow:visible;margin-left:0}#pageViewport .miv-market>.miv-top{gap:2px}#pageViewport .miv-market>.miv-top h2{font-size:13px}}';
function install(doc){if(!doc?.head||doc.querySelector('style[data-module="sticky-subnav"]'))return;const s=doc.createElement('style');s.dataset.module='sticky-subnav';s.textContent=CSS;doc.head.append(s)}
if(root.document){if(root.document.head)install(root.document);else root.document.addEventListener?.('DOMContentLoaded',()=>install(root.document))}
root.MYInvestStickySubnavV1=Object.freeze({SELECTORS,css:CSS,install});
})(globalThis);
