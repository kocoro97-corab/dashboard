"""Offline synthetic visual regression: no real account, external HTTP, Drive or credentials."""
import json
import os
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]

def chart(value):
    return '<Chart content={'+json.dumps(value,ensure_ascii=False,separators=(',',':'))+'}/>'

LINE={'chartType':'line','xKey':'date','series':[{'dataKey':'close','label':'합성 지수','valueFormat':'integer'}],'data':[{'date':'D1','close':101},{'date':'D2','close':None},{'date':'D3','close':105}]}
TEXT='\n'.join([
    '# 합성 브리핑 — 실제 금융 데이터 아님',
    '<card><grid columns={2}><grid-item><title size="xl" color="success">+2%</title></grid-item><grid-item><title size="xl" color="danger">-3%</title></grid-item></grid></card>',
    chart(LINE),
    chart({'chartType':'bar','xKey':'name','series':[{'dataKey':'pct','label':'등락률','valueSuffix':'%'}],'data':[{'name':'A','pct':2},{'name':'B','pct':-3}]}),
    chart({'chartType':'bar','layout':'vertical','xKey':'name','series':[{'dataKey':'pct','label':'비교'}],'data':[{'name':'A','pct':2},{'name':'B','pct':-3}]}),
    chart({'chartType':'scatter','xKey':'x','series':[{'dataKey':'v','label':'산점'}],'data':[{'x':1,'v':5},{'x':8,'v':-2}]}),
    chart({'chartType':'pie','nameKey':'name','valueKey':'v','series':[{'dataKey':'v','label':'비중'}],'data':[{'name':'A','v':2},{'name':'B','v':3}]}),
    '<svg viewBox="0 0 100 50"><rect x="10" y="10" width="80" height="10" fill="green"/><text x="10" y="40" font-size="9" text-anchor="start">정적 도표</text></svg>',
    '<svg viewBox="0 0 100 50"><rect x="10" y="10" width="80" height="10"/>{#each [{x:5}] as a}<text x={a.x}>{a.x}</text>{/each}</svg>',
    '<Chart content={globalThis.__visualCanary=true}/>',
    '<script>window.__visualCanary=true</script><img src="https://example.invalid/secret">',
    '| 항목 | 값 |\n|---|---|\n| 보존 | 42 |',
    '마지막 문장 보존'
])

def main():
    # A component fixture is intentionally independent of Pages navigation and authentication.
    # Actual SHA-256 receipt behavior is covered separately by the Node tests.
    with sync_playwright() as pw:
        exe=os.environ.get('MYINVEST_CHROMIUM') or shutil.which('chromium') or shutil.which('google-chrome')
        browser=pw.chromium.launch(headless=True,**({'executable_path':exe} if exe else {}))
        try:
            for width in (344,690,1440):
                page=browser.new_page(viewport={'width':width,'height':900})
                requests=[];errors=[]
                page.on('request',lambda r:requests.append(r.url) if r.url.startswith(('http:','https:')) else None)
                page.on('pageerror',lambda e:errors.append(str(e)))
                page.route('http://**/*',lambda route:route.abort());page.route('https://**/*',lambda route:route.abort())
                page.set_content('<!doctype html><meta charset="utf-8"><body style="margin:0"><div id="host"></div></body>')
                page.add_script_tag(path=str(ROOT/'js/private-briefing-viewer.js'))
                page.add_script_tag(path=str(ROOT/'js/private-original-briefing.js'))
                result=page.evaluate('''text=>{
                   window.__instance=MYInvestPrivateOriginalBriefing.mount(document.getElementById('host'));
                   const reader=document.querySelector('.mipr1-reader');
                   reader.hidden=false;reader.replaceChildren(MYInvestPrivateBriefingViewer.render(document,text));
                   const figures=Array.from(reader.querySelectorAll('figure'));
                   const line=figures[0],bar=figures[1],horizontal=figures[2];
                   const view={charts:figures.length,points:line.querySelectorAll('circle').length,lineSegments:line.querySelectorAll('line[stroke="#60a5fa"]').length,missing:line.querySelector('table').textContent.includes('미확인'),negative:bar.querySelector('table').textContent.includes('-3%'),horizontal:horizontal.querySelectorAll('rect').length,staticSvg:reader.querySelectorAll('svg:not(.mipr-data-chart)').length,notes:reader.querySelectorAll('.mipr-visual-note').length,table:reader.textContent.includes('42'),last:reader.textContent.includes('마지막 문장 보존'),canary:window.__visualCanary===true,script:reader.querySelector('script,img,iframe')!==null,overflow:document.documentElement.scrollWidth>innerWidth+2};
                   view.valueLabels=Array.from(bar.querySelectorAll('svg text')).some(n=>n.textContent==='-3%');view.staticFont=reader.querySelector('svg:not(.mipr-data-chart) text').getAttribute('font-size')==='9';const svgSizes=figures.map(f=>f.querySelector('svg').getBoundingClientRect().width);view.svgFits=svgSizes.every(w=>w>0&&w<=innerWidth);
                   window.__instance.destroy();view.cleared=document.getElementById('host').textContent==='';return view;
                }''',TEXT)
                assert result['charts']==5 and result['points']==2 and result['lineSegments']==0,result
                assert result['missing'] and result['negative'] and result['horizontal']==2 and result['staticSvg']==1 and result['notes']==2,result
                assert result['table'] and result['last'] and not result['canary'] and not result['script'],result
                assert result['svgFits'] and not result['overflow'] and result['cleared'] and result['valueLabels'] and result['staticFont'],result
                assert not requests and not errors,(requests,errors)
                print(json.dumps({'width':width,'synthetic':'PASS','charts':5,'scope':'component-only','nullGap':'PASS','dynamicFallback':'PASS','noExternalRequests':'PASS','clearOnUnmount':'PASS','noHorizontalOverflow':'PASS'}))
                page.close()
        finally:browser.close()

if __name__=='__main__':main()
