import http.server
import socketserver
import urllib.request
import urllib.parse
import urllib.error
import ssl
import json
import os
import sys

PORT = 8042

# Use the system's default SSL context so HTTPS works reliably on macOS
# without needing to call /Applications/Python*/Install Certificates.command
_ssl_ctx = ssl.create_default_context()

class ProxyHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        # Suppress noisy per-request logs; errors still go to stderr
        pass

    def send_cors_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')

    def end_headers(self):
        self.send_cors_headers()
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_cors_headers()
        self.send_header('Content-Length', '0')
        super().end_headers()

    def _send_json_error(self, status, message):
        body = json.dumps({'error': message}).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _proxy_request(self, target_url, method='GET', post_data=None):
        headers = {
            'User-Agent': 'Mozilla/5.0',
            'Accept': 'application/json',
        }
        if post_data:
            headers['Content-Type'] = 'application/json'

        req = urllib.request.Request(target_url, data=post_data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, context=_ssl_ctx, timeout=90) as response:
                status = response.getcode()
                content_type = response.headers.get('Content-Type', 'application/json')
                body = response.read()
                self.send_response(status)
                self.send_header('Content-Type', content_type)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        except urllib.error.HTTPError as e:
            # Upstream returned a non-2xx; forward the real status + body so
            # the browser can parse the API's error JSON (e.g. 402 from Apify)
            body = e.read()
            content_type = e.headers.get('Content-Type', 'application/json')
            self.send_response(e.code)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except urllib.error.URLError as e:
            reason = str(e.reason) if e.reason else str(e)
            print(f'[proxy] URLError for {target_url}: {reason}')
            self._send_json_error(502, f'Proxy could not reach upstream: {reason}')
        except Exception as e:
            print(f'[proxy] Unexpected error for {target_url}: {e}')
            self._send_json_error(500, f'Proxy internal error: {str(e)}')

    def do_GET(self):
        if self.path.startswith('/proxy?url='):
            target_url = urllib.parse.unquote(self.path.split('/proxy?url=', 1)[1])
            self._proxy_request(target_url, method='GET')
        else:
            super().do_GET()

    def do_POST(self):
        if self.path.startswith('/proxy?url='):
            target_url = urllib.parse.unquote(self.path.split('/proxy?url=', 1)[1])
            content_length = int(self.headers.get('Content-Length', 0))
            post_data = self.rfile.read(content_length) if content_length else None
            self._proxy_request(target_url, method='POST', post_data=post_data)
        else:
            self.send_response(405)
            self.end_headers()


class ThreadingHTTPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True

    def handle_error(self, request, client_address):
        error = sys.exception()
        if isinstance(error, (BrokenPipeError, ConnectionAbortedError, ConnectionResetError)):
            return
        super().handle_error(request, client_address)


with ThreadingHTTPServer(('', PORT), ProxyHTTPRequestHandler) as httpd:
    print(f'Serving at http://localhost:{PORT}  (CORS proxy enabled)')
    httpd.serve_forever()
