# NightReach

NightReach is a winter shelter planning prototype for AWS Winter Hacks 2026. Given demand, shelter capacity, travel distances, and an activation budget, it computes which temporary shelters to open and how many people to assign from each zone to each shelter. The engine runs on synthetic data. The results describe a fictional scenario and support a software demonstration.

## AWS demonstration

- [Open the public NightReach workspace](https://k9ijzmr904.execute-api.ap-south-2.amazonaws.com/)
- [HTTPS optimizer API](https://wgvu0nkv0g.execute-api.ap-south-2.amazonaws.com/api/solve) accepts JSON via POST.

```mermaid
flowchart LR
    Browser --> WebAPI["API Gateway HTTP API · nightreach-web-api"]
    WebAPI --> Web["Lambda · nightreach-web · Next.js and Lambda Web Adapter"]
    Web -->|"Server-side POST /api/solve"| SolverAPI["API Gateway HTTP API · nightreach-api"]
    SolverAPI --> Solver["Lambda · nightreach-optimizer · Python and bundled Frostbridge"]
    Web --> Logs["CloudWatch Logs · 7-day retention"]
    Solver --> Logs
```

Both stacks use Asia Pacific (Hyderabad), `ap-south-2`. The browser calls a same-origin Next.js route, which forwards the request to `NIGHTREACH_SOLVER_URL` from the frontend Lambda environment. The current Next.js version is 16.5.3. Amplify's current SSR adapter supports the framework version in supported regions, including Mumbai. The deployment identity lacked Amplify access, so this deployment uses AWS Lambda Web Adapter to run the existing Next.js server. [Amplify SSR compatibility](https://docs.aws.amazon.com/amplify/latest/userguide/ssr-supported-features.html) · [Lambda Web Adapter](https://aws.github.io/aws-lambda-web-adapter/)

| Resources | Configuration |
| --- | --- |
| `nightreach-optimizer` | Python 3.13 ZIP, 128 MB, 5-second timeout, HTTP API v2 wrapper around the existing solver |
| `nightreach-api` | HTTP API, auto-deployed `$default` stage, `POST /api/solve`, target 2 requests/sec with burst 4 |
| `nightreach-web` | Node.js 22 ZIP, Next.js standalone, Lambda Web Adapter x86 version 30, 512 MB, 14-second timeout |
| `nightreach-web-api` | HTTP API, auto-deployed `$default` stage, root and proxy routes, target 8 requests/sec with burst 15 |
| `nightreach-optimizer-execution` and `nightreach-web-execution` | Separate Lambda execution roles. Each inline `nightreach-log-writer` policy allows stream creation and event writes in its own log group. Each API has invocation permission for its own Lambda. |
| `/aws/lambda/nightreach-optimizer` and `/aws/lambda/nightreach-web` | CloudWatch log groups with seven-day retention |

The public optimizer accepts only the bundled Frostbridge scenario (10 zones, 10 shelters, six candidates). Requests are limited to 8 KiB. Override IDs must belong to Frostbridge, and all numeric inputs are bounded. The public budget is 0–100 units, travel limit is 0–10,000 meters, and per-site or per-zone increases and bed bundles are 0–500. Custom scenarios remain available through direct/local invocation. Browser calls are same-origin, so API CORS is unnecessary. The regional Lambda account quota is 10 concurrent invocations, below the pool size AWS requires for function reservations. The functions therefore share the regional quota and the HTTP APIs apply per-route throttling. Throttling is best effort. [API Gateway throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html)

### Deploy, verify, and clean up

Run these commands from the repository root with a non-root AWS CLI deployment profile. It needs permission to manage the two named Lambda functions, their execution roles and CloudWatch log groups, and the HTTP APIs. The application roles only need the log-write permissions described above. Preserve the state files in `.nightreach-aws/` for updates and cleanup.

```powershell
aws sts get-caller-identity --profile ops-pilot
python deploy/aws.py deploy --target backend --profile ops-pilot --region ap-south-2
$solverUrl = (Get-Content -Raw .nightreach-aws/backend.json | ConvertFrom-Json).endpoint
python deploy/verify.py $solverUrl

Push-Location frontend
npm.cmd ci
$env:NIGHTREACH_STANDALONE = '1'
npm.cmd run build
npm.cmd run typecheck
Pop-Location

python deploy/aws.py deploy --target frontend --profile ops-pilot --region ap-south-2 --solver-url $solverUrl
aws logs tail /aws/lambda/nightreach-optimizer --profile ops-pilot --region ap-south-2 --since 30m
```

The verifier compares full results with direct local solves after excluding runtime fields. The first HTTPS solve accommodated 563 people via nearest-first and 610 via optimization. Mill School's closure left 495 accommodated. Northbank Center ranked first for 20 extra beds under both objectives, with 630 accommodated normally and 515 in its worst closure. The first HTTPS solve took 725.7 ms round trip and the next took 250.4 ms. CloudWatch showed a 117.12 ms initialization on the first request and successful solve, resilience, and expansion invocations during the browser verification. These are measured synthetic runs. Network and cold-start times vary.

After the demonstration, remove the frontend first, then the optimizer:

```powershell
python deploy/aws.py destroy --target frontend --profile ops-pilot --region ap-south-2
python deploy/aws.py destroy --target backend --profile ops-pilot --region ap-south-2
```

Billable components include HTTP API calls and transfers, Lambda requests and duration, and CloudWatch log ingestion and storage. A light demo month with up to 20,000 total gateway and Lambda requests, 2,000 GB-seconds of Lambda use, and under 0.1 GB each of logs and outbound transfer is estimated under US$1 before free tiers or credits. Actual charges depend on traffic and regional rates. Set an AWS Budget alert and remove the demo when it is no longer needed. Alerts, credits, and throttling do not cap charges. [API Gateway pricing](https://aws.amazon.com/api-gateway/pricing/) · [Lambda pricing](https://aws.amazon.com/lambda/pricing/) · [CloudWatch pricing](https://aws.amazon.com/cloudwatch/pricing/)

OpenAI Codex assisted with implementation and deployment verification. Playwright CLI exercised the public browser workflows. NightReach models fictional demand, shelter capacity, and travel distances. It supports a synthetic planning demonstration.

## Run the planning workspace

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

The browser sends solve events to the same-origin Next.js route `POST /api/solve`. It forwards them to `http://127.0.0.1:8000/api/solve` by default. Set `NIGHTREACH_SOLVER_URL` in `frontend/.env.local` to use another HTTP endpoint and restart Next.js. The deployed API Gateway integration implements the same event and JSON response contract. The Next.js route reads this setting at runtime. [Next.js environment variables](https://nextjs.org/docs/app/guides/environment-variables)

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

## Network resilience and capacity expansion

In **Resilience**, run the audit and select a shelter in the vulnerability ranking. Compare the normal plan with the disrupted plan after optimal reallocation. The map distinguishes zones with more unmet demand, fewer unmet people, or changed assignments at the same coverage. A fall in average travel after a closure can reflect fewer people accommodated.

The audit selects the normal optimized facilities once. It removes each operating shelter in turn, including activated candidates, and runs minimum-cost maximum-flow on the remaining operating shelters. Existing activation spending stays committed. Closure ranks use descending additional unmet demand and then ascending shelter ID. Average failure coverage gives each closure equal weight. With no operating shelters, worst-case and average failure coverage are undefined.

In **Capacity expansion**, enter a nonnegative whole number of beds (default 20). The solver tests the complete bundle at each shelter in the normal optimized configuration. Normal ranking uses maximum accommodation, then minimum total person-meters. Resilience ranking uses maximum worst-case accommodation, then maximum normal accommodation, then minimum normal person-meters. Both break remaining ties by shelter ID. All locations are evaluated against the same original failure set. Losing the expanded site also removes its new beds. A recommendation requires an objective improvement over the original network. Equal coverage with lower total travel qualifies as an improvement if the preceding criteria are tied.

An audit of `k` operating sites uses one facility selection and `k` fixed-network solves. Expansion uses one facility selection and `k² + 2k` fixed-network solves across the original failures, expansions, and expanded failures. The model evaluates one failure at a time and one expansion site at a time. Physical feasibility, costs of adding beds, and replacement facilities are outside its scope.

### Recorded Frostbridge analysis

The normal network accommodated 610 of 713 people. Of seven closure scenarios, Mill School was most consequential, leaving 495 accommodated (69.42%) and adding 115 unmet people. Average coverage across the tested closures was 73.33%.

Northbank Center ranked first under both 20-bed objectives. Normal accommodation rose to 630 (88.36%), with 83 people still unmet. Worst-case accommodation rose from 495 to 515, a 2.81 percentage-point coverage gain. Normal average travel rose from 826.56 m to 857.46 m. [Recorded rankings, zone impacts, and local runtimes](examples/phase3-frostbridge-results.json)

## Lambda handler

The direct-invocation handler is `nightreach.lambda_handler.lambda_handler`. An empty event object runs Frostbridge. The event can include an inline `scenario` object, an `overrides` object, or both. The default operation returns the same JSON-serializable comparison as the CLI. The bundled scenario JSON belongs alongside the Python modules in a future deployment package. [AWS Lambda Python handler documentation](https://docs.aws.amazon.com/lambda/latest/dg/python-handler.html)

The existing `POST /api/solve` gateway forwards these operations to the same URL configured by `NIGHTREACH_SOLVER_URL`. Apply `overrides` with any operation to use the same scenario edits as the workspace.

| Operation | Example event | Result |
| --- | --- | --- |
| `solve` (default) | `{}` | Baseline and optimized plans |
| `resilience` | `{"operation":"resilience"}` | Normal plan, ranked closure trials with disrupted plans and zone changes, aggregate coverage, solver timing |
| `expansion` | `{"operation":"expansion","additional_beds":20}` | Normal plan, candidate plans and per-failure results, both rankings, solver timing |

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/solve -Method Post -ContentType application/json -Body '{"operation":"resilience"}'
Invoke-RestMethod http://127.0.0.1:8000/api/solve -Method Post -ContentType application/json -Body '{"operation":"expansion","additional_beds":20}'
```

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
