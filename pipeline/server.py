"""Local static & canonical-model preview server for 9Pets v2.

Serves:
- `/`        -> `docs/` (the pure HTML/JS/CSS website)
- `/models/` -> `dist/canonical/` (sanitized Live2D & Spine models for instant local WebGL preview)
"""

from __future__ import annotations

import argparse
import mimetypes
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

from pipeline.config import CANONICAL_DIR, DOCS_DIR

mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("application/octet-stream", ".moc3")
mimetypes.add_type("application/octet-stream", ".skel")
mimetypes.add_type("text/plain; charset=utf-8", ".atlas")
mimetypes.add_type("image/webp", ".webp")


class NinePetsHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DOCS_DIR), **kwargs)

    def end_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def translate_path(self, path: str) -> str:
        clean = unquote(path.split("?", 1)[0].split("#", 1)[0])
        if clean.startswith("/models/"):
            rel = clean[len("/models/") :].lstrip("/")
            candidate = (CANONICAL_DIR / rel).resolve()
            root = CANONICAL_DIR.resolve()
            if candidate == root or str(candidate).startswith(str(root)):
                return str(candidate)
        return super().translate_path(path)


def serve(host: str = "127.0.0.1", port: int = 8787) -> None:
    server = ThreadingHTTPServer((host, port), NinePetsHandler)
    print(f"9Pets v2 preview server running at http://{host}:{port}/")
    print(f"  site root  : {DOCS_DIR}")
    print(f"  models root: {CANONICAL_DIR} -> /models/")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping server.")
    finally:
        server.server_close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Run local 9Pets v2 preview server.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8787)
    args = parser.parse_args()
    serve(host=args.host, port=args.port)


if __name__ == "__main__":
    main()
