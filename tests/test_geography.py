from dataclasses import replace

import pytest

from nightreach.geography import great_circle_m, local_m
from nightreach.lambda_handler import lambda_handler
from nightreach.scenario import load_scenario, load_scenario_id


def test_geographic_distances_and_local_coordinate_direction():
    assert great_circle_m(17.42, 78.48, 17.42, 78.48) == 0
    assert great_circle_m(0, 0, 0, 1) == 111_195
    assert great_circle_m(0, 179.5, 0, -179.5) == 111_195
    assert great_circle_m(17.42, 78.48, 17.41, 78.47) == great_circle_m(17.41, 78.47, 17.42, 78.48)
    east, north = local_m(17.41, 78.49, (17.42, 78.48))
    assert 1_000 < east < 1_100
    assert -1_200 < north < -1_100


@pytest.mark.parametrize("point", [(91, 0), (0, -181), (True, 78), (float("nan"), 78), (17, float("inf"))])
def test_invalid_wgs84_coordinates_are_rejected(point):
    with pytest.raises(ValueError, match="WGS84"):
        great_circle_m(*point, 17.42, 78.48)


def test_fixtures_distinguish_geographic_and_legacy_matrices():
    frostbridge = load_scenario()
    hyderabad = load_scenario_id("hyderabad")
    assert frostbridge == load_scenario_id("frostbridge")
    assert frostbridge.distance_model == "provided"
    assert hyderabad.distance_model == "great_circle"
    assert all(site.id.startswith("demo-site-") for site in hyderabad.shelters)
    assert all(zone.id.startswith("demo-zone-") for zone in hyderabad.zones)
    matrix = {key: row.copy() for key, row in hyderabad.distances_m.items()}
    matrix[hyderabad.zones[0].id][hyderabad.shelters[0].id] += 1
    with pytest.raises(ValueError, match="does not match"):
        replace(hyderabad, distances_m=matrix)


def test_baseline_and_optimized_flows_use_the_same_geographic_matrix():
    scenario = load_scenario_id("hyderabad")
    result = lambda_handler({"scenario_id": "hyderabad"}, None)
    zones = {zone.id: zone for zone in scenario.zones}
    sites = {site.id: site for site in scenario.shelters}
    for strategy in ("baseline", "optimized"):
        assert result[strategy]["flows"]
        for flow in result[strategy]["flows"]:
            zone = zones[flow["zone_id"]]
            site = sites[flow["shelter_id"]]
            expected = great_circle_m(zone.latitude, zone.longitude, site.latitude, site.longitude)
            assert flow["distance_m"] == expected <= scenario.max_travel_distance_m
