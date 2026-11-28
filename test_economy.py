"""Offline integration tests for gzip, cache controls and MineFun media filtering."""
import gzip
import http.client
import json
import threading
import unittest
from unittest.mock import patch
import server as s


class Response:
    status = 200
    def __init__(self, body, ct, cc='public, max-age=14400', vary='', cookies=False):
        self.body = body
        self.headers = {'Content-Type':ct, 'Content-Length':str(len(body)), 'Cache-Control':cc, 'Vary':vary}
        if cookies:self.headers['Set-Cookie']='secret=not-for-logs'
    def getheader(self, name, default=None):return self.headers.get(name, default)
    def getheaders(self):return list(self.headers.items())
    def read(self, count):return self.body[:count]
    def info(self):
        from email.message import Message
        result=Message()
        for k,v in self.headers.items():result[k]=v
        return result


class Connection:
    calls=0
    response=None
    def request(self,*a,**kw):type(self).calls+=1
    def getresponse(self):return type(self).response
    def close(self):pass


class EconomyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server=s.Server(('127.0.0.1',0),s.Handler)
        cls.thread=threading.Thread(target=cls.server.serve_forever,daemon=True);cls.thread.start()
        cls.port=cls.server.server_port
    @classmethod
    def tearDownClass(cls):cls.server.shutdown();cls.server.server_close()
    def request(self,path,headers=None,method='GET',body=None):
        c=http.client.HTTPConnection('127.0.0.1',self.port,timeout=5)
        c.request(method,path,body,headers or {});r=c.getresponse();result=(r.status,dict(r.getheaders()),r.read());c.close();return result
    def setUp(self):
        status,headers,_=self.request('/')
        self.sid=headers['Set-Cookie'].split('=',1)[1].split(';')[0]
        self.scope='/s/'+self.sid
        Connection.calls=0
        self.patcher=patch.object(s,'connection',lambda url:Connection());self.patcher.start()
    def tearDown(self):self.patcher.stop()
    def test_gzip_counter_cache_and_304(self):
        body=b'const longValue="'+b'a'*10000+b'";'
        Connection.response=Response(body,'application/javascript')
        path=self.scope+'/p/https/minefun.io/assets/test-abcdefgh.js'
        status,h,data=self.request(path,{'Accept-Encoding':'gzip'})
        self.assertEqual(status,200);self.assertEqual(h['Content-Encoding'],'gzip')
        self.assertEqual(gzip.decompress(data),body)
        self.assertIn('private, max-age=14400',h['Cache-Control'])
        self.assertLess(len(data),len(body)//5)
        state=s.SESSIONS[self.sid]['stats']['http'];self.assertEqual(state['client_tx'],len(data))
        self.assertEqual(state['upstream_rx'],len(body))
        status,h2,data2=self.request(path,{'Accept-Encoding':'gzip', 'If-None-Match':h['ETag']})
        self.assertEqual(status,304);self.assertEqual(data2,b'')
        self.assertEqual(state['client_tx'],len(data))
        status,h3,data3=self.request(path,{'Accept-Encoding':'gzip;q=0'})
        self.assertNotIn('Content-Encoding',h3);self.assertEqual(data3,body)
    def test_media_skipped_and_toggle(self):
        Connection.response=Response(b'v'*500000,'video/mp4')
        path=self.scope+'/p/https/minefun.io/assets/Creative-abcdefgh.mp4'
        self.assertEqual(self.request(path)[0],204);self.assertEqual(Connection.calls,0)
        audio=self.scope+'/p/https/minefun.io/assets/homeAmbience-abcdefgh.mp3'
        status,h,data=self.request(audio);self.assertEqual(h['Content-Type'],'audio/wav');self.assertEqual(data[:4],b'RIFF')
        self.assertEqual(Connection.calls,0)
        status,_,_=self.request(self.scope+'/__up/settings',{'Content-Type':'application/json'},'POST',json.dumps({'economy':False}))
        self.assertEqual(status,200)
        status,h,data=self.request(path);self.assertEqual(status,200);self.assertEqual(len(data),500000)
    def test_small_effect_kept_large_music_skipped(self):
        path=self.scope+'/p/https/minefun.io/assets/chime-abcdefgh.mp3'
        Connection.response=Response(b'a'*1024,'audio/mpeg')
        self.assertEqual(len(self.request(path)[2]),1024)
        path=self.scope+'/p/https/minefun.io/assets/music-abcdefgh.mp3'
        Connection.response=Response(b'a'*300000,'audio/mpeg')
        status,h,data=self.request(path);self.assertEqual(h['Content-Type'],'audio/wav')
        self.assertLess(len(data),1024)
        self.assertEqual(s.SESSIONS[self.sid]['stats']['http']['upstream_rx'],1024)
    def test_not_other_hosts_and_no_cache_private(self):
        path=self.scope+'/p/https/example.com/assets/Creative-abcdefgh.mp4'
        Connection.response=Response(b'v'*1024,'video/mp4',cc='private, max-age=9999')
        status,h,data=self.request(path);self.assertEqual(len(data),1024);self.assertEqual(h['Cache-Control'],'no-store')
    def test_cache_policy_and_accept_encoding(self):
        self.assertTrue(s.accepts_gzip('br, gzip;q=0.8'))
        self.assertFalse(s.accepts_gzip('gzip;q=0, *;q=1'))
        self.assertFalse(s.accepts_gzip('br'))
        for cc in ('', 'max-age=900', 'public, no-store, max-age=900', 'private, max-age=900'):
            self.assertEqual(s.public_browser_cache('https://minefun.io/assets/a-abcdefgh.js','application/javascript',cc),'no-store')
        self.assertIsNone(s.optional_minefun_media('https://minefun.io.evil.test/assets/x.mp4'))
        self.assertEqual(s.public_browser_cache('https://minefun.io/assets/a-abcdefgh.js','application/javascript','public, max-age=900',True),'no-store')

if __name__=='__main__':unittest.main()
