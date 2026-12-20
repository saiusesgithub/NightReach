import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowDownRight, BedDouble, Clock3, Gauge, LoaderCircle, ShieldAlert, ShieldCheck, Target, UsersRound, Waypoints } from "lucide-react";
import { CityMap } from "./city-map";
import type { ExpansionObjective, ExpansionResult, ResilienceResult, WorkspaceView } from "@/lib/analysis";
import { formatDistance, formatPct, formatRuntime, nameFromId, number, type Plan, type Scenario, type ScenarioId, type ScenarioOverrides, type Strategy } from "@/lib/scenario";
import { solveScenario } from "@/lib/solver-client";

const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const label = (value: string | null | undefined) => value ? nameFromId(value) : "—";
const pct = (value: number | null | undefined) => value == null ? "—" : formatPct(value);
const count = (value: number | null | undefined) => value == null ? "—" : number.format(value);
const delta = (value: number | null | undefined, unit: string) =>
  value == null ? "—" : `${value > 0 ? "+" : value < 0 ? "−" : ""}${decimal.format(Math.abs(value))} ${unit}`;

function useStudy<T>() {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function run(solve: (signal: AbortSignal) => Promise<T>) {
    const controller = new AbortController();
    request.current?.abort();
    request.current = controller;
    setData(undefined);
    setError("");
    setBusy(true);
    try {
      const result = await solve(controller.signal);
      if (!controller.signal.aborted) setData(result);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Analysis failed. Try again.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return { data, error, busy, run };
}

interface ViewProps {
  visible: boolean;
  scenario: Scenario;
  scenarioId: ScenarioId;
  normal?: Plan;
  overrides?: ScenarioOverrides;
  pending: boolean;
}

function StudyStatus({ pending, overrides, error }: { pending: boolean; overrides?: ScenarioOverrides; error: string }) {
  return (
    <>
      {pending && <p className="study-notice" role="status"><AlertTriangle size={15} /> Scenario edits are pending. Apply them in Allocation to analyze the updated network.</p>}
      {!overrides && !pending && <p className="study-notice" role="status">Complete a solver run in Allocation to start analysis.</p>}
      {error && <p className="error-banner" role="alert"><AlertTriangle size={16} /> {error}</p>}
    </>
  );
}

function StudyComparison({ title, normal, after, afterLabel, change, worstBefore, worstAfter }: {
  title: string;
  normal: Plan;
  after: Plan;
  afterLabel: string;
  change: { people: number; coverage: number; travel: number | null; worstCoverage?: number };
  worstBefore?: number | null;
  worstAfter?: number | null;
}) {
  const rows = [
    { name: "Accommodated", before: count(normal.accommodated_demand), after: count(after.accommodated_demand), delta: delta(change.people, "people") },
    { name: "Unmet demand", before: count(normal.unmet_demand), after: count(after.unmet_demand), delta: delta(-change.people, "people") },
    { name: "Coverage", before: pct(normal.coverage_pct), after: pct(after.coverage_pct), delta: delta(change.coverage, "pp") },
    { name: "Average travel", before: formatDistance(normal.average_travel_m), after: formatDistance(after.average_travel_m), delta: delta(change.travel, "m") },
  ];
  if (worstBefore !== undefined) {
    rows.splice(3, 0, {
      name: "Worst-case coverage", before: pct(worstBefore), after: pct(worstAfter),
      delta: delta(change.worstCoverage, "pp"),
    });
  }
  return (
    <section className="panel study-comparison" aria-label={title}>
      <div className="panel-heading"><div className="heading-icon"><Waypoints size={17} /></div>
        <div><h2>{title}</h2><p>Compared with the normal optimized network</p></div>
      </div>
      <table className="comparison-table">
        <thead><tr><th scope="col">Metric</th><th scope="col">Normal</th><th scope="col">{afterLabel}</th><th scope="col">Change</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.name}>
          <th scope="row">{row.name}</th><td>{row.before}</td><td>{row.after}</td><td>{row.delta}</td>
        </tr>)}</tbody>
      </table>
    </section>
  );
}

