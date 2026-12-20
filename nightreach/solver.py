"""Baseline and exact shelter activation and allocation strategies."""

from collections.abc import Iterator
from dataclasses import dataclass
from fractions import Fraction
from itertools import combinations

from .flow import Edge, FlowNetwork
from .scenario import Scenario, Shelter


@dataclass(frozen=True)
class Allocation:
    zone_id: str
    shelter_id: str
    people: int
    distance_m: int


@dataclass(frozen=True)
class Plan:
    active_shelters: tuple[Shelter, ...]
    flows: tuple[Allocation, ...]

    @property
    def accommodated(self) -> int:
        return sum(flow.people for flow in self.flows)

    @property
    def total_travel(self) -> int:
        return sum(flow.people * flow.distance_m for flow in self.flows)

    @property
    def spending(self) -> int:
        return sum(shelter.activation_cost for shelter in self.active_shelters)

    @property
    def activated_shelters(self) -> tuple[str, ...]:
        return tuple(shelter.id for shelter in self.active_shelters if shelter.candidate)


def _facilities(scenario: Scenario) -> tuple[tuple[Shelter, ...], tuple[Shelter, ...]]:
    available = sorted(
        (shelter for shelter in scenario.shelters if not shelter.closed),
        key=lambda shelter: shelter.id,
    )
    existing = tuple(shelter for shelter in available if not shelter.candidate)
    candidates = tuple(shelter for shelter in available if shelter.candidate)
    return existing, candidates


def nearest_first(scenario: Scenario) -> Plan:
    """Activate by beds per cost unit, then greedily fill the nearest pairs."""
    existing, candidates = _facilities(scenario)
    active = list(existing)
    budget_left = scenario.budget

    def activation_priority(shelter: Shelter) -> tuple[bool, Fraction, str]:
        return (
            shelter.activation_cost != 0,
            -Fraction(shelter.capacity, shelter.activation_cost or 1),
            shelter.id,
        )

    for shelter in sorted(candidates, key=activation_priority):
        if shelter.activation_cost <= budget_left:
            active.append(shelter)
            budget_left -= shelter.activation_cost
    active.sort(key=lambda shelter: shelter.id)

    remaining_demand = {zone.id: zone.demand for zone in scenario.zones}
    remaining_capacity = {shelter.id: shelter.capacity for shelter in active}
    pairs = []
    for zone in scenario.zones:
        for shelter in active:
            distance = scenario.travel_distance(zone.id, shelter.id)
            if distance is not None:
                pairs.append((distance, zone.id, shelter.id))

    flows = []
    for distance, zone_id, shelter_id in sorted(pairs):
        people = min(remaining_demand[zone_id], remaining_capacity[shelter_id])
        if people:
            flows.append(Allocation(zone_id, shelter_id, people, distance))
            remaining_demand[zone_id] -= people
            remaining_capacity[shelter_id] -= people
    return Plan(tuple(active), tuple(flows))


def _allocation_network(scenario: Scenario, active: tuple[Shelter, ...], *, record_routes: bool):
    zones = sorted(scenario.zones, key=lambda zone: zone.id)
    source = 0
    first_shelter = len(zones) + 1
    sink = first_shelter + len(active)
    network = FlowNetwork(sink + 1)
    routes: list[tuple[str, str, int, int, Edge]] = []

    for shelter_node, shelter in enumerate(active, start=first_shelter):
        network.add_edge(shelter_node, sink, shelter.capacity, 0)
    for zone_node, zone in enumerate(zones, start=1):
        network.add_edge(source, zone_node, zone.demand, 0)
        for shelter_node, shelter in enumerate(active, start=first_shelter):
            distance = scenario.travel_distance(zone.id, shelter.id)
            capacity = min(zone.demand, shelter.capacity)
            if distance is not None and capacity:
                edge = network.add_edge(zone_node, shelter_node, capacity, distance)
                if record_routes:
                    routes.append((zone.id, shelter.id, distance, capacity, edge))
    return network, source, sink, routes


def allocate_fixed(scenario: Scenario, active: tuple[Shelter, ...]) -> Plan:
    """Allocate to a preselected set of operating shelters without opening facilities."""
    network, source, sink, routes = _allocation_network(scenario, active, record_routes=True)
    network.solve(source, sink)
    flows = tuple(
        Allocation(zone_id, shelter_id, capacity - edge.remaining, distance)
        for zone_id, shelter_id, distance, capacity, edge in routes
        if edge.remaining < capacity
    )
    return Plan(active, flows)


def accommodated_fixed(scenario: Scenario, active: tuple[Shelter, ...]) -> int:
    """Solve for capacity only when a caller does not need assignments or travel."""
    network, source, sink, _ = _allocation_network(scenario, active, record_routes=False)
    return network.maximum_flow(source, sink)


def feasible_configurations(scenario: Scenario) -> Iterator[tuple[Shelter, ...]]:
    existing, candidates = _facilities(scenario)
    for size in range(len(candidates) + 1):
        for subset in combinations(candidates, size):
            if sum(shelter.activation_cost for shelter in subset) <= scenario.budget:
                yield tuple(sorted(existing + subset, key=lambda shelter: shelter.id))


def coverage_key(plan: Plan) -> tuple[int, int, int, int, tuple[str, ...]]:
    activated = plan.activated_shelters
    return -plan.accommodated, plan.total_travel, plan.spending, len(activated), activated


def optimize(scenario: Scenario) -> Plan:
    """Return the coverage-first plan across all budget-feasible activation subsets."""
    return min((allocate_fixed(scenario, active) for active in feasible_configurations(scenario)),
               key=coverage_key)
