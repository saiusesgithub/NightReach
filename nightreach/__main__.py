"""Run a scenario from the command line and emit a JSON comparison."""

import argparse
import json
from pathlib import Path

from .lambda_handler import lambda_handler


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", type=Path, help="custom synthetic scenario JSON")
    parser.add_argument("--overrides", type=Path, help="what-if overrides JSON")
    parser.add_argument("--output", type=Path, help="write JSON to this file instead of stdout")
    args = parser.parse_args()

    try:
        event = {}
        if args.scenario:
            event["scenario"] = json.loads(args.scenario.read_text(encoding="utf-8"))
        if args.overrides:
            event["overrides"] = json.loads(args.overrides.read_text(encoding="utf-8"))
        result = json.dumps(lambda_handler(event, None), indent=2, allow_nan=False)
        if args.output:
            args.output.write_text(result + "\n", encoding="utf-8")
        else:
            print(result)
    except (OSError, KeyError, TypeError, ValueError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
