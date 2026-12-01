"""Isolated private-reader failure/race contracts in a synthetic browser."""
import asyncio
import json
from pathlib import Path
import tempfile

from playwright.async_api import async_playwright
from browser_private_original import PrivateHarness, PRIMARY, READER, TEXT
from public_integration_support import synthetic_feeds
from build_dev_pages import build

PROBE = r'''async()=>{
 const transport=window.DashboardTransport;
 const token=LS('invest_session_token'), host=document.createElement('div');
 document.body.append(host);
 let pending=[];
 window.DashboardTransport={isRelay:()=>true,post:()=>new Promise((resolve,reject)=>pending.push({resolve,reject}))};
 let instance=MYInvestPrivateOriginalBriefing.mount(host), checks=[];
 const sha=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),x=>x.toString(16).padStart(2,'0')).join('');
 const receipt=async(date,content)=>({success:true,schemaVersion:1,private:true,cacheable:false,
   dates:[date],latestDate:date,report:{date,content,contentSha256:await sha(content),
   origin:'scheduled-task-archive-unverified',format:'verbatim-text',savedAt:Date.now()}});
 const reply=(slot,value)=>slot.resolve({ok:true,json:async()=>value});
 const assert=(ok,label)=>{if(!ok)throw Error(label);checks.push(label)};
 const cleared=()=>host.querySelector('pre').textContent===''&&host.querySelector('.mipr1-reader').hidden;
 const first=await receipt('2026-11-26','SYNTHETIC FIRST 원문');
 const second=await receipt('2026-11-25','SYNTHETIC SECOND 원문');
 try{
   const old=instance.refresh(first.report.date), recent=instance.refresh(second.report.date);
   const one=pending.shift(),two=pending.shift();
   reply(two,second);await recent;reply(one,first);await old;
   assert(host.querySelector('pre').textContent===second.report.content,'out-of-order-response-keeps-current-date');

   let job=instance.refresh();reply(pending.shift(),{...first,report:{...first.report,contentSha256:'0'.repeat(64)}});
   let result=await job;
   assert(result.code==='PRIVATE_BRIEFING_INTEGRITY_FAILED'&&cleared(),'hash-mismatch-clears-content');

   job=instance.refresh();reply(pending.shift(),{...first,cacheable:true});result=await job;
   assert(result.code==='PRIVATE_BRIEFING_INVALID_RESPONSE'&&cleared(),'cacheable-response-is-rejected');

   job=instance.refresh();reply(pending.shift(),{success:false,code:'PRIVATE_BRIEFING_FORBIDDEN'});result=await job;
   assert(result.code==='PRIVATE_BRIEFING_FORBIDDEN'&&cleared(),'server-denial-clears-content');

   job=instance.refresh();pending.shift().reject(new Error('synthetic offline'));result=await job;
   assert(result.code==='PRIVATE_BRIEFING_UNAVAILABLE'&&cleared(),'transport-failure-clears-content');

   job=instance.refresh();const oldSession=pending.shift();LS('invest_session_token','b'.repeat(64));
   reply(oldSession,first);await job;
   assert(cleared(),'session-change-discards-pending-original');LS('invest_session_token',token);

   LS('invest_session_token','malformed');result=await instance.refresh();
   assert(result.code==='AUTH_REQUIRED'&&pending.length===0&&cleared(),'malformed-session-blocks-before-request');LS('invest_session_token',token);

   job=instance.refresh();const destroyed=pending.shift();instance.destroy();reply(destroyed,first);await job;
   assert(host.childNodes.length===0,'destroy-discards-pending-original');
   return {status:'PASS',mode:'OFFLINE_SYNTHETIC',checks,actualProviderCalls:0,orderCalls:0};
 }finally{instance.destroy();host.remove();LS('invest_session_token',token);window.DashboardTransport=transport;}
}'''


async def main():
    with tempfile.TemporaryDirectory(prefix='mipf-') as temporary:
        artifact=Path(temporary)/'artifact'
        build(artifact,relay_endpoint=PRIMARY,source_branch='feat/private-original-briefing-read-20261126',private_briefing_endpoint=READER)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True)
            try:
                h=await PrivateHarness(browser,artifact,synthetic_feeds(),344,capability=True).start_browser(temporary)
                try:
                    await h.login('news')
                    await h.page.wait_for_function('(text)=>document.querySelector(".mipr1-source pre")?.textContent===text',arg=TEXT)
                    result=await h.page.evaluate(PROBE)
                    assert len(result['checks'])==8 and not h.errors,result
                    print(json.dumps(result,indent=2))
                finally:await h.close()
            finally:await browser.close()


if __name__=='__main__':asyncio.run(main())
