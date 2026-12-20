# Solver, HTTP contract, and reproducible examples

## Synthetic scenario and what-if inputs

[Frostbridge](../nightreach/winter_city.json) contains 10 demand zones, four existing shelters, and six candidates. A fictional river at `x_m = 0` can be crossed at `y_m = 0` and `y_m = 2800`. The stored travel matrix uses Manhattan distances on the same bank and the shorter of the two bridge routes across the river. Frostbridge starts with a budget of 20 fictional cost units and an inclusive travel limit of 2,600 meters.

The bundled JSON defines the input schema. A custom scenario must set `synthetic` to `true` and provide a matrix entry for every zone and shelter pair. Distances, demand, capacity, budget, and activation costs are nonnegative integers. A matrix entry of `null` indicates an unavailable route. The solver reads the matrix as supplied. Coordinates describe map locations.

[Hyderabad](../nightreach/hyderabad.json) is the default browser workspace. It uses real geographic coordinates for hypothetical sites and a 2,300 m straight-line limit. All 100 matrix entries are computed from the coordinates and verified at load time. Both strategies share the matrix. [Distance model and map data](hyderabad-geography.md)

The optional [what-if payload](../examples/what-if.json) lowers the budget, closes Canal Hall, increases demand in two zones, and adds beds at Birch School. The supported fields are:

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

### Resilience-first network design

For every budget-feasible configuration, solve the normal allocation and then remove each operating site in turn. The failure score is the exact maximum number of people the remaining selected sites can accommodate. For ranking, these closure solves need only the maximum flow, so they use breadth-first residual augmentations without travel costs. The displayed critical-closure map is then solved again with travel costs. No replacement sites open in a failure scenario, and activation spending remains committed.

Resilience-first ranks configurations by largest **minimum** accommodation across the single-site closures, then largest normal accommodation, smallest normal person-meters, lowest spending, fewest candidate openings, and sorted candidate IDs. A configuration with no operating sites scores zero accommodated and has no critical closure. Tied critical closures use shelter ID order.

The budget frontier samples from zero to the analysis budget in at most 11 steps. Each point reranks the same precomputed configurations after removing those that cost more than the sampled budget. Normal allocations and identical surviving-site sets are reused within the request. The deltas compare with the previous sampled budget. Network design is limited to ten zones, ten shelters, and six candidates.

At the default 20-unit budget, both objectives choose Ferry Depot, Mill School, and Station Warehouse. At 24 units, with Frostbridge's demand and travel limit unchanged, coverage-first accommodates 635 normally and 520 after its worst closure. Resilience-first accommodates 632 normally and 528 after its worst closure. [Recorded frontier and configuration metrics](../examples/network-design-results.json)

This is deterministic optimization against a single operating-facility closure. It makes no guarantee about simultaneous closures, road disruptions, or changing demand.

Enumeration grows exponentially with the number of candidates. Each Bellman–Ford pass costs up to O(VE) per augmentation, where V and E count network vertices and edges. The model treats beds and people as interchangeable units, allows a zone's demand to split, and uses fixed distances and capacities. It has no zone-level fairness objective.

## Output and recorded runs

Each result includes both plans, with demand, coverage, spending, active shelters, utilization, zone totals, and positive zone-to-shelter flows. Average distance divides total person-meters by accommodated demand. The maximum is the longest assigned route. Both distances are `null` when nobody is assigned. Zero total demand reports 100% coverage. The worst-served zone is the zone with the most unmet people, breaking ties by zone ID. It is `null` when all demand is met. Runtime records the locally measured solver time for each strategy and varies by execution.

