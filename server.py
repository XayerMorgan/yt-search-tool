import http.server
import socketserver
import urllib.request
import urllib.parse
import urllib.error
import ssl
import json
import os
import sys
import secrets
import tempfile
import mimetypes
import re
import threading
import html as html_mod
import xml.etree.ElementTree as ET

_ENV_LOCK = threading.Lock()
_LISTS_LOCK = threading.Lock()
_PRESETS_LOCK = threading.Lock()
_SEEN_LOCK = threading.Lock()
MAX_BODY_BYTES = 10 * 1024 * 1024  # 10 MB cap for JSON request bodies

# Load environment variables from .env if present
try:
    from dotenv import load_dotenv
    load_dotenv()
except Exception:
    pass

PORT = 8042
APP_TOKEN = secrets.token_urlsafe(32)

# Use the system's default SSL context so HTTPS works reliably on macOS
_ssl_ctx = ssl.create_default_context()

STATIC_EXACT_ALLOWLIST = {
    '/': 'index.html',
    '/index.html': 'index.html',
    '/app.js': 'app.js',
    '/style.css': 'style.css',
    '/HELP.md': 'HELP.md',
}


def get_base_dir():
    if getattr(sys, 'frozen', False) and hasattr(sys, '_MEIPASS'):
        return sys._MEIPASS
    return os.path.dirname(os.path.abspath(__file__))


def load_app_version():
    try:
        vpath = os.path.join(get_base_dir(), 'VERSION')
        if os.path.isfile(vpath):
            with open(vpath, 'r', encoding='utf-8') as f:
                v = f.read().strip()
                if v:
                    return v
    except Exception:
        pass
    return '2.2.0'


APP_VERSION = load_app_version()


def get_data_dir():
    # Keep .env and lists.json next to the executable if frozen, or next to script
    if getattr(sys, 'frozen', False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.abspath(__file__))


def get_env_path():
    return os.path.join(get_data_dir(), '.env')


def get_lists_path():
    return os.path.join(get_data_dir(), 'lists.json')


def get_presets_path():
    return os.path.join(get_data_dir(), 'presets.json')


def get_seen_path():
    return os.path.join(get_data_dir(), 'seen.json')


def _sanitize_env_value(val):
    return str(val or '').replace('\r', '').replace('\n', '').strip()


def save_env_keys(updates):
    keys_map = {}
    if 'serpApiKey' in updates:
        keys_map['SERPAPI_API_KEY'] = _sanitize_env_value(updates['serpApiKey'])
    if 'apifyToken' in updates:
        keys_map['APIFY_API_TOKEN'] = _sanitize_env_value(updates['apifyToken'])
    if 'apifyActorId' in updates:
        actor = _sanitize_env_value(updates['apifyActorId'])
        keys_map['APIFY_ACTOR_ID'] = actor or 'streamers/youtube-scraper'
    if 'lmStudioUrl' in updates:
        lm_url = _sanitize_env_value(updates['lmStudioUrl'])
        keys_map['LMSTUDIO_URL'] = lm_url or 'http://127.0.0.1:1234'

    if not keys_map:
        return

    with _ENV_LOCK:
        env_file = get_env_path()
        lines = []
        if os.path.exists(env_file):
            with open(env_file, 'r', encoding='utf-8') as f:
                lines = f.readlines()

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

        data_dir = os.path.dirname(env_file) or '.'
        os.makedirs(data_dir, exist_ok=True)
        fd, tmp_path = tempfile.mkstemp(prefix='.env_', suffix='.tmp', dir=data_dir)
        try:
            with os.fdopen(fd, 'w', encoding='utf-8') as f:
                f.writelines(new_lines)
            os.replace(tmp_path, env_file)
        except Exception:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
            raise

        for k, v in keys_map.items():
            os.environ[k] = v


def _extract_video_id(url):
    if not url:
        return ''
    m = re.search(r'(?:v=|/shorts/|youtu\.be/|/embed/)([A-Za-z0-9_-]{6,})', url)
    return m.group(1) if m else ''


def _thumb_from_url(url):
    vid = _extract_video_id(url)
    return f'https://i.ytimg.com/vi/{vid}/hqdefault.jpg' if vid else ''


