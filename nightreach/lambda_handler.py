"""Direct-invocation AWS Lambda entry point."""

from .report import compare
from .scenario import apply_overrides, load_scenario, scenario_from_dict


def lambda_handler(event: dict, context: object) -> dict:
    if not isinstance(event, dict) or event.keys() - {"scenario", "overrides"}:
        raise ValueError("event must be an object with optional scenario and overrides fields")
    overrides = event.get("overrides", {})
    if not isinstance(overrides, dict):
        raise ValueError("overrides must be an object")
    scenario = scenario_from_dict(event["scenario"]) if "scenario" in event else load_scenario()
    return compare(apply_overrides(scenario, **overrides))
