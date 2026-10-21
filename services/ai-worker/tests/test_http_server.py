import http.client
import json
import os
import threading
from datetime import date, timedelta

import pytest

from ai_worker import server as worker_server

from ai_worker.server import create_server


@pytest.fixture
def running_server(monkeypatch):
    monkeypatch.setenv("AI_WORKER_TOKEN", "test-secret")
    server = create_server(("127.0.0.1", 0))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


@pytest.mark.parametrize(
    ("host", "port", "expected_address"),
    [("127.0.0.1", "8090", ("127.0.0.1", 8090)), (None, None, ("0.0.0.0", 8090))],
)
def test_main_uses_configured_bind_address(monkeypatch, host, port, expected_address):
    addresses = []
    served = []

    class Server:
        def serve_forever(self):
            served.append(True)

        def server_close(self):
            pass

    def capture_server(address=None):
        addresses.append(address)
        return Server()

    monkeypatch.delenv("HOST", raising=False)
    monkeypatch.delenv("PORT", raising=False)
    if host is not None:
        monkeypatch.setenv("HOST", host)
    if port is not None:
        monkeypatch.setenv("PORT", port)
    monkeypatch.setattr(worker_server, "create_server", capture_server)

    worker_server.main()

    assert addresses == [expected_address]
    assert served == [True]


def test_forecast_wrong_token_is_unauthorized(running_server):
    status, body = request(running_server, "POST", "/forecast", {"series": []}, token="wrong-token")
    assert status == 401
    assert body == {"error": "unauthorized"}


def test_authenticated_gapped_series_returns_bad_request(running_server):
    status, body = request(
        running_server, "POST", "/forecast",
        {"series": [{"date": "2026-10-16", "quantity_milli": 1},
                    {"date": "2026-10-18", "quantity_milli": 1}], "horizon_days": 7},
        token="test-secret",
    )
    assert status == 400
    assert body == {"error": "invalid_request"}

@pytest.mark.parametrize("observation_date", ["20261018", "2026-W42-7"])
def test_authenticated_noncanonical_dates_return_safe_bad_request(running_server, observation_date):
    status, body = request(
        running_server, "POST", "/forecast",
        {"series": [{"date": observation_date, "quantity_milli": 1000}], "horizon_days": 7},
        token="test-secret",
    )
    assert status == 400
    assert body == {"error": "invalid_request"}
    assert request(running_server, "GET", "/healthz") == (200, {"status": "ok"})

@pytest.mark.parametrize(("last_date", "horizon"), [("9999-12-31", 1), ("9999-12-30", 2)])
def test_authenticated_calendar_overflow_returns_bad_request(running_server, last_date, horizon):
    status, body = request(
        running_server, "POST", "/forecast",
        {"series": [{"date": last_date, "quantity_milli": 1000}], "horizon_days": horizon},
        token="test-secret",
    )
    assert (status, body) == (400, {"error": "invalid_request"})
    assert request(running_server, "GET", "/healthz") == (200, {"status": "ok"})

def test_nonascii_authorization_returns_unauthorized_without_disconnect(running_server):
    assert request(
        running_server, "POST", "/forecast", {"series": []}, token="invalid-\u00e9",
    ) == (401, {"error": "unauthorized"})
    assert request(running_server, "GET", "/healthz") == (200, {"status": "ok"})


def test_authenticated_oversized_body_rejected_before_reading(running_server):
    connection = http.client.HTTPConnection(*running_server.server_address, timeout=2)
    try:
        connection.request("POST", "/forecast", body=b"", headers={
            "Authorization": "Bearer test-secret",
            "Content-Type": "application/json",
            "Content-Length": "1000001",
        })
        response = connection.getresponse()
        assert response.status == 413
        assert json.loads(response.read()) == {"error": "payload_too_large"}
    finally:
        connection.close()


