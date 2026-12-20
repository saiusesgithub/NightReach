import { useEffect, useRef, useState } from "react";
import { Activity, ArrowRight, ChartNoAxesCombined, CircleHelp, Crosshair, ShieldAlert } from "lucide-react";
import type { FrontierPoint, NetworkMetrics, NetworkObjective, NetworkResult } from "@/lib/analysis";
import { formatDistance, formatPct, formatRuntime, nameFromId, number, type Plan, type Scenario, type ScenarioId, type ScenarioOverrides, type Strategy } from "@/lib/scenario";
import { solveScenario } from "@/lib/solver-client";
import { CityMap } from "./city-map";

const OBJECTIVES = {
  coverage_first: "Coverage-first",
  resilience_first: "Resilience-first",
} as const;
const objectiveKeys = ["coverage_first", "resilience_first"] as const;

function displayDelta(value: number | null, coverage: number | null) {
  if (value === null) return "First sample";
  const signed = (amount: number) => `${amount > 0 ? "+" : ""}${number.format(amount)}`;
  return `${signed(value)} people${coverage === null ? "" : ` · ${signed(coverage)} pp`}`;
}

function Facilities({ ids }: { ids: string[] }) {
  return ids.length > 0
    ? <ul className="design-facilities">{ids.map((id) => <li key={id}>{nameFromId(id)}</li>)}</ul>
    : <span className="field-help">No temporary shelters opened</span>;
}

