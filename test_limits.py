import base64
import http.client
import json
from pathlib import Path
import re
import socket
import tempfile
import threading
import unittest
from unittest.mock import patch
import server as s
from rate_limits import Limiter,RateLimited,client_ip
from test_economy import Response

class LimitsTests(unittest.TestCase):
    def test_pages_and_window(self):
        now=[100.0];l=Limiter(clock=lambda:now[0])
        for _ in range(5):l.page('a')
        with self.assertRaises(RateLimited):l.page('a')
        l.page('b');now[0]=160.2;l.page('a');self.assertEqual(l.snapshot('a')['pages'],1)
    def test_atomic_bytes_and_other_ip(self):
        now=[100.0];l=Limiter(clock=lambda:now[0],byte_limit=100)
        l.reserve('a',80)
        with self.assertRaises(RateLimited):l.reserve('a',21)
        with self.assertRaises(RateLimited):l.check('a')
        self.assertEqual(l.snapshot('a')['bytes'],80)
        l.reserve('b',100);now[0]=160.2;l.reserve('a',100)
    def test_concurrent_budget(self):
        l=Limiter(byte_limit=1000);results=[]
        def work():
            try:l.reserve('a',100);results.append(True)
            except RateLimited:pass
        threads=[threading.Thread(target=work) for _ in range(30)]
        for t in threads:t.start()
        for t in threads:t.join()
        self.assertEqual(len(results),10);self.assertEqual(l.snapshot('a')['bytes'],1000)
    def test_proxy_headers(self):
        self.assertEqual(client_ip('127.0.0.1','1.2.3.4',False),'127.0.0.1')
        self.assertEqual(client_ip('10.0.0.1','1.2.3.4, 8.8.8.8, 10.0.0.2',True),'8.8.8.8')
        self.assertEqual(client_ip('10.0.0.1','invalid',True),'10.0.0.1')
        self.assertEqual(client_ip('::ffff:127.0.0.1'),'127.0.0.1')
    def test_base64_validation(self):
        u='https://minefun.io/?test=1#game'
        token=base64.urlsafe_b64encode(u.encode()).decode().rstrip('=')
        self.assertEqual(s.decode_link('/'+token),u)
        self.assertEqual(s.decode_link('/b/'+token),u)
        for token in ('bWluZWZ1bi5pbw==', 'bWluZWZ1bi5pbw'):
            self.assertEqual(s.decode_link('/'+token),'https://minefun.io/')
            self.assertEqual(s.decode_link('/b/'+token),'https://minefun.io/')
        raw='minefun.io/some/path?q=1#game'
        token=base64.urlsafe_b64encode(raw.encode()).decode()
        self.assertEqual(s.decode_link('/'+token),'https://'+raw)
        for raw in ('javascript:alert(1)', 'data:text/html,test', 'https://user:password@minefun.io/', 'localhost'):
            self.assertIsNone(s.decode_link('/'+base64.urlsafe_b64encode(raw.encode()).decode()))
        self.assertIsNone(s.decode_link('/not-valid-base64'))
        self.assertIsNone(s.decode_link('/'+base64.urlsafe_b64encode(b'file:///secret').decode()))
        self.assertEqual(s.clean_url('/'+token),'[encoded-url]')


class Connection:
    response=None
    def request(self,*args):pass
    def getresponse(self):return type(self).response
    def close(self):pass

