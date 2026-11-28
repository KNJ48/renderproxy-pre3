"""Offline browser checks for framing headers, nested iframe compatibility and standalone view."""
import threading
import unittest
from unittest.mock import patch
from playwright.sync_api import sync_playwright
import server as s
from rate_limits import Limiter
from test_economy import Response

class FrameRewriteTests(unittest.TestCase):
    def test_static_frame_restrictions_removed(self):
        data=b'''<meta http-equiv="Content-Security-Policy" content="frame-ancestors 'none'"><meta http-equiv="X-Frame-Options" content="DENY"><iframe sandbox="" csp="default-src 'none'" credentialless allow="fullscreen 'none'" src="/child"></iframe>'''
        out=s.rewrite(data,'text/html','https://example.com/','a'*32).decode()
        self.assertNotIn('http-equiv',out)
        self.assertNotIn('sandbox=',out);self.assertNotIn(' csp=',out);self.assertNotIn('credentialless',out)
        self.assertIn('allowfullscreen',out);self.assertIn('/p/https/example.com/child',out)
    def test_blocking_headers_dropped(self):
        for key in ('x-frame-options','content-security-policy','content-security-policy-report-only','permissions-policy','feature-policy'):
            self.assertIn(key,s.DROP)

class Connection:
    def request(self,method,path,*rest):self.path=path
    def getresponse(self):
        body=b'<html><head></head><body><h2>Nested frame works</h2><script>window.childScriptRan=true;</script></body></html>' if self.path=='/child' else b'''<html><head><meta http-equiv="Content-Security-Policy" content="frame-ancestors 'none'"></head><body><h1></h1><script>document.querySelector('h1').textContent=top===self?'TOP LEVEL':'FRAMED';</script><iframe id="nested" sandbox="" csp="default-src 'none'" src="/child"></iframe></body></html>'''
        response=Response(body,'text/html',cc='no-store')
        response.headers.update({'X-Frame-Options':'DENY','Content-Security-Policy':"frame-ancestors 'none'; sandbox",'Permissions-Policy':'fullscreen=()'})
        return response
    def close(self):pass


def browser_check():
    with patch.object(s,'connection',lambda url:Connection()),patch.object(s,'LIMITER',Limiter()):
        server=s.Server(('127.0.0.1',0),s.Handler)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as p:
                browser=p.chromium.launch(headless=True,args=['--no-sandbox']);page=browser.new_page();errors=[]
                page.on('pageerror',lambda e:errors.append(str(e)))
                page.goto('http://127.0.0.1:'+str(server.server_port))
                assert not page.locator('#page').evaluate("e=>e.hasAttribute('sandbox')")
                page.fill('#url','https://example.com/');page.click('button[type=submit]')
                page.frame_locator('#page').locator('h1').filter(has_text='FRAMED').wait_for()
                page.frame_locator('#page').frame_locator('#nested').locator('h2').wait_for()
                frame=next(f for f in page.frames if f.url.endswith('/p/https/example.com/'))
                nested=next(f for f in page.frames if f.url.endswith('/child'))
                assert nested.evaluate('window.childScriptRan') is True
                assert frame.locator('#nested').get_attribute('sandbox') is None
                frame.evaluate("""()=>{const f=document.createElement('iframe');f.id='dynamic';f.setAttribute('sandbox','');f.setAttribute('csp',\"default-src 'none'\");document.body.append(f);f.sandbox.value='';}""")
                frame.wait_for_function("!document.querySelector('#dynamic').hasAttribute('sandbox')&&!document.querySelector('#dynamic').hasAttribute('csp')")
                print('PASS: framing headers/meta removed; static/dynamic nested frames unrestricted; child script executes')
                with page.expect_popup() as event:page.click('#standalone')
                popup=event.value
                popup.locator('h1').filter(has_text='TOP LEVEL').wait_for()
                assert '/s/' in popup.url and '/p/https/example.com/' in popup.url
                assert popup.evaluate('window.opener===null')
                assert not errors,errors
                page.set_viewport_size({'width':390,'height':844})
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                print('PASS: standalone remains proxied and top===self; opener is isolated; mobile layout/no page JS errors')
                browser.close()
        finally:server.shutdown();server.server_close()

if __name__=='__main__':
    unittest.main(exit=False)
    browser_check()
