import base64
import hashlib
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


class MeterTests(unittest.TestCase):
    def test_four_legs_and_summary(self):
        state={'stats':s.new_stats()}
        with patch.dict(s.SESSIONS,{'test':state},clear=True),patch.object(s,'SERVER_STATS',s.new_stats()):
            s.account('test','http',client_rx=10,upstream_tx=10,upstream_rx=90,client_tx=100,requests=1)
            s.account('test','ws',client_rx=16,upstream_tx=16,upstream_rx=12,client_tx=12,connections=1,active=1)
            x=s.stats_snapshot(state['stats'])
            self.assertEqual(x['total']['client_total'],138)
            self.assertEqual(x['total']['http_total'],110)
            self.assertEqual(x['total']['ws_total'],28)
            self.assertEqual(x['total']['outbound_reference'],138)
            self.assertEqual(x['total']['all_four_legs'],266)
            self.assertEqual(s.SERVER_STATS['ws']['active'],1)
            x['ws']['active']=999
            self.assertEqual(state['stats']['ws']['active'],1)
            s.account('test','ws',active=-1)
            self.assertEqual(state['stats']['ws']['active'],0)

    def test_scoped_urls(self):
        sid='a'*32
        u='https://example.com/dir/a?q=1'
        self.assertEqual(s.unproxy(s.proxify(u,u,sid)),u)
        x=s.rewrite(b'<html><head></head><body><img src="a.png"></body></html>','text/html',u,sid).decode()
        self.assertIn('/s/'+sid+'/p/https/example.com/dir/a.png',x)
        self.assertIn('/s/'+sid+'/__up/diagnostics.js',x)
        self.assertNotIn(sid,s.clean_url('https://proxy.example/s/'+sid+'/p/https/example.com/?secret=x'))

    def test_counter_concurrency(self):
        state={'stats':s.new_stats()}
        def work():
            for _ in range(500):s.account('test','ws',client_rx=1,upstream_tx=1)
        with patch.dict(s.SESSIONS,{'test':state},clear=True),patch.object(s,'SERVER_STATS',s.new_stats()):
            threads=[threading.Thread(target=work) for _ in range(6)]
            for t in threads:t.start()
            for t in threads:t.join()
            self.assertEqual(state['stats']['ws']['client_rx'],3000)
            self.assertEqual(s.SERVER_STATS['ws']['upstream_tx'],3000)

    def test_binary_websocket_including_handshake_tail(self):
        """Controlled binary echo. No external service or production SSRF exception."""
        listener=socket.socket();listener.bind(('127.0.0.1',0));listener.listen(1)
        release=threading.Event();accounted=threading.Event();closed=threading.Event();errors=[]
        mask=b'abcd';payload=b'DATA'
        frame=b'\x82\x84'+mask+bytes(v^mask[i%4] for i,v in enumerate(payload))
        def upstream():
            try:
                conn,_=listener.accept();conn.settimeout(5)
                data=b''
                while b'\r\n\r\n' not in data:data+=conn.recv(4096)
                key=re.search(br'Sec-WebSocket-Key: (.+?)\r\n',data,re.I)[1]
                accept=base64.b64encode(hashlib.sha1(key+b'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest())
                conn.sendall(b'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+b'\r\n\r\n'+b'\x82\x02OK')
                got=b''
                while len(got)<len(frame):got+=conn.recv(len(frame)-len(got))
                self.assertEqual(got,frame)
                conn.sendall(b'\x82\x04DATA');release.wait(5);conn.close()
            except Exception as e:errors.append(e)
            finally:listener.close()
        real_account=s.account;real_event=s.event
        def account(sid,kind,**changes):
            real_account(sid,kind,**changes)
            if kind=='ws' and s.SESSIONS[sid]['stats']['ws']['client_tx']>=10:accounted.set()
        def event(sid,record):
            real_event(sid,record)
            if record.get('kind')=='ws-summary':closed.set()
        proxy=s.Server(('127.0.0.1',0),s.Handler)
        with tempfile.TemporaryDirectory() as tmp,patch.object(s,'LOG',Path(tmp)/'test.jsonl'),patch.object(s,'account',side_effect=account),patch.object(s,'event',side_effect=event),patch.object(s,'public_ips',return_value=['127.0.0.1']),patch.object(s,'dial',side_effect=lambda ips,port,timeout=25:socket.create_connection(listener.getsockname(),timeout)):
            t=threading.Thread(target=proxy.serve_forever,kwargs={'poll_interval':0.02},daemon=True);t.start()
            u=threading.Thread(target=upstream,daemon=True);u.start()
            c=http.client.HTTPConnection('127.0.0.1',proxy.server_port);c.request('GET','/');r=c.getresponse();body=r.read().decode();c.close()
            sid=json.loads(re.search(r'window.__SITEPORT_SESSION__=(.*?);',body)[1])
            client=socket.create_connection(('127.0.0.1',proxy.server_port),timeout=5)
            try:
                client.sendall(('GET /s/'+sid+'/p/http/ws-test.example/ HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n').encode())
                data=b''
                while b'\r\n\r\n' not in data:data+=client.recv(4096)
                tail=data.partition(b'\r\n\r\n')[2]
                while len(tail)<4:tail+=client.recv(4-len(tail))
                self.assertEqual(tail,b'\x82\x02OK')
                client.sendall(frame);echo=b''
                while len(echo)<6:echo+=client.recv(6-len(echo))
                self.assertEqual(echo,b'\x82\x04DATA')
                self.assertTrue(accounted.wait(3))
                snap=s.stats_snapshot(s.SESSIONS[sid]['stats'])
                for field in ('client_rx','client_tx','upstream_rx','upstream_tx'):self.assertEqual(snap['ws'][field],10,field)
                self.assertEqual(snap['ws']['active'],1)
                self.assertEqual(snap['total']['ws_total'],20)
                release.set();self.assertTrue(closed.wait(3));self.assertEqual(s.SESSIONS[sid]['stats']['ws']['active'],0)
            finally:
                client.close();release.set();proxy.shutdown();proxy.server_close();t.join(2);u.join(2)
            self.assertFalse(errors,errors)
            del s.SESSIONS[sid]


if __name__=='__main__':unittest.main()