class LimitHTTPTests(unittest.TestCase):
    def setUp(self):
        self.limit=Limiter(byte_limit=10000)
        self.patches=[patch.object(s,'LIMITER',self.limit),patch.object(s,'connection',lambda url:Connection()),patch.object(s,'TRUST_PROXY',False)]
        for p in self.patches:p.start()
        self.server=s.Server(('127.0.0.1',0),s.Handler);threading.Thread(target=self.server.serve_forever,daemon=True).start()
        status,h,body=self.request('/')
        self.sid=json.loads(re.search(r'window.__SITEPORT_SESSION__=(.*?);',body.decode())[1]);self.scope='/s/'+self.sid
        Connection.response=Response(b'<html><body>GAME</body></html>','text/html',cc='no-store')
    def tearDown(self):
        self.server.shutdown();self.server.server_close()
        for p in reversed(self.patches):p.stop()
    def request(self,path,headers=None):
        c=http.client.HTTPConnection('127.0.0.1',self.server.server_port,timeout=5);c.request('GET',path,headers=headers or {});r=c.getresponse();data=r.read();result=r.status,dict(r.getheaders()),data;c.close();return result
    def test_five_documents_assets_not_counted_and_control_still_works(self):
        for _ in range(5):self.assertEqual(self.request(self.scope+'/p/https/minefun.io/',{'Sec-Fetch-Dest':'iframe'})[0],200)
        status,h,_=self.request(self.scope+'/p/https/minefun.io/',{'Sec-Fetch-Dest':'iframe'})
        self.assertEqual(status,429);self.assertIn('Retry-After',h)
        Connection.response=Response(b'let x=1','application/javascript',cc='no-store')
        self.assertEqual(self.request(self.scope+'/p/https/minefun.io/assets/test-abcdefgh.js')[0],200)
        self.assertEqual(self.request(self.scope+'/__up/state')[0],200)
        self.assertEqual(self.limit.snapshot('127.0.0.1')['pages'],5)
    def test_nested_ad_iframe_does_not_spend_page_quota(self):
        path=self.scope+'/p/https/ads.example/bridge.html'
        headers={'Sec-Fetch-Dest':'iframe','Referer':'https://proxy.example'+self.scope+'/p/https/minefun.io/'}
        self.assertEqual(self.request(path,headers)[0],200)
        self.assertEqual(self.limit.snapshot('127.0.0.1')['pages'],0)

    def test_budget_429_not_truncated_and_recovery(self):
        Connection.response=Response(b'x'*10001,'application/octet-stream',cc='no-store')
        status,h,body=self.request(self.scope+'/p/https/minefun.io/big')
        self.assertEqual(status,429);self.assertLess(len(body),1000)
        self.assertEqual(self.limit.snapshot('127.0.0.1')['bytes'],0)
        self.assertEqual(self.request(self.scope+'/__up/state')[0],200)
        Connection.response=Response(b'x','application/octet-stream',cc='no-store')
        self.assertEqual(self.request(self.scope+'/p/https/minefun.io/small')[0],429)
        with patch.object(self.limit,'clock',lambda:self.limit.clients['127.0.0.1']['blocked']+1):
            self.assertEqual(self.request(self.scope+'/p/https/minefun.io/small')[0],200)
    def test_encoded_link_serves_ui_without_leaking_markup(self):
        target='https://minefun.io/?q=%3C/script%3E'
        token=base64.urlsafe_b64encode(target.encode()).decode().rstrip('=')
        status,_,data=self.request('/'+token)
        self.assertEqual(status,200);self.assertIn(b'window.__SITEPORT_INITIAL_URL__="https://minefun.io/',data)
        self.assertNotIn(b'__SITEPORT_INITIAL_URL_JSON__',data)
    def test_active_websocket_closed_when_budget_exhausted(self):
        listener=socket.socket();listener.bind(('127.0.0.1',0));listener.listen(1)
        def upstream():
            conn,_=listener.accept();conn.settimeout(5)
            try:
                data=b''
                while b'\r\n\r\n' not in data:data+=conn.recv(4096)
                conn.sendall(b'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n')
                while conn.recv(4096):pass
            except OSError:pass
            finally:conn.close();listener.close()
        t=threading.Thread(target=upstream,daemon=True);t.start()
        with patch.object(s,'public_ips',return_value=['127.0.0.1']),patch.object(s,'dial',side_effect=lambda *args:socket.create_connection(listener.getsockname(),timeout=5)):
            client=socket.create_connection(('127.0.0.1',self.server.server_port),timeout=5)
            try:
                client.sendall(('GET '+self.scope+'/p/http/ws.example/ HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n').encode())
                data=b''
                while b'\r\n\r\n' not in data:data+=client.recv(4096)
                self.assertIn(b'101',data)
                self.limit.reserve('127.0.0.1',10000)
                self.assertEqual(client.recv(1024),b'')
            finally:client.close()
        t.join(2)

if __name__=='__main__':unittest.main()
