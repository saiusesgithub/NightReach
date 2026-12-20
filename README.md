# NightReach

**Winter Shelter Resilience Engine** · AWS Winter Hacks 2026

[Live demo](https://k9ijzmr904.execute-api.ap-south-2.amazonaws.com/) · [Open the Hyderabad planner](https://k9ijzmr904.execute-api.ap-south-2.amazonaws.com/planner) · [Try a two-minute walkthrough](#two-minute-walkthrough) · [Run locally](#run-locally)

When cold weather increases shelter demand, planners must choose which temporary sites to open and assign people to reachable beds within a budget. NightReach computes those assignments, finds the shelter closures with the largest impact, and ranks where extra beds would do the most good.

**Hyderabad geography; simulated demand, shelter locations and capacities.** Activation costs are also simulated. The map uses real Hyderabad geography around Hussain Sagar. The solver uses reproducible straight-line distances. [Map data, distance formula and attribution](docs/hyderabad-geography.md)

![NightReach Hyderabad workspace showing 592 accommodated in the optimized plan](docs/screenshots/editorial-planner.png)

## Two-minute walkthrough

1. **Allocation.** Switch between **Baseline** and **Optimized** to compare the same shelter budget and travel limit. Edit the budget or close a shelter, then run optimization again.
2. **Network design.** Compare both objectives with the default **20-unit budget**. Resilience-first trades eight fewer assignments in normal operation for two more beds filled in the worst closure. Select **Critical closure** to see who is affected, then choose a sample in the budget frontier. [Hyderabad network design screenshot](docs/screenshots/editorial-network.png)
3. **Resilience and capacity expansion.** Audit single-site failures for the fixed optimized network. Analyze **20 beds** to compare locations. DEMO Site A ranks first by normal coverage and travel. DEMO Site D ranks first for single-failure resilience.

## Hyderabad benchmark

The default scenario has 750 simulated people, 10 demand zones, 10 demo shelter sites, a 20-unit budget, and a 2,300 m straight-line limit.

| Plan | Normal accommodated | Coverage | Worst single closure | Spend | Average straight-line distance |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nearest-first baseline | 552 | 73.60% | — | 18 | 814.27 m |
| Coverage-first | 592 | 78.93% | 486 | 20 | 760.90 m |
| Resilience-first | 584 | 77.87% | 488 | 20 | 828.04 m |

Coverage-first opens G, H and I. Its critical closure is DEMO Site H. Resilience-first opens E, F and G. Its critical closure is DEMO Site B. Adding 20 beds at Site A or Site D yields 612 accommodated in normal operation. The worst closure leaves 500 accommodated with Site A or 506 with Site D, versus 486 before expansion.

At budgets of 0, 12 and 18 units, both objectives accommodate 335, 493 and 570 in normal operation. The corresponding worst single closures leave 239, 397 and 474 accommodated. The default 20-unit frontier is the first sampled budget where their selections differ.

## Frostbridge regression benchmark

[Open the fictional Frostbridge test scenario](https://k9ijzmr904.execute-api.ap-south-2.amazonaws.com/frostbridge). Its demand, geography, capacities and distances are synthetic.

| Allocation strategy | Accommodated | Unmet | Coverage | Budget used | Average travel |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nearest-first | 563 | 150 | 78.96% | 19 / 20 | 463.06 m |
| Optimized | **610** | **103** | **85.55%** | 19 / 20 | 826.56 m |

The optimizer accommodates **47 more people** at the same cost. Average travel increases by **363.50 m**.

| Initial network objective | Budget | Normal | Worst single closure | Spend | Normal average travel |
| --- | ---: | ---: | ---: | ---: | ---: |
| Both objectives | 20 | 610 | 495 | 19 | 826.56 m |
| Coverage-first | 24 | 635 | 520 | 23 | 804.80 m |
| Resilience-first | 24 | 632 | 528 | 22 | 968.43 m |

The 24-unit run changes only the available budget. Coverage-first opens Ironwood Armory, Mill School, and Station Warehouse. Resilience-first substitutes Alder Gym for Ironwood Armory. [Computed budget frontier](examples/network-design-results.json)

| Scenario | Accommodated | Coverage |
| --- | ---: | ---: |
| Mill School closes, the worst of seven single-site failures | 495 | 69.42% |
| Add 20 beds at Northbank Center, normal operation | 630 | 88.36% |
| Add 20 beds at Northbank Center, worst single-site failure | 515 | 72.23% |

These results are reproducible from the bundled [scenario](nightreach/winter_city.json), [allocation output](examples/frostbridge-results.json), and [resilience and placement output](examples/phase3-frostbridge-results.json). The HTTPS optimizer matched the local solver for allocation, resilience, expansion, and network design.

## Exact optimization

The baseline opens affordable candidates in descending beds-per-cost order, with free facilities first, then assigns demand greedily to the closest eligible shelter pairs.

The optimizer enumerates every budget-feasible subset of open temporary sites, including the empty subset. It keeps all open existing shelters in each configuration. For a fixed configuration, it solves **minimum-cost maximum-flow**. Source-to-zone arcs cap demand, shelter-to-sink arcs cap beds, and eligible zone-to-shelter arcs carry a per-person cost equal to travel distance. Bellman–Ford finds shortest augmenting paths on the residual network. Reverse arcs allow earlier assignments to change.

Coverage-first ranks normal accommodation, then normal total person-meters. Resilience-first ranks worst-case accommodation across single closures first, then applies the coverage-first criteria. Both break remaining ties by lower spending, fewer openings, and sorted shelter IDs. The frontier reuses these configuration evaluations across at most 11 sampled budgets. The resilience audit keeps an already selected network fixed. Expansion ranks a full bed bundle at each operating site. [Algorithm details and API examples](docs/solver.md)

## AWS architecture

```mermaid
flowchart LR
    Browser --> WebAPI["API Gateway HTTP API · nightreach-web-api"]
    WebAPI --> Web["Lambda · nightreach-web · Next.js"]
    Web -->|"Server-side POST /api/solve"| SolverAPI["API Gateway HTTP API · nightreach-api"]
    SolverAPI --> Solver["Lambda · nightreach-optimizer · Python"]
    Web --> Logs["CloudWatch Logs · 7-day retention"]
    Solver --> Logs
```

Both stacks run in Hyderabad (`ap-south-2`) with separate execution roles scoped to their log groups. The frontend runs its Next.js server using AWS Lambda Web Adapter. The optimizer HTTPS endpoint limits request sizes, numeric inputs, and accepted scenarios. [AWS deployment, verification, costs, and cleanup](docs/aws-deployment.md)

## Run locally

Use Python 3.10+ and Node.js 20.9+. From the repository root:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m nightreach.api
```

In a second terminal:

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open the [landing page](http://localhost:3000) or go straight to the [Hyderabad planner](http://localhost:3000/planner). The frontend uses `http://127.0.0.1:8000/api/solve` by default. Set `NIGHTREACH_SOLVER_URL` in `frontend/.env.local` to use another solver endpoint.

On macOS or Linux, activate the environment with `source .venv/bin/activate`, then use `python` and `npm` in place of the Windows executable paths above.

### Tests and benchmarks

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m nightreach
cd frontend
npm.cmd run typecheck
npm.cmd run build
```

To compare the live HTTPS API with local results, run this from the repository root:

```powershell
python deploy/verify.py https://wgvu0nkv0g.execute-api.ap-south-2.amazonaws.com/api/solve
python deploy/verify.py https://wgvu0nkv0g.execute-api.ap-south-2.amazonaws.com/api/solve --scenario hyderabad
```

## Limitations and credits

- Exact facility selection grows exponentially with the candidate count. The public API accepts only the bundled Hyderabad and Frostbridge scenarios.
- Hyderabad links use great-circle distances. They do not model road or walking routes, travel time, or accessibility barriers. The pitched map shows a limited set of footprints with estimated rendering heights.
- The solver uses static travel distances and capacity, allows zone demand to split across shelters, and has no formal fairness objective.
- The audit models one failure at a time. Expansion places an entire bundle at one site and does not assess physical feasibility or cost. The application is a synthetic planning prototype.
- OpenAI Codex assisted with implementation, testing, deployment, and documentation. Playwright CLI verified the public browser workflows.
- [Third-party notices and license texts](THIRD_PARTY_NOTICES.md). Those licenses apply to their respective upstream projects.

