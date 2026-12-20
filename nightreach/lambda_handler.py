"""Direct-invocation AWS Lambda entry point for allocation and analysis."""

from .analysis import DEFAULT_ADDITIONAL_BEDS, analyze_expansion, audit_resilience
from .network_design import design_network
from .report import compare
from .scenario import DEFAULT_SCENARIO_ID, apply_overrides, load_scenario_id, scenario_from_dict


def lambda_handler(event: dict, context: object) -> dict:
    if not isinstance(event, dict) or event.keys() - {"scenario", "scenario_id", "overrides", "operation", "additional_beds"}:
        raise ValueError("event must be an object with recognized scenario and analysis fields")
    operation = event.get("operation", "solve")
    if operation not in ("solve", "resilience", "expansion", "network"):
        raise ValueError("operation must be solve, resilience, expansion, or network")
    if "additional_beds" in event and operation != "expansion":
        raise ValueError("additional_beds is only used by the expansion operation")
    overrides = event.get("overrides", {})
    if not isinstance(overrides, dict):
        raise ValueError("overrides must be an object")
    if "scenario" in event and "scenario_id" in event:
        raise ValueError("Choose a bundled scenario_id or supply a custom scenario, not both.")
    scenario = (scenario_from_dict(event["scenario"]) if "scenario" in event
                else load_scenario_id(event.get("scenario_id", DEFAULT_SCENARIO_ID)))
    scenario = apply_overrides(scenario, **overrides)
    if operation == "resilience":
        return audit_resilience(scenario)
    if operation == "expansion":
        return analyze_expansion(scenario, event.get("additional_beds", DEFAULT_ADDITIONAL_BEDS))
    if operation == "network":
        return design_network(scenario)
    return compare(scenario)