def _normalize_serpapi(data):
    videos = data.get('video_results') or []
    out = []
    for idx, v in enumerate(videos):
        link = v.get('link') or ''
        thumb_obj = v.get('thumbnail') or {}
        if isinstance(thumb_obj, dict):
            thumb = thumb_obj.get('static') or thumb_obj.get('rich') or _thumb_from_url(link)
        else:
            thumb = str(thumb_obj or '') or _thumb_from_url(link)
        ch = v.get('channel') or {}
        ch_name = ch.get('name', '') if isinstance(ch, dict) else str(ch or '')
        out.append({
            'id': _extract_video_id(link) or f'serp_{idx}',
            'title': v.get('title') or 'Untitled',
            'url': link,
            'thumbnail': thumb,
            'channel': ch_name,
            'duration': v.get('length') or '',
            'views': str(v['views']) if v.get('views') is not None else '',
            'likes': str(v['likes']) if v.get('likes') is not None else '',
            'publishedDate': v.get('published_date') or '',
            'snippet': v.get('description') or '',
        })
    return out


def _normalize_apify(data):
    items = data if isinstance(data, list) else (data.get('items') or [])
    out = []
    for idx, v in enumerate(items):
        vid = v.get('id') or v.get('videoId') or ''
        link = v.get('url') or (f'https://www.youtube.com/watch?v={vid}' if vid else '')
        out.append({
            'id': vid or _extract_video_id(link) or f'apify_{idx}',
            'title': v.get('title') or 'Untitled',
            'url': link,
            'thumbnail': v.get('thumbnailUrl') or v.get('thumbnail') or _thumb_from_url(link),
            'channel': v.get('channelName') or v.get('author') or '',
            'duration': v.get('duration') or '',
            'views': str(v['viewCount']) if v.get('viewCount') is not None else '',
            'likes': str(v['likes']) if v.get('likes') is not None else '',
            'publishedDate': v.get('uploadDate') or v.get('publishedAt') or '',
            'snippet': v.get('description') or v.get('text') or '',
        })
    return out


def _map_upstream_error(status, body_bytes, engine):
    raw_msg = ''
    try:
        parsed = json.loads(body_bytes.decode('utf-8'))
        if isinstance(parsed, dict):
            err_obj = parsed.get('error')
            if isinstance(err_obj, dict):
                raw_msg = err_obj.get('message') or ''
            elif isinstance(err_obj, str):
                raw_msg = err_obj
            raw_msg = raw_msg or parsed.get('message') or ''
    except Exception:
        raw_msg = ''

    # Never echo API keys back in error messages
    raw_msg = re.sub(r'(api_key|token)=[^&\s]+', r'\1=[REDACTED]', raw_msg, flags=re.IGNORECASE)

    if status in (401, 403):
        kind = 'auth'
        msg = f'{engine.upper()} rejected the key.'
    elif status == 402 or re.search(r'monthly usage hard limit|quota|insufficient credits', raw_msg, re.I):
        kind = 'quota'
        msg = f'{engine.upper()} usage limit reached.'
    elif status == 429:
        kind = 'rate'
        msg = 'Too many requests, try again in a minute.'
    elif status >= 500:
        kind = 'upstream'
        msg = f'{engine.upper()} returned a server error ({status}).'
    else:
        kind = 'upstream'
        msg = raw_msg or f'{engine.upper()} returned HTTP {status}.'

    return {'kind': kind, 'status': status, 'message': msg, 'details': raw_msg}


def _validate_loopback_url(raw_url):
    url = (raw_url or 'http://127.0.0.1:1234').strip().rstrip('/')
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ('http', 'https') or (parsed.hostname or '').lower() not in ('127.0.0.1', 'localhost'):
        return None
    return url


def _build_digest_prompt(list_name, items, transcript=''):
    lines = []
    for idx, item in enumerate(items[:40], 1):
        title = str(item.get('title') or 'Untitled').strip()
        channel = str(item.get('channel') or '').strip()
        views = str(item.get('views') or '').strip()
        date = str(item.get('publishedDate') or '').strip()
        url = str(item.get('url') or '').strip()
        note = str(item.get('note') or '').strip()
        meta = ' · '.join(p for p in (channel, f'{views} views' if views else '', date) if p)
        lines.append(
            f'{idx}. {title}'
            + (f' ({meta})' if meta else '')
            + (f' — Note: {note}' if note else '')
            + (f' — {url}' if url else '')
        )
    clean_tr = str(transcript or '').strip()[:12000]
    if clean_tr and len(items) == 1:
        return (
            f'Video: "{items[0].get("title") or list_name}"\n'
            + '\n'.join(lines)
            + f'\n\nSpoken Transcript (excerpt):\n{clean_tr}\n\n'
            'Produce a concise Markdown video brief with:\n'
            '1. **Core Thesis** (1-2 sentences)\n'
            '2. **Key Takeaways & Timestamps** (4-6 crisp bullets)\n'
            '3. **Worth Watching?** (who gets the most value from this video)'
        )
    return (
        f'Collection: "{list_name}" ({len(items)} YouTube videos)\n\n'
        + '\n'.join(lines)
        + '\n\nProduce a concise Markdown research brief with:\n'
        '1. **Key Themes** (2-4 bullet takeaways across these videos)\n'
        '2. **Recommended Watch Order** (top 3-5 videos to watch first and why)\n'
        '3. **Gaps / Next Search Ideas** (2 suggested follow-up YouTube Boolean queries)'
    )


