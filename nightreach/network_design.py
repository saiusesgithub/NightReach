"""Exact single-failure network design and the sampled budget frontier."""

from dataclasses import dataclass
from time import perf_counter

from .report import describe_plan
from .scenario import Scenario, Shelter, apply_overrides
from .solver import Plan, accommodated_fixed, allocate_fixed, coverage_key, feasible_configurations

MAX_CANDIDATES = 6
MAX_SHELTERS = 10
MAX_ZONES = 10
FRONTIER_INTERVALS = 10


@dataclass(frozen=True)
class Configuration:
    plan: Plan
    worst_case: int
    critical: Shelter | None


def _evaluate(scenario: Scenario) -> tuple[list[Configuration], int]:
    plans = [allocate_fixed(scenario, sites) for sites in feasible_configurations(scenario)]
    amounts = {plan.active_shelters: plan.accommodated for plan in plans}
    configurations = []
    failure_solves = 0
    for plan in plans:
        failures = []
        for site in plan.active_shelters:
            remaining = tuple(other for other in plan.active_shelters if other != site)
            if remaining not in amounts:
                amounts[remaining] = accommodated_fixed(scenario, remaining)
                failure_solves += 1
            failures.append((amounts[remaining], site.id, site))
        worst, _, critical = min(failures) if failures else (0, "", None)
        configurations.append(Configuration(plan, worst, critical))
    return configurations, failure_solves


def _coverage(config: Configuration):
    return coverage_key(config.plan)


def _resilience(config: Configuration):
    return -config.worst_case, *coverage_key(config.plan)


def _percent(amount: int, demand: int) -> float:
    return round(100 * amount / demand, 2) if demand else 100.0


def _summary(config: Configuration, demand: int) -> dict:
    plan = config.plan
    return {
        "normal_accommodated": plan.accommodated,
        "normal_coverage_pct": _percent(plan.accommodated, demand),
        "worst_case_accommodated": config.worst_case,
        "worst_case_coverage_pct": _percent(config.worst_case, demand),
        "activated_shelters": list(plan.activated_shelters),
        "active_shelters": [site.id for site in plan.active_shelters],
        "spending": plan.spending,
        "critical_shelter_id": config.critical.id if config.critical else None,
        "total_travel_person_m": plan.total_travel,
        "average_travel_m": round(plan.total_travel / plan.accommodated, 2) if plan.accommodated else None,
    }


def _selected_report(config: Configuration, scenario: Scenario, demand: int) -> dict:
    close = config.critical
    disrupted = None
    if close is not None:
        remaining = tuple(site for site in config.plan.active_shelters if site != close)
        disrupted = describe_plan(
            apply_overrides(scenario, closed_shelters=[close.id]),
            allocate_fixed(scenario, remaining),
            committed_spending=config.plan.spending,
        )
    return {
        **_summary(config, demand),
        "normal": describe_plan(scenario, config.plan),
        "disrupted": disrupted,
    }


def design_network(scenario: Scenario) -> dict:
    """Compare coverage-first and resilience-first under one scenario and resource limit."""
    if (len(scenario.zones) > MAX_ZONES or len(scenario.shelters) > MAX_SHELTERS
            or sum(site.candidate for site in scenario.shelters) > MAX_CANDIDATES):
        raise ValueError("Network design supports at most 10 zones, 10 shelters and 6 candidate shelters.")
    start = perf_counter()
    configurations, failure_solves = _evaluate(scenario)
    demand = sum(zone.demand for zone in scenario.zones)
    step = max(1, (scenario.budget + FRONTIER_INTERVALS - 1) // FRONTIER_INTERVALS)
    budgets = (*range(0, scenario.budget, step), scenario.budget)
    keys = {"coverage_first": _coverage, "resilience_first": _resilience}
    frontier = []
    selected = {}
    for budget in budgets:
        eligible = [config for config in configurations if config.plan.spending <= budget]
        selected = {name: min(eligible, key=key) for name, key in keys.items()}
        point = {"budget": budget}
        for name, config in selected.items():
            summary = _summary(config, demand)
            last = frontier[-1][name] if frontier else None
            for metric in ("normal", "worst_case"):
                field = f"{metric}_accommodated"
                gain = summary[field] - last[field] if last else None
                summary[f"{metric}_gain_people"] = gain
                summary[f"{metric}_gain_pp"] = (None if gain is None
                                                else round(100 * gain / demand, 2) if demand else 0)
            point[name] = summary
        frontier.append(point)
    plans = {name: _selected_report(config, scenario, demand) for name, config in selected.items()}
    return {
        "operation": "network",
        "synthetic": True,
        "scenario": scenario.name,
        "budget": scenario.budget,
        "max_travel_distance_m": scenario.max_travel_distance_m,
        "total_demand": demand,
        "plans": plans,
        "frontier": frontier,
        "evaluated_configurations": len(configurations),
        "additional_failure_solves": failure_solves,
        "solver_runtime_ms": round((perf_counter() - start) * 1000, 3),
    }
