import json
import random
import subprocess
import sys
from collections import Counter
from dataclasses import replace
from itertools import product
from pathlib import Path

import pytest

from nightreach.lambda_handler import lambda_handler
from nightreach.report import compare
from nightreach.scenario import Scenario, Shelter, Zone, apply_overrides, load_scenario
from nightreach.solver import nearest_first, optimize


ROOT = Path(__file__).resolve().parents[1]


def tiny_scenario(demands, shelters, distances, *, budget=0, limit=10):
    return Scenario(
        name="Synthetic test",
        zones=tuple(Zone(id_, count, 0, 0) for id_, count in demands.items()),
        shelters=tuple(shelters),
        distances_m=distances,
        budget=budget,
        max_travel_distance_m=limit,
    )


def plan_score(plan):
    return (
        -plan.accommodated, plan.total_travel, plan.spending,
        len(plan.activated_shelters), plan.activated_shelters,
    )


def exhaustive_assignment_score(scenario):
    """Independently enumerate individual choices and infer activation from use."""
    shelters = {shelter.id: shelter for shelter in scenario.shelters}
    people = [zone.id for zone in scenario.zones for _ in range(zone.demand)]
    options = []
    for zone in people:
        options.append([None] + [
            id_ for id_, distance in scenario.distances_m[zone].items()
            if not shelters[id_].closed
            and distance is not None and distance <= scenario.max_travel_distance_m
        ])

    best = (0, 0, 0, 0, ())
    for assignment in product(*options):
        counts = Counter(id_ for id_ in assignment if id_ is not None)
        if any(count > shelters[id_].capacity for id_, count in counts.items()):
            continue
        activated = tuple(sorted(id_ for id_ in counts if shelters[id_].candidate))
        spending = sum(shelters[id_].activation_cost for id_ in activated)
        if spending > scenario.budget:
            continue
        travel = sum(
            scenario.distances_m[zone][id_]
            for zone, id_ in zip(people, assignment)
            if id_ is not None
        )
        best = min(best, (-sum(counts.values()), travel, spending, len(activated), activated))
    return best


def assert_valid(scenario, result):
    zones = {zone.id: zone for zone in scenario.zones}
    shelters = {shelter.id: shelter for shelter in scenario.shelters}
    by_zone = Counter()
    by_shelter = Counter()
    for flow in result["flows"]:
        zone_id, shelter_id = flow["zone_id"], flow["shelter_id"]
        assert flow["people"] > 0 and type(flow["people"]) is int
        assert not shelters[shelter_id].closed
        assert shelter_id in result["active_shelters"]
        assert flow["distance_m"] == scenario.distances_m[zone_id][shelter_id]
        assert flow["distance_m"] <= scenario.max_travel_distance_m
        by_zone[zone_id] += flow["people"]
        by_shelter[shelter_id] += flow["people"]

    for zone in result["zones"]:
        assert zone["allocated"] == by_zone[zone["zone_id"]] <= zones[zone["zone_id"]].demand
        assert zone["demand"] == zones[zone["zone_id"]].demand
        assert zone["unmet_demand"] == zone["demand"] - zone["allocated"]
    for entry in result["shelter_utilization"]:
        shelter = shelters[entry["shelter_id"]]
        assert entry["capacity"] == shelter.capacity
        assert entry["allocated"] == by_shelter[shelter.id] <= shelter.capacity
        if shelter.closed or not entry["active"]:
            assert entry["allocated"] == 0

    activated = result["activated_shelters"]
    assert set(result["active_shelters"]) == set(activated) | {
        shelter.id for shelter in shelters.values() if not shelter.candidate and not shelter.closed
    }
    assert all(shelters[id_].candidate and not shelters[id_].closed for id_ in activated)
    assert result["spending"] == sum(shelters[id_].activation_cost for id_ in activated)
    assert result["spending"] <= scenario.budget
    assert result["remaining_budget"] == scenario.budget - result["spending"]
    assert result["total_demand"] == sum(zone.demand for zone in zones.values())
    assert result["accommodated_demand"] == sum(by_zone.values()) == sum(by_shelter.values())
    assert result["unmet_demand"] == sum(zone["unmet_demand"] for zone in result["zones"])
    assert result["accommodated_demand"] + result["unmet_demand"] == result["total_demand"]
    assert result["total_travel_person_m"] == sum(
        flow["distance_m"] * flow["people"] for flow in result["flows"]
    )


