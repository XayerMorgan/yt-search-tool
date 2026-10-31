import http.server
import socketserver
import urllib.request
import urllib.parse
import urllib.error
import ssl
import json
import os
import sys

# Load environment variables from .env if present
try:
    from dotenv import load_dotenv
    load_dotenv()
except Exception:
    pass

PORT = 8042

# Use the system's default SSL context so HTTPS works reliably on macOS
# without needing to call /Applications/Python*/Install Certificates.command
_ssl_ctx = ssl.create_default_context()

def get_base_dir():
    if getattr(sys, 'frozen', False) and hasattr(sys, '_MEIPASS'):
        return sys._MEIPASS
    return os.path.dirname(os.path.abspath(__file__))

def get_env_path():
    # Keep .env next to the executable if frozen, or next to script
    if getattr(sys, 'frozen', False):
        return os.path.join(os.path.dirname(sys.executable), '.env')
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env')

def save_env_keys(serp_key, apify_token, actor_id):
    env_file = get_env_path()
    lines = []
    if os.path.exists(env_file):
        with open(env_file, 'r', encoding='utf-8') as f:
            lines = f.readlines()
    
    keys_map = {
        'SERPAPI_API_KEY': serp_key,
        'APIFY_API_TOKEN': apify_token,
        'APIFY_ACTOR_ID': actor_id
    }
    
    updated = {k: False for k in keys_map}
    new_lines = []
    for line in lines:
        matched = False
        for k, v in keys_map.items():
            if line.startswith(f"{k}="):
                new_lines.append(f"{k}={v}\n")
                updated[k] = True
                matched = True
                break
        if not matched:
            new_lines.append(line)
            
    for k, v in keys_map.items():
        if not updated[k]:
            new_lines.append(f"{k}={v}\n")
            
    with open(env_file, 'w', encoding='utf-8') as f:
        f.writelines(new_lines)
        
    for k, v in keys_map.items():
        os.environ[k] = v

class ProxyHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=get_base_dir(), **kwargs)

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
        elif self.path == '/api/config':
            cfg = {
                'serpApiKey': os.environ.get('SERPAPI_API_KEY', ''),
                'apifyToken': os.environ.get('APIFY_API_TOKEN', ''),
                'apifyActorId': os.environ.get('APIFY_ACTOR_ID', 'streamers/youtube-scraper')
            }
            body = json.dumps(cfg).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            super().do_GET()

    def do_POST(self):
        if self.path.startswith('/proxy?url='):
            target_url = urllib.parse.unquote(self.path.split('/proxy?url=', 1)[1])
            content_length = int(self.headers.get('Content-Length', 0))
            post_data = self.rfile.read(content_length) if content_length else None
            self._proxy_request(target_url, method='POST', post_data=post_data)
        elif self.path == '/api/config':
            content_length = int(self.headers.get('Content-Length', 0))
            post_data = self.rfile.read(content_length) if content_length else b'{}'
            try:
                data = json.loads(post_data.decode('utf-8'))
                serp = data.get('serpApiKey', '')
                apify = data.get('apifyToken', '')
                actor = data.get('apifyActorId', 'streamers/youtube-scraper')
                save_env_keys(serp, apify, actor)
                body = json.dumps({'ok': True}).encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            except Exception as e:
                self._send_json_error(500, f'Failed to save config: {e}')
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


def run_server(port=PORT):
    with ThreadingHTTPServer(('', port), ProxyHTTPRequestHandler) as httpd:
        print(f'Serving at http://localhost:{port}  (CORS proxy enabled)')
        httpd.serve_forever()

if __name__ == '__main__':
    run_server()
