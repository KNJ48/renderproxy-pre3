import unittest
from unittest.mock import patch
import socket
import server as s


class URLTests(unittest.TestCase):
    def test_roundtrip(self):
        url='https://example.com/a/b?q=one%20two#part'
        self.assertEqual(s.unproxy(s.proxify(url, url)), url)

    def test_relative(self):
        self.assertEqual(s.proxify('../b.png', 'https://example.com/a/c/'), '/p/https/example.com/a/b.png')
        self.assertEqual(s.proxify('/a?q=1&b=2', 'https://example.com/'), '/p/https/example.com/a?q=1&b=2')

    def test_unicode(self):
        u=s.safe_url('https://ja.wikipedia.org/wiki/日本語?q=猫')
        self.assertTrue(u.isascii())
        self.assertIn('%E7',u)

    def test_reject_invalid(self):
        for u in ['file:///etc/passwd','http://localhost/','http://foo.local/','http://a.internal/',
                  'https://user:password@example.com/','http://example.com:22/','http://example.com/\r\nx:y',
                  'http://example.com\\@127.0.0.1/']:
            with self.subTest(u=u), self.assertRaises(ValueError): s.safe_url(u)

    def test_private_dns(self):
        for ip in ['127.0.0.1','10.0.0.1','169.254.169.254','192.168.1.1','::1','fc00::1','100.64.0.1','224.0.0.1']:
            info=[(socket.AF_INET,socket.SOCK_STREAM,6,'',(ip,443))]
            with self.subTest(ip=ip),patch('server.socket.getaddrinfo',return_value=info),self.assertRaises(ValueError):
                s.public_ips('example.com',443)

    def test_mixed_dns(self):
        info=[(2,1,6,'',('8.8.8.8',443)),(2,1,6,'',('127.0.0.1',443))]
        with patch('server.socket.getaddrinfo',return_value=info),self.assertRaises(ValueError):s.public_ips('example.com',443)

    def test_public_dns(self):
        with patch('server.socket.getaddrinfo',return_value=[(2,1,6,'',('8.8.8.8',443))]):
            self.assertEqual(s.public_ips('example.com',443),['8.8.8.8'])

    def test_dns_pinned(self):
        with patch('server.public_ips',return_value=['8.8.8.8']),patch('server.dial',return_value='socket') as dial:
            c=s.connection('https://example.com/')
            self.assertEqual(c._create_connection(('example.com',443),timeout=12),'socket')
            dial.assert_called_once_with(['8.8.8.8'],443,12)


class RewriteTests(unittest.TestCase):
    def test_html(self):
        original=b'<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src none"><link href="/style.css" integrity="x"></head><body><img src="pic.png"><a href="https://other.example/x">x</a><script>fetch("/api")</script></body></html>'
        text=s.rewrite(original,'text/html','https://example.com/dir/').decode()
        self.assertIn('/p/https/example.com/style.css',text)
        self.assertIn('/p/https/example.com/dir/pic.png',text)
        self.assertIn('/p/https/other.example/x',text)
        self.assertIn('/__up/runtime.js',text)
        self.assertNotIn('integrity=',text)
        self.assertNotIn('Content-Security-Policy',text)
        self.assertTrue(text.startswith('<!doctype'))
        self.assertLess(text.index('/__up/runtime.js'),text.index('fetch('))

    def test_css(self):
        text=s.css_rewrite('a{background:url(../a.png)} @import "/b.css";','https://example.com/css/main.css')
        self.assertIn('/p/https/example.com/a.png',text)
        self.assertIn('/p/https/example.com/b.css',text)

    def test_script_endpoints_not_changed(self):
        text='const c=new Client(`https://eu.minefun.io`);import x from "/module.js";'
        out=s.js_rewrite(text,'https://minefun.io/main.js')
        self.assertIn('`https://eu.minefun.io`',out)
        self.assertIn('/p/https/minefun.io/module.js',out)

    def test_template_paths(self):
        text='const asset=`/assets/${id}.glb`;'
        self.assertEqual(s.js_rewrite(text,'https://example.com/'),text)

    def test_nonhttp(self):
        for u in ['#a','data:image/png;base64,a','blob:https://example.com/id','mailto:a@b.com']:
            self.assertEqual(s.proxify(u,'https://example.com/'),u)

    def test_logs_remove_secrets(self):
        self.assertEqual(s.clean_url('https://example.com/a?token=SECRET#private'),'https://example.com/a')


if __name__=='__main__':unittest.main()
