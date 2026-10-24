"""Optional Bedrock evidence selection. Numerical decisions stay in Go.

Only allowlisted aggregate integers cross the provider boundary. The model may
select existing facts and caveats; it cannot return quantities, prose or actions.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import threading
import time
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, model_validator

FactID = Literal[
    "forecast_total_milli", "on_hand_milli", "reserved_milli", "safety_stock_milli",
    "shortage_milli", "purchase_milli", "transfer_milli", "cost_minor", "lead_time_days",
]
CaveatCode = Literal["forecast_uncertainty", "cost_exclusions", "heuristic_plan", "revalidate_before_execution"]
PROMPT_VERSION = "evidence-selection-v1"
logger = logging.getLogger(__name__)


class ExplanationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    facts: dict[FactID, StrictInt] = Field(min_length=1, max_length=9)

    @model_validator(mode="after")
    def bounded_facts(self):
        for name, value in self.facts.items():
            maximum = 89 if name == "lead_time_days" else 9_000_000_000_000_000 if name == "cost_minor" else 90_000_000_000_000
            if not 0 <= value <= maximum:
                raise ValueError("fact outside supported bounds")
        return self


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    fact_ids: list[FactID] = Field(min_length=1, max_length=9)
    caveat_codes: list[CaveatCode] = Field(max_length=4)


def validate_selection(output: str, request: ExplanationRequest) -> Selection:
    if len(output.encode("utf-8")) > 4096:
        raise ValueError("oversized model output")
    selection = Selection.model_validate_json(output)
    if len(set(selection.fact_ids)) != len(selection.fact_ids) or len(set(selection.caveat_codes)) != len(selection.caveat_codes):
        raise ValueError("duplicate evidence")
    if any(name not in request.facts for name in selection.fact_ids):
        raise ValueError("ungrounded evidence")
    return selection


class ExplanationUnavailable(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class BedrockExplainer:
    def __init__(self, client, model_id: str, input_rate: Decimal, output_rate: Decimal):
        self.client = client
        self.model_id = model_id
        self.input_rate = input_rate
        self.output_rate = output_rate
        self._lock = threading.Lock()
        self._next_call = 0.0

    def explain(self, request: ExplanationRequest) -> dict:
        if not self._lock.acquire(blocking=False):
            raise ExplanationUnavailable("provider_rate_limited")
        try:
            if time.monotonic() < self._next_call:
                raise ExplanationUnavailable("provider_rate_limited")
            self._next_call = time.monotonic() + 5
            payload = json.dumps(request.model_dump(), sort_keys=True, separators=(",", ":"))
            started = time.monotonic()
            response = self.client.converse(
                modelId=self.model_id,
                system=[{"text": "Select the most relevant computed inventory facts to explain the existing Go-ranked plan. "
                         "Return ONLY JSON matching this schema: " + json.dumps(Selection.model_json_schema()) +
                         ". Choose fact_ids only from supplied facts. Do not compute, change or invent numbers. "
                         "Do not give instructions or authorize execution. All quantities are integer thousandths, costs integer minor units."}],
                messages=[{"role": "user", "content": [{"text": payload}]}],
                inferenceConfig={"maxTokens": 384, "temperature": 0},
            )
            latency = round((time.monotonic() - started) * 1000)
            usage = response["usage"]
            input_tokens, output_tokens = usage["inputTokens"], usage["outputTokens"]
            if any(type(value) is not int or value < 0 for value in (input_tokens, output_tokens)):
                raise ValueError("invalid token usage")
            cost = (input_tokens * self.input_rate + output_tokens * self.output_rate) / Decimal(1_000_000)
            provenance = {
                "provider": "bedrock", "model_id": self.model_id, "model_version": None,
                "prompt_version": PROMPT_VERSION, "input_sha256": hashlib.sha256(payload.encode()).hexdigest(),
                "latency_ms": latency, "input_tokens": input_tokens, "output_tokens": output_tokens,
                "estimated_cost_usd": format(cost, "f"),
                "generated_at": datetime.now(timezone.utc).isoformat(),
            }
            # Record usage even if the model's selection is subsequently rejected.
            # Never log request facts, provider response bodies or exception messages.
            logger.info("bedrock_usage %s", json.dumps(provenance, separators=(",", ":")))
            if response.get("stopReason") != "end_turn":
                raise ValueError("incomplete model output")
            content = response["output"]["message"]["content"]
            if len(content) != 1 or set(content[0]) != {"text"}:
                raise ValueError("unexpected model content")
            selection = validate_selection(content[0]["text"], request)
            return {**selection.model_dump(), **provenance}
        finally:
            self._lock.release()


def build_explainer() -> BedrockExplainer | None:
    provider = os.environ.get("AI_EXPLANATION_PROVIDER", "disabled")
    if provider == "disabled":
        return None
    if provider != "bedrock":
        raise ValueError("unsupported AI_EXPLANATION_PROVIDER")
    if os.environ.get("BEDROCK_LIVE_INFERENCE_ENABLED") != "true":
        raise ValueError("Bedrock requires explicit paid-inference approval")
    model_id = os.environ.get("BEDROCK_MODEL_ID", "")
    region = os.environ.get("AWS_REGION", "")
    if not re.fullmatch(r"[A-Za-z0-9.:/_-]{1,2048}", model_id) or not re.fullmatch(r"[a-z]{2}(?:-[a-z]+)+-\d+", region):
        raise ValueError("BEDROCK_MODEL_ID and AWS_REGION must be configured")
    try:
        rates = [Decimal(os.environ[name]) for name in ("BEDROCK_INPUT_USD_PER_MILLION_TOKENS", "BEDROCK_OUTPUT_USD_PER_MILLION_TOKENS")]
        if any(not rate.is_finite() or rate < 0 for rate in rates):
            raise ValueError("invalid rate")
    except (KeyError, InvalidOperation, ValueError):
        raise ValueError("approved finite Bedrock pricing rates are required") from None
    import boto3
    from botocore.config import Config

    # Standard credential chain: SSO/profile locally; task role in AWS. No keys.
    client = boto3.Session(region_name=region).client("bedrock-runtime", config=Config(
        connect_timeout=2, read_timeout=8,
        retries={"total_max_attempts": 2, "mode": "standard"}, max_pool_connections=1,
    ))
    return BedrockExplainer(client, model_id, *rates)
