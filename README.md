# NightReach

NightReach is a winter shelter planning prototype for AWS Winter Hacks 2026. Given demand, shelter capacity, travel distances, and an activation budget, it computes which temporary shelters to open and how many people to assign from each zone to each shelter. The engine runs on synthetic data. The results describe a fictional scenario and support a software demonstration.

## Run the Phase 2 workspace

Start the standard-library Python HTTP adapter from the repository root.

```powershell
python -m nightreach.api
```

In another terminal, install the frontend dependencies and start Next.js. Use Node.js 20.9 or newer.

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open [the local workspace](http://localhost:3000). It computes the default Frostbridge comparison on load. Switch between the two map strategies, select a marker to inspect its assignments, or edit the inputs and choose **Run optimization**. While inputs are pending, the previous result remains visibly identified as such. Reset restores the default inputs and runs the solver again.

The browser sends solve events to the same-origin Next.js route `POST /api/solve`. It forwards them to `http://127.0.0.1:8000/api/solve` by default. Set `NIGHTREACH_SOLVER_URL` in `frontend/.env.local` to use another HTTP endpoint and restart Next.js. A future Lambda Function URL or API Gateway integration can implement the same event and JSON response contract. The Next.js route reads this setting at runtime. [Next.js environment variables](https://nextjs.org/docs/app/guides/environment-variables)

The local Python adapter exposes `GET /health` and `POST /api/solve`. It passes the JSON event to the existing Lambda handler. The frontend imports the original Frostbridge catalog for map coordinates and form defaults. Allocation counts, metrics, flows, and runtimes come from a solver response. The SVG uses a schematic projection and allocation links. Route distances in the inspector are in meters from the synthetic travel matrix.

Run verification from the repository root, then from the frontend directory.

```powershell
.\.venv\Scripts\python.exe -m pytest -q
cd frontend
npm.cmd run typecheck
npm.cmd run build
```

## Run Phase 1

Use Python 3.10 or newer. The engine uses only the Python standard library.

```powershell
python -m nightreach
python -m nightreach --output examples/frostbridge-results.json
python -m nightreach --overrides examples/what-if.json --output examples/what-if-results.json
```

Use `--scenario path/to/scenario.json` to supply a different synthetic scenario. With `--output` omitted, the CLI writes JSON to stdout.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest -q
```

## Synthetic scenario and what-if inputs

[Frostbridge](nightreach/winter_city.json) contains 10 demand zones, four existing shelters, and six candidates. A fictional river at `x_m = 0` can be crossed at `y_m = 0` and `y_m = 2800`. The stored travel matrix uses Manhattan distances on the same bank and the shorter of the two bridge routes across the river. Frostbridge starts with a budget of 20 fictional cost units and an inclusive travel limit of 2,600 meters.

The bundled JSON defines the input schema. A custom scenario must set `synthetic` to `true` and provide a matrix entry for every zone and shelter pair. Distances, demand, capacity, budget, and activation costs are nonnegative integers. A matrix entry of `null` indicates an unavailable route. The solver reads the matrix as supplied. Coordinates describe map locations.

The optional [what-if payload](examples/what-if.json) lowers the budget, closes Canal Hall, increases demand in two zones, and adds beds at Birch School. The supported fields are:

| Field | Effect |
| --- | --- |
| `budget` | Replace the activation budget |
| `max_travel_distance_m` | Replace the inclusive distance limit |
| `closed_shelters` | Close listed existing or candidate shelters |
| `demand_increases` | Add people to specified zones |
| `capacity_increases` | Add beds to specified facilities |

Closures accumulate with existing closure flags. Increases use nonnegative integer amounts keyed by ID. Both strategies solve the updated scenario from scratch. The Python functions `apply_overrides`, `optimize`, and `compare` can be called repeatedly for future failure and bed-expansion analysis.

## Algorithms

**Baseline.** Start with every open existing shelter. Put free candidates first, ordered by descending capacity, then rank paid candidates by descending beds per cost unit. Break ranking ties by shelter ID. Activate each candidate that fits the remaining budget. Sort all eligible zone–shelter pairs by distance, zone ID, then shelter ID. Bind as much remaining demand as possible to each pair in that order.

**Optimizer.** Enumerate every budget-feasible subset of open candidates, including the empty subset. For each subset, construct a network with a source, one node per zone, one node per active shelter, and a sink:

| Edge | Capacity | Unit cost |
| --- | --- | --- |
| Source → zone | Zone demand | 0 |
| Zone → eligible shelter | Smaller of zone demand and shelter capacity | Distance in meters |
| Shelter → sink | Shelter capacity | 0 |

Each augmentation uses Bellman–Ford to find a shortest residual source-to-sink path, then pushes its bottleneck capacity. Reverse edges carry the negated cost and let the solver undo earlier assignments. Starting at zero flow, shortest residual augmentation preserves minimum cost for the current flow value. When a residual source-to-sink path no longer exists, the flow is maximum. Integer capacities keep allocations integral.

Compare plans lexicographically by largest accommodated demand, then smallest total person-meters, then lowest activation spending, then fewest candidate openings, then sorted candidate IDs. The optimizer considers the baseline's chosen subset, so its maximum coverage is at least as high as the baseline's. Coverage takes priority over travel, so average distance can rise when the optimizer accommodates additional people.

Enumeration grows exponentially with the number of candidates. Each Bellman–Ford pass costs up to O(VE) per augmentation, where V and E count network vertices and edges. The model treats beds and people as interchangeable units, allows a zone's demand to split, and uses fixed distances and capacities. It has no zone-level fairness objective.

## Output and recorded runs

Each result includes both plans, with demand, coverage, spending, active shelters, utilization, zone totals, and positive zone-to-shelter flows. Average distance divides total person-meters by accommodated demand. The maximum is the longest assigned route. Both distances are `null` when nobody is assigned. Zero total demand reports 100% coverage. The worst-served zone is the zone with the most unmet people, breaking ties by zone ID. It is `null` when all demand is met. Runtime records the locally measured solver time for each strategy and varies by execution.

| Run | Demand | Strategy | Accommodated | Unmet | Coverage | Spend / budget | Average travel |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| [Frostbridge](examples/frostbridge-results.json) | 713 | Baseline | 563 | 150 | 78.96% | 19 / 20 | 463.06 m |
| Frostbridge | 713 | Optimized | 610 | 103 | 85.55% | 19 / 20 | 826.56 m |
| [What-if](examples/what-if-results.json) | 748 | Baseline | 425 | 323 | 56.82% | 11 / 17 | 663.29 m |
| What-if | 748 | Optimized | 485 | 263 | 64.84% | 14 / 17 | 808.14 m |

## Lambda handler

The direct-invocation handler is `nightreach.lambda_handler.lambda_handler`. An empty event object runs Frostbridge. The event can include an inline `scenario` object, an `overrides` object, or both. The handler accepts the Lambda event and context and returns the same JSON-serializable result as the CLI. The bundled scenario JSON belongs alongside the Python modules in a future deployment package. [AWS Lambda Python handler documentation](https://docs.aws.amazon.com/lambda/latest/dg/python-handler.html)

Example direct-invocation event:

```json
{
  "overrides": {
    "budget": 17,
    "closed_shelters": ["canal-hall"],
    "demand_increases": {"ironwood": 20},
    "capacity_increases": {"birch-school": 24}
  }
}
```
