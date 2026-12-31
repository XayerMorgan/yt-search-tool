import http.client
import json
import os
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor

import server


class ServerTestCase(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self._orig_get_data_dir = server.get_data_dir
        server.get_data_dir = lambda: self.tmpdir.name

        self._saved_env = {
            k: os.environ.get(k)
            for k in ('MOCK_SEARCH', 'SERPAPI_API_KEY', 'APIFY_API_TOKEN', 'APIFY_ACTOR_ID')
        }
        os.environ['MOCK_SEARCH'] = '1'
        os.environ.pop('SERPAPI_API_KEY', None)
        os.environ.pop('APIFY_API_TOKEN', None)
        os.environ['APIFY_ACTOR_ID'] = 'streamers/youtube-scraper'

        self.httpd = server.ThreadingHTTPServer(('127.0.0.1', 0), server.AppHTTPRequestHandler)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        server.get_data_dir = self._orig_get_data_dir
        for k, v in self._saved_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmpdir.cleanup()

    def _req(self, method, path, body=None, headers=None, raw_body=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=10)
        hdrs = {'Host': f'127.0.0.1:{self.port}'}
        if headers:
            hdrs.update(headers)
        if raw_body is not None:
            payload = raw_body
        elif body is not None:
            payload = json.dumps(body).encode('utf-8')
            hdrs.setdefault('Content-Type', 'application/json')
        else:
            payload = None
        conn.request(method, path, body=payload, headers=hdrs)
        resp = conn.getresponse()
        data = resp.read()
        conn.close()
        return resp.status, dict(resp.getheaders()), data

    def test_static_routes_and_help_md(self):
        status, _, body = self._req('GET', '/')
        self.assertEqual(status, 200)
        self.assertIn(server.APP_TOKEN.encode('utf-8'), body)
        self.assertNotIn(b'__APP_TOKEN__', body)

        for route in ('/app.js', '/style.css', '/HELP.md'):
            st, _, b = self._req('GET', route)
            self.assertEqual(st, 200, f'Expected 200 for {route}')
            self.assertGreater(len(b), 100)

        st_404, _, _ = self._req('GET', '/.env')
        self.assertEqual(st_404, 404)

    def test_security_host_origin_token_and_traversal(self):
        st, _, _ = self._req('GET', '/api/config', headers={'Host': 'evil.example.com'})
        self.assertEqual(st, 403)

        st, _, _ = self._req(
            'POST', '/api/search',
            body={'engine': 'serpapi', 'query': 'test'},
            headers={'X-App-Token': server.APP_TOKEN, 'Origin': 'https://evil.example.com'}
        )
        self.assertEqual(st, 403)

        st, _, _ = self._req('POST', '/api/search', body={'engine': 'serpapi', 'query': 'test'})
        self.assertEqual(st, 403)

        st, _, _ = self._req('GET', '/fonts/../../.env')
        self.assertEqual(st, 404)

    def test_mock_search_and_error_redaction(self):
        hdr = {'X-App-Token': server.APP_TOKEN}
        st, _, data = self._req('POST', '/api/search', body={'engine': 'serpapi', 'query': 'python'}, headers=hdr)
        self.assertEqual(st, 200)
        parsed = json.loads(data)
        self.assertGreater(len(parsed['raw']), 0)

        st, _, data = self._req('POST', '/api/search', body={'engine': 'apify', 'query': 'python'}, headers=hdr)
        self.assertEqual(st, 200)
        self.assertGreater(len(json.loads(data)['raw']), 0)

        st, _, data = self._req('POST', '/api/search', body={'engine': 'serpapi', 'query': 'MOCK_401'}, headers=hdr)
        self.assertEqual(st, 401)
        self.assertEqual(json.loads(data)['error']['kind'], 'auth')

        st, _, data = self._req('POST', '/api/search', body={'engine': 'serpapi', 'query': 'MOCK_EMPTY'}, headers=hdr)
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(data)['raw'], [])

        # Secret redaction helper check
        mapped = server._map_upstream_error(
            401,
            json.dumps({'error': 'Invalid api_key=SUPER_SECRET_123 and token=TOK_999'}).encode('utf-8'),
            'SerpAPI'
        )
        self.assertNotIn('SUPER_SECRET_123', mapped['details'])
        self.assertNotIn('TOK_999', mapped['details'])
        self.assertIn('[REDACTED]', mapped['details'])

    def test_hostile_inputs_malformed_and_oversized(self):
        hdr = {'X-App-Token': server.APP_TOKEN}
        st, _, _ = self._req('POST', '/api/search', raw_body=b'{not json', headers={**hdr, 'Content-Type': 'application/json'})
        self.assertEqual(st, 400)

        st, _, _ = self._req('POST', '/api/search', body={'engine': 'serpapi', 'query': '   '}, headers=hdr)
        self.assertEqual(st, 400)

        st, _, _ = self._req('PUT', '/api/lists', body={'not': 'a list'}, headers=hdr)
        self.assertEqual(st, 400)

        # Oversized Content-Length should return 413 without reading gigabytes
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        conn.putrequest('PUT', '/api/lists')
        conn.putheader('Host', f'127.0.0.1:{self.port}')
        conn.putheader('X-App-Token', server.APP_TOKEN)
        conn.putheader('Content-Length', str(server.MAX_BODY_BYTES + 1))
        conn.endheaders()
        resp = conn.getresponse()
        resp.read()
        conn.close()
        self.assertEqual(resp.status, 413)

    def test_env_atomic_write_and_newline_sanitization(self):
        hdr = {'X-App-Token': server.APP_TOKEN}
        st, _, data = self._req(
            'POST', '/api/config',
            body={'serpApiKey': 'abc123\nINJECTED=evil\r', 'apifyActorId': 'custom/actor\nBAD=1'},
            headers=hdr
        )
        self.assertEqual(st, 200)
        cfg = json.loads(data)
        self.assertTrue(cfg['serpConfigured'])
        self.assertEqual(cfg['apifyActorId'], 'custom/actorBAD=1')

        with open(os.path.join(self.tmpdir.name, '.env'), 'r', encoding='utf-8') as f:
            env_text = f.read()
        self.assertNotIn('\nINJECTED=', env_text)
        self.assertNotIn('\nBAD=', env_text)

    def test_lists_10k_items_and_concurrent_writes(self):
        hdr = {'X-App-Token': server.APP_TOKEN}

        # 20 concurrent PUTs must all succeed cleanly under Windows atomic replace
        def put_idx(i):
            payload = [{'name': f'List {i}', 'items': [{'url': f'https://youtu.be/vid{i:08d}', 'title': f'T{i}'}]}]
            st, _, _ = self._req('PUT', '/api/lists', body=payload, headers=hdr)
            return st

        with ThreadPoolExecutor(max_workers=8) as ex:
            statuses = list(ex.map(put_idx, range(20)))
        self.assertTrue(all(s == 200 for s in statuses), f'Unexpected statuses: {statuses}')

        # 10,000-item payload round-trip
        big_items = [{'url': f'https://www.youtube.com/watch?v=v{i:010d}', 'title': f'Video {i}'} for i in range(10000)]
        st, _, data = self._req('PUT', '/api/lists', body=[{'name': 'Huge', 'items': big_items}], headers=hdr)
        self.assertEqual(st, 200)
        st_get, _, get_data = self._req('GET', '/api/lists')
        self.assertEqual(st_get, 200)
        loaded = json.loads(get_data)
        self.assertEqual(len(loaded[0]['items']), 10000)

        # Corrupt lists.json returns structured 500 JSON instead of crashing
        with open(os.path.join(self.tmpdir.name, 'lists.json'), 'w', encoding='utf-8') as f:
            f.write('{corrupt json')
        st_bad, _, bad_data = self._req('GET', '/api/lists')
        self.assertEqual(st_bad, 500)
        self.assertIn('error', json.loads(bad_data))

    def test_desktop_wait_for_server_fast_ready(self):
        import time
        import desktop
        t0 = time.perf_counter()
        ready = desktop.wait_for_server('127.0.0.1', self.port, timeout=1.0)
        elapsed_ms = (time.perf_counter() - t0) * 1000
        self.assertTrue(ready)
        self.assertLess(elapsed_ms, 200.0)

    def test_version_qc_parity(self):
        with open(os.path.join(server.get_base_dir(), 'VERSION'), 'r', encoding='utf-8') as f:
            expected = f.read().strip()
        self.assertEqual(server.APP_VERSION, expected)

        st_cfg, _, cfg_raw = self._req('GET', '/api/config')
        self.assertEqual(st_cfg, 200)
        self.assertEqual(json.loads(cfg_raw).get('version'), expected)

        st_idx, _, idx_raw = self._req('GET', '/')
        self.assertEqual(st_idx, 200)
        self.assertIn(f'v{expected}'.encode('utf-8'), idx_raw)
        self.assertIn(f'style.css?v={expected}'.encode('utf-8'), idx_raw)
        self.assertIn(f'app.js?v={expected}'.encode('utf-8'), idx_raw)
        self.assertNotIn(b'__APP_VERSION__', idx_raw)

    def test_presets_api_crud_and_validation(self):
        hdr = {'X-App-Token': server.APP_TOKEN}
        st, _, raw = self._req('GET', '/api/presets')
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(raw), [])

        st_bad, _, _ = self._req('PUT', '/api/presets', body={'bad': True}, headers=hdr)
        self.assertEqual(st_bad, 400)

        presets = [{'name': 'Weekly AI', 'baseQuery': 'local llm', 'terms': {'and': ['coding']}}]
        st_put, _, put_raw = self._req('PUT', '/api/presets', body=presets, headers=hdr)
        self.assertEqual(st_put, 200)
        self.assertEqual(json.loads(put_raw)['count'], 1)

        st_get, _, get_raw = self._req('GET', '/api/presets')
        self.assertEqual(st_get, 200)
        self.assertEqual(json.loads(get_raw)[0]['name'], 'Weekly AI')

    def test_seen_api_crud_and_validation(self):
        hdr = {'X-App-Token': server.APP_TOKEN}
        st, _, raw = self._req('GET', '/api/seen')
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(raw), {})

        st_bad, _, _ = self._req('PUT', '/api/seen', body=['not', 'object'], headers=hdr)
        self.assertEqual(st_bad, 400)

        seen_map = {'local llm': ['aaaaaaaaaaa', 'bbbbbbbbbbb']}
        st_put, _, put_raw = self._req('PUT', '/api/seen', body=seen_map, headers=hdr)
        self.assertEqual(st_put, 200)
        self.assertEqual(json.loads(put_raw)['queries'], 1)

        st_get, _, get_raw = self._req('GET', '/api/seen')
        self.assertEqual(st_get, 200)
        self.assertEqual(json.loads(get_raw)['local llm'], ['aaaaaaaaaaa', 'bbbbbbbbbbb'])

    def test_ai_digest_mock_and_ssrf_guard(self):
        hdr = {'X-App-Token': server.APP_TOKEN}
        # Reject non-loopback URL (SSRF protection)
        st_ssrf, _, _ = self._req(
            'POST', '/api/ai/digest',
            body={'listName': 'Test', 'items': [{'title': 'A'}], 'lmStudioUrl': 'https://evil.example.com'},
            headers=hdr
        )
        self.assertEqual(st_ssrf, 400)

        # Reject empty items
        st_empty, _, _ = self._req('POST', '/api/ai/digest', body={'listName': 'Test', 'items': []}, headers=hdr)
        self.assertEqual(st_empty, 400)

        # Mock local AI digest succeeds deterministically
        prev_mock = os.environ.get('MOCK_AI')
        os.environ['MOCK_AI'] = '1'
        try:
            st_ok, _, raw = self._req(
                'POST', '/api/ai/digest',
                body={'listName': 'Polti', 'items': [{'title': '36 Dramatic Situations'}]},
                headers=hdr
            )
            self.assertEqual(st_ok, 200)
            parsed = json.loads(raw)
            self.assertTrue(parsed['ok'])
            self.assertIn('Polti', parsed['digest'])
            self.assertEqual(parsed['model'], 'mock-lmstudio-local')
            prompt = server._build_digest_prompt('Polti', [{'title': 'Video A', 'note': 'Best breakdown'}])
            self.assertIn('Note: Best breakdown', prompt)
            tr_prompt = server._build_digest_prompt('Video A', [{'title': 'Video A'}], transcript='[00:00] Spoken insight')
            self.assertIn('Spoken Transcript', tr_prompt)
            self.assertIn('Spoken insight', tr_prompt)
        finally:
            if prev_mock is None:
                os.environ.pop('MOCK_AI', None)
            else:
                os.environ['MOCK_AI'] = prev_mock

    def test_transcript_api_validation_and_mock(self):
        hdr = {'X-App-Token': server.APP_TOKEN}
        st_bad, _, _ = self._req('POST', '/api/transcript', body={'videoId': '../../etc/passwd'}, headers=hdr)
        self.assertEqual(st_bad, 400)

        prev = os.environ.get('MOCK_TRANSCRIPT')
        os.environ['MOCK_TRANSCRIPT'] = '1'
        try:
            st_ok, _, raw = self._req('POST', '/api/transcript', body={'videoId': 'dQw4w9WgXcQ'}, headers=hdr)
            self.assertEqual(st_ok, 200)
            parsed = json.loads(raw)
            self.assertTrue(parsed['ok'])
            self.assertEqual(parsed['videoId'], 'dQw4w9WgXcQ')
            self.assertIn('[00:00]', parsed['transcript'])
        finally:
            if prev is None:
                os.environ.pop('MOCK_TRANSCRIPT', None)
            else:
                os.environ['MOCK_TRANSCRIPT'] = prev


if __name__ == '__main__':
    unittest.main()