| Run | Demand | Strategy | Accommodated | Unmet | Coverage | Spend / budget | Average travel |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| [Frostbridge](../examples/frostbridge-results.json) | 713 | Baseline | 563 | 150 | 78.96% | 19 / 20 | 463.06 m |
| Frostbridge | 713 | Optimized | 610 | 103 | 85.55% | 19 / 20 | 826.56 m |
| [What-if](../examples/what-if-results.json) | 748 | Baseline | 425 | 323 | 56.82% | 11 / 17 | 663.29 m |
| What-if | 748 | Optimized | 485 | 263 | 64.84% | 14 / 17 | 808.14 m |

## Network resilience and capacity expansion

In **Resilience**, run the audit and select a shelter in the vulnerability ranking. Compare the normal plan with the disrupted plan after optimal reallocation. The map distinguishes zones with more unmet demand, fewer unmet people, or changed assignments at the same coverage. A fall in average travel after a closure can reflect fewer people accommodated.

The audit selects the normal optimized facilities once. It removes each operating shelter in turn, including activated candidates, and runs minimum-cost maximum-flow on the remaining operating shelters. Existing activation spending stays committed. Closure ranks use descending additional unmet demand and then ascending shelter ID. Average failure coverage gives each closure equal weight. With no operating shelters, worst-case and average failure coverage are undefined.

In **Capacity expansion**, enter a nonnegative whole number of beds (default 20). The solver tests the complete bundle at each shelter in the normal optimized configuration. Normal ranking uses maximum accommodation, then minimum total person-meters. Resilience ranking uses maximum worst-case accommodation, then maximum normal accommodation, then minimum normal person-meters. Both break remaining ties by shelter ID. All locations are evaluated against the same original failure set. Losing the expanded site also removes its new beds. A recommendation requires an objective improvement over the original network. Equal coverage with lower total travel qualifies as an improvement if the preceding criteria are tied.

An audit of `k` operating sites uses one facility selection and `k` fixed-network solves. Expansion uses one facility selection and `k² + 2k` fixed-network solves across the original failures, expansions, and expanded failures. The model evaluates one failure at a time and one expansion site at a time. Physical feasibility, costs of adding beds, and replacement facilities are outside its scope.

### Recorded Frostbridge analysis

The normal network accommodated 610 of 713 people. Of seven closure scenarios, Mill School was most consequential, leaving 495 accommodated (69.42%) and adding 115 unmet people. Average coverage across the tested closures was 73.33%.

Northbank Center ranked first under both 20-bed objectives. Normal accommodation rose to 630 (88.36%), with 83 people still unmet. Worst-case accommodation rose from 495 to 515, a 2.81 percentage-point coverage gain. Normal average travel rose from 826.56 m to 857.46 m. [Recorded rankings, zone impacts, and local runtimes](../examples/phase3-frostbridge-results.json)

## Lambda handler

The direct-invocation handler is `nightreach.lambda_handler.lambda_handler`. An empty event object runs Frostbridge. Select Hyderabad with `"scenario_id":"hyderabad"`. Direct and local callers can supply an inline `scenario` instead of a selector. Both support an `overrides` object. The public endpoint only permits selectors for bundled scenarios. The default operation returns the same JSON-serializable comparison as the CLI. The bundled scenario JSON belongs alongside the Python modules in the deployment package. [AWS Lambda Python handler documentation](https://docs.aws.amazon.com/lambda/latest/dg/python-handler.html)

The existing `POST /api/solve` gateway forwards these operations to the same URL configured by `NIGHTREACH_SOLVER_URL`. Apply `overrides` with any operation to use the same scenario edits as the workspace.

| Operation | Example event | Result |
| --- | --- | --- |
| `solve` (default) | `{}` | Baseline and optimized plans |
| `resilience` | `{"operation":"resilience"}` | Normal plan, ranked closure trials with disrupted plans and zone changes, aggregate coverage, solver timing |
| `expansion` | `{"operation":"expansion","additional_beds":20}` | Normal plan, candidate plans and per-failure results, both rankings, solver timing |
| `network` | `{"operation":"network","overrides":{"budget":24}}` | Both optimal configurations, their critical-closure maps, and the sampled budget frontier |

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
