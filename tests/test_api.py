import http.client
import json
from http.server import ThreadingHTTPServer
from threading import Thread

import pytest

from nightreach.api import SolverHandler
from nightreach.lambda_handler import lambda_handler


@pytest.fixture
def client():
    with ThreadingHTTPServer(("127.0.0.1", 0), SolverHandler) as server:
        worker = Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        worker.start()
        connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)
        try:
            yield connection
        finally:
            connection.close()
            server.shutdown()
            worker.join(timeout=5)


def post(client, event):
    client.request("POST", "/api/solve", json.dumps(event), {"Content-Type": "application/json"})
    response = client.getresponse()
    assert response.getheader("Cache-Control") == "no-store"
    return response.status, json.loads(response.read())


def without_timing(result):
    return {key: value for key, value in result.items() if key != "solver_runtime_ms"}


def test_default_http_result_matches_direct_engine(client):
    status, result = post(client, {})
    assert status == 200
    assert result["synthetic"] is True
    assert without_timing(result) == without_timing(lambda_handler({}, None))


def test_budget_changes_actual_available_facilities(client):
    status, default = post(client, {})
    assert status == 200
    status, changed = post(client, {"overrides": {"budget": 0}})
    assert status == 200
    assert changed["budget"] == changed["optimized"]["spending"] == 0
    assert not changed["optimized"]["activated_shelters"]
    assert changed["optimized"]["accommodated_demand"] < default["optimized"]["accommodated_demand"]


def test_http_runs_combined_closure_demand_capacity_and_distance_changes(client):
    event = {"overrides": {
        "budget": 17,
        "max_travel_distance_m": 2000,
        "closed_shelters": ["canal-hall"],
        "demand_increases": {"ironwood": 20},
        "capacity_increases": {"birch-school": 24},
    }}
    status, result = post(client, event)
    assert status == 200
    assert without_timing(result) == without_timing(lambda_handler(event, None))
    for plan in (result["baseline"], result["optimized"]):
        shelters = {entry["shelter_id"]: entry for entry in plan["shelter_utilization"]}
        assert shelters["canal-hall"]["closed"] and shelters["canal-hall"]["allocated"] == 0
        assert shelters["birch-school"]["capacity"] == 107
        ironwood = next(zone for zone in plan["zones"] if zone["zone_id"] == "ironwood")
        assert ironwood["demand"] == 89
        assert all(flow["distance_m"] <= 2000 for flow in plan["flows"])


def test_http_reports_invalid_scenario_input(client):
    status, result = post(client, {"overrides": {"closed_shelters": ["unknown"]}})
    assert status == 400
    assert "unknown shelter IDs" in result["error"]


def test_http_reports_malformed_json(client):
    client.request("POST", "/api/solve", "{", {"Content-Type": "application/json"})
    response = client.getresponse()
    assert response.status == 400
    assert "error" in json.loads(response.read())


def test_http_health(client):
    client.request("GET", "/health")
    response = client.getresponse()
    assert response.status == 200
    assert json.loads(response.read()) == {"status": "ok"}


def _without_analysis_timings(value):
    if isinstance(value, list):
        return [_without_analysis_timings(item) for item in value]
    if isinstance(value, dict):
        return {key: _without_analysis_timings(item) for key, item in value.items()
                if key != "solver_runtime_ms"}
    return value


@pytest.mark.parametrize("event", [
    {"operation": "resilience", "overrides": {"closed_shelters": ["canal-hall"]}},
    {"operation": "expansion", "additional_beds": 12, "overrides": {"budget": 0}},
])
def test_http_analysis_operations_match_direct_lambda_invocation(client, event):
    status, result = post(client, event)
    assert status == 200
    assert result["operation"] == event["operation"]
    assert _without_analysis_timings(result) == _without_analysis_timings(lambda_handler(event, None))


@pytest.mark.parametrize("event", [
    {"operation": "unknown"},
    {"operation": "expansion", "additional_beds": -1},
    {"operation": "expansion", "additional_beds": 1.5},
    {"operation": "expansion", "additional_beds": False},
    {"operation": "resilience", "additional_beds": 3},
])
def test_http_rejects_invalid_analysis_events(client, event):
    status, result = post(client, event)
    assert status == 400
    assert result["error"]
