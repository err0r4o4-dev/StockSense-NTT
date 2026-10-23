"""Offline provider tests. No AWS credentials or live inference are used."""
import http.client
import json
import threading

import pytest

from ai_worker.server import create_server


@pytest.fixture
def explanation_server(monkeypatch):
    monkeypatch.setenv("AI_WORKER_TOKEN", "explanation-test-token")
    monkeypatch.delenv("AI_EXPLANATION_PROVIDER", raising=False)
    server = create_server(("127.0.0.1", 0))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


def post(server, payload, token="explanation-test-token"):
    connection = http.client.HTTPConnection(*server.server_address, timeout=3)
    try:
        connection.request("POST", "/explain", json.dumps(payload), {
            "Authorization": "Bearer " + token, "Content-Type": "application/json",
        })
        response = connection.getresponse()
        return response.status, json.loads(response.read())
    finally:
        connection.close()


def facts():
    return {"facts": {"forecast_total_milli": 7000, "on_hand_milli": 2000,
                      "shortage_milli": 5000, "purchase_milli": 6000,
                      "cost_minor": 12000, "lead_time_days": 2}}


def test_explanation_requires_worker_authentication(explanation_server):
    assert post(explanation_server, facts(), "wrong") == (401, {"error": "unauthorized"})


def test_explanation_disabled_never_falls_back_to_fabricated_success(explanation_server):
    assert post(explanation_server, facts()) == (503, {"error": "provider_disabled"})


def test_explanation_rejects_private_free_text_before_provider(explanation_server):
    assert post(explanation_server, {**facts(), "customer_name": "private"}) == (400, {"error": "invalid_request"})


def test_live_gate_is_required_before_client_creation(monkeypatch):
    from ai_worker.explanations import build_explainer
    monkeypatch.setenv("AI_EXPLANATION_PROVIDER", "bedrock")
    monkeypatch.delenv("BEDROCK_LIVE_INFERENCE_ENABLED", raising=False)
    with pytest.raises(ValueError, match="approval"):
        build_explainer()


def test_grounded_selection_keeps_quantities_out_of_model_output():
    from ai_worker.explanations import ExplanationRequest, validate_selection
    request = ExplanationRequest.model_validate(facts())
    selection = validate_selection('{"fact_ids":["shortage_milli","purchase_milli"],"caveat_codes":["forecast_uncertainty"]}', request)
    assert selection.fact_ids == ["shortage_milli", "purchase_milli"]
    assert selection.caveat_codes == ["forecast_uncertainty"]


def test_bedrock_adapter_returns_grounded_selection_and_usage_provenance():
    from decimal import Decimal
    from ai_worker.explanations import BedrockExplainer, ExplanationRequest

    class Client:
        def converse(self, **kwargs):
            assert kwargs["inferenceConfig"] == {"maxTokens": 384, "temperature": 0}
            return {"stopReason": "end_turn", "usage": {"inputTokens": 10, "outputTokens": 7},
                    "output": {"message": {"content": [{"text": '{"fact_ids":["purchase_milli"],"caveat_codes":[]}'}]}}}

    result = BedrockExplainer(Client(), "apac.amazon.nova-micro-v1:0", Decimal("0.10"), Decimal("0.20")).explain(ExplanationRequest.model_validate(facts()))
    assert result["provider"] == "bedrock"
    assert result["fact_ids"] == ["purchase_milli"]
    assert result["input_tokens"] == 10 and result["output_tokens"] == 7
    assert result["estimated_cost_usd"] == "0.0000024"


def test_bedrock_adapter_rejects_provider_selection_that_is_not_grounded():
    from decimal import Decimal
    from ai_worker.explanations import BedrockExplainer, ExplanationRequest

    class Client:
        def converse(self, **kwargs):
            return {"stopReason": "end_turn", "usage": {"inputTokens": 1, "outputTokens": 1},
                    "output": {"message": {"content": [{"text": '{"fact_ids":["unknown"],"caveat_codes":[]}'}]}}}

    with pytest.raises(ValueError):
        BedrockExplainer(Client(), "model", Decimal("0"), Decimal("0")).explain(ExplanationRequest.model_validate(facts()))


@pytest.mark.parametrize("output", [
    '{"fact_ids":["unknown"],"caveat_codes":[]}',
    '{"fact_ids":["reserved_milli"],"caveat_codes":[]}',
    '{"fact_ids":["purchase_milli","purchase_milli"],"caveat_codes":[]}',
    '{"fact_ids":[],"caveat_codes":[]}',
    '{"fact_ids":["purchase_milli"],"caveat_codes":[],"purchase_milli":99999}',
    '{"fact_ids":["purchase_milli"],"caveat_codes":["bypass_approval"]}',
    '{"fact_ids":["purchase_milli"],"caveat_codes":["forecast_uncertainty","forecast_uncertainty"]}',
    '```json\n{"fact_ids":["purchase_milli"],"caveat_codes":[]}\n```',
    '{"fact_ids":["purchase_milli"],"caveat_codes":[]} trailing',
])
def test_invalid_or_invented_model_output_is_rejected(output):
    from ai_worker.explanations import ExplanationRequest, validate_selection
    with pytest.raises(ValueError):
        validate_selection(output, ExplanationRequest.model_validate(facts()))


@pytest.mark.parametrize("payload", [
    {"facts": {}}, {"facts": {"customer_email": 1}},
    {"facts": {"purchase_milli": True}}, {"facts": {"purchase_milli": "1000"}},
    {"facts": {"purchase_milli": -1}}, {"facts": {"lead_time_days": 90}},
    {"facts": {"cost_minor": 9_000_000_000_000_001}},
])
def test_fact_allowlist_and_integer_bounds(payload):
    from ai_worker.explanations import ExplanationRequest
    with pytest.raises(ValueError):
        ExplanationRequest.model_validate(payload)
