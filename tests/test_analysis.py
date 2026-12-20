from copy import deepcopy

import pytest

from nightreach.analysis import analyze_expansion, audit_resilience
from nightreach.scenario import Scenario, Shelter, Zone, apply_overrides, load_scenario


def independent_network():
    # The two zones cannot reach the other shelter. Each answer can be counted by hand.
    return Scenario(
        "Independent test", (Zone("alpha", 6, 0, 0), Zone("beta", 3, 0, 0)),
        (Shelter("a", 4, 0, 0), Shelter("b", 2, 0, 0)),
        {"alpha": {"a": 100, "b": None}, "beta": {"a": None, "b": 200}}, 0, 200,
    )


def test_audit_identifies_largest_loss_and_affected_zone():
    audit = audit_resilience(independent_network())
    assert audit["normal"]["accommodated_demand"] == 6
    assert audit["most_consequential_shelter_id"] == "a"
    assert audit["worst_case_accommodated_demand"] == 2
    assert audit["worst_case_coverage_pct"] == 22.22
    assert audit["average_coverage_pct"] == 33.33
    assert audit["scenarios_evaluated"] == 2
    first, second = audit["failures"]
    assert [first["additional_unmet_demand"], second["additional_unmet_demand"]] == [4, 2]
    assert first["coverage_loss_pp"] == 44.44
    assert first["average_travel_change_m"] == 66.67
    assert first["affected_zones"] == [{
        "zone_id": "alpha", "normal_allocated": 4, "disrupted_allocated": 0,
        "additional_unmet_demand": 4,
    }]


def test_closure_leaves_activation_spending_committed_and_never_opens_replacement():
    scenario = Scenario(
        "Backup", (Zone("zone", 5, 0, 0),),
        (
            Shelter("preferred", 5, 0, 0, candidate=True, activation_cost=1),
            Shelter("replacement", 5, 0, 0, candidate=True, activation_cost=1),
        ),
        {"zone": {"preferred": 1, "replacement": 2}}, 1, 2,
    )
    result = audit_resilience(scenario)
    assert result["normal"]["activated_shelters"] == ["preferred"]
    assert [item["shelter_id"] for item in result["failures"]] == ["preferred"]
    disrupted = result["failures"][0]["disrupted"]
    assert disrupted["accommodated_demand"] == 0
    assert disrupted["active_shelters"] == []
    assert disrupted["flows"] == []
    assert disrupted["spending"] == 1 and disrupted["remaining_budget"] == 0
    assert result["failures"][0]["average_travel_change_m"] is None


def test_zone_rerouting_is_affected_even_if_everyone_remains_accommodated():
    scenario = Scenario(
        "Reallocation", (Zone("zone", 2, 0, 0),),
        (Shelter("near", 2, 0, 0), Shelter("far", 2, 0, 0)),
        {"zone": {"near": 1, "far": 3}}, 0, 3,
    )
    failures = {item["shelter_id"]: item for item in audit_resilience(scenario)["failures"]}
    assert failures["near"]["affected_zones"][0]["additional_unmet_demand"] == 0
    assert failures["near"]["disrupted"]["flows"][0]["shelter_id"] == "far"
    assert failures["far"]["affected_zones"] == []


def test_independent_expansion_recommendations_and_common_failures():
    result = analyze_expansion(independent_network(), 2)
    assert result["recommended_shelter_ids"] == {"normal": "a", "resilience": "b"}
    assert result["rankings"] == {"normal": ["a", "b"], "resilience": ["b", "a"]}
    assert result["failure_shelter_ids"] == ["a", "b"]
    assert result["normal_failure_accommodated_demand"] == {"a": 2, "b": 4}
    assert result["normal_worst_case_accommodated_demand"] == 2
    a, b = result["options"]
    assert [a["additional_accommodated_demand"], b["additional_accommodated_demand"]] == [2, 1]
    assert a["failure_accommodated_demand"] == {"a": 2, "b": 6}
    assert b["failure_accommodated_demand"] == {"a": 3, "b": 4}
    assert b["worst_case_coverage_gain_pp"] == 11.11


def test_travel_breaks_a_tie_in_accommodation():
    scenario = Scenario(
        "Travel", (Zone("zone", 2, 0, 0),),
        (Shelter("near", 1, 0, 0), Shelter("far", 1, 0, 0)),
        {"zone": {"near": 1, "far": 3}}, 0, 3,
    )
    result = analyze_expansion(scenario, 1)
    assert result["rankings"]["normal"] == ["near", "far"]
    assert result["recommended_shelter_ids"]["normal"] == "near"
    assert result["options"][0]["additional_accommodated_demand"] == 0
    assert result["options"][0]["total_travel_change_person_m"] == -2


def test_full_network_preserves_input_and_excludes_closed_shelter_from_every_trial():
    scenario = apply_overrides(load_scenario(), closed_shelters=["canal-hall"])
    original = deepcopy(scenario)
    audit = audit_resilience(scenario)
    expansion = analyze_expansion(scenario, 20)
    assert scenario == original
    operating = set(audit["normal"]["active_shelters"])
    assert "canal-hall" not in operating
    assert set(expansion["failure_shelter_ids"]) == operating
    assert len(audit["failures"]) == len(expansion["options"]) == len(operating)
    assert {trial["shelter_id"] for trial in audit["failures"]} == operating
    assert {option["shelter_id"] for option in expansion["options"]} == operating
    for trial in audit["failures"]:
        closed = {"canal-hall", trial["shelter_id"]}
        assert set(trial["disrupted"]["active_shelters"]) == operating - closed
        assert not any(flow["shelter_id"] in closed for flow in trial["disrupted"]["flows"])
        for site in trial["disrupted"]["shelter_utilization"]:
            if site["shelter_id"] in closed:
                assert site["closed"] and not site["active"] and site["allocated"] == 0
    for option in expansion["options"]:
        assert set(option["expanded"]["active_shelters"]) == operating
        assert option["expanded"]["accommodated_demand"] >= audit["normal"]["accommodated_demand"]
        assert option["additional_accommodated_demand"] <= 20
        assert set(option["failure_accommodated_demand"]) == operating
        for id_, count in option["failure_accommodated_demand"].items():
            assert count >= expansion["normal_failure_accommodated_demand"][id_]
        assert (option["failure_accommodated_demand"][option["shelter_id"]]
                == expansion["normal_failure_accommodated_demand"][option["shelter_id"]])


@pytest.mark.parametrize("demand, closed, distance, beds", [
    (0, False, 0, 20),
    (3, True, 0, 20),
    (3, False, None, 20),
    (3, False, 0, 0),
])
def test_no_feasible_expansion_improvement(demand, closed, distance, beds):
    scenario = Scenario(
        "Edge", (Zone("zone", demand, 0, 0),), (Shelter("site", 1, 0, 0, closed=closed),),
        {"zone": {"site": distance}}, 0, 0,
    )
    audit = audit_resilience(scenario)
    result = analyze_expansion(scenario, beds)
    assert result["recommended_shelter_ids"] == {"normal": None, "resilience": None}
    if closed:
        assert audit["scenarios_evaluated"] == 0
        assert audit["worst_case_coverage_pct"] is None
        assert audit["average_coverage_pct"] is None
        assert result["options"] == []
        assert result["normal_worst_case_coverage_pct"] is None
    elif not demand:
        assert audit["worst_case_coverage_pct"] == 100
        assert result["options"][0]["worst_case_coverage_pct"] == 100
