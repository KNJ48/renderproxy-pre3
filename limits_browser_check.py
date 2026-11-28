"""Controlled browser test: Base64 direct links, link UI and page throttling."""
import base64
import threading
from unittest.mock import patch
from playwright.sync_api import sync_playwright
import server as s
from rate_limits import Limiter
from test_economy import Response

class Connection:
    def request(self,*args):pass
    def getresponse(self):return Response(b'<html><head><title>Game</title></head><body><h1>Game ready</h1></body></html>','text/html',cc='no-store')
    def close(self):pass

with patch.object(s,'connection',lambda url:Connection()),patch.object(s,'LIMITER',Limiter()):
    server=s.Server(('127.0.0.1',0),s.Handler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True,args=['--no-sandbox']);page=browser.new_page();errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            target='https://minefun.io/?test=1#lobby'
            token=base64.urlsafe_b64encode(target.encode()).decode().rstrip('=')
            page.goto('http://127.0.0.1:'+str(server.server_port)+'/'+token)
            page.frame_locator('#page').locator('h1').wait_for()
            assert page.locator('#url').input_value()==target
            page.click('#linkbtn');value=page.locator('#linkValue').input_value()
            assert value.endswith('/'+token);page.click('#linkClose')
            print('PASS: encoded URL autoloads proxied page; URL dialog generates the same URL-safe Base64')
            for _ in range(4):
                with page.expect_event('framenavigated',predicate=lambda f:f.parent_frame is not None):page.click('#reload')
                page.frame_locator('#page').locator('h1').wait_for()
            with page.expect_event('framenavigated',predicate=lambda f:f.parent_frame is not None):page.click('#reload')
            page.frame_locator('#page').locator('body').filter(has_text='5回まで').wait_for()
            assert s.LIMITER.snapshot('127.0.0.1')['pages']==5
            print('PASS: five page views permitted; sixth reload receives visible limit notice')
            page.wait_for_function("document.querySelector('#limitStatus').textContent.includes('5/5')")
            assert page.locator('#loghealth').inner_text().startswith('記録中')
            assert not errors,errors
            page.set_viewport_size({'width':390,'height':844})
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            print('PASS: management/log API stays available while limited; mobile layout; no JS errors')
            browser.close()
    finally:server.shutdown();server.server_close()
