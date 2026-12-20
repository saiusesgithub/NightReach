"""Compare a deployed demo scenario with direct local engine calls."""

import argparse
import json
from pathlib import Path
import sys
from time import perf_counter, sleep
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from nightreach.lambda_handler import lambda_handler
from nightreach.scenario import load_scenario_id


def without_timing(value):
    if isinstance(value, list):
        return [without_timing(item) for item in value]
    if isinstance(value, dict):
        return {key: without_timing(item) for key, item in value.items() if key != "solver_runtime_ms"}
    return value


def post(url, body):
    begin = perf_counter()
    request = Request(url, data=body, headers={"Content-Type": "application/json"})
    try:
        response = urlopen(request, timeout=20)
    except HTTPError as error:
        response = error
    with response:
        payload = json.load(response)
        return response.status, payload, round((perf_counter() - begin) * 1000, 1)


def verify(url, scenario_id="frostbridge"):
    scenario = load_scenario_id(scenario_id)
    selector = {"scenario_id": scenario_id} if scenario_id == "hyderabad" else {}
    records = []
    for payload in ({}, {}, {"operation": "resilience"}, {"operation": "expansion", "additional_beds": 20},
                    {"operation": "network"}, {"operation": "network", "overrides": {"budget": 24}},
                    {"operation": "solve", "overrides": {"budget": 13, "closed_shelters": [scenario.shelters[0].id],
                                                         "demand_increases": {scenario.zones[0].id: 16}}}):
        payload = selector | payload
        status, cloud, elapsed = post(url, json.dumps(payload).encode())
        local = lambda_handler(payload, None)
        if status != 200 or without_timing(cloud) != without_timing(local):
            raise RuntimeError(f"Cloud/local mismatch for {payload}: HTTP {status}.")
        operation = payload.get("operation", "solve")
        if operation == "resilience":
            outcome = {"worst_closure": cloud["most_consequential_shelter_id"],
                       "worst_accommodated": cloud["worst_case_accommodated_demand"]}
        elif operation == "network":
            outcome = {name: {
                "normal": option["normal_accommodated"],
                "worst_case": option["worst_case_accommodated"],
                "spending": option["spending"],
            } for name, option in cloud["plans"].items()}
        elif operation == "expansion":
            site = cloud["recommended_shelter_ids"]["normal"]
            best = next(option for option in cloud["options"] if option["shelter_id"] == site)
            outcome = {"recommendations": cloud["recommended_shelter_ids"],
                       "normal_accommodated": best["expanded"]["accommodated_demand"],
                       "worst_accommodated": best["worst_case_accommodated_demand"]}
        else:
            outcome = {"baseline": cloud["baseline"]["accommodated_demand"],
                       "optimized": cloud["optimized"]["accommodated_demand"]}
        records.append({"event": payload, "round_trip_ms": elapsed,
                        "solver_runtime_ms": cloud["solver_runtime_ms"], "outcome": outcome})
        sleep(0.55)

    rejected = []
    for body, expected in ((b"{", 400), (b'{"operation":"other"}', 400),
                           (b'{"operation":"expansion","additional_beds":501}', 400),
                           (b'{"scenario":{"synthetic":true}}', 400), (b" " * 8193, 413)):
        status, cloud, _ = post(url, body)
        if status != expected or set(cloud) != {"error"}:
            raise RuntimeError(f"Unexpected validation response: HTTP {status}.")
        rejected.append({"status": status, "error": cloud["error"]})
        sleep(0.55)
    return {"endpoint": url, "matched_local_runs": records, "invalid_requests": rejected}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("--scenario", choices=("frostbridge", "hyderabad"), default="frostbridge")
    arguments = parser.parse_args()
    print(json.dumps(verify(arguments.url, arguments.scenario), indent=2))
