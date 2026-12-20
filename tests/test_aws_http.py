import base64
import json

import pytest

from nightreach.aws_http import http_handler
from nightreach.lambda_handler import lambda_handler


def request(body, *, method="POST", content_type="application/json", encoded=False):
    return {
        "version": "2.0",
        "requestContext": {"http": {"method": method}},
        "headers": {"Content-Type": content_type},
        "body": base64.b64encode(body.encode()).decode() if encoded else body,
        "isBase64Encoded": encoded,
    }


def untimed(value):
    if isinstance(value, dict):
        return {key: untimed(item) for key, item in value.items() if key != "solver_runtime_ms"}
    if isinstance(value, list):
        return [untimed(item) for item in value]
    return value


@pytest.mark.parametrize("payload", [
    {},
    {"operation": "resilience"},
    {"operation": "expansion", "additional_beds": 20},
    {"operation": "network", "overrides": {"budget": 24}},
    {"operation": "solve", "overrides": {"budget": 9, "closed_shelters": ["canal-hall"],
                                        "demand_increases": {"ironwood": 10}}},
    {"scenario_id": "hyderabad", "operation": "solve", "overrides": {"budget": 9,
        "closed_shelters": ["demo-site-a"], "demand_increases": {"demo-zone-01": 10}}},
    {"scenario_id": "hyderabad", "operation": "resilience"},
    {"scenario_id": "hyderabad", "operation": "expansion", "additional_beds": 20},
    {"scenario_id": "hyderabad", "operation": "network", "overrides": {"budget": 24}},
])
def test_gateway_returns_actual_solver_output(payload):
    response = http_handler(request(json.dumps(payload), encoded=True), None)
    assert response["statusCode"] == 200
    assert response["headers"]["cache-control"] == "no-store"
    assert untimed(json.loads(response["body"])) == untimed(lambda_handler(payload, None))


@pytest.mark.parametrize("body,status", [
    ("{", 400),
    ("[]", 400),
    ("[" * 2000, 400),
    (" " * 8193, 413),
    ('{"operation":"unsupported"}', 400),
    ('{"scenario":{"synthetic":true}}', 400),
    ('{"operation":"expansion","additional_beds":501}', 400),
    ('{"operation":"expansion","additional_beds":false}', 400),
    ('{"additional_beds":20}', 400),
    ('{"overrides":{"budget":101}}', 400),
    ('{"overrides":{"max_travel_distance_m":10001}}', 400),
    ('{"overrides":{"closed_shelters":["canal-hall","canal-hall"]}}', 400),
    ('{"overrides":{"demand_increases":{"ironwood":501}}}', 400),
    ('{"overrides":{"capacity_increases":{"unknown":5}}}', 400),
    ('{"scenario_id":"../winter_city.json"}', 400),
    ('{"scenario_id":[]}', 400),
    ('{"scenario_id":"hyderabad","overrides":{"closed_shelters":["canal-hall"]}}', 400),
    ('{"overrides":{"demand_increases":{"demo-zone-01":1}}}', 400),
])
def test_gateway_rejects_invalid_or_unbounded_payloads(body, status):
    response = http_handler(request(body), None)
    assert response["statusCode"] == status
    assert set(json.loads(response["body"])) == {"error"}


def test_gateway_rejects_wrong_method_and_content_type():
    assert http_handler(request("{}", method="GET"), None)["statusCode"] == 405
    assert http_handler(request("{}", content_type="text/plain"), None)["statusCode"] == 415