function FrontierChart({ points, objective, selectedBudget, onSelect }: {
  points: FrontierPoint[];
  objective: NetworkObjective;
  selectedBudget: number;
  onSelect: (budget: number) => void;
}) {
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(748);
  useEffect(() => {
    const element = plot.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(270, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const left = 44;
  const right = width - 22;
  const top = 14;
  const bottom = 186;
  const maxBudget = Math.max(points.at(-1)?.budget ?? 0, 1);
  const x = (budget: number) => left + (right - left) * budget / maxBudget;
  const y = (coverage: number) => bottom - (bottom - top) * coverage / 100;
  const point = points.find((item) => item.budget === selectedBudget) ?? points[0];
  return (
    <div className="frontier-chart" ref={plot}>
      <svg viewBox={`0 0 ${width} 218`} role="img" aria-label={`${OBJECTIVES[objective]} normal and worst-case coverage by budget`}>
        {[0, 25, 50, 75, 100].map((value) => (
          <g className="frontier-axis" key={value}>
            <path d={`M${left} ${y(value)}H${right}`} />
            <text x={left - 9} y={y(value) + 4} textAnchor="end">{value}%</text>
          </g>
        ))}
        <line className="frontier-guide" x1={x(point.budget)} x2={x(point.budget)} y1={top} y2={bottom} />
        {(["normal_coverage_pct", "worst_case_coverage_pct"] as const).map((metric) => (
          <g key={metric} className={metric === "normal_coverage_pct" ? "frontier-normal" : "frontier-worst"}>
            <polyline points={points.map((p) => `${x(p.budget)},${y(p[objective][metric])}`).join(" ")} />
            {points.map((p) => (
              <g key={p.budget}>
                <circle cx={x(p.budget)} cy={y(p[objective][metric])} r={p.budget === point.budget ? 5 : 3} />
                <circle cx={x(p.budget)} cy={y(p[objective][metric])} r="11" className="frontier-hit" onClick={() => onSelect(p.budget)}>
                  <title>{`${p.budget} budget units · ${formatPct(p[objective][metric])} ${metric.startsWith("normal") ? "normal" : "worst-case"} coverage`}</title>
                </circle>
              </g>
            ))}
          </g>
        ))}
        {points.map((p, index) => (
          <g className="frontier-axis" key={p.budget}>
            <path d={`M${x(p.budget)} ${bottom}v5`} />
            {(width >= 480 || index % 2 === 0 || index === points.length - 1) &&
              <text x={x(p.budget)} y={bottom + 19} textAnchor="middle"
                className={p.budget === point.budget ? "frontier-selected" : ""}>{p.budget}</text>}
          </g>
        ))}
      </svg>
    </div>
  );
}

function Frontier({ result, objective, appliedBudget, pending, onBudget }: {
  result: NetworkResult;
  objective: NetworkObjective;
  appliedBudget: number;
  pending: boolean;
  onBudget: (budget: number) => void;
}) {
  const [budget, setBudget] = useState(result.budget);
  const point = result.frontier.find((item) => item.budget === budget) ?? result.frontier[0];
  const metrics = point[objective];
  return (
    <section className="panel frontier" aria-labelledby="frontier-title">
      <div className="panel-heading"><div className="heading-icon"><ChartNoAxesCombined size={18} /></div>
        <div><h2 id="frontier-title">Budget efficiency frontier</h2>
          <p>{OBJECTIVES[objective]} · {result.frontier.length} evaluated budget levels · same demand and travel limit</p></div>
      </div>
      <div className="frontier-layout">
        <div className="frontier-plot">
          <div className="frontier-legend"><span><i /> Normal coverage</span><span><i /> Worst single closure</span></div>
          <FrontierChart points={result.frontier} selectedBudget={point.budget} objective={objective} onSelect={setBudget} />
          <p className="frontier-caption">Available activation budget (units)</p>
        </div>
        <div className="frontier-readout">
          <label htmlFor="frontier-budget">Inspect budget</label>
          <select id="frontier-budget" value={point.budget} onChange={(event) => setBudget(Number(event.target.value))}>
            {result.frontier.map((sample) => <option key={sample.budget} value={sample.budget}>{sample.budget} units</option>)}
          </select>
          <dl>
            <div><dt>Normal / worst-case coverage</dt><dd>{formatPct(metrics.normal_coverage_pct)} / {formatPct(metrics.worst_case_coverage_pct)}</dd></div>
            <div><dt>Normal gain vs prior sample</dt><dd>{displayDelta(metrics.normal_gain_people, metrics.normal_gain_pp)}</dd></div>
            <div><dt>Worst-case gain vs prior sample</dt><dd>{displayDelta(metrics.worst_case_gain_people, metrics.worst_case_gain_pp)}</dd></div>
            <div><dt>Activation spending</dt><dd>{metrics.spending} / {point.budget} units</dd></div>
          </dl>
          <p className="field-help">Temporary shelters selected</p>
          <Facilities ids={metrics.activated_shelters} />
          {point.budget !== appliedBudget && <button type="button" className="reset-button frontier-adopt" disabled={pending} onClick={() => onBudget(point.budget)}>
            Use {point.budget}-unit budget <ArrowRight size={14} />
          </button>}
        </div>
      </div>
    </section>
  );
}

function ObjectiveComparison({ result, objective, onObjective }: {
  result: NetworkResult;
  objective: NetworkObjective;
  onObjective: (value: NetworkObjective) => void;
}) {
  const metrics = result.plans[objective];
  const { coverage_first: coverage, resilience_first: resilience } = result.plans;
  const same = coverage.active_shelters.join() === resilience.active_shelters.join();
  const normalLoss = coverage.normal_accommodated - resilience.normal_accommodated;
  const worstGain = resilience.worst_case_accommodated - coverage.worst_case_accommodated;
  const rows: Array<[string, (m: NetworkMetrics) => string]> = [
    ["Normal coverage", (m) => formatPct(m.normal_coverage_pct)],
    ["Worst-case coverage", (m) => formatPct(m.worst_case_coverage_pct)],
    ["Spending", (m) => `${m.spending} / ${result.budget} units`],
    ["Average travel", (m) => formatDistance(m.average_travel_m)],
    ["Critical closure", (m) => m.critical_shelter_id ? nameFromId(m.critical_shelter_id) : "No operating sites"],
  ];
  return (
    <aside className="design-rail" aria-label="Network objectives">
      <div className="panel-heading"><div><h2>Network objectives</h2><p>Choose which configuration to map</p></div></div>
      <div className="design-objective-toggle" role="group" aria-label="Network objective">
        {objectiveKeys.map((name) => <button type="button" key={name} aria-pressed={objective === name} onClick={() => onObjective(name)}>{OBJECTIVES[name]}</button>)}
      </div>
      <table className="design-compare">
        <thead><tr><th scope="col">Outcome</th><th scope="col">Coverage</th><th scope="col">Resilience</th></tr></thead>
        <tbody>{rows.map(([metric, value]) => <tr key={metric}>
          <th scope="row">{metric}</th>
          {objectiveKeys.map((name) => <td key={name} data-current={name === objective}>{value(result.plans[name])}</td>)}
        </tr>)}</tbody>
      </table>
      {same && <p className="design-note"><CircleHelp size={15} /> Both objectives select the same facilities at this budget.</p>}
      {!same && <p className="design-note"><CircleHelp size={15} />
        Resilience-first accommodates {number.format(worstGain)} more after the worst closure and{" "}
        {normalLoss ? `${number.format(normalLoss)} fewer in normal operation.` : "the same number in normal operation."}
      </p>}
      <div className="design-rail-section">
        <h3>Temporary shelters</h3>
        <Facilities ids={metrics.activated_shelters} />
      </div>
      <div className="design-rail-section">
        <h3><ShieldAlert size={15} /> Single-closure stress test</h3>
        <p>The map shows how the selected network reallocates beds after its most consequential closure. Activation spending stays committed.</p>
      </div>
    </aside>
  );
}

export function NetworkDesign({ scenario, scenarioId, base, overrides, pending, onBudget }: {
  scenario: Scenario;
  scenarioId: ScenarioId;
  base?: Plan;
  overrides?: ScenarioOverrides;
  pending: boolean;
  onBudget: (budget: number) => void;
}) {
  const [result, setResult] = useState<NetworkResult>();
  const [status, setStatus] = useState<"idle" | "working" | "error">("idle");
  const [error, setError] = useState("");
  const [objective, setObjective] = useState<NetworkObjective>("coverage_first");
  const [mapMode, setMapMode] = useState<Strategy>("baseline");
  const appliedBudget = overrides?.budget ?? scenario.budget;
  const [budgetInput, setBudgetInput] = useState(String(appliedBudget));
  const budget = Number(budgetInput);
  const validBudget = budgetInput.trim() !== "" && Number.isInteger(budget) && budget >= 0 && budget <= 100;
  const current = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => current.current?.abort(), []);

  async function compareObjectives() {
    if (!overrides || pending || !validBudget) return;
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    setStatus("working");
    setError("");
    try {
      const response = await solveScenario({ operation: "network", scenario_id: scenarioId, overrides: { ...overrides, budget } }, controller.signal);
      if (controller.signal.aborted) return;
      setResult(response);
      setStatus("idle");
    } catch (reason) {
      if (controller.signal.aborted) return;
      setStatus("error");
      setError(reason instanceof Error ? reason.message : "Unable to compare network objectives.");
    }
  }

  const plan = result?.plans[objective];
  const disrupted = mapMode === "optimized" && plan?.disrupted;
  const affected = disrupted && plan
    ? plan.normal.zones.flatMap((zone, index) => {
        const after = disrupted.zones[index];
        return after.allocated === zone.allocated ? [] : [{
          zone_id: zone.zone_id, normal_allocated: zone.allocated, disrupted_allocated: after.allocated,
          additional_unmet_demand: after.unmet_demand - zone.unmet_demand,
        }];
      })
    : undefined;

  return (
    <section aria-labelledby="network-title" className="network-design">
      <div className="design-header">
        <div>
          <h2 id="network-title">Network design</h2>
          <p>Compare initial shelter selections for normal coverage and capacity after one facility fails.</p>
        </div>
        <form className="design-form" onSubmit={(event) => { event.preventDefault(); void compareObjectives(); }}>
          <label htmlFor="analysis-budget">Analysis budget</label>
          <input id="analysis-budget" type="number" min="0" max="100" step="1" value={budgetInput}
            onChange={(event) => setBudgetInput(event.target.value)} aria-invalid={!validBudget} required />
          <button className="run-button design-run" type="submit" disabled={!overrides || pending || !validBudget || status === "working"}>
            <Activity size={16} /> {status === "working" ? "Comparing objectives…" : "Compare objectives"}</button>
        </form>
      </div>
      {pending && <p className="study-notice" role="status">Scenario edits are pending. Apply them in Allocation before comparing objectives.</p>}
      {!pending && result && result.budget !== budget && <p className="study-notice" role="status">Showing the {result.budget}-unit comparison until you run the new budget.</p>}
      {error && <p role="alert" className="error-banner">{error}</p>}
      <div className="atlas-grid" aria-busy={status === "working"}>
        <CityMap scenario={scenario} plan={disrupted || plan?.normal || base} strategy={mapMode} onStrategy={setMapMode}
          stale={pending} maxTravelDistance={result?.max_travel_distance_m ?? overrides?.max_travel_distance_m}
          study={{
            title: "Network configuration",
            description: plan ? OBJECTIVES[objective] : "Default optimized allocation",
            afterLabel: "Critical closure",
            ready: Boolean(plan?.disrupted),
            shelterId: disrupted ? plan?.critical_shelter_id ?? undefined : undefined,
            shelterKind: "closure",
            affectedZones: affected,
          }} />
        {result ? <ObjectiveComparison result={result} objective={objective} onObjective={setObjective} />
          : <aside className="design-rail design-placeholder"><Crosshair size={24} /><h3>Compare two planning objectives</h3>
            <p>Coverage-first ranks normal accommodation. Resilience-first ranks the worst modeled outcome after one operating shelter closes, then normal accommodation.</p>
            <p>Both use the same budget, travel limit and demand. Each failure reallocates within its selected network.</p>
          </aside>}
      </div>
      {result && <>
        <Frontier key={result.budget} result={result} objective={objective} appliedBudget={appliedBudget}
          pending={pending || status === "working"} onBudget={onBudget} />
        <p className="design-compute">{result.evaluated_configurations} configurations · {result.additional_failure_solves} additional capacity-only solves · {formatRuntime(result.solver_runtime_ms)} solver time</p>
      </>}
    </section>
  );
}
