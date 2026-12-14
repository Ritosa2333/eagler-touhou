from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import webbrowser
import json
import argparse

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / 'artifacts' / 'runtime'
FONTS = ROOT.parents[1] / 'common' / 'fonts'
FILES = {
    '/': Path(__file__).with_suffix('.html'),
    '/process-peer.mjs': ROOT / 'scripts/process-peer.mjs',
    '/local/0': ROOT / 'resources/東方幻想.郷',
    '/local/1': ROOT / 'resources/幻想郷ED.DAT',
    **{'/local/' + name: FONTS / name for name in ('msgothic.ttc', 'unifont.otf')
       if (FONTS / name).is_file()},
}



class LocalGame(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      '.mjs': 'text/javascript', '.wasm': 'application/wasm'}

    def do_GET(self):
        if self.path == '/local/fonts':
            names = [path.removeprefix('/local') for path in FILES if path.endswith(('.ttc', '.otf'))]
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps(names).encode())
            return
        super().do_GET()

    def translate_path(self, path):
        return str(FILES.get(urlsplit(path).path) or super().translate_path(path))

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        super().end_headers()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8045)
    parser.add_argument('--players', type=int, choices=[1, 2, 3], default=1)
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    handler = partial(LocalGame, directory=str(RUNTIME))
    with ThreadingHTTPServer(('127.0.0.1', args.port), handler) as server:
        if not args.no_browser:
            webbrowser.open(f'http://127.0.0.1:{args.port}/?players={args.players}')
        server.serve_forever()