def _fetch_youtube_transcript(video_id):
    watch_url = f'https://www.youtube.com/watch?v={video_id}&hl=en'
    req = urllib.request.Request(
        watch_url,
        headers={
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
        },
    )
    with urllib.request.urlopen(req, context=_ssl_ctx, timeout=15) as resp:
        page = resp.read().decode('utf-8', errors='replace')

    m = re.search(r'"captionTracks"\s*:\s*(\[.*?\])', page)
    if not m:
        return None
    tracks = json.loads(m.group(1))
    if not tracks:
        return None

    chosen = next((t for t in tracks if str(t.get('languageCode', '')).startswith('en')), tracks[0])
    base_url = chosen.get('baseUrl') or ''
    if not base_url:
        return None
    with urllib.request.urlopen(urllib.request.Request(base_url, headers={'User-Agent': 'Mozilla/5.0'}), context=_ssl_ctx, timeout=15) as tresp:
        xml_bytes = tresp.read()

    root = ET.fromstring(xml_bytes)
    parts = []
    for node in root.findall('.//text'):
        raw_txt = ''.join(node.itertext())
        txt = html_mod.unescape(raw_txt).replace('\n', ' ').strip()
        if not txt:
            continue
        start_s = float(node.attrib.get('start', 0) or 0)
        mm, ss = divmod(int(start_s), 60)
        parts.append(f'[{mm:02d}:{ss:02d}] {txt}')
    full_text = '\n'.join(parts)
    return {
        'language': chosen.get('languageCode') or 'en',
        'segments': len(parts),
        'transcript': full_text[:24000],
    }


