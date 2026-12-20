"""Independent checks for the objective order and the budget frontier."""

from dataclasses import replace

import pytest

from nightreach.network_design import design_network
from nightreach.scenario import Scenario, Shelter, Zone, apply_overrides, load_scenario
from nightreach.solver import allocate_fixed, accommodated_fixed, feasible_configurations, optimize


@pytest.fixture()
def tradeoff():
    # One large opening maximizes normal capacity. Two smaller openings
    # sacrifice that capacity for a better outcome after losing either one.
    return Scenario(
        name="Synthetic trade-off fixture",
        zones=(Zone("zone", 20, 0, 0),),
        shelters=(
            Shelter("base", 1, 0, 0),
            Shelter("large", 12, 1, 0, candidate=True, activation_cost=2),
            Shelter("small-a", 5, 2, 0, candidate=True, activation_cost=1),
            Shelter("small-b", 5, 3, 0, candidate=True, activation_cost=1),
        ),
        distances_m={"zone": {"base": 0, "large": 1, "small-a": 2, "small-b": 3}},
        budget=2,
        max_travel_distance_m=3,
    )


def test_resilience_prioritizes_worst_case_and_preserves_committed_cost(tradeoff):
    report = design_network(tradeoff)
    coverage = report["plans"]["coverage_first"]
    resilient = report["plans"]["resilience_first"]
    assert coverage["activated_shelters"] == ["large"]
    assert resilient["activated_shelters"] == ["small-a", "small-b"]
    assert (coverage["normal_accommodated"], coverage["worst_case_accommodated"]) == (13, 1)
    assert (resilient["normal_accommodated"], resilient["worst_case_accommodated"]) == (11, 6)
    assert resilient["critical_shelter_id"] == "small-a"
    assert resilient["normal"]["spending"] == resilient["disrupted"]["spending"] == 2
    assert resilient["disrupted"]["active_shelters"] == ["base", "small-b"]
    assert resilient["disrupted"]["accommodated_demand"] == 6


def test_identical_constraints_and_no_mutation(tradeoff):
    changed = apply_overrides(tradeoff, closed_shelters=["small-b"], max_travel_distance_m=1)
    report = design_network(changed)
    for option in report["plans"].values():
        plan = option["normal"]
        assert "small-b" not in plan["active_shelters"]
        assert all(flow["distance_m"] <= 1 for flow in plan["flows"])
        assert plan["spending"] <= changed.budget
        assert plan["total_demand"] == 20
    assert [(s.id, s.closed) for s in tradeoff.shelters] == [
        ("base", False), ("large", False), ("small-a", False), ("small-b", False)]
    assert changed.max_travel_distance_m == 1
    assert changed.distances_m == tradeoff.distances_m


def test_frontier_and_deterministic_ties(tradeoff):
    symmetric = replace(tradeoff, distances_m={"zone": dict(tradeoff.distances_m["zone"], **{"small-b": 2})})
    report = design_network(symmetric)
    points = report["frontier"]
    reordered = replace(symmetric, shelters=symmetric.shelters[::-1])
    assert report["plans"] == design_network(reordered)["plans"]
    assert [point["budget"] for point in points] == [0, 1, 2]
    assert points[1]["coverage_first"]["activated_shelters"] == ["small-a"]
    assert points[1]["resilience_first"]["activated_shelters"] == ["small-a"]
    assert points[2]["resilience_first"]["worst_case_gain_people"] == 5
    assert points[0]["coverage_first"]["normal_gain_people"] is None


def test_budget_frontier_reuses_evaluations_and_capacity_matches_min_cost():
    scenario = apply_overrides(load_scenario(), budget=100, max_travel_distance_m=10_000)
    result = design_network(scenario)
    points = result["frontier"]
    assert len(points) <= 11 and points[0]["budget"] == 0 and points[-1]["budget"] == 100
    assert result["evaluated_configurations"] == 64
    assert result["additional_failure_solves"] <= 64 * 4
    prior = None
    for point in points:
        for name in ("coverage_first", "resilience_first"):
            option = point[name]
            assert option["spending"] <= point["budget"]
            if prior:
                assert option["normal_gain_people"] == option["normal_accommodated"] - prior[name]["normal_accommodated"]
        if prior:
            assert point["coverage_first"]["normal_accommodated"] >= prior["coverage_first"]["normal_accommodated"]
            assert point["resilience_first"]["worst_case_accommodated"] >= prior["resilience_first"]["worst_case_accommodated"]
        prior = point
    for active in feasible_configurations(scenario):
        assert accommodated_fixed(scenario, active) == allocate_fixed(scenario, active).accommodated
    assert result["plans"]["coverage_first"]["total_travel_person_m"] == optimize(scenario).total_travel


def test_normal_secondary_then_travel_and_spending_break_ties(tradeoff):
    # The empty network and each one-opening configuration have zero after a failure.
    scenario = replace(tradeoff, shelters=tuple(
        replace(site, closed=True) if site.id == "base" else replace(site, capacity=12)
        for site in tradeoff.shelters
    ), budget=2, distances_m={"zone": {"base": 0, "large": 1, "small-a": 1, "small-b": 1}})
    # With small-b removed, every configuration fails completely when its sole site closes.
    scenario = apply_overrides(scenario, closed_shelters=["small-b"])
    result = design_network(scenario)["plans"]["resilience_first"]
    assert result["activated_shelters"] == ["small-a"]
    assert result["worst_case_accommodated"] == 0
    assert result["normal_accommodated"] == 12
    shorter_large = replace(scenario, distances_m={"zone": {"base": 0, "large": 0, "small-a": 1, "small-b": 1}})
    assert design_network(shorter_large)["plans"]["resilience_first"]["activated_shelters"] == ["large"]


def test_rejects_unbounded_configuration_work(tradeoff):
    zones = tuple(Zone(str(i), 0, 0, 0) for i in range(11))
    scenario = replace(tradeoff, zones=zones,
                       distances_m={zone.id: tradeoff.distances_m["zone"] for zone in zones})
    with pytest.raises(ValueError, match="at most"):
        design_network(scenario)
