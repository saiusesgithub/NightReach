"""Network failure and capacity planning on a fixed optimized configuration."""

from collections import defaultdict
from time import perf_counter

from .report import describe_plan
from .scenario import Scenario, Shelter, apply_overrides, nonnegative_integer
from .solver import Plan, allocate_fixed, optimize

DEFAULT_ADDITIONAL_BEDS = 20


def _runtime(start: float) -> float:
    return round((perf_counter() - start) * 1000, 3)


def _coverage(people: float, demand: int) -> float:
    return round(100 * people / demand, 2) if demand else 100.0


def _average_travel_change(before: dict, after: dict) -> float | None:
    first = before["average_travel_m"]
    second = after["average_travel_m"]
    return round(second - first, 2) if first is not None and second is not None else None


def _affected_zones(normal: Plan, disrupted: Plan, normal_report: dict, disrupted_report: dict) -> list[dict]:
    def assignments(plan: Plan) -> dict[str, dict[str, int]]:
        by_zone: dict[str, dict[str, int]] = defaultdict(dict)
        for flow in plan.flows:
            by_zone[flow.zone_id][flow.shelter_id] = flow.people
        return by_zone

    before = assignments(normal)
    after = assignments(disrupted)
    changes = []
    for current, updated in zip(normal_report["zones"], disrupted_report["zones"]):
        zone_id = current["zone_id"]
        if before.get(zone_id) != after.get(zone_id):
            changes.append({
                "zone_id": zone_id,
                "normal_allocated": current["allocated"],
                "disrupted_allocated": updated["allocated"],
                "additional_unmet_demand": updated["unmet_demand"] - current["unmet_demand"],
            })
    return sorted(changes, key=lambda change: (-change["additional_unmet_demand"], change["zone_id"]))


def _without(active: tuple[Shelter, ...], shelter_id: str) -> tuple[Shelter, ...]:
    return tuple(site for site in active if site.id != shelter_id)


def audit_resilience(scenario: Scenario) -> dict:
    """Rank single closures after reallocation among the other operating shelters."""
    start = perf_counter()
    normal = optimize(scenario)
    normal_report = describe_plan(scenario, normal)
    demand = normal_report["total_demand"]
    failures = []
    for shelter in normal.active_shelters:
        trial_start = perf_counter()
        disrupted = allocate_fixed(scenario, _without(normal.active_shelters, shelter.id))
        solver_runtime = _runtime(trial_start)
        disrupted_scenario = apply_overrides(scenario, closed_shelters=[shelter.id])
        disrupted_report = describe_plan(
            disrupted_scenario, disrupted, committed_spending=normal.spending,
        )
        loss = normal.accommodated - disrupted.accommodated
        failures.append({
            "shelter_id": shelter.id,
            "shelter_name": shelter.id.replace("-", " ").title(),
            "normal_accommodated_demand": normal.accommodated,
            "additional_unmet_demand": loss,
            "coverage_loss_pp": round(100 * loss / demand, 2) if demand else 0.0,
            "average_travel_change_m": _average_travel_change(normal_report, disrupted_report),
            "affected_zones": _affected_zones(normal, disrupted, normal_report, disrupted_report),
            "disrupted": disrupted_report,
            "solver_runtime_ms": solver_runtime,
        })
    failures.sort(key=lambda item: (-item["additional_unmet_demand"], item["shelter_id"]))
    worst = failures[0] if failures else None
    average = (sum(item["disrupted"]["accommodated_demand"] for item in failures) / len(failures)
               if failures else None)
    return {
        "operation": "resilience",
        "synthetic": True,
        "scenario": scenario.name,
        "normal": normal_report,
        "failures": failures,
        "scenarios_evaluated": len(failures),
        "most_consequential_shelter_id": worst["shelter_id"] if worst else None,
        "worst_case_accommodated_demand": worst["disrupted"]["accommodated_demand"] if worst else None,
        "worst_case_coverage_pct": worst["disrupted"]["coverage_pct"] if worst else None,
        "average_coverage_pct": _coverage(average, demand) if average is not None else None,
        "solver_runtime_ms": _runtime(start),
    }


