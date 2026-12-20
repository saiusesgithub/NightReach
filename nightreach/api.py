"""Local HTTP adapter for allocation and analysis events sent to the Lambda handler."""

import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from .lambda_handler import lambda_handler


class SolverHandler(BaseHTTPRequestHandler):
    def respond(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if urlsplit(self.path).path == "/health":
            self.respond(200, {"status": "ok"})
        else:
            self.respond(404, {"error": "Endpoint not found"})

    def do_POST(self) -> None:
        if urlsplit(self.path).path != "/api/solve":
            self.respond(404, {"error": "Endpoint not found"})
            return
        if self.headers.get_content_type() != "application/json":
            self.respond(415, {"error": "Send an application/json request"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0:
                raise ValueError("Request body must contain a JSON event")
            if length > 1_048_576:
                self.respond(413, {"error": "Request exceeds 1 MiB"})
                return
            event = json.loads(self.rfile.read(length))
            self.respond(200, lambda_handler(event, None))
        except (KeyError, TypeError, ValueError) as error:
            self.respond(400, {"error": str(error)})


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=8000, type=int)
    args = parser.parse_args()
    with ThreadingHTTPServer((args.host, args.port), SolverHandler) as server:
        print(f"NightReach solver API listening on http://{args.host}:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
