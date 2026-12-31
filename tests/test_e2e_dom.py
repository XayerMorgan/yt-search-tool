import os
import subprocess
import tempfile
import threading
import unittest

import server


EDGE_PATHS = [
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    r'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
    r'C:\Program Files\Google\Chrome\Application\chrome.exe',
]


def _find_browser():
    for p in EDGE_PATHS:
        if os.path.exists(p):
            return p
    return None


class HeadlessDomE2ETest(unittest.TestCase):
    def setUp(self):
        self.browser = _find_browser()
        if not self.browser:
            self.skipTest('No headless Chromium/Edge binary available')
        self.tmpdir = tempfile.TemporaryDirectory()
        self._orig_get_data_dir = server.get_data_dir
        server.get_data_dir = lambda: self.tmpdir.name
        self._prev_mock = os.environ.get('MOCK_SEARCH')
        os.environ['MOCK_SEARCH'] = '1'

        self.httpd = server.ThreadingHTTPServer(('127.0.0.1', 0), server.AppHTTPRequestHandler)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        if hasattr(self, 'httpd'):
            self.httpd.shutdown()
            self.httpd.server_close()
        if hasattr(self, '_orig_get_data_dir'):
            server.get_data_dir = self._orig_get_data_dir
        if hasattr(self, '_prev_mock'):
            if self._prev_mock is None:
                os.environ.pop('MOCK_SEARCH', None)
            else:
                os.environ['MOCK_SEARCH'] = self._prev_mock
        if hasattr(self, 'tmpdir'):
            self.tmpdir.cleanup()

    def test_headless_rendered_dom_has_v230_and_core_controls(self):
        profile_dir = os.path.join(self.tmpdir.name, 'edge_profile')
        res = subprocess.run(
            [
                self.browser,
                '--headless=new',
                '--disable-gpu',
                '--no-first-run',
                '--disable-extensions',
                '--virtual-time-budget=3000',
                f'--user-data-dir={profile_dir}',
                '--dump-dom',
                f'http://127.0.0.1:{self.port}/',
            ],
            capture_output=True, text=True, timeout=20, check=True
        )
        dom = res.stdout
        self.assertIn(f'v{server.APP_VERSION}', dom)
        self.assertIn('id="save-preset-btn"', dom)
        self.assertIn('id="check-all-presets-btn"', dom)
        self.assertIn('id="tray-play-all-btn"', dom)
        self.assertIn('id="tray-ai-digest-btn"', dom)
        self.assertIn('id="unseen-only-btn"', dom)
        self.assertIn('id="results-duration-select"', dom)
        self.assertIn('id="preview-ai-summary-btn"', dom)
        self.assertIn('id="desk-cmd-btn"', dom)
        self.assertIn('id="modal-cmd"', dom)
        self.assertIn('id="workspace-export-btn"', dom)
        self.assertNotIn('__APP_VERSION__', dom)
        self.assertNotIn('__APP_TOKEN__', dom)


if __name__ == '__main__':
    unittest.main()
