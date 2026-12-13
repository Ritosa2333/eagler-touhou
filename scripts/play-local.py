from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import webbrowser
import json

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / 'artifacts' / 'runtime'
FONTS = ROOT / 'build' / 'fonts'
FILES = {
    '/': Path(__file__).with_suffix('.html'),
    '/local/0': ROOT / 'build/GENSO/東方幻想.郷',
    '/local/1': ROOT / 'build/GENSO/幻想郷ED.DAT',
    **{'/local/' + name: FONTS / name for name in ('msgothic.ttc', 'unifont.otf')
       if (FONTS / name).is_file()},
}

if (ROOT / 'build/GENSO/anex86.bmp').is_file():
    FILES['/local/anex86.bmp'] = ROOT / 'build/GENSO/anex86.bmp'


class LocalGame(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      '.mjs': 'text/javascript', '.wasm': 'application/wasm'}

    def do_GET(self):
        if self.path == '/local/fonts':
            names = [path.removeprefix('/local') for path in FILES if path.endswith(('.ttc', '.otf', '.bmp'))]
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
    handler = partial(LocalGame, directory=str(RUNTIME))
    with ThreadingHTTPServer(('127.0.0.1', 8045), handler) as server:
        webbrowser.open('http://127.0.0.1:8045/')
        server.serve_forever()
