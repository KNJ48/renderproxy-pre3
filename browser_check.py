"""Optional browser smoke test; requires playwright (not needed by the app)."""
from playwright.sync_api import sync_playwright
import json

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1360,'height':900})
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8081/',wait_until='domcontentloaded')
    page.screenshot(path='/tmp/siteport-home.png')
    page.locator('[data-url="https://example.com/"]').click()
    frame=page.frame_locator('#page')
    frame.locator('body').filter(has_text='documentation').wait_for(timeout=30000)
    print('PASS browser: Example Domain rendered in proxied iframe')
    if not page.locator('#logs').is_visible():page.locator('#logbtn').click()
    page.wait_for_function("document.querySelectorAll('#entries .entry').length>0",timeout=15000)
    print('PASS browser: loading log visible')
    # Wait for the diagnostic batch to arrive, not only the HTTP access log.
    page.wait_for_function("fetch('/s/'+window.__SITEPORT_SESSION__+'/__up/logs').then(r=>r.json()).then(x=>x.some(e=>e.kind==='page'))",timeout=15000)
    print('PASS browser: client diagnostics received by server')
    if frame.locator('a').count():
        frame.locator('a').first.click()
        page.wait_for_function("/\\/p\\/https\\/(www\\.)?iana\\.org\\//.test(document.querySelector('#page').contentWindow.location.pathname)",timeout=20000)
        print('PASS browser: link navigation remains proxied')
    page.locator('#url').fill('https://developer.mozilla.org/ja/')
    page.locator('#address').evaluate('(e)=>e.requestSubmit()')
    try:
        frame.locator('h1').wait_for(timeout=35000)
        print('MDN h1:',frame.locator('h1').first.inner_text()[:150])
    except Exception as e:
        print('MDN h1 not rendered:',str(e)[:160])
    page.screenshot(path='/tmp/siteport-browser.png')
    print('Browser page errors:',json.dumps(errors[:12],ensure_ascii=False))
    browser.close()