@pytest.mark.parametrize("overrides", [
    {},
    {"budget": 0},
    {"budget": 30},
    {"max_travel_distance_m": 0},
    {"closed_shelters": ["east-library", "mill-school"]},
    {"demand_increases": {"ironwood": 35, "canal-works": 20}},
    {"capacity_increases": {"canal-hall": 75, "mill-school": 40}},
    json.loads((ROOT / "examples/what-if.json").read_text(encoding="utf-8")),
])
def test_synthetic_scenarios_respect_all_constraints(overrides):
    scenario = apply_overrides(load_scenario(), **overrides)
    result = compare(scenario)
    assert result["synthetic"] is True
    assert all(value >= 0 for value in result["solver_runtime_ms"].values())
    assert_valid(scenario, result["baseline"])
    assert_valid(scenario, result["optimized"])
    assert result["optimized"]["accommodated_demand"] >= result["baseline"]["accommodated_demand"]


def test_negative_residual_edge_can_reroute_a_nearest_assignment():
    scenario = tiny_scenario(
        {"flexible": 1, "restricted": 1},
        [Shelter("near", 1, 0, 0), Shelter("alternate", 1, 0, 0)],
        {"flexible": {"near": 1, "alternate": 3}, "restricted": {"near": 2, "alternate": None}},
    )

    assert nearest_first(scenario).accommodated == 1
    plan = optimize(scenario)
    assert plan.accommodated == 2
    assert plan.total_travel == 5
    assert {(flow.zone_id, flow.shelter_id) for flow in plan.flows} == {
        ("flexible", "alternate"), ("restricted", "near"),
    }


def test_minimizes_travel_when_both_strategies_cover_everyone():
    scenario = tiny_scenario(
        {"a": 1, "b": 1},
        [Shelter("x", 1, 0, 0), Shelter("y", 1, 0, 0)],
        {"a": {"x": 1, "y": 2}, "b": {"x": 2, "y": 10}},
    )
    baseline = nearest_first(scenario)
    optimized = optimize(scenario)
    assert baseline.accommodated == optimized.accommodated == 2
    assert baseline.total_travel == 11
    assert optimized.total_travel == 4


def test_activation_accounts_for_reach_and_coverage_before_travel():
    scenario = tiny_scenario(
        {"a": 2, "b": 2},
        [
            Shelter("existing", 2, 0, 0),
            Shelter("large", 6, 0, 0, candidate=True, activation_cost=2),
            Shelter("reachable", 2, 0, 0, candidate=True, activation_cost=2),
        ],
        {"a": {"existing": 0, "large": 1, "reachable": None},
         "b": {"existing": None, "large": 11, "reachable": 10}},
        budget=2,
    )
    baseline = nearest_first(scenario)
    optimized = optimize(scenario)
    assert baseline.activated_shelters == ("large",)
    assert baseline.accommodated == 2
    assert optimized.activated_shelters == ("reachable",)
    assert optimized.accommodated == 4
    assert optimized.total_travel == 20


def test_tie_breaks_by_spending_then_activation_count_then_id():
    scenario = tiny_scenario(
        {"a": 1},
        [
            Shelter("a-paid", 1, 0, 0, candidate=True, activation_cost=1),
            Shelter("b-free", 1, 0, 0, candidate=True),
            Shelter("c-free", 1, 0, 0, candidate=True),
        ],
        {"a": {"a-paid": 2, "b-free": 2, "c-free": 2}},
        budget=1,
    )
    assert optimize(scenario).activated_shelters == ("b-free",)


@pytest.mark.parametrize("demands, expected", [({}, 0), ({"a": 0}, 0), ({"a": 4}, 1)])
def test_empty_demand_and_insufficient_capacity(demands, expected):
    scenario = tiny_scenario(
        demands,
        [Shelter("one-bed", 1, 0, 0), Shelter("free", 0, 0, 0, candidate=True)],
        {id_: {"one-bed": 0, "free": 0} for id_ in demands},
    )
    result = compare(scenario)["optimized"]
    assert_valid(scenario, result)
    assert result["accommodated_demand"] == expected
    assert result["coverage_pct"] == (25.0 if expected else 100.0)
    assert result["average_travel_m"] == result["max_travel_m"] == (0 if expected else None)
    assert result["activated_shelters"] == []
    if expected:
        assert result["worst_served_zone"] == {"zone_id": "a", "demand": 4,
                                               "allocated": 1, "unmet_demand": 3}
    else:
        assert result["worst_served_zone"] is None


