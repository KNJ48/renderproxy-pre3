"""Optional live-browser regression tests: Cookie-free logs and live WebSocket counters."""
import json
from playwright.sync_api import sync_playwright

BASE='http://127.0.0.1:8081'
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
    context=browser.new_context(viewport={'width':1360,'height':960})
    # Simulate an embedded preview where browser cookies cannot be used.
    context.route('**/*',lambda route:route.continue_(headers={k:v for k,v in route.request.headers.items() if k.lower()!='cookie'}))
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(BASE+'/',wait_until='domcontentloaded')
    page.wait_for_function("document.querySelector('#loghealth').textContent.startsWith('記録中')")
    assert page.evaluate("typeof window.__SITEPORT_SESSION__==='string'")
    state=lambda:page.evaluate("fetch('/s/'+window.__SITEPORT_SESSION__+'/__up/state').then(r=>r.json())")
    assert state()['stats']['total']['client_total']==0
    assert state()['stats']['total']['client_total']==0
    print('PASS: control-page requests and statistics polling do not inflate traffic counters')
    page.locator('[data-url="https://example.com/"]').click()
    page.frame_locator('#page').locator('body').filter(has_text='documentation').wait_for(timeout=30000)
    page.wait_for_function("document.querySelectorAll('#entries .entry').length>0",timeout=15000)
    page.wait_for_function("fetch('/s/'+window.__SITEPORT_SESSION__+'/__up/state').then(r=>r.json()).then(s=>s.events.some(e=>e.kind==='page'))",timeout=15000)
    before=state()
    assert before['stats']['http']['client_tx']>0
    assert any(e['kind']=='proxy-http' for e in before['events'])
    print('PASS: HTTP counters, client diagnostics and server logs work without cookies')
    frame=next(f for f in page.frames if '/p/https/example.com/' in f.url)
    result=frame.evaluate("""()=>new Promise(resolve=>{
      const w=window.__meterTestWS=new WebSocket('wss://ws.postman-echo.com/raw');w.binaryType='arraybuffer';
      const timeout=setTimeout(()=>resolve({error:'echo timeout'}),15000);
      w.onopen=()=>w.send(Array.from(crypto.getRandomValues(new Uint8Array(4096)),x=>String.fromCharCode(33+x%90)).join(''));
      w.onmessage=e=>{clearTimeout(timeout);resolve({echoBytes:typeof e.data==='string'?e.data.length:e.data.byteLength,readyState:w.readyState});};
      w.onerror=()=>{clearTimeout(timeout);resolve({error:'WebSocket error'});};
    })""")
    assert result.get('echoBytes')==4096,result
    live=state()['stats']
    assert live['ws']['active']==1,live
    assert live['ws']['client_rx']>0 and live['ws']['client_tx']>0,live
    assert live['total']['ws_total']==live['ws']['client_rx']+live['ws']['client_tx']
    assert live['total']['outbound_reference']==sum(live[k]['upstream_tx']+live[k]['client_tx'] for k in ('http','ws'))
    page.wait_for_function("document.querySelector('#meterWs').textContent!=='0 B'",timeout=10000)
    print('PASS: WSS-origin echo, sent and received frame bytes counted while the socket remains OPEN:',live['total']['ws_total'],'bytes')
    frame.evaluate("()=>new Promise(resolve=>{__meterTestWS.addEventListener('close',()=>resolve());__meterTestWS.close();setTimeout(resolve,4000);})")
    page.wait_for_function("fetch('/s/'+window.__SITEPORT_SESSION__+'/__up/state').then(r=>r.json()).then(s=>s.stats.ws.active===0)",timeout=10000)
    after=state()
    assert any(e['kind']=='ws-summary' for e in after['events'])
    print('PASS: close summary and active connection count')
    with page.expect_download() as info:page.locator('#download').click()
    data=json.load(open(info.value.path()))
    assert data['stats']['total']['ws_total']>0
    print('PASS: JSON export includes HTTP/WSS traffic totals')
    old=state()['stats']['total']['client_total']
    page.locator('#clear').click()
    assert state()['stats']['total']['client_total']>=old
    print('PASS: clearing log display does not reset counters')
    page.screenshot(path='/tmp/siteport-meter-desktop.png')
    page.set_viewport_size({'width':390,'height':844})
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.screenshot(path='/tmp/siteport-meter-mobile.png')
    assert not errors,errors
    print('PASS: mobile layout; no browser JavaScript errors')
    browser.close()
