"""Serve the development runtime and local assets on loopback."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      ".mjs": "text/javascript", ".wasm": "application/wasm", ".data": "application/octet-stream"}

    def do_GET(self):
        if self.path == "/":
            self.send_response(302)
            self.send_header("Location", "/runtime/thad.html")
            self.end_headers()
            return
        super().do_GET()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8846)
    args = parser.parse_args()
    build = Path(__file__).resolve().parents[1] / "build"
    if not (build / "runtime/thad.html").is_file() or not (build / "thad.data").is_file():
        parser.error("Prepare the local content and runtime first")
    with ThreadingHTTPServer(("127.0.0.1", args.port), partial(Handler, directory=str(build))) as server:
        print(f"http://127.0.0.1:{args.port}/", flush=True)
        server.serve_forever()
