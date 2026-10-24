from __future__ import annotations

import hmac
import json
import os
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Type

from ai_worker.forecasting import forecast
from ai_worker.schema import ForecastRequest, MAX_REQUEST_BYTES
from ai_worker.explanations import ExplanationRequest, ExplanationUnavailable, build_explainer

MAX_BODY_BYTES = MAX_REQUEST_BYTES


def _handler(worker_token: str, explainer=None) -> Type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def _send_json(self, status: HTTPStatus, payload: dict) -> None:
            body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:  # noqa: N802
            if self.path == "/healthz":
                self._send_json(HTTPStatus.OK, {"status": "ok"})
                return
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "not_found"})

        def do_POST(self) -> None:  # noqa: N802
            if self.path not in ("/forecast", "/explain"):
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "not_found"})
                return
            expected = f"Bearer {worker_token}"
            authorization = self.headers.get("Authorization", "")
            if not worker_token or not hmac.compare_digest(authorization.encode("utf-8"), expected.encode("utf-8")):
                self._send_json(HTTPStatus.UNAUTHORIZED, {"error": "unauthorized"})
                return
            try:
                content_length = int(self.headers.get("Content-Length", ""))
            except ValueError:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "invalid_request"})
                return
            if content_length < 0 or content_length > MAX_BODY_BYTES:
                self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "payload_too_large"})
                return
            raw_body = self.rfile.read(content_length)
            try:
                payload = json.loads(raw_body)
                request = (ExplanationRequest if self.path == "/explain" else ForecastRequest).model_validate(payload)
            except (ValueError, RecursionError):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "invalid_request"})
                return
            try:
                if self.path == "/explain":
                    if explainer is None:
                        self._send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"error": "provider_disabled"})
                        return
                    self._send_json(HTTPStatus.OK, explainer.explain(request))
                    return
                response = forecast(request)
                response_body = response.model_dump(mode="json")
            except ExplanationUnavailable as error:
                self._send_json(HTTPStatus.TOO_MANY_REQUESTS, {"error": error.code})
                return
            except Exception:
                if self.path == "/explain":
                    self._send_json(HTTPStatus.BAD_GATEWAY, {"error": "provider_failed"})
                else:
                    self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": "internal_error"})
                return
            self._send_json(HTTPStatus.OK, response_body)

        def log_message(self, format: str, *args: object) -> None:
            return

    return Handler


def create_server(address: tuple[str, int] = ("0.0.0.0", 8090)) -> ThreadingHTTPServer:
    return ThreadingHTTPServer(address, _handler(os.environ.get("AI_WORKER_TOKEN", ""), build_explainer()))


def main() -> None:
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8090"))
    if not 1 <= port <= 65_535:
        raise ValueError("PORT must be an integer between 1 and 65535")
    server = create_server((host, port))
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