def test_forecast_failure_returns_safe_json_500_and_server_stays_available(running_server, monkeypatch):
    def fail_forecast(request):
        raise RuntimeError("private-model-details-do-not-leak")

    monkeypatch.setattr(worker_server, "forecast", fail_forecast)
    status, body = request(
        running_server, "POST", "/forecast",
        {"series": [{"date": "2026-10-18", "quantity_milli": 1}], "horizon_days": 7},
        token="test-secret",
    )
    assert status == 500
    assert body == {"error": "internal_error"}
    assert request(running_server, "GET", "/healthz") == (200, {"status": "ok"})


def test_http_rejects_quantity_over_numeric_limit(running_server):
    status, body = request(
        running_server, "POST", "/forecast",
        {"series": [{"date": "2026-10-18", "quantity_milli": 1_000_000_000_001}], "horizon_days": 7},
        token="test-secret",
    )
    assert status == 400
    assert body == {"error": "invalid_request"}


def test_authenticated_measured_forecast_http_success(running_server):
    start = date(2026, 9, 7)
    status, body = request(
        running_server, "POST", "/forecast", {
            "series": [
                {"date": (start + timedelta(days=index)).isoformat(),
                 "quantity_milli": 1_000 + (index % 7) * 100}
                for index in range(42)
            ],
            "horizon_days": 7,
        }, token="test-secret",
    )
    assert status == 200
    assert body["model"] == "seasonal_naive"
    assert body["metrics"] == {"mae": 0.0, "wape": 0.0}
    assert body["training_rows"] == 42
    assert body["points"] == [
        {"date": (date(2026, 10, 19) + timedelta(days=index)).isoformat(),
         "quantity_milli": 1_000 + index * 100}
        for index in range(7)
    ]


@pytest.mark.parametrize("body", [
    ('{"series":[{"date":"2026-10-18","quantity_milli":' + "9" * 5000 + '}],"horizon_days":7}').encode("utf-8"),
    b"[" * 20_000 + b"]" * 20_000,
], ids=["oversized-integer", "excessive-nesting"])
def test_json_exceeding_decoder_limits_returns_bad_request(running_server, body):
    connection = http.client.HTTPConnection(*running_server.server_address, timeout=2)
    try:
        connection.request("POST", "/forecast", body=body, headers={
            "Authorization": "Bearer test-secret", "Content-Type": "application/json",
        })
        response = connection.getresponse()
        assert response.status == 400
        assert json.loads(response.read()) == {"error": "invalid_request"}
    finally:
        connection.close()
    assert request(running_server, "GET", "/healthz") == (200, {"status": "ok"})


def request(server, method: str, path: str, body: dict | None = None, token: str | None = None):
    connection = http.client.HTTPConnection(*server.server_address, timeout=2)
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    connection.request(method, path, body=json.dumps(body) if body else None, headers=headers)
    try:
        response = connection.getresponse()
        return response.status, json.loads(response.read()) if response.length != 0 else None
    finally:
        connection.close()


def test_forecast_endpoint_requires_the_configured_bearer_token(monkeypatch) -> None:
    monkeypatch.setenv("AI_WORKER_TOKEN", "test-secret")
    server = create_server(("127.0.0.1", 0))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        payload = {"series": [{"date": "2025-01-01", "quantity_milli": 1_000}], "horizon_days": 7}
        status, body = request(server, "POST", "/forecast", payload)
        assert status == 401
        assert body == {"error": "unauthorized"}
    finally:
        server.shutdown()
        server.server_close()


def test_healthz_is_public_and_forecast_response_matches_contract(monkeypatch) -> None:
    monkeypatch.setenv("AI_WORKER_TOKEN", "test-secret")
    server = create_server(("127.0.0.1", 0))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        health_status, health_body = request(server, "GET", "/healthz")
        forecast_status, forecast_body = request(
            server,
            "POST",
            "/forecast",
            {
                "series": [
                    {"date": f"2025-01-{day:02d}", "quantity_milli": 1_000 + day}
                    for day in range(1, 15)
                ],
                "horizon_days": 7,
            },
            token="test-secret",
        )
        assert health_status == 200
        assert health_body == {"status": "ok"}
        assert forecast_status == 200
        assert set(forecast_body) == {
            "model",
            "model_version",
            "metrics",
            "points",
            "training_rows",
            "generated_at",
            "limitations",
        }
    finally:
        server.shutdown()
        server.server_close()