def test_no_open_shelters():
    scenario = tiny_scenario(
        {"a": 1}, [Shelter("closed", 5, 0, 0, closed=True)], {"a": {"closed": 0}},
    )
    result = compare(scenario)["optimized"]
    assert_valid(scenario, result)
    assert result["accommodated_demand"] == 0
    assert result["unmet_demand"] == 1


@pytest.mark.parametrize("seed", range(24))
def test_optimum_matches_independent_exhaustive_search(seed):
    rng = random.Random(seed)
    shelters = [
        Shelter(f"s{i}", rng.randrange(4), 0, 0, candidate=i > 0,
                activation_cost=rng.randrange(4) if i else 0, closed=rng.random() < 0.15)
        for i in range(4)
    ]
    demands = {id_: rng.randrange(3) for id_ in ("a", "b", "c")}
    distances = {
        zone: {shelter.id: rng.choice([None, 0, 1, 1, 3, 5]) for shelter in shelters}
        for zone in demands
    }
    scenario = tiny_scenario(demands, shelters, distances, budget=rng.randrange(5), limit=3)
    plan = optimize(scenario)
    assert plan_score(plan) == exhaustive_assignment_score(scenario)
    assert plan.accommodated >= nearest_first(scenario).accommodated


def test_determinism_including_permuted_input_order():
    scenario = load_scenario()
    reordered = replace(scenario, zones=scenario.zones[::-1], shelters=scenario.shelters[::-1])
    for solver in (nearest_first, optimize):
        assert solver(scenario) == solver(scenario) == solver(reordered)


def test_each_override_recomputes_results_and_preserves_original_inputs():
    scenario = tiny_scenario(
        {"a": 3, "b": 1},
        [Shelter("existing", 2, 0, 0), Shelter("other", 2, 0, 0, candidate=True, activation_cost=1)],
        {"a": {"existing": 0, "other": 1}, "b": {"existing": 3, "other": 4}},
    )
    assert optimize(scenario).accommodated == 2
    assert optimize(apply_overrides(scenario, budget=1)).accommodated == 4
    assert optimize(apply_overrides(scenario, closed_shelters=["existing"])).accommodated == 0
    assert optimize(apply_overrides(scenario, capacity_increases={"existing": 2})).accommodated == 4
    assert optimize(apply_overrides(scenario, budget=1, max_travel_distance_m=0)).accommodated == 2
    result = compare(apply_overrides(scenario, demand_increases={"a": 1, "b": 2}))["optimized"]
    assert result["total_demand"] == 7
    assert result["unmet_demand"] == 5
    assert scenario.budget == 0
    assert scenario.zones[0].demand == 3
    assert scenario.shelters[0].capacity == 2 and not scenario.shelters[0].closed


@pytest.mark.parametrize("overrides", [
    {"budget": -1},
    {"max_travel_distance_m": 1.5},
    {"closed_shelters": ["unknown"]},
    {"demand_increases": {"missing": 2}},
    {"capacity_increases": {"birch-school": -1}},
])
def test_rejects_invalid_overrides(overrides):
    with pytest.raises(ValueError):
        apply_overrides(load_scenario(), **overrides)


def test_cli_and_lambda_direct_invocation(tmp_path):
    scenario_path = ROOT / "nightreach/winter_city.json"
    overrides_path = ROOT / "examples/what-if.json"
    event = {
        "scenario": json.loads(scenario_path.read_text(encoding="utf-8")),
        "overrides": json.loads(overrides_path.read_text(encoding="utf-8")),
    }
    output = tmp_path / "result.json"
    subprocess.run(
        [sys.executable, "-m", "nightreach", "--scenario", str(scenario_path),
         "--overrides", str(overrides_path), "--output", str(output)],
        cwd=ROOT, check=True, capture_output=True, text=True,
    )
    cli_result = json.loads(output.read_text(encoding="utf-8"))
    lambda_result = lambda_handler(event, None)
    del cli_result["solver_runtime_ms"]
    del lambda_result["solver_runtime_ms"]
    assert cli_result == lambda_result
    assert lambda_result["optimized"]["total_demand"] == 748
    assert lambda_handler({}, None)["scenario"] == "Frostbridge"
