"""Regenerate the synthetic Hyderabad planning fixture without network access."""

import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from nightreach.geography import great_circle_m, local_m

ORIGIN = (17.425, 78.475)

# Coordinates are hypothetical anchors around Hussain Sagar in WGS84 degrees.
# Demand, capacity and activation cost are simulated. Sites are unnamed in the basemap.
ZONES = [
    (17.4250, 78.4490, 81), (17.4168, 78.4577, 65), (17.4440, 78.4702, 78),
    (17.4450, 78.4873, 57), (17.4350, 78.5005, 104), (17.4231, 78.5040, 89),
    (17.4110, 78.4981, 82), (17.4050, 78.4778, 73), (17.4042, 78.4556, 68),
    (17.4390, 78.4423, 53),
]
SHELTERS = [
    (17.4216, 78.4543, 92, 0), (17.4290, 78.4989, 96, 0),
    (17.4080, 78.4818, 78, 0), (17.4462, 78.4755, 69, 0),
    (17.4415, 78.4528, 84, 7), (17.4122, 78.4519, 91, 8),
    (17.4415, 78.4938, 74, 5), (17.4162, 78.5067, 106, 9),
    (17.4025, 78.4638, 77, 6), (17.4008, 78.4940, 89, 8),
]


def point(id_, lat, lon):
    x, y = local_m(lat, lon, ORIGIN)
    return {"id": id_, "latitude": lat, "longitude": lon, "x_m": x, "y_m": y}


def scenario():
    zones = [
        {**point(f"demo-zone-{index:02}", lat, lon), "demand": demand}
        for index, (lat, lon, demand) in enumerate(ZONES, 1)
    ]
    shelters = [
        {**point(f"demo-site-{letter.lower()}", lat, lon), "capacity": capacity,
         "candidate": bool(cost), "activation_cost": cost}
        for letter, (lat, lon, capacity, cost) in zip("ABCDEFGHIJ", SHELTERS)
    ]
    distances = {
        zone["id"]: {
            site["id"]: great_circle_m(zone["latitude"], zone["longitude"], site["latitude"], site["longitude"])
            for site in shelters
        } for zone in zones
    }
    return {"name": "Hyderabad", "synthetic": True, "distance_model": "great_circle", "budget": 20,
            "max_travel_distance_m": 2300, "zones": zones, "shelters": shelters, "distances_m": distances}


if __name__ == "__main__":
    (ROOT / "nightreach" / "hyderabad.json").write_text(json.dumps(scenario(), indent=2) + "\n", encoding="utf-8")
