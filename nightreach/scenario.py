"""Scenario models, JSON loading, and what-if changes."""

import json
from dataclasses import dataclass, replace
from pathlib import Path

from .geography import great_circle_m, validate_point

SCENARIO_FILES = {"frostbridge": "winter_city.json", "hyderabad": "hyderabad.json"}
DEFAULT_SCENARIO_ID = "frostbridge"


def nonnegative_integer(value: int, name: str) -> None:
    if type(value) is not int or value < 0:
        raise ValueError(f"{name} must be a nonnegative integer")


@dataclass(frozen=True)
class Zone:
    id: str
    demand: int
    x_m: int
    y_m: int
    latitude: float | None = None
    longitude: float | None = None


@dataclass(frozen=True)
class Shelter:
    id: str
    capacity: int
    x_m: int
    y_m: int
    candidate: bool = False
    activation_cost: int = 0
    closed: bool = False
    latitude: float | None = None
    longitude: float | None = None


@dataclass(frozen=True)
class Scenario:
    name: str
    zones: tuple[Zone, ...]
    shelters: tuple[Shelter, ...]
    distances_m: dict[str, dict[str, int | None]]
    budget: int
    max_travel_distance_m: int
    distance_model: str = "provided"

    def __post_init__(self) -> None:
        nonnegative_integer(self.budget, "budget")
        nonnegative_integer(self.max_travel_distance_m, "max_travel_distance_m")
        if self.distance_model not in ("provided", "great_circle"):
            raise ValueError("unsupported distance model")
        for records in (self.zones, self.shelters):
            ids = [record.id for record in records]
            if any(not isinstance(id_, str) or not id_ for id_ in ids):
                raise ValueError("zone and shelter IDs must be nonempty strings")
            if len(set(ids)) != len(ids):
                raise ValueError("zone IDs and shelter IDs must each be unique")
            if any(type(record.x_m) is not int or type(record.y_m) is not int
                   for record in records):
                raise ValueError("coordinates must be integer meters")
            for record in records:
                if self.distance_model == "great_circle":
                    validate_point(record.latitude, record.longitude)
                elif record.latitude is not None or record.longitude is not None:
                    raise ValueError("geographic coordinates require the great-circle distance model")

        if set(self.distances_m) != {zone.id for zone in self.zones}:
            raise ValueError("distance matrix must have a row for each zone")
        shelter_ids = {shelter.id for shelter in self.shelters}
        sites = {shelter.id: shelter for shelter in self.shelters}
        for zone in self.zones:
            nonnegative_integer(zone.demand, f"{zone.id} demand")
            row = self.distances_m[zone.id]
            if set(row) != shelter_ids:
                raise ValueError(f"{zone.id} needs a distance entry for each shelter")
            for shelter_id, distance in row.items():
                if distance is not None:
                    nonnegative_integer(distance, "travel distance")
                if self.distance_model == "great_circle":
                    shelter = sites[shelter_id]
                    expected = great_circle_m(zone.latitude, zone.longitude, shelter.latitude, shelter.longitude)
                    if distance != expected:
                        raise ValueError(f"{zone.id} to {shelter_id} does not match its great-circle distance")

        for shelter in self.shelters:
            nonnegative_integer(shelter.capacity, f"{shelter.id} capacity")
            nonnegative_integer(shelter.activation_cost, f"{shelter.id} activation cost")
            if type(shelter.candidate) is not bool or type(shelter.closed) is not bool:
                raise ValueError(f"{shelter.id} candidate and closed flags must be boolean")
            if not shelter.candidate and shelter.activation_cost:
                raise ValueError(f"{shelter.id} is existing and must have zero activation cost")

    def travel_distance(self, zone_id: str, shelter_id: str) -> int | None:
        distance = self.distances_m[zone_id][shelter_id]
        if distance is not None and distance <= self.max_travel_distance_m:
            return distance
        return None


def load_scenario(path: Path | None = None) -> Scenario:
    if path is None:
        return load_scenario_id(DEFAULT_SCENARIO_ID)
    return scenario_from_dict(json.loads(path.read_text(encoding="utf-8")))


def validate_scenario_id(scenario_id) -> str:
    if not isinstance(scenario_id, str) or scenario_id not in SCENARIO_FILES:
        raise ValueError("scenario_id must be frostbridge or hyderabad.")
    return scenario_id


def load_scenario_id(scenario_id: str) -> Scenario:
    return load_scenario(Path(__file__).with_name(SCENARIO_FILES[validate_scenario_id(scenario_id)]))


def scenario_from_dict(data: dict) -> Scenario:
    if not isinstance(data, dict) or data.get("synthetic") is not True:
        raise ValueError("Phase 1 scenarios must be JSON objects with synthetic set to true")
    fields = {key: value for key, value in data.items() if key != "synthetic"}
    fields["zones"] = tuple(Zone(**item) for item in data["zones"])
    fields["shelters"] = tuple(Shelter(**item) for item in data["shelters"])
    return Scenario(**fields)


def apply_overrides(
    scenario: Scenario,
    *,
    budget: int | None = None,
    max_travel_distance_m: int | None = None,
    closed_shelters: list[str] | None = None,
    demand_increases: dict[str, int] | None = None,
    capacity_increases: dict[str, int] | None = None,
) -> Scenario:
    """Return a new scenario. Closures accumulate and increases are additive."""
    if closed_shelters is None:
        closed_shelters = []
    if not isinstance(closed_shelters, list) or any(
        not isinstance(id_, str) for id_ in closed_shelters
    ):
        raise ValueError("closed_shelters must be a list of shelter IDs")
    closed_ids = set(closed_shelters)
    if demand_increases is None:
        demand_increases = {}
    if capacity_increases is None:
        capacity_increases = {}
    shelter_ids = {shelter.id for shelter in scenario.shelters}
    zone_ids = {zone.id for zone in scenario.zones}
    for changes, ids, name in (
        (demand_increases, zone_ids, "demand_increases"),
        (capacity_increases, shelter_ids, "capacity_increases"),
    ):
        if not isinstance(changes, dict):
            raise ValueError(f"{name} must be an object keyed by ID")
        if changes.keys() - ids:
            raise ValueError(f"unknown IDs in {name}: {sorted(changes.keys() - ids)}")
        for id_, increase in changes.items():
            nonnegative_integer(increase, f"{name} for {id_}")
    if closed_ids - shelter_ids:
        raise ValueError(f"unknown shelter IDs: {sorted(closed_ids - shelter_ids)}")

    return replace(
        scenario,
        budget=scenario.budget if budget is None else budget,
        max_travel_distance_m=(
            scenario.max_travel_distance_m
            if max_travel_distance_m is None else max_travel_distance_m
        ),
        zones=tuple(
            replace(zone, demand=zone.demand + demand_increases.get(zone.id, 0))
            for zone in scenario.zones
        ),
        shelters=tuple(
            replace(
                shelter,
                capacity=shelter.capacity + capacity_increases.get(shelter.id, 0),
                closed=shelter.closed or shelter.id in closed_ids,
            )
            for shelter in scenario.shelters
        ),
    )
