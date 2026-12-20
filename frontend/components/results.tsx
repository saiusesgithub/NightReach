import { Activity, ArrowDown, ArrowUp, BedDouble, CircleDollarSign, Clock3, CodeXml, Gauge, GitCompareArrows, Route, Users, UsersRound } from "lucide-react";
import {
  formatDistance, formatPct, formatRuntime, nameFromId, number,
  type Plan, type SolveResult, type Strategy,
} from "@/lib/scenario";

export function Kpis({ plan, budget }: { plan?: Plan; budget?: number }) {
  const cards = [
    { label: "Total demand", Icon: UsersRound, value: plan && number.format(plan.total_demand), unit: "people", tone: "neutral" },
    { label: "Accommodated", Icon: BedDouble, value: plan && number.format(plan.accommodated_demand), unit: "people", tone: "mint" },
    { label: "Unmet demand", Icon: Users, value: plan && number.format(plan.unmet_demand), unit: "people", tone: "red" },
    { label: "Coverage", Icon: Gauge, value: plan && formatPct(plan.coverage_pct), unit: "", tone: "mint" },
    { label: "Budget used", Icon: CircleDollarSign, value: plan && number.format(plan.spending), unit: budget !== undefined ? `/ ${number.format(budget)} units` : "", tone: "amber" },
    { label: "Avg. travel", Icon: Route, value: plan && formatDistance(plan.average_travel_m), unit: "", tone: "neutral" },
  ];
  return (
    <section className="kpi-grid" aria-label="Selected strategy metrics">
      {cards.map(({ label, Icon, value, unit, tone }) => (
        <article key={label} className={`panel kpi-card tone-${tone}`}>
          <div className="kpi-label"><Icon size={15} /> {label}</div>
          <div className="kpi-value" data-metric={label}>{value ?? "—"} {value && unit && <small>{unit}</small>}</div>
        </article>
      ))}
    </section>
  );
}

function WorstZone({ zone }: { zone: Plan["worst_served_zone"] }) {
  return zone ? <>{nameFromId(zone.zone_id)} <span className="metric-detail">{number.format(zone.unmet_demand)} unmet</span></> : "None";
}

function CoverageBar({ title, plan, variant }: { title: string; plan: Plan; variant: Strategy }) {
  return (
    <div className={`coverage-bar ${variant}`}>
      <div className="bar-heading"><span>{title}</span><strong>{formatPct(plan.coverage_pct)}</strong></div>
      <div className="bar-track" role="img" aria-label={`${formatPct(plan.coverage_pct)} accommodated`}>
        <div className="bar-fill" style={{ width: `${plan.coverage_pct}%` }} />
      </div>
      <div className="bar-caption">{number.format(plan.accommodated_demand)} accommodated · {number.format(plan.unmet_demand)} unmet</div>
    </div>
  );
}

export function Comparison({ result, stale }: { result?: SolveResult; stale: boolean }) {
  const baseline = result?.baseline;
  const optimized = result?.optimized;
  const gain = baseline && optimized ? optimized.accommodated_demand - baseline.accommodated_demand : 0;
  const baselineDistance = baseline?.average_travel_m;
  const optimizedDistance = optimized?.average_travel_m;
  const travelChange = baselineDistance != null && optimizedDistance != null
    ? Math.round((optimizedDistance - baselineDistance) * 100) / 100
    : null;
  const budgetValue = (plan: Plan) => (
    <>{number.format(plan.spending)} / {number.format(plan.spending + plan.remaining_budget)} units <span className="metric-detail">{number.format(plan.remaining_budget)} left</span></>
  );
  const rows = [
    { label: "Accommodated", value: (plan: Plan) => number.format(plan.accommodated_demand) },
    { label: "Unmet demand", value: (plan: Plan) => number.format(plan.unmet_demand) },
    { label: "Coverage", value: (plan: Plan) => formatPct(plan.coverage_pct) },
    { label: "Budget used", value: budgetValue },
    { label: "Average travel", value: (plan: Plan) => formatDistance(plan.average_travel_m) },
    { label: "Maximum travel", value: (plan: Plan) => formatDistance(plan.max_travel_m) },
    { label: "Worst-served zone", value: (plan: Plan) => <WorstZone zone={plan.worst_served_zone} /> },
  ];
  return (
    <section className="panel comparison" aria-labelledby="comparison-title">
      <div className="panel-heading">
        <div className="heading-icon"><GitCompareArrows size={17} /></div>
        <div><h2 id="comparison-title">Allocation comparison</h2><p>{stale ? "Last completed run · changes pending" : "Nearest-first baseline and optimized plan under the same constraints."}</p></div>
      </div>
      {baseline && optimized ? (
        <div className="comparison-body">
          <div className="coverage-summary">
            <CoverageBar title="Nearest-first baseline" plan={baseline} variant="baseline" />
            <CoverageBar title="NightReach optimized" plan={optimized} variant="optimized" />
            <div className="tradeoff" aria-label="Optimization trade-offs">
              <div className={gain ? "tradeoff-row tone-mint" : "tradeoff-row"}>
                {gain > 0 ? <ArrowUp size={15} /> : <Activity size={15} />}
                <span>{gain > 0 ? `${number.format(gain)} more people accommodated` : "Same number accommodated"}</span>
              </div>
              <div className={travelChange && travelChange > 0 ? "tradeoff-row tone-amber" : "tradeoff-row"}>
                {travelChange === null || travelChange === 0 ? <Route size={15} /> : travelChange > 0 ? <ArrowUp size={15} /> : <ArrowDown size={15} />}
                <span>{travelChange === null ? "Average travel comparison unavailable" :
                  travelChange === 0 ? "Same average travel" :
                  `${formatDistance(Math.abs(travelChange))} ${travelChange > 0 ? "farther" : "shorter"} average travel`}</span>
              </div>
            </div>
          </div>
          <table className="comparison-table">
            <thead><tr><th scope="col">Metric</th><th scope="col">Baseline</th><th scope="col">Optimized</th></tr></thead>
            <tbody>{rows.map(({ label, value }) => (
              <tr key={label}><th scope="row">{label}</th><td>{value(baseline)}</td><td>{value(optimized)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className="empty-results">Results will appear after a successful solver run.</p>}
    </section>
  );
}

export function Method({ result, stale }: { result?: SolveResult; stale: boolean }) {
  return (
    <details className="panel method">
      <summary>
        <span className="heading-icon"><CodeXml size={17} /></span>
        <span className="method-title"><strong>Solver method</strong><small>Objectives, constraints, and assumptions</small></span>
        {result && <span className="method-runtime"><Clock3 size={14} /> {formatRuntime(result.solver_runtime_ms.optimized)} {stale ? "last run" : "optimized"}</span>}
        <span className="method-toggle" aria-hidden="true" />
      </summary>
      <div className="method-body">
        <p>NightReach enumerates all budget-feasible subsets of open candidate shelters. For each subset, minimum-cost maximum-flow first maximizes accommodation, then minimizes total person-meters among equally large allocations. Ties across facilities favor lower spending, fewer openings, then shelter IDs.</p>
        <p>The solver enforces zone demand, bed capacity, the activation budget, closures, and the inclusive maximum travel distance. Distances come from a synthetic street-and-bridge model. The allocation has no formal fairness objective.</p>
        {result && <p>Solver execution time{stale && " for the last completed run"} · Baseline {formatRuntime(result.solver_runtime_ms.baseline)} · Optimized {formatRuntime(result.solver_runtime_ms.optimized)}</p>}
      </div>
    </details>
  );
}
