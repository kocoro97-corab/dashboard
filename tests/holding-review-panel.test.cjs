'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(require('node:path').join(__dirname,'../js/investment-review-panel-v1.js'),'utf8');
const t=Date.parse('2026-12-04T06:30:00Z');
function harness({source='actual',bad=false}={}){
 let doc,clock=t,seq=0,reads=0,valid=true,invalidate;const timers=new Map();
 class N{constructor(tag){this.tag=tag;this.children=[];this.events={};this.attributes={};this.value='';this.ownerDocument=doc;this.parent=null;}append(...n){for(const x of n){x.parent=this;this.children.push(x)}}replaceChildren(...n){this.children=[];this.append(...n)}setAttribute(k,v){this.attributes[k]=v}addEventListener(k,f){this.events[k]=f}remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this)}set textContent(x){this.value=String(x);this.children=[]}get textContent(){return this.value+this.children.map(x=>x.textContent).join(' ')}}
 doc={createElement:tag=>new N(tag)};const root={Intl,Date,structuredClone,AbortController,setTimeout:(f,ms)=>{timers.set(++seq,{f,at:clock+ms});return seq},clearTimeout:id=>timers.delete(id)};vm.runInNewContext(src,root);const container=new N('main');
 const holding={listingId:'KR:KRX:005930',currency:'KRW',conditions:[{label:'검토 보류',text:'HOLDING_ONLY_SENTINEL'}]};
 const snap={source,asOf:t,expiresAt:t+60000,markets:[],risk:null,performance:null,holdingReview:{source:'actual',asOf:t,expiresAt:t+1000,total:bad?2:1,items:[holding]}};
 const panel=root.MYInvestReviewPanelV1.mount(container,{readSaved:async()=>{reads++;return snap},now:()=>clock,allowSynthetic:true,isCurrent:()=>valid,subscribeInvalidation:f=>{invalidate=f;return ()=>{}}});
 const all=n=>[n,...n.children.flatMap(all)];const click=name=>{const b=all(container).find(x=>x.tag==='button'&&x.textContent===name);a.ok(b,name);b.events.click()};
 return {panel,container,click,reads:()=>reads,advance(ms){clock+=ms;for(const [id,x] of [...timers])if(x.at<=clock){timers.delete(id);x.f()}},logout(){valid=false;invalidate()}};
}
test('holding conditions visible without a price plan, tab and market filter do not re-read; expiry only clears optional section',async()=>{const h=harness();a.equal(await h.panel.refresh(),true);h.click('보유 대응');a.match(h.container.textContent,/HOLDING_ONLY_SENTINEL/);a.match(h.container.textContent,/검증된 계획 없음/);h.click('미국');a.doesNotMatch(h.container.textContent,/HOLDING_ONLY_SENTINEL/);h.click('한국');a.match(h.container.textContent,/HOLDING_ONLY_SENTINEL/);a.equal(h.reads(),1);h.advance(1000);a.doesNotMatch(h.container.textContent,/HOLDING_ONLY_SENTINEL/);a.equal(h.panel.isReady(),true);a.equal(h.panel.refreshIfNeeded(),true);a.equal(h.reads(),1);h.panel.unmount()});
test('malformed or synthetic holding review does not display as actual',async()=>{for(const opts of [{bad:true},{source:'synthetic'}]){const h=harness(opts);await h.panel.refresh();h.click('보유 대응');a.doesNotMatch(h.container.textContent,/HOLDING_ONLY_SENTINEL/);h.panel.unmount()}});
test('logout clears holding review without extra request',async()=>{const h=harness();await h.panel.refresh();h.click('보유 대응');a.match(h.container.textContent,/HOLDING_ONLY_SENTINEL/);h.logout();a.doesNotMatch(h.container.textContent,/HOLDING_ONLY_SENTINEL/);a.equal(h.reads(),1);h.panel.unmount()});
