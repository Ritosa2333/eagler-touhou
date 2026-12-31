#!/usr/bin/env python3
"""Serve TH04's built standalone Web runtime locally. No upload endpoints."""

import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

DEFAULT_ROOT = Path(__file__).resolve().parents[1] / "artifacts" / "runtime"


class RuntimeHandler(SimpleHTTPRequestHandler):
    # Windows MIME registrations can map ES modules to text/plain.
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".mjs": "text/javascript",
        ".wasm": "application/wasm",
    }

    def send_head(self):
        if urlsplit(self.path).path == "/":
            self.path = "/th04.html"
        return super().send_head()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument("--port", type=int, default=8044)
    args = parser.parse_args()
    root = args.root.resolve()
    if not (root / "th04.html").is_file():
        parser.error(f"Missing {root / 'th04.html'}. Run node scripts/build-eagler.mjs first.")
    handler = partial(RuntimeHandler, directory=str(root))
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        print(f"TH04: http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
