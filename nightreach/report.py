"""JSON-ready metrics and a shared entry point for both strategies."""

from collections import Counter
from dataclasses import asdict
from time import perf_counter

from .scenario import Scenario
from .solver import Plan, nearest_first, optimize


def describe_plan(scenario: Scenario, plan: Plan, *, committed_spending: int | None = None) -> dict:
    by_zone: Counter[str] = Counter()
    by_shelter: Counter[str] = Counter()
    active_ids = {shelter.id for shelter in plan.active_shelters}
    for flow in plan.flows:
        by_zone[flow.zone_id] += flow.people
        by_shelter[flow.shelter_id] += flow.people

    total_demand = sum(zone.demand for zone in scenario.zones)
    accommodated = plan.accommodated
    total_travel = plan.total_travel
    spending = plan.spending if committed_spending is None else committed_spending
    zones = [
        {
            "zone_id": zone.id,
            "demand": zone.demand,
            "allocated": by_zone[zone.id],
            "unmet_demand": zone.demand - by_zone[zone.id],
        }
        for zone in sorted(scenario.zones, key=lambda zone: zone.id)
    ]
    worst = max(zones, key=lambda zone: zone["unmet_demand"], default=None)
    return {
        "total_demand": total_demand,
        "accommodated_demand": accommodated,
        "unmet_demand": total_demand - accommodated,
        "coverage_pct": round(100 * accommodated / total_demand, 2) if total_demand else 100.0,
        "activated_shelters": list(plan.activated_shelters),
        "active_shelters": sorted(active_ids),
        "spending": spending,
        "remaining_budget": scenario.budget - spending,
        "shelter_utilization": [
            {
                "shelter_id": shelter.id,
                "capacity": shelter.capacity,
                "allocated": by_shelter[shelter.id],
                "utilization_pct": (
                    round(100 * by_shelter[shelter.id] / shelter.capacity, 2)
                    if shelter.capacity else 0.0
                ),
                "candidate": shelter.candidate,
                "closed": shelter.closed,
                "active": shelter.id in active_ids,
            }
            for shelter in sorted(scenario.shelters, key=lambda shelter: shelter.id)
        ],
        "zones": zones,
        "flows": [asdict(flow) for flow in plan.flows],
        "total_travel_person_m": total_travel,
        "average_travel_m": round(total_travel / accommodated, 2) if accommodated else None,
        "max_travel_m": max((flow.distance_m for flow in plan.flows), default=None),
        "worst_served_zone": worst if worst and worst["unmet_demand"] else None,
    }


def compare(scenario: Scenario) -> dict:
    start = perf_counter()
    baseline = nearest_first(scenario)
    baseline_end = perf_counter()
    optimized = optimize(scenario)
    optimized_end = perf_counter()
    return {
        "synthetic": True,
        "scenario": scenario.name,
        "budget": scenario.budget,
        "max_travel_distance_m": scenario.max_travel_distance_m,
        "baseline": describe_plan(scenario, baseline),
        "optimized": describe_plan(scenario, optimized),
        "solver_runtime_ms": {
            "baseline": round((baseline_end - start) * 1000, 3),
            "optimized": round((optimized_end - baseline_end) * 1000, 3),
        },
    }