function ResilienceView({ visible, scenario, scenarioId, normal, overrides, pending }: ViewProps) {
  const { data, error, busy, run } = useStudy<ResilienceResult>();
  const [selectedId, setSelectedId] = useState<string>();
  const [mapView, setMapView] = useState<Strategy>("optimized");
  if (!visible) return null;
  const selected = data?.failures.find((failure) => failure.shelter_id === selectedId) ?? data?.failures[0];
  const closurePlan = selected?.disrupted;
  const startingPlan = data?.normal ?? normal;
  const maxLoss = Math.max(1, data?.failures[0]?.additional_unmet_demand ?? 0);
  return (
    <section className="network-study" aria-labelledby="resilience-title">
      <div className="study-heading">
        <div><h2 id="resilience-title">Network resilience</h2>
          <p>Test the loss of each operating shelter and reassign demand within the remaining network.</p></div>
        {data && <span className="study-runtime"><Clock3 size={14} /> {formatRuntime(data.solver_runtime_ms)} solver time</span>}
      </div>
      <StudyStatus pending={pending} overrides={overrides} error={error} />
      <div className="study-stats">
        <article className="panel study-stat"><span><ShieldAlert size={15} /> Most consequential closure</span>
          <strong className="tone-red">{label(data?.most_consequential_shelter_id)}</strong>
          <small>{data?.failures.length ? `${number.format(data.failures[0].additional_unmet_demand)} additional unmet` : "Highest loss across tested shelters"}</small></article>
        <article className="panel study-stat"><span><Gauge size={15} /> Worst-case coverage</span>
          <strong>{pct(data?.worst_case_coverage_pct)}</strong>
          <small>{data?.worst_case_accommodated_demand != null ? `${count(data.worst_case_accommodated_demand)} people accommodated` : "After the most consequential closure"}</small></article>
        <article className="panel study-stat"><span><UsersRound size={15} /> Average failure coverage</span>
          <strong>{pct(data?.average_coverage_pct)}</strong><small>Equal weight per tested closure</small></article>
        <article className="panel study-stat"><span><Target size={15} /> Closures tested</span>
          <strong>{count(data?.scenarios_evaluated)}</strong><small>One failure per operating site</small></article>
      </div>
      <div className="study-grid">
        <div className="study-main">
          <CityMap scenario={scenario} stale={pending} strategy={mapView} onStrategy={setMapView}
            maxTravelDistance={overrides?.max_travel_distance_m}
            plan={mapView === "optimized" && closurePlan ? closurePlan : startingPlan}
            study={{ title: "Closure impact map", afterLabel: "Disrupted", ready: Boolean(selected),
              description: selected ? `${label(selected.shelter_id)} failure scenario` : "Normal optimized network",
              shelterKind: "closure", shelterId: selected?.shelter_id,
              affectedZones: mapView === "optimized" ? selected?.affected_zones : undefined }} />
          {startingPlan && selected && <StudyComparison title="Closure comparison" normal={startingPlan}
            after={selected.disrupted} afterLabel="Disrupted"
            change={{ people: -selected.additional_unmet_demand, coverage: -selected.coverage_loss_pp, travel: selected.average_travel_change_m }} />}
        </div>
        <aside className="panel study-side" aria-label="Resilience audit">
          <div className="panel-heading"><div className="heading-icon"><ShieldAlert size={17} /></div>
            <div><h2>Single-shelter failures</h2><p>Fixed facility configuration</p></div></div>
          <div className="study-side-body">
            <p className="study-copy">Each trial removes one shelter&apos;s available beds. The remaining shelters absorb demand where capacity and travel limits allow. Activation spending stays committed.</p>
            <button type="button" className="run-button" disabled={!overrides || pending || busy}
              onClick={() => {
                setSelectedId(undefined);
                setMapView("optimized");
                void run((signal) => solveScenario({ operation: "resilience", scenario_id: scenarioId, overrides }, signal));
              }}>
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
              {busy ? "Testing closures…" : "Run resilience audit"}
            </button>
            {data && (data.failures.length ? (
              <>
                <div className="study-rank-heading"><h3>Vulnerability ranking</h3><span>Additional unmet</span></div>
                <ol className="study-ranking">
                  {data.failures.map((item, index) => (
                    <li key={item.shelter_id}><button type="button" aria-pressed={item.shelter_id === selected?.shelter_id}
                      onClick={() => { setSelectedId(item.shelter_id); setMapView("optimized"); }}>
                      <span className="study-rank-number">{index + 1}</span><span className="study-rank-name">{label(item.shelter_id)}</span>
                      <strong className="tone-red">{count(item.additional_unmet_demand)}</strong>
                      <span className="study-rank-track" aria-hidden="true"><i style={{ width: `${100 * item.additional_unmet_demand / maxLoss}%` }} /></span>
                    </button></li>
                  ))}
                </ol>
              </>
            ) : <p className="study-copy">No operating shelters are available to test in this scenario.</p>)}
            {selected && (
              <div className="study-detail">
                <div className="study-rank-heading"><h3>Affected zones</h3><span>{formatRuntime(selected.solver_runtime_ms)}</span></div>
                {selected.affected_zones.length ? <ul className="zone-impact-list">
                  {selected.affected_zones.map((zone) => <li key={zone.zone_id}>{nameFromId(zone.zone_id)}
                    <span className={zone.additional_unmet_demand > 0 ? "tone-red" : zone.additional_unmet_demand < 0 ? "tone-mint" : "tone-amber"}>
                      {zone.additional_unmet_demand ? delta(zone.additional_unmet_demand, "unmet") : "Reassigned"}
                    </span></li>)}
                </ul> : <p className="study-copy">No assignments changed for this closure.</p>}
              </div>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}

function ExpansionView({ visible, scenario, scenarioId, normal, overrides, pending }: ViewProps) {
  const { data, busy, error, run } = useStudy<ExpansionResult>();
  const [beds, setBeds] = useState("20");
  const [objective, setObjective] = useState<ExpansionObjective>("normal");
  const [selectedId, setSelectedId] = useState<string>();
  const [mapView, setMapView] = useState<Strategy>("optimized");
  if (!visible) return null;

  const valid = /^\d+$/.test(beds) && Number.isSafeInteger(Number(beds));
  const current = valid && data?.additional_beds === Number(beds) ? data : undefined;
  const recommendation = current?.recommended_shelter_ids[objective];
  const options = new Map(current?.options.map((item) => [item.shelter_id, item]));
  const selected = options.get(selectedId ?? recommendation ?? current?.rankings[objective][0] ?? "");
  const expanded = selected?.expanded;
  const startingPlan = current?.normal ?? normal;
  const useResilience = objective === "resilience";
  const leadingOption = recommendation ? options.get(recommendation) : undefined;

  return (
    <section className="network-study" aria-labelledby="expansion-title">
      <div className="study-heading">
        <div><h2 id="expansion-title">Capacity expansion</h2>
          <p>Place the full bundle at one operating shelter and compare coverage under normal conditions and closures.</p></div>
        {current && <span className="study-runtime"><Clock3 size={14} /> {formatRuntime(current.solver_runtime_ms)} solver time</span>}
      </div>
      <StudyStatus pending={pending} overrides={overrides} error={error} />
      <div className="study-stats">
        <article className="panel study-stat"><span><Target size={15} /> Recommended placement</span>
          <strong className="tone-mint">{current ? recommendation ? label(recommendation) : "No improvement" : "—"}</strong>
          <small>{useResilience ? "Single-failure resilience objective" : "Normal coverage objective"}</small></article>
        <article className="panel study-stat"><span><UsersRound size={15} /> Added accommodation</span>
          <strong>{leadingOption ? delta(leadingOption.additional_accommodated_demand, "people") : "—"}</strong>
          <small>{leadingOption ? `${count(leadingOption.expanded.unmet_demand)} unmet after placement` : "People gained during normal operation"}</small></article>
        <article className="panel study-stat"><span><Gauge size={15} /> Worst-case coverage</span>
          <strong>{pct(leadingOption?.worst_case_coverage_pct ?? current?.normal_worst_case_coverage_pct)}</strong>
          <small>{current ? `From ${pct(current.normal_worst_case_coverage_pct)} before placement` : "Across the same single-shelter failures"}</small></article>
        <article className="panel study-stat"><span><BedDouble size={15} /> Sites evaluated</span>
          <strong>{count(current?.options.length)}</strong><small>{current ? `${count(current.additional_beds)} beds at each site, one at a time` : "Operating shelters only"}</small></article>
      </div>
      <div className="study-grid">
        <div className="study-main">
          <CityMap scenario={scenario} stale={pending} strategy={mapView} onStrategy={setMapView}
            maxTravelDistance={overrides?.max_travel_distance_m}
            plan={mapView === "optimized" && expanded ? expanded : startingPlan}
            study={{ title: "Placement map", afterLabel: "With beds", ready: Boolean(selected),
              description: selected ? `${label(selected.shelter_id)} · ${count(current?.additional_beds)} additional beds` : "Normal optimized network",
              shelterId: selected?.shelter_id, shelterKind: "expansion" }} />
          {startingPlan && selected && current && <StudyComparison title="Placement comparison"
            normal={startingPlan} after={selected.expanded} afterLabel="With beds"
            worstBefore={current.normal_worst_case_coverage_pct} worstAfter={selected.worst_case_coverage_pct}
            change={{ people: selected.additional_accommodated_demand, coverage: selected.coverage_gain_pp, travel: selected.average_travel_change_m,
              worstCoverage: selected.worst_case_coverage_gain_pp }} />}
        </div>
        <aside className="panel study-side" aria-label="Placement analysis">
          <div className="panel-heading"><div className="heading-icon"><BedDouble size={17} /></div>
            <div><h2>Placement analysis</h2><p>Capacity-planning scenario</p></div></div>
          <div className="study-side-body">
            <p className="study-copy">Compare one-site placements with the same facilities and travel limits. The model assumes usable beds. Physical feasibility and costs are outside the analysis.</p>
            <form className="study-form" onSubmit={(event) => {
              event.preventDefault();
              if (!valid || !overrides || pending || busy) return;
              setSelectedId(undefined);
              setMapView("optimized");
              void run((signal) => solveScenario({ operation: "expansion", scenario_id: scenarioId, additional_beds: Number(beds), overrides }, signal));
            }}>
              <label className="control-title" htmlFor="study-beds"><BedDouble size={15} /> Additional beds</label>
              <div className="unit-input"><input id="study-beds" value={beds} inputMode="numeric" type="text"
                aria-invalid={!valid} disabled={busy} onChange={(event) => { setBeds(event.target.value); setSelectedId(undefined); }} /><span>beds</span></div>
              {!valid && <p className="field-error">Enter a whole, nonnegative number of beds.</p>}
              {data && !current && valid && <p className="pending-note">Run placement again to apply the new bed count.</p>}
              <button type="submit" className="run-button" disabled={!valid || !overrides || pending || busy}>
                {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Target size={16} />}
                {busy ? "Evaluating sites…" : "Analyze placement"}
              </button>
            </form>
            <div className="study-objective">
              <label className="control-title" htmlFor="placement-objective"><Gauge size={15} /> Ranking objective</label>
              <div className="select-wrap">
                <select id="placement-objective" value={objective} onChange={(event) => {
                  setObjective(event.target.value === "resilience" ? "resilience" : "normal");
                  setSelectedId(undefined);
                  setMapView("optimized");
                }}>
                  <option value="normal">Normal coverage</option><option value="resilience">Single-failure resilience</option>
                </select>
              </div>
            </div>
            {current && (
              <>
                <div className="study-objective-summary">
                  <div><span>Normal coverage</span><strong>{current.recommended_shelter_ids.normal ? label(current.recommended_shelter_ids.normal) : "No improvement"}</strong></div>
                  <div><span>Failure resilience</span><strong>{current.recommended_shelter_ids.resilience ? label(current.recommended_shelter_ids.resilience) : "No improvement"}</strong></div>
                </div>
                <div className="study-rank-heading"><h3>Ranked alternatives</h3>
                  <span>{useResilience ? "Worst-case covered" : "Added accommodation"}</span></div>
                {current.options.length ? <ol className="study-ranking expansion-ranking">
                  {current.rankings[objective].map((id, index) => {
                    const item = options.get(id);
                    if (!item) return null;
                    return <li key={id}><button type="button" aria-pressed={id === selected?.shelter_id}
                      onClick={() => { setSelectedId(id); setMapView("optimized"); }}>
                      <span className="study-rank-number">{index + 1}</span><span className="study-rank-name">{label(item.shelter_id)}</span>
                      <strong className="tone-mint">{useResilience ? count(item.worst_case_accommodated_demand) :
                        (item.additional_accommodated_demand ? `+${count(item.additional_accommodated_demand)}` : "0")}</strong>
                    </button></li>;
                  })}
                </ol> : <p className="study-copy">No operating shelter is available for expansion.</p>}
                <div className="study-detail study-explanation">
                  <h3><ArrowDownRight size={15} /> Why this ranking?</h3>
                  <p>{useResilience
                    ? "Ranks by worst-case accommodation across the same original shelter failures. Ties favor higher normal accommodation, then shorter total travel."
                    : "Ranks by normal accommodation. Ties favor shorter total person-meters of travel."}</p>
                  {current.options.length > 0 && !recommendation && <p>This bundle produces no improvement under this objective.</p>}
                  {leadingOption && <p>{label(leadingOption.shelter_id)} accommodates {count(leadingOption.expanded.accommodated_demand)} in normal operation
                    and {count(leadingOption.worst_case_accommodated_demand)} in its worst failure, with {count(leadingOption.expanded.total_travel_person_m)} person-meters of normal travel.</p>}
                  {useResilience && <p>When the expanded site fails, its added beds are unavailable too.</p>}
                </div>
              </>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}

export function NetworkAnalysis({ view, ...props }: Omit<ViewProps, "visible"> & { view: WorkspaceView }) {
  return <>
    <ResilienceView {...props} visible={view === "resilience"} />
    <ExpansionView {...props} visible={view === "expansion"} />
  </>;
}
