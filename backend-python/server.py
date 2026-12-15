from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import logging

from app import PrepNestAPI
from config import Config, load_env_file


class Handler(BaseHTTPRequestHandler):
    api = None

    def _serve(self):
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length < 0 or length > self.api.config.max_body_bytes:
            response = self.api.handle(self.command, self.path, dict(self.headers), b"x" * (self.api.config.max_body_bytes + 1), self.client_address[0])
        else:
            response = self.api.handle(self.command, self.path, dict(self.headers), self.rfile.read(length) if length else b"", self.client_address[0])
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
        logging.getLogger("prepnest.http").info("%s - %s", self.client_address[0], fmt % args)


def create_server(config=None):
    config = config or Config()
    Handler.api = PrepNestAPI(config)
    return ThreadingHTTPServer((config.host, config.port), Handler)


def main():
    load_env_file()
    config = Config()
    server = create_server(config)
    print(f"PrepNest API listening on http://{config.host}:{config.port}/api/v1")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
