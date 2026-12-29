"""Expose the selected game's Web build and only its matching test hosts."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import sys
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[3]


def port_root(game):
    return Path(os.environ.get(f"TH_EAGLER_{game.upper()}_ROOT", ROOT / "ports" / game)).expanduser().resolve()


def require_host_relay():
    service = Path(os.environ.get("EAGLER_RELAY_ROOT", ROOT / "services/relay")).resolve()
    script = service / "src/netplay-relay.mjs"
    if not script.is_file() and not os.environ.get("EAGLER_RELAY_ROOT") and os.environ.get("TH_EAGLER_HOST_ROOT"):
        service = Path(os.environ["TH_EAGLER_HOST_ROOT"]).resolve()
        script = service / "server/netplay-relay.mjs"
    if not script.is_file():
        raise FileNotFoundError(script)
    return service, script


def fixture_handler(game):
    hosts = ROOT / "tests" / game

    class GameHandler(SimpleHTTPRequestHandler):
        def translate_path(self, path):
            # Keep /tests/*.html on the same origin as /build-*/ and /assets/.
            # The HTTP root remains the selected port, never the full workspace.
            route = urlsplit(path).path
            if game == "th06" and route == "/tests/legacy-preload-slots.mjs":
                return str(ROOT / "common/contracts/legacy-preload-slots.mjs")
            if route.startswith("/tests/"):
                name = route.removeprefix("/tests/")
                if name == Path(name).name and name.endswith(".html"):
                    return str(hosts / name)
                return str(hosts / "__missing__")
            return super().translate_path(path)

    return GameHandler


def server_command(game, port):
    return [sys.executable, __file__, game, str(port)]


if __name__ == "__main__":
    game, port = sys.argv[1:]
    with ThreadingHTTPServer(("127.0.0.1", int(port)), fixture_handler(game)) as server:
        server.serve_forever()
