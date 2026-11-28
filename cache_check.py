"""Controlled real-browser persistent cache regression. Requires Playwright Chromium."""
import threading
from unittest.mock import patch
from playwright.sync_api import sync_playwright
import server as s
from test_economy import Response

calls=[]
class Connection:
    def request(self,method,path,*args):
        calls.append(path);self.path=path
    def getresponse(self):
        if self.path.endswith('/basis_transcoder.wasm'):return Response(b'x'*12000,'application/wasm',cc='public, max-age=0, must-revalidate')
        if self.path.endswith('.js'):
            return Response(b'import "/assets/other-abcdefgh.js"; export const value=1;','application/javascript')
        if self.path.endswith('.glb'):return Response(bytes(range(256))*100,'model/gltf-binary')
        return Response(b'{"live":true}','application/json',cc='no-store')
    def close(self):pass

with patch.object(s,'connection',lambda url:Connection()):
    server=s.Server(('127.0.0.1',0),s.Handler)
    thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
    base='http://127.0.0.1:'+str(server.server_port)
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
            context=browser.new_context();page=context.new_page();errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(base)
            page.wait_for_function("navigator.serviceWorker.controller!==null")
            sid=page.evaluate('window.__SITEPORT_SESSION__')
            def fetch(path):
                return page.evaluate("""async path=>{const r=await fetch('/s/'+window.__SITEPORT_SESSION__+'/p/https/minefun.io'+path,{cache:'no-store'});return {status:r.status,hit:r.headers.get('X-SitePort-Local-Cache'),text:await r.text()}}""",path)
            def stored(count):
                page.wait_for_function("async count=>(await (await caches.open('siteport-minefun-assets-v1')).keys()).length>=count",arg=count)
            first=fetch('/assets/test-abcdefgh.js');stored(1)
            assert sid in first['text'];before=len(calls)
            second=fetch('/assets/test-abcdefgh.js')
            assert second['hit']=='HIT' and len(calls)==before
            assert first['text']==second['text']
            fetch('/assets/model-abcdefgh.glb');stored(2)
            before=len(calls);assert fetch('/assets/model-abcdefgh.glb')['hit']=='HIT';assert len(calls)==before
            print('PASS: JS and binary assets served from PC Cache Storage, even with HTTP cache disabled')
            context.clear_cookies();page.reload();page.wait_for_function('navigator.serviceWorker.controller!==null')
            sid2=page.evaluate('window.__SITEPORT_SESSION__');assert sid!=sid2
            before=len(calls);third=fetch('/assets/test-abcdefgh.js')
            assert third['hit']=='HIT' and sid2 in third['text'] and sid not in third['text'] and len(calls)==before
            print('PASS: homepage reload/new session reuses assets and rebinds transformed JS session URLs')
            fetch('/libs/basis/basis_transcoder.wasm');stored(3)
            before=s.SESSIONS[sid2]['stats']['http']['client_tx']
            result=fetch('/libs/basis/basis_transcoder.wasm')
            assert result['hit']=='HIT' and s.SESSIONS[sid2]['stats']['http']['client_tx']==before
            print('PASS: unversioned WASM is revalidated with 304, without downloading its body again')
            before=len(calls);fetch('/api/live');fetch('/api/live');assert len(calls)==before+2
            before=len(calls);fetch('/assets/new-ijklmnop.js');stored(4);assert len(calls)==before+1
            print('PASS: API always goes online; a changed asset hash is fetched anew')
            page.click('#cacheClear')
            page.wait_for_function("document.querySelector('#toast').textContent.includes('削除しました')")
            before=len(calls);fetch('/assets/test-abcdefgh.js');stored(1);assert len(calls)==before+1
            assert errors==[],errors
            print('PASS: user can clear PC cache; zero page JavaScript errors')
            browser.close()
    finally:server.shutdown();server.server_close()