def _failure_counts(scenario: Scenario, active: tuple[Shelter, ...], failure_ids: list[str]) -> dict[str, int]:
    return {
        shelter_id: allocate_fixed(scenario, _without(active, shelter_id)).accommodated
        for shelter_id in failure_ids
    }


def _normal_score(option: dict) -> tuple[int, int, str]:
    return -option["expanded"]["accommodated_demand"], option["expanded"]["total_travel_person_m"], option["shelter_id"]


def _resilience_score(option: dict) -> tuple[int, int, int, str]:
    return -option["worst_case_accommodated_demand"], *_normal_score(option)


def analyze_expansion(scenario: Scenario, additional_beds: int = DEFAULT_ADDITIONAL_BEDS) -> dict:
    """Evaluate the full bed bundle at each operating site and rank both objectives."""
    nonnegative_integer(additional_beds, "additional_beds")
    start = perf_counter()
    normal = optimize(scenario)
    normal_report = describe_plan(scenario, normal)
    demand = normal_report["total_demand"]
    active = normal.active_shelters
    failure_ids = [shelter.id for shelter in active]
    original_failures = _failure_counts(scenario, active, failure_ids)
    original_worst = min(original_failures.values(), default=None)
    options = []
    for shelter in active:
        trial_start = perf_counter()
        expanded_scenario = apply_overrides(scenario, capacity_increases={shelter.id: additional_beds})
        expanded_by_id = {site.id: site for site in expanded_scenario.shelters}
        expanded_sites = tuple(expanded_by_id[site.id] for site in active)
        expanded = allocate_fixed(expanded_scenario, expanded_sites)
        # If the expanded shelter fails, the whole added bundle becomes unavailable.
        failures = _failure_counts(expanded_scenario, expanded_sites, failure_ids)
        solver_runtime = _runtime(trial_start)
        worst = min(failures.values())
        report = describe_plan(expanded_scenario, expanded)
        gain = expanded.accommodated - normal.accommodated
        options.append({
            "shelter_id": shelter.id,
            "shelter_name": shelter.id.replace("-", " ").title(),
            "additional_accommodated_demand": gain,
            "coverage_gain_pp": round(100 * gain / demand, 2) if demand else 0.0,
            "average_travel_change_m": _average_travel_change(normal_report, report),
            "total_travel_change_person_m": expanded.total_travel - normal.total_travel,
            "expanded": report,
            "failure_accommodated_demand": failures,
            "worst_case_accommodated_demand": worst,
            "worst_case_coverage_pct": _coverage(worst, demand),
            "worst_case_coverage_gain_pp": round(100 * (worst - original_worst) / demand, 2) if demand else 0.0,
            "solver_runtime_ms": solver_runtime,
        })

    options.sort(key=_normal_score)
    resilience_order = sorted(options, key=_resilience_score)
    normal_best = options[0] if options else None
    resilience_best = resilience_order[0] if resilience_order else None
    original_score = (-normal.accommodated, normal.total_travel)
    recommend_normal = normal_best is not None and _normal_score(normal_best)[:2] < original_score
    recommend_resilience = (resilience_best is not None
                            and _resilience_score(resilience_best)[:3] < (-original_worst, *original_score))
    return {
        "operation": "expansion",
        "synthetic": True,
        "scenario": scenario.name,
        "additional_beds": additional_beds,
        "normal": normal_report,
        "failure_shelter_ids": failure_ids,
        "normal_failure_accommodated_demand": original_failures,
        "normal_worst_case_accommodated_demand": original_worst,
        "normal_worst_case_coverage_pct": _coverage(original_worst, demand) if original_worst is not None else None,
        "options": options,
        "rankings": {
            "normal": [item["shelter_id"] for item in options],
            "resilience": [item["shelter_id"] for item in resilience_order],
        },
        "recommended_shelter_ids": {
            "normal": normal_best["shelter_id"] if recommend_normal else None,
            "resilience": resilience_best["shelter_id"] if recommend_resilience else None,
        },
        "solver_runtime_ms": _runtime(start),
    }
