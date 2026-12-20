"""Bounded public API Gateway HTTP API v2 adapter for the demo scenarios."""

import base64
import binascii
import json
from functools import lru_cache

from .lambda_handler import lambda_handler
from .network_design import MAX_CANDIDATES, MAX_SHELTERS, MAX_ZONES
from .scenario import DEFAULT_SCENARIO_ID, SCENARIO_FILES, load_scenario_id, validate_scenario_id

MAX_BODY_BYTES = 8192
MAX_ADDED_BEDS = 500
OPERATIONS = ("solve", "resilience", "expansion", "network")
NUMBER_LIMITS = {"budget": 100, "max_travel_distance_m": 10_000}
INCREASE_LIMITS = {"demand_increases": 500, "capacity_increases": MAX_ADDED_BEDS}


def _response(status, payload):
    return {
        "statusCode": status,
        "headers": {"content-type": "application/json", "cache-control": "no-store"},
        "body": json.dumps(payload, allow_nan=False, separators=(",", ":")),
    }


@lru_cache(maxsize=len(SCENARIO_FILES))
def _catalog_ids(scenario_id):
    scenario = load_scenario_id(scenario_id)
    if (len(scenario.zones) > MAX_ZONES or len(scenario.shelters) > MAX_SHELTERS
            or sum(shelter.candidate for shelter in scenario.shelters) > MAX_CANDIDATES):
        raise RuntimeError("Bundled scenario exceeds the public workload limits")
    return {zone.id for zone in scenario.zones}, {shelter.id for shelter in scenario.shelters}


def _integer(value, name, maximum):
    if type(value) is not int or not 0 <= value <= maximum:
        raise ValueError(f"{name} must be a whole number from 0 to {maximum}.")


def _validate(payload):
    if not isinstance(payload, dict) or payload.keys() - {"operation", "scenario_id", "overrides", "additional_beds"}:
        raise ValueError("Submit an operation for a bundled demo scenario.")
    operation = payload.get("operation", "solve")
    if operation not in OPERATIONS:
        raise ValueError("operation must be solve, resilience, expansion, or network.")
    if "additional_beds" in payload:
        if operation != "expansion":
            raise ValueError("additional_beds requires the expansion operation.")
        _integer(payload["additional_beds"], "additional_beds", MAX_ADDED_BEDS)

    overrides = payload.get("overrides", {})
    if not isinstance(overrides, dict) or overrides.keys() - (
        NUMBER_LIMITS.keys() | INCREASE_LIMITS.keys() | {"closed_shelters"}
    ):
        raise ValueError("Invalid scenario overrides.")
    for field, maximum in NUMBER_LIMITS.items():
        if field in overrides:
            _integer(overrides[field], field, maximum)

    scenario_id = validate_scenario_id(payload.get("scenario_id", DEFAULT_SCENARIO_ID))
    zones, shelters = _catalog_ids(scenario_id)
    if "closed_shelters" in overrides:
        closures = overrides["closed_shelters"]
        if (not isinstance(closures, list) or len(closures) > MAX_SHELTERS
                or any(not isinstance(site, str) or site not in shelters for site in closures)
                or len(set(closures)) != len(closures)):
            raise ValueError("closed_shelters must list unique shelter IDs from the selected scenario.")
    for field, ids in (("demand_increases", zones), ("capacity_increases", shelters)):
        if field in overrides:
            increases = overrides[field]
            if not isinstance(increases, dict) or increases.keys() - ids:
                raise ValueError(f"Invalid IDs from the selected scenario in {field}.")
            for increase in increases.values():
                _integer(increase, field, INCREASE_LIMITS[field])
    return operation


def http_handler(event, context):
    """Accept the same solve request as the local gateway with public workload bounds."""
    http = event.get("requestContext", {}).get("http", {})
    if http.get("method") != "POST":
        return _response(405, {"error": "Use POST /api/solve."})
    headers = {key.lower(): value for key, value in (event.get("headers") or {}).items()}
    if headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/json":
        return _response(415, {"error": "Send application/json."})
    body = event.get("body")
    if not isinstance(body, str):
        return _response(400, {"error": "A JSON body is required."})
    encoded = event.get("isBase64Encoded") is True
    if len(body) > (4 * ((MAX_BODY_BYTES + 2) // 3) if encoded else MAX_BODY_BYTES):
        return _response(413, {"error": "The request exceeds 8 KiB."})

    try:
        raw = base64.b64decode(body, validate=True) if encoded else body.encode("utf-8")
        if len(raw) > MAX_BODY_BYTES:
            return _response(413, {"error": "The request exceeds 8 KiB."})
        payload = json.loads(raw.decode("utf-8"))
    except (UnicodeError, ValueError, binascii.Error, RecursionError):
        return _response(400, {"error": "Malformed JSON request."})

    request_id = getattr(context, "aws_request_id", None)
    try:
        operation = _validate(payload)
    except ValueError as error:
        return _response(400, {"error": str(error)})
    except Exception:
        print(json.dumps({"event": "catalog_error", "request_id": request_id}))
        return _response(500, {"error": "The solver could not complete the request."})

    try:
        result = lambda_handler(payload, context)
        print(json.dumps({"event": "solve_complete", "operation": operation, "request_id": request_id}))
        return _response(200, result)
    except Exception:
        print(json.dumps({"event": "solve_error", "operation": operation, "request_id": request_id}))
        return _response(500, {"error": "The solver could not complete the request."})
