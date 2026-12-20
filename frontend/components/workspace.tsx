"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, BedDouble, GitCompareArrows, LoaderCircle, Map, MapPin, Radio, ShieldCheck } from "lucide-react";
import { CityMap } from "./city-map";
import { NetworkAnalysis } from "./network-analysis";
import { NetworkDesign } from "./network-design";
import { Comparison, Kpis, Method } from "./results";
import { defaultDraft, ScenarioControls, toOverrides, type Draft } from "./scenario-controls";
import { solveScenario } from "@/lib/solver-client";
import type { WorkspaceView } from "@/lib/analysis";
import { strategyName, type Scenario, type ScenarioId, type ScenarioOverrides, type SolveResult, type Strategy } from "@/lib/scenario";

interface CompletedRun {
  input: string;
  result: SolveResult;
  overrides: ScenarioOverrides;
}

const views = [
  { id: "allocation", title: "Allocation", Icon: Map },
  { id: "network", title: "Network design", Icon: GitCompareArrows },
  { id: "resilience", title: "Resilience", Icon: ShieldCheck },
  { id: "expansion", title: "Capacity expansion", Icon: BedDouble },
] as const;

export function Workspace({ scenario, scenarioId }: { scenario: Scenario; scenarioId: ScenarioId }) {
  const [draft, setDraft] = useState(() => defaultDraft(scenario));
  const [view, setView] = useState<WorkspaceView>("allocation");
  const [strategy, setStrategy] = useState<Strategy>("optimized");
  const [completed, setCompleted] = useState<CompletedRun>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [demandTarget, setDemandTarget] = useState("");
  const [capacityTarget, setCapacityTarget] = useState("");
  const [inspectorTarget, setInspectorTarget] = useState<HTMLDivElement | null>(null);
  const request = useRef<AbortController | null>(null);

  const run = useCallback(async (overrides: ScenarioOverrides) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setBusy(true);
    try {
      const result = await solveScenario({ scenario_id: scenarioId, overrides }, controller.signal);
      if (!controller.signal.aborted) setCompleted({ input: JSON.stringify(overrides), result, overrides });
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : "The optimization request failed.");
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [scenarioId]);

  useEffect(() => {
    const overrides = toOverrides(defaultDraft(scenario));
    if (overrides) void run(overrides);
    return () => request.current?.abort();
  }, [run, scenario]);

  const overrides = toOverrides(draft);
  const stale = Boolean(completed && completed.input !== JSON.stringify(overrides));
  const result = completed?.result;
  const status = busy ? (completed ? "Solver running" : "Connecting to solver") :
    error ? "Solver unavailable" : completed ? "Solver connected" : "Solver waiting";
  const geographic = scenarioId === "hyderabad";

  function reset() {
    const initial = defaultDraft(scenario);
    setDraft(initial);
    setDemandTarget("");
    setCapacityTarget("");
    const defaults = toOverrides(initial);
    if (defaults) void run(defaults);
  }

  return (
    <div className={geographic ? "editorial-planner hyderabad-workspace" : "editorial-planner"}>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="editorial-wordmark" aria-label="NightReach home">Night<i>Reach.</i></Link>
          <span className="top-divider" />
          <span className="top-tagline">Winter shelter planner</span>
          <div className="top-status">
            <span className={`connection ${error ? "offline" : busy ? "working" : ""}`} role="status">
              {busy ? <LoaderCircle size={14} className="animate-spin" /> : <span className="status-dot" />}
              {status}
            </span>
          </div>
        </div>
        {geographic && <div className="geography-notice">
          <strong>Hyderabad geography. Demand, shelter locations and capacities are simulated.</strong>
          <span>Costs are simulated. Distances are straight-line estimates.</span>
        </div>}
      </header>
      <main className="workspace">
        <div className="atlas-navigation">
          <div className="atlas-location">
            <MapPin size={15} aria-hidden="true" />
            <h1 id="scenario-title">{scenario.name}</h1>
          </div>
          <nav aria-label="Planning views" className="planning-views">
            {views.map(({ id, title, Icon }) => <button key={id} type="button" aria-pressed={view === id}
              onClick={() => setView(id)}><Icon size={16} /> {title}</button>)}
          </nav>
          <span className="atlas-context">{scenario.zones.length} zones · {scenario.shelters.length} shelter sites</span>
        </div>
        {view === "allocation" && <>
        <div className="metric-heading">
          <span><Radio size={14} /> {strategyName[strategy]} overview</span>
          <span className={stale ? "tone-amber" : ""} role="status">
            {stale ? "Showing last run · recalculation pending" :
              busy ? (result ? "Running solver · showing last run" : "Running the default scenario…") :
                error ? (result ? "Showing last successful run" : "Awaiting solver results") :
                  result ? "Current solver result" : "Awaiting solver results"}
          </span>
        </div>
        {error && <div className="error-banner" role="alert"><AlertTriangle size={17} /> <span>{error}</span></div>}
        <div className="atlas-grid allocation-atlas">
          <div className="atlas-main" aria-busy={busy}>
            <Kpis plan={result?.[strategy]} budget={result?.budget} />
            <CityMap scenario={scenario} plan={result?.[strategy]} strategy={strategy} onStrategy={setStrategy}
              stale={stale} maxTravelDistance={result?.max_travel_distance_m} inspectorTarget={inspectorTarget} />
          </div>
          <div className="editorial-planner-rail">
            <div className="editorial-inspector-slot" ref={setInspectorTarget} />
            <ScenarioControls scenario={scenario} draft={draft} onChange={setDraft} busy={busy} pending={stale}
              valid={overrides !== null} onRun={() => { if (overrides) void run(overrides); }} onReset={reset}
              demandTarget={demandTarget} capacityTarget={capacityTarget}
              onDemandTarget={setDemandTarget} onCapacityTarget={setCapacityTarget} />
          </div>
        </div>
        <Comparison result={result} stale={stale} />
        <Method result={result} stale={stale} />
        </>}
        {view === "network" && <NetworkDesign key={`network:${completed?.input}`} scenario={scenario} scenarioId={scenarioId} base={result?.optimized}
          overrides={completed?.overrides} pending={stale || busy} onBudget={(budget) => {
            if (!overrides || stale || busy) return;
            setDraft({ ...draft, budget: String(budget) });
            setView("allocation");
            void run({ ...overrides, budget });
          }} />}
        <NetworkAnalysis key={completed?.input ?? "initial"} view={view} scenario={scenario} scenarioId={scenarioId}
          normal={result?.optimized} overrides={completed?.overrides} pending={stale} />
        <footer className="workspace-footer">
          <Link href={geographic ? "/frostbridge" : "/planner"}>{geographic ? "Frostbridge test scenario" : "Hyderabad planner"} <ArrowUpRight size={13} aria-hidden="true" /></Link>
          <span>Planning prototype. For demonstration only.</span>
        </footer>
      </main>
    </div>
  );
}
