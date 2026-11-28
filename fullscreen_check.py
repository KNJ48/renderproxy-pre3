"""Real-browser fullscreen/fallback regression; Playwright Chromium required."""
import threading
from unittest.mock import patch
from playwright.sync_api import sync_playwright
import server as s
from test_economy import Response

class Connection:
    def request(self,*args):pass
    def getresponse(self):return Response(b'<html><head><title>Test game</title></head><body><h1>Game</h1><script>window.gameState={score:42};</script></body></html>','text/html',cc='no-store')
    def close(self):pass

with patch.object(s,'connection',lambda url:Connection()):
    server=s.Server(('127.0.0.1',0),s.Handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
            page=browser.new_page(viewport={'width':1360,'height':960})
            errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto('http://127.0.0.1:'+str(server.server_port))
            assert page.locator('#fullscreen').is_disabled()
            page.locator('#url').fill('https://example.com/')
            page.locator('button[type=submit]').click()
            page.frame_locator('#page').locator('h1').wait_for()
            frame=next(f for f in page.frames if '/p/' in f.url)
            frame.evaluate('window.gameState.score=123')
            page.evaluate("window.frameLoads=0;document.querySelector('#page').addEventListener('load',()=>window.frameLoads++)")
            hidden=page.locator('#logs').evaluate('(e)=>e.hidden')
            page.click('#fullscreen')
            page.wait_for_function("document.body.classList.contains('game-full')")
            assert not page.locator('header').is_visible()
            assert not page.locator('#trafficbar').is_visible()
            assert not page.locator('#logs').is_visible()
            assert page.locator('#exitFullscreen').is_visible()
            page.click('#exitFullscreen')
            page.wait_for_function("!document.body.classList.contains('game-full')")
            assert page.locator('header').is_visible()
            assert frame.evaluate('window.gameState.score')==123
            assert page.evaluate('window.frameLoads')==0
            assert page.locator('#logs').evaluate('(e)=>e.hidden')==hidden
            print('PASS: fullscreen/button exit; game is not reloaded; log visibility restored')
            page.evaluate("()=>{document.documentElement.requestFullscreen=()=>Promise.reject(new Error('blocked'));}")
            page.click('#fullscreen')
            page.wait_for_function("document.querySelector('#toast').textContent.includes('最大化')")
            page.locator('#page').click()
            page.keyboard.press('Escape')
            page.wait_for_function("!document.body.classList.contains('game-full')")
            assert frame.evaluate('window.gameState.score')==123
            print('PASS: rejected Fullscreen API falls back to window-sized game; Escape in iframe exits')
            page.set_viewport_size({'width':390,'height':844})
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            assert errors==[],errors
            print('PASS: mobile layout and no page JavaScript errors')
            browser.close()
    finally:server.shutdown();server.server_close()
