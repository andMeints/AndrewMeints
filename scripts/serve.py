"""Serve the generated portfolio locally, including its custom 404."""

import argparse
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from build import BASE, ROOT


class PortfolioHandler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".webp": "image/webp"}

    def __init__(self, *args, directory, base, **kwargs):
        self.base = base
        super().__init__(*args, directory=directory, **kwargs)

    def translate_path(self, path):
        # Redirects still use the original request path in SimpleHTTPRequestHandler.
        request_path = urlsplit(path).path
        if self.base != "/" and request_path == self.base.rstrip("/"):
            request_path = self.base
        if not request_path.startswith(self.base):
            return str(Path(self.directory) / ".missing-path")
        return super().translate_path("/" + request_path.removeprefix(self.base))

    def send_head(self):
        # A review build can change while the browser is open.
        for header in ("If-Modified-Since", "If-None-Match"):
            if header in self.headers:
                del self.headers[header]
        return super().send_head()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def list_directory(self, path):
        self.send_error(HTTPStatus.NOT_FOUND)
        return None

    def send_error(self, code, message=None, explain=None):
        if code != HTTPStatus.NOT_FOUND:
            return super().send_error(code, message, explain)
        body = (Path(self.directory) / "404.html").read_bytes()
        self.send_response(HTTPStatus.NOT_FOUND)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)
        return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="/AndrewMeints/")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    if not BASE.fullmatch(args.base):
        parser.error("--base must be a slash-delimited absolute site prefix, such as /AndrewMeints/ or /")
    directory = ROOT / ".preview/AndrewMeints"
    if not (directory / "404.html").is_file():
        parser.error("build the preview before starting the server")
    handler = partial(PortfolioHandler, directory=directory, base=args.base)
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as httpd:
        print(f"Preview at http://127.0.0.1:{httpd.server_port}{args.base}", flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
