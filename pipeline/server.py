"""Local static & canonical-model preview server for 9Pets v2.

Serves:
- `/`        -> `docs/` (the pure HTML/JS/CSS website)
- `/models/` -> `dist/canonical/` (sanitized Live2D & Spine models for instant local WebGL preview)
"""

from __future__ import annotations

import argparse
import mimetypes
import re
import webbrowser
from http.client import HTTPConnection, HTTPException
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

from pipeline.config import CANONICAL_DIR, DOCS_DIR, DIST_DIR, ROOT

mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("application/octet-stream", ".moc3")
mimetypes.add_type("application/octet-stream", ".skel")
mimetypes.add_type("text/plain; charset=utf-8", ".atlas")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("audio/ogg", ".ogg")
mimetypes.add_type("audio/wav", ".wav")
mimetypes.add_type("video/webm", ".webm")


class NinePetsHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DOCS_DIR), **kwargs)

    def end_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def send_head(self):
        """Support single byte ranges for seeking in local video and audio."""
        self._range_length = None
        file = Path(self.translate_path(self.path))
        media = file.suffix.lower() in {".webm", ".ogg", ".wav", ".mp4"}
        match = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", ""))
        if not (media and file.is_file() and match and any(match.groups())):
            return super().send_head()
        size = file.stat().st_size
        first, last = match.groups()
        start = int(first) if first else max(0, size - int(last))
        end = min(size - 1, int(last)) if first and last else size - 1
        if start >= size or end < start:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        stream = file.open("rb")
        stream.seek(start)
        self._range_length = end - start + 1
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(str(file)))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(self._range_length))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        return stream

    def copyfile(self, source, outputfile):
        try:
            if self._range_length is None:
                return super().copyfile(source, outputfile)
            remaining = self._range_length
            while remaining:
                data = source.read(min(remaining, 128 * 1024))
                if not data:
                    break
                outputfile.write(data)
                remaining -= len(data)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            # Media requests are routinely cancelled on scene changes.
            pass

    def translate_path(self, path: str) -> str:
        clean = unquote(path.split("?", 1)[0].split("#", 1)[0])
        for prefix, base in (
            ("/models/", CANONICAL_DIR),
            ("/reslib/", DIST_DIR / "edition" / "reslib"),
            ("/reslib/", DIST_DIR / "reslib"),
            ("/reslib/audio/", ROOT / "assets/audio-extracted"),
        ):
            if not clean.startswith(prefix):
                continue
            root = base.resolve()
            candidate = (root / clean[len(prefix):]).resolve()
            if not candidate.is_relative_to(root):
                return str(DOCS_DIR / ".invalid-path")
            if candidate.is_file():
                return str(candidate)
            # Release archives also work when extracted directly into docs/.
            continue
        return super().translate_path(path)


def _preview_running(host: str, port: int) -> bool:
    """Reuse the same browser origin so imports remain available after a relaunch."""
    conn = HTTPConnection(host, port, timeout=2.5)
    try:
        conn.request("GET", "/media-example.json")
        res = conn.getresponse()
        expected = (DOCS_DIR / "media-example.json").read_bytes()
        if res.status == 200 and res.read(len(expected) + 1) == expected:
            return True
    except ConnectionRefusedError:
        return False
    except (OSError, HTTPException):
        pass
    finally:
        conn.close()
    raise SystemExit(f"Port {port} is already in use. Close the other service and try again.")


def serve(host: str = "127.0.0.1", port: int = 8787, *, open_browser: bool = False) -> None:
    if open_browser:
        if host != "127.0.0.1":
            raise SystemExit("--open requires the local preview host 127.0.0.1")
        if port and _preview_running(host, port):
            webbrowser.open(f"http://{host}:{port}/")
            return
    server = ThreadingHTTPServer((host, port), NinePetsHandler)
    port = server.server_port
    print(f"9Pets v2 preview server running at http://{host}:{port}/")
    print(f"  site root  : {DOCS_DIR}")
    print(f"  models root: {CANONICAL_DIR} -> /models/")
    try:
        if open_browser:
            webbrowser.open(f"http://{host}:{port}/")
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping server.")
    finally:
        server.server_close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Run local 9Pets v2 preview server.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--open", action="store_true", help="Open the local site and reuse a running preview.")
    args = parser.parse_args()
    serve(host=args.host, port=args.port, open_browser=args.open)


if __name__ == "__main__":
    main()