class AppHTTPRequestHandler(http.server.BaseHTTPRequestHandler):
    server_version = f'YTSearchPro/{APP_VERSION}'

    def log_message(self, format, *args):
        pass

    def _port(self):
        return self.server.server_address[1]

    def _check_host(self):
        host = (self.headers.get('Host') or '').strip().lower()
        port = self._port()
        allowed = {f'localhost:{port}', f'127.0.0.1:{port}'}
        if port == 80:
            allowed.update({'localhost', '127.0.0.1'})
        return host in allowed

    def _check_origin(self):
        origin = (self.headers.get('Origin') or '').strip().lower()
        if not origin:
            return True
        port = self._port()
        allowed = {f'http://localhost:{port}', f'http://127.0.0.1:{port}'}
        return origin in allowed

    def _check_app_token(self):
        token = self.headers.get('X-App-Token') or ''
        return bool(token) and secrets.compare_digest(token, APP_TOKEN)

    def _send_json(self, status, payload):
        body = json.dumps(payload).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def _send_api_error(self, status, kind, message, details=''):
        err = {'kind': kind, 'status': status, 'message': message}
        if details:
            err['details'] = details
        self._send_json(status, {'error': err})

    def _read_json_body(self):
        raw_len = self.headers.get('Content-Length', '0')
        try:
            length = int(raw_len)
        except (TypeError, ValueError):
            raise ValueError('Invalid Content-Length header.')
        if length < 0:
            raise ValueError('Invalid Content-Length header.')
        if length > MAX_BODY_BYTES:
            raise OverflowError('Request body too large.')
        if length == 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode('utf-8'))

    def _serve_static_file(self, rel_path, inject_token=False):
        base = os.path.realpath(get_base_dir())
        target = os.path.realpath(os.path.join(base, rel_path))
        if not (target == base or target.startswith(base + os.sep)) or not os.path.isfile(target):
            self.send_error(404, 'Not Found')
            return

        with open(target, 'rb') as f:
            data = f.read()

        if inject_token:
            text = (
                data.decode('utf-8')
                .replace('__APP_TOKEN__', APP_TOKEN)
                .replace('__APP_VERSION__', APP_VERSION)
            )
            data = text.encode('utf-8')

        ctype, _ = mimetypes.guess_type(target)
        if not ctype:
            ctype = 'application/octet-stream'
        if ctype.startswith('text/') or ctype in ('application/javascript', 'application/json'):
            ctype = f'{ctype}; charset=utf-8'

        self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def _load_fixture(self, filename):
        path = os.path.join(get_base_dir(), 'tests', 'fixtures', filename)
        with open(path, 'r', encoding='utf-8') as f:
            return json.load(f)

    def _handle_mock_search(self, engine, query):
        if engine == 'serpapi':
            if 'MOCK_401' in query:
                err = self._load_fixture('serpapi_401.json')
                self._send_api_error(401, 'auth', 'SerpAPI rejected the key.', err.get('error', ''))
                return
            if 'MOCK_EMPTY' in query:
                data = self._load_fixture('serpapi_empty.json')
                self._send_json(200, {'raw': _normalize_serpapi(data), 'upstreamStatus': 200})
                return
            data = self._load_fixture('serpapi_ok.json')
            self._send_json(200, {'raw': _normalize_serpapi(data), 'upstreamStatus': 200})
            return

        if engine == 'apify':
            if 'MOCK_401' in query:
                self._send_api_error(401, 'auth', 'Apify rejected the token.')
                return
            data = self._load_fixture('apify_ok.json')
            self._send_json(200, {'raw': _normalize_apify(data), 'upstreamStatus': 200})
            return

        self._send_api_error(400, 'upstream', f'Unknown engine: {engine}')

    def _handle_search(self):
        try:
            payload = self._read_json_body()
        except OverflowError:
            self._send_api_error(413, 'upstream', 'Request body too large.')
            return
        except Exception:
            self._send_api_error(400, 'upstream', 'Invalid JSON body.')
            return
        if not isinstance(payload, dict):
            self._send_api_error(400, 'upstream', 'Expected a JSON object.')
            return

        engine = (payload.get('engine') or 'serpapi').strip().lower()
        query = (payload.get('query') or '').strip()
        gl = (payload.get('gl') or '').strip()
        hl = (payload.get('hl') or '').strip()
        try:
            max_results = max(1, min(200, int(payload.get('max') or 20)))
        except Exception:
            max_results = 20

        if not query:
            self._send_api_error(400, 'upstream', 'Query cannot be empty.')
            return

        if os.environ.get('MOCK_SEARCH') == '1':
            self._handle_mock_search(engine, query)
            return

        if engine == 'serpapi':
            key = os.environ.get('SERPAPI_API_KEY', '').strip()
            if not key:
                self._send_api_error(401, 'auth', 'SerpAPI key is not configured.')
                return
            params = {'engine': 'youtube', 'search_query': query, 'api_key': key}
            if gl and gl != 'any':
                params['gl'] = gl
            if hl and hl != 'any':
                params['hl'] = hl
            url = f"https://serpapi.com/search.json?{urllib.parse.urlencode(params)}"
            req = urllib.request.Request(url, headers={'User-Agent': 'YTSearchPro/2.0', 'Accept': 'application/json'})
            try:
                with urllib.request.urlopen(req, context=_ssl_ctx, timeout=60) as resp:
                    data = json.loads(resp.read().decode('utf-8'))
                    self._send_json(200, {'raw': _normalize_serpapi(data), 'upstreamStatus': resp.getcode()})
            except urllib.error.HTTPError as e:
                mapped = _map_upstream_error(e.code, e.read(), 'SerpAPI')
                self._send_json(e.code, {'error': mapped})
            except urllib.error.URLError as e:
                self._send_api_error(502, 'network', 'Could not reach SerpAPI.', str(e.reason))
            except Exception as e:
                self._send_api_error(500, 'upstream', 'SerpAPI search failed.', str(e))
            return

        if engine == 'apify':
            token = os.environ.get('APIFY_API_TOKEN', '').strip()
            actor = os.environ.get('APIFY_ACTOR_ID', 'streamers/youtube-scraper').strip() or 'streamers/youtube-scraper'
            if not token:
                self._send_api_error(401, 'auth', 'Apify token is not configured.')
                return
            actor_enc = urllib.parse.quote(actor, safe='')
            url = f'https://api.apify.com/v2/acts/{actor_enc}/run-sync-get-dataset-items?clean=true&timeout=60'
            body_obj = {
                'searchQuery': query,
                'maxResults': max_results,
                'maxItems': max_results,
                'queries': [query],
            }
            if hl and hl != 'any':
                body_obj['language'] = hl
                body_obj['hl'] = hl
            if gl and gl != 'any':
                body_obj['countryCode'] = gl
                body_obj['gl'] = gl
            req = urllib.request.Request(
                url,
                data=json.dumps(body_obj).encode('utf-8'),
                headers={
                    'User-Agent': 'YTSearchPro/2.0',
                    'Accept': 'application/json',
                    'Content-Type': 'application/json',
                    'Authorization': f'Bearer {token}',
                },
                method='POST',
            )
            try:
                with urllib.request.urlopen(req, context=_ssl_ctx, timeout=90) as resp:
                    data = json.loads(resp.read().decode('utf-8'))
                    self._send_json(200, {'raw': _normalize_apify(data), 'upstreamStatus': resp.getcode()})
            except urllib.error.HTTPError as e:
                mapped = _map_upstream_error(e.code, e.read(), 'Apify')
                self._send_json(e.code, {'error': mapped})
            except urllib.error.URLError as e:
                self._send_api_error(502, 'network', 'Could not reach Apify.', str(e.reason))
            except Exception as e:
                self._send_api_error(500, 'upstream', 'Apify search failed.', str(e))
            return

        self._send_api_error(400, 'upstream', f'Unknown engine: {engine}')

    def _handle_test(self):
        try:
            payload = self._read_json_body()
        except OverflowError:
            self._send_api_error(413, 'upstream', 'Request body too large.')
            return
        except Exception:
            self._send_api_error(400, 'upstream', 'Invalid JSON body.')
            return
        if not isinstance(payload, dict):
            self._send_api_error(400, 'upstream', 'Expected a JSON object.')
            return

        engine = (payload.get('engine') or 'serpapi').strip().lower()
        override_key = (payload.get('apiKey') or '').strip()

        if os.environ.get('MOCK_SEARCH') == '1':
            if override_key == 'MOCK_401':
                self._send_api_error(401, 'auth', f'{engine.upper()} rejected the key.')
                return
            self._send_json(200, {'ok': True, 'account': f'mock-{engine}@local', 'searchesLeft': 99})
            return

        if engine == 'serpapi':
            key = override_key or os.environ.get('SERPAPI_API_KEY', '').strip()
            if not key:
                self._send_api_error(401, 'auth', 'SerpAPI key is not configured.')
                return
            url = f"https://serpapi.com/account.json?{urllib.parse.urlencode({'api_key': key})}"
            req = urllib.request.Request(url, headers={'User-Agent': 'YTSearchPro/2.0', 'Accept': 'application/json'})
            try:
                with urllib.request.urlopen(req, context=_ssl_ctx, timeout=30) as resp:
                    data = json.loads(resp.read().decode('utf-8'))
                    self._send_json(200, {
                        'ok': True,
                        'account': data.get('account_email') or 'SerpAPI account',
                        'searchesLeft': data.get('total_searches_left'),
                    })
            except urllib.error.HTTPError as e:
                mapped = _map_upstream_error(e.code, e.read(), 'SerpAPI')
                self._send_json(e.code, {'error': mapped})
            except urllib.error.URLError as e:
                self._send_api_error(502, 'network', 'Could not reach SerpAPI.', str(e.reason))
            except Exception as e:
                self._send_api_error(500, 'upstream', 'SerpAPI connection test failed.', str(e))
            return

        if engine == 'apify':
            token = override_key or os.environ.get('APIFY_API_TOKEN', '').strip()
            if not token:
                self._send_api_error(401, 'auth', 'Apify token is not configured.')
                return
            req = urllib.request.Request(
                'https://api.apify.com/v2/users/me',
                headers={
                    'User-Agent': 'YTSearchPro/2.0',
                    'Accept': 'application/json',
                    'Authorization': f'Bearer {token}',
                },
            )
            try:
                with urllib.request.urlopen(req, context=_ssl_ctx, timeout=30) as resp:
                    data = json.loads(resp.read().decode('utf-8'))
                    user = data.get('data') or data
                    self._send_json(200, {
                        'ok': True,
                        'account': user.get('username') or user.get('email') or 'Apify account',
                    })
            except urllib.error.HTTPError as e:
                mapped = _map_upstream_error(e.code, e.read(), 'Apify')
                self._send_json(e.code, {'error': mapped})
            except urllib.error.URLError as e:
                self._send_api_error(502, 'network', 'Could not reach Apify.', str(e.reason))
            except Exception as e:
                self._send_api_error(500, 'upstream', 'Apify connection test failed.', str(e))
            return

        self._send_api_error(400, 'upstream', f'Unknown engine: {engine}')

    def _handle_ai_digest(self):
        try:
            payload = self._read_json_body()
        except OverflowError:
            self._send_api_error(413, 'upstream', 'Request body too large.')
            return
        except Exception:
            self._send_api_error(400, 'upstream', 'Invalid JSON body.')
            return
        if not isinstance(payload, dict):
            self._send_api_error(400, 'upstream', 'Expected a JSON object.')
            return

        list_name = str(payload.get('listName') or 'Collection').strip() or 'Collection'
        items = payload.get('items') or []
        if not isinstance(items, list) or not items:
            self._send_api_error(400, 'upstream', 'Provide at least one video to summarize.')
            return

        raw_base = payload.get('lmStudioUrl') or os.environ.get('LMSTUDIO_URL') or 'http://127.0.0.1:1234'
        base_url = _validate_loopback_url(raw_base)
        if not base_url:
            self._send_api_error(400, 'upstream', 'Local AI URL must point to localhost or 127.0.0.1.')
            return

        if os.environ.get('MOCK_AI') == '1':
            mock_md = (
                f'### Local AI Digest — {list_name}\n\n'
                f'**Key Themes**\n- Curated {len(items)} videos focused on {list_name}.\n\n'
                f'**Recommended Watch Order**\n1. Start with **{items[0].get("title", "Video 1")}** for core context.'
            )
            self._send_json(200, {'ok': True, 'digest': mock_md, 'model': 'mock-lmstudio-local'})
            return

        prompt = _build_digest_prompt(list_name, items, payload.get('transcript') or '')
        body = {
            'messages': [
                {'role': 'system', 'content': 'You are a concise YouTube research assistant. Output clean Markdown.'},
                {'role': 'user', 'content': prompt},
            ],
            'temperature': 0.3,
            'max_tokens': 700,
        }
        req = urllib.request.Request(
            f'{base_url}/v1/chat/completions',
            data=json.dumps(body).encode('utf-8'),
            headers={'Content-Type': 'application/json', 'Accept': 'application/json'},
            method='POST',
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read().decode('utf-8'))
                choices = data.get('choices') or []
                content = (choices[0].get('message') or {}).get('content', '').strip() if choices else ''
                if not content:
                    self._send_api_error(502, 'upstream', 'LM Studio returned an empty response.')
                    return
                self._send_json(200, {'ok': True, 'digest': content, 'model': data.get('model') or 'local-llm'})
        except urllib.error.HTTPError as e:
            self._send_api_error(e.code, 'upstream', f'LM Studio returned HTTP {e.code}. Make sure a model is loaded.')
        except urllib.error.URLError as e:
            self._send_api_error(
                502,
                'network',
                f'Could not reach LM Studio at {base_url}. Start LM Studio Local Server and load a model.',
                str(e.reason),
            )
        except Exception as e:
            self._send_api_error(500, 'upstream', f'Local AI digest failed: {e}')

    def _handle_transcript(self):
        try:
            payload = self._read_json_body()
        except OverflowError:
            self._send_api_error(413, 'upstream', 'Request body too large.')
            return
        except Exception:
            self._send_api_error(400, 'upstream', 'Invalid JSON body.')
            return
        if not isinstance(payload, dict):
            self._send_api_error(400, 'upstream', 'Expected a JSON object.')
            return

        vid = str(payload.get('videoId') or '').strip()
        if not vid and payload.get('url'):
            vid = _extract_video_id(str(payload.get('url')))
        if not re.fullmatch(r'[A-Za-z0-9_-]{11}', vid):
            self._send_api_error(400, 'upstream', 'Invalid YouTube videoId.')
            return

        if os.environ.get('MOCK_TRANSCRIPT') == '1':
            self._send_json(200, {
                'ok': True,
                'videoId': vid,
                'language': 'en',
                'segments': 2,
                'transcript': '[00:00] Welcome to this local AI coding walkthrough.\n[01:15] Here are the benchmark results for local inference.',
            })
            return

        try:
            res = _fetch_youtube_transcript(vid)
            if not res or not res.get('transcript'):
                self._send_api_error(404, 'upstream', 'No captions available for this video.')
                return
            self._send_json(200, {'ok': True, 'videoId': vid, **res})
        except urllib.error.URLError as e:
            self._send_api_error(502, 'network', 'Could not reach YouTube for captions.', str(e.reason))
        except Exception as e:
            self._send_api_error(500, 'upstream', f'Transcript fetch failed: {e}')

    def do_GET(self):
        if not self._check_host():
            self.send_error(403, 'Forbidden Host')
            return

        path = urllib.parse.urlparse(self.path).path

        if path == '/api/config':
            cfg = {
                'version': APP_VERSION,
                'serpConfigured': bool(os.environ.get('SERPAPI_API_KEY', '').strip()),
                'apifyConfigured': bool(os.environ.get('APIFY_API_TOKEN', '').strip()),
                'apifyActorId': os.environ.get('APIFY_ACTOR_ID', 'streamers/youtube-scraper') or 'streamers/youtube-scraper',
                'lmStudioUrl': os.environ.get('LMSTUDIO_URL', 'http://127.0.0.1:1234') or 'http://127.0.0.1:1234',
            }
            self._send_json(200, cfg)
            return

        if path == '/api/lists':
            lists_path = get_lists_path()
            if not os.path.exists(lists_path):
                self._send_json(200, [])
                return
            try:
                with open(lists_path, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                self._send_json(200, data if isinstance(data, list) else [])
            except Exception as e:
                self._send_api_error(500, 'upstream', f'Failed to read lists.json: {e}')
            return

        if path == '/api/presets':
            presets_path = get_presets_path()
            if not os.path.exists(presets_path):
                self._send_json(200, [])
                return
            try:
                with open(presets_path, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                self._send_json(200, data if isinstance(data, list) else [])
            except Exception as e:
                self._send_api_error(500, 'upstream', f'Failed to read presets.json: {e}')
            return

        if path == '/api/seen':
            seen_path = get_seen_path()
            if not os.path.exists(seen_path):
                self._send_json(200, {})
                return
            try:
                with open(seen_path, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                self._send_json(200, data if isinstance(data, dict) else {})
            except Exception as e:
                self._send_api_error(500, 'upstream', f'Failed to read seen.json: {e}')
            return

        if path in STATIC_EXACT_ALLOWLIST:
            rel = STATIC_EXACT_ALLOWLIST[path]
            self._serve_static_file(rel, inject_token=(rel == 'index.html'))
            return

        if path.startswith('/fonts/') or path.startswith('/assets/'):
            self._serve_static_file(path.lstrip('/'), inject_token=False)
            return

        self.send_error(404, 'Not Found')

    def _drain_small_body(self):
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if 0 < length <= 65536:
                self.rfile.read(length)
        except Exception:
            pass

    def do_POST(self):
        if not self._check_host() or not self._check_origin():
            self._drain_small_body()
            self.send_error(403, 'Forbidden')
            return

        path = urllib.parse.urlparse(self.path).path
        if not path.startswith('/api/'):
            self._drain_small_body()
            self.send_error(404, 'Not Found')
            return

        if not self._check_app_token():
            self._drain_small_body()
            self._send_api_error(403, 'auth', 'Missing or invalid X-App-Token.')
            return

        if path == '/api/config':
            try:
                data = self._read_json_body()
                if not isinstance(data, dict):
                    self._send_api_error(400, 'upstream', 'Expected a JSON object.')
                    return
                save_env_keys(data)
                self._send_json(200, {
                    'ok': True,
                    'serpConfigured': bool(os.environ.get('SERPAPI_API_KEY', '').strip()),
                    'apifyConfigured': bool(os.environ.get('APIFY_API_TOKEN', '').strip()),
                    'apifyActorId': os.environ.get('APIFY_ACTOR_ID', 'streamers/youtube-scraper') or 'streamers/youtube-scraper',
                    'lmStudioUrl': os.environ.get('LMSTUDIO_URL', 'http://127.0.0.1:1234') or 'http://127.0.0.1:1234',
                })
            except OverflowError:
                self._send_api_error(413, 'upstream', 'Request body too large.')
            except (ValueError, json.JSONDecodeError):
                self._send_api_error(400, 'upstream', 'Invalid JSON body.')
            except Exception as e:
                self._send_api_error(500, 'upstream', f'Failed to save config: {e}')
            return

        if path == '/api/search':
            self._handle_search()
            return

        if path == '/api/test':
            self._handle_test()
            return

        if path == '/api/ai/digest':
            self._handle_ai_digest()
            return

        if path == '/api/transcript':
            self._handle_transcript()
            return

        self.send_error(404, 'Not Found')

    def do_PUT(self):
        if not self._check_host() or not self._check_origin():
            self._drain_small_body()
            self.send_error(403, 'Forbidden')
            return

        path = urllib.parse.urlparse(self.path).path
        if not path.startswith('/api/'):
            self._drain_small_body()
            self.send_error(404, 'Not Found')
            return

        if not self._check_app_token():
            self._drain_small_body()
            self._send_api_error(403, 'auth', 'Missing or invalid X-App-Token.')
            return

        if path == '/api/lists':
            try:
                data = self._read_json_body()
                if not isinstance(data, list):
                    self._send_api_error(400, 'upstream', 'Expected a JSON array of lists.')
                    return
                with _LISTS_LOCK:
                    lists_path = get_lists_path()
                    data_dir = os.path.dirname(lists_path) or '.'
                    os.makedirs(data_dir, exist_ok=True)
                    fd, tmp_path = tempfile.mkstemp(prefix='.lists_', suffix='.tmp', dir=data_dir)
                    try:
                        with os.fdopen(fd, 'w', encoding='utf-8') as f:
                            json.dump(data, f, indent=2)
                        os.replace(tmp_path, lists_path)
                    except Exception:
                        if os.path.exists(tmp_path):
                            os.unlink(tmp_path)
                        raise
                self._send_json(200, {'ok': True, 'count': len(data)})
            except OverflowError:
                self._send_api_error(413, 'upstream', 'Request body too large.')
            except (ValueError, json.JSONDecodeError):
                self._send_api_error(400, 'upstream', 'Invalid JSON body.')
            except Exception as e:
                self._send_api_error(500, 'upstream', f'Failed to save lists: {e}')
            return

        if path == '/api/presets':
            try:
                data = self._read_json_body()
                if not isinstance(data, list):
                    self._send_api_error(400, 'upstream', 'Expected a JSON array of presets.')
                    return
                with _PRESETS_LOCK:
                    presets_path = get_presets_path()
                    data_dir = os.path.dirname(presets_path) or '.'
                    os.makedirs(data_dir, exist_ok=True)
                    fd, tmp_path = tempfile.mkstemp(prefix='.presets_', suffix='.tmp', dir=data_dir)
                    try:
                        with os.fdopen(fd, 'w', encoding='utf-8') as f:
                            json.dump(data, f, indent=2)
                        os.replace(tmp_path, presets_path)
                    except Exception:
                        if os.path.exists(tmp_path):
                            os.unlink(tmp_path)
                        raise
                self._send_json(200, {'ok': True, 'count': len(data)})
            except OverflowError:
                self._send_api_error(413, 'upstream', 'Request body too large.')
            except (ValueError, json.JSONDecodeError):
                self._send_api_error(400, 'upstream', 'Invalid JSON body.')
            except Exception as e:
                self._send_api_error(500, 'upstream', f'Failed to save presets: {e}')
            return

        if path == '/api/seen':
            try:
                data = self._read_json_body()
                if not isinstance(data, dict):
                    self._send_api_error(400, 'upstream', 'Expected a JSON object for seen map.')
                    return
                with _SEEN_LOCK:
                    seen_path = get_seen_path()
                    data_dir = os.path.dirname(seen_path) or '.'
                    os.makedirs(data_dir, exist_ok=True)
                    fd, tmp_path = tempfile.mkstemp(prefix='.seen_', suffix='.tmp', dir=data_dir)
                    try:
                        with os.fdopen(fd, 'w', encoding='utf-8') as f:
                            json.dump(data, f)
                        os.replace(tmp_path, seen_path)
                    except Exception:
                        if os.path.exists(tmp_path):
                            os.unlink(tmp_path)
                        raise
                self._send_json(200, {'ok': True, 'queries': len(data)})
            except OverflowError:
                self._send_api_error(413, 'upstream', 'Request body too large.')
            except (ValueError, json.JSONDecodeError):
                self._send_api_error(400, 'upstream', 'Invalid JSON body.')
            except Exception as e:
                self._send_api_error(500, 'upstream', f'Failed to save seen map: {e}')
            return

        self.send_error(404, 'Not Found')


class ThreadingHTTPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True

    def handle_error(self, request, client_address):
        error = sys.exception()
        if isinstance(error, (BrokenPipeError, ConnectionAbortedError, ConnectionResetError)):
            return
        super().handle_error(request, client_address)


def run_server(port=PORT):
    with ThreadingHTTPServer(('127.0.0.1', port), AppHTTPRequestHandler) as httpd:
        print(f'Serving at http://127.0.0.1:{port} (local-only, token-protected)')
        httpd.serve_forever()


if __name__ == '__main__':
    run_server()
