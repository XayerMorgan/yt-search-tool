import sys
import os
import socket
import threading
import time
import server

def start_server():
    server.run_server(port=8042)

def wait_for_server(host='127.0.0.1', port=8042, timeout=3.0):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with socket.create_connection((host, port), timeout=0.1):
                return True
        except OSError:
            time.sleep(0.025)
    return False

def get_storage_dir():
    if sys.platform == 'win32':
        base = os.environ.get('APPDATA') or os.path.expanduser('~')
    elif sys.platform == 'darwin':
        base = os.path.join(os.path.expanduser('~'), 'Library', 'Application Support')
    else:
        base = os.environ.get('XDG_DATA_HOME') or os.path.join(os.path.expanduser('~'), '.local', 'share')
    path = os.path.join(base, 'YT-Search-Pro')
    os.makedirs(path, exist_ok=True)
    return path

def main():
    # Start proxy and static server in background daemon thread
    server_thread = threading.Thread(target=start_server, daemon=True)
    server_thread.start()
    
    # Wait deterministically for local server socket to accept connections
    wait_for_server('127.0.0.1', 8042, timeout=3.0)

    url = 'http://127.0.0.1:8042'
    
    # Try launching with native pywebview desktop window
    try:
        import webview
        storage_dir = get_storage_dir()
        webview.create_window(
            title=f'YT Search Pro v{server.APP_VERSION}',
            url=url,
            width=1440,
            height=900,
            min_size=(1100, 700)
        )
        webview.start(private_mode=False, storage_path=storage_dir)
    except Exception as e:
        print(f"pywebview GUI error ({e}), falling back to default browser...")
        import webbrowser
        webbrowser.open(url)
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            pass

if __name__ == '__main__':
    main()
