from http.server import BaseHTTPRequestHandler
import urllib.parse

from app import PrepNestAPI
from config import Config

_config = Config()
_api = PrepNestAPI(_config)


class handler(BaseHTTPRequestHandler):
    def _serve(self):
        parsed = urllib.parse.urlsplit(self.path)
        query = urllib.parse.parse_qs(parsed.query)
        route_path = query.pop("proxyPath", [parsed.path])[0]
        target = route_path + ("?" + urllib.parse.urlencode(query, doseq=True) if query else "")
        length = int(self.headers.get("Content-Length", "0") or 0)
        body = self.rfile.read(min(length, _config.max_body_bytes + 1)) if length else b""
        response = _api.handle(self.command, target, dict(self.headers), body, self.client_address[0])
        self.send_response(response.status)
        self.send_header("Content-Type", response.content_type)
        if response.body:
            self.send_header("Content-Length", str(len(response.body)))
        for key, value in response.headers.items():
            self.send_header(key, str(value))
        self.end_headers()
        if response.body:
            self.wfile.write(response.body)

    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = _serve

    def log_message(self, fmt, *args):
        pass
