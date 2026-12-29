"""Serve the bundled app and an in-memory workspace API for local evaluation."""

import mimetypes
import os
from pathlib import Path
from wsgiref.simple_server import make_server

from clearpath.service import create_app
from clearpath.storage import MemoryStore

dist = Path(__file__).resolve().parent.parent / "dist"
api = create_app(MemoryStore(), live_store=MemoryStore())


def app(environ, start_response):
    path = environ.get("PATH_INFO", "/")
    if path == "/api/workspace":
        return api(environ, start_response)
    entry = path.strip("/")
    if entry in {"", "demo", "demo/marketing", "demo/compliance", "live", "live/marketing", "live/compliance"}:
        entry = "index.html"
    file = (dist / entry).resolve()
    if not file.is_relative_to(dist) or not file.is_file():
        start_response("404 Not Found", [("Content-Type", "text/plain")])
        return [b"Not found"]
    body = file.read_bytes()
    media = mimetypes.guess_type(file)[0] or "application/octet-stream"
    start_response("200 OK", [("Content-Type", media), ("Content-Length", str(len(body)))])
    return [body]


if __name__ == "__main__":
    port = int(os.getenv("PORT", "4173"))
    with make_server("127.0.0.1", port, app) as server:
        print(f"ClearPath demo: http://localhost:{port}", flush=True)
        server.serve_forever()
