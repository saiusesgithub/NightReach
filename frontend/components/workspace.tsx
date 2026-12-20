"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, BedDouble, FlaskConical, Globe2, LoaderCircle, Map, MapPin, Radio, ShieldCheck, Snowflake } from "lucide-react";
import { CityMap } from "./city-map";
import { NetworkAnalysis } from "./network-analysis";
import { Comparison, Kpis, Method } from "./results";
import { defaultDraft, ScenarioControls, toOverrides, type Draft } from "./scenario-controls";
import { solveScenario } from "@/lib/solver-client";
import type { WorkspaceView } from "@/lib/analysis";
import { strategyName, type Scenario, type ScenarioOverrides, type SolveResult, type Strategy } from "@/lib/scenario";

interface CompletedRun {
  input: string;
  result: SolveResult;
  overrides: ScenarioOverrides;
}

const views = [
  { id: "allocation", title: "Allocation", Icon: Map },
  { id: "resilience", title: "Resilience", Icon: ShieldCheck },
  { id: "expansion", title: "Capacity expansion", Icon: BedDouble },
] as const;

export function Workspace({ scenario }: { scenario: Scenario }) {
  const [draft, setDraft] = useState(() => defaultDraft(scenario));
  const [view, setView] = useState<WorkspaceView>("allocation");
  const [strategy, setStrategy] = useState<Strategy>("optimized");
  const [completed, setCompleted] = useState<CompletedRun>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [demandTarget, setDemandTarget] = useState("");
  const [capacityTarget, setCapacityTarget] = useState("");
  const request = useRef<AbortController | null>(null);

  const run = useCallback(async (overrides: ScenarioOverrides) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setBusy(true);
    try {
      const result = await solveScenario({ overrides }, controller.signal);
      if (!controller.signal.aborted) setCompleted({ input: JSON.stringify(overrides), result, overrides });
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : "The optimization request failed.");
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, []);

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

  function reset() {
    const initial = defaultDraft(scenario);
    setDraft(initial);
    setDemandTarget("");
    setCapacityTarget("");
    const defaults = toOverrides(initial);
    if (defaults) void run(defaults);
  }

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand"><div className="brand-mark"><Snowflake size={23} strokeWidth={1.65} /></div><span>NightReach</span></div>
          <span className="top-divider" />
          <span className="top-tagline">Make every additional bed count.</span>
          <div className="top-status">
            <span className="top-scenario"><MapPin size={14} /> {scenario.name}</span>
            <span className={`connection ${error ? "offline" : busy ? "working" : ""}`} role="status">
              {busy ? <LoaderCircle size={14} className="animate-spin" /> : <span className="status-dot" />}
              {status}
            </span>
            <span className="synthetic"><FlaskConical size={14} /> Synthetic data</span>
          </div>
        </div>
      </header>
      <main className="workspace">
        <section className="workspace-header" aria-labelledby="scenario-title">
          <div>
            <div className="workspace-kicker"><Globe2 size={14} /> WINTER SHELTER RESILIENCE ENGINE</div>
            <h1 id="scenario-title">{scenario.name}</h1>
          </div>
          <div className="scenario-context">
            <MapPin size={16} />
            <span>{scenario.zones.length} demand zones <span className="context-dot">·</span> {scenario.shelters.length} shelter sites</span>
          </div>
        </section>
        <nav aria-label="Planning views" className="planning-views">
          {views.map(({ id, title, Icon }) => <button key={id} type="button" aria-pressed={view === id}
            onClick={() => setView(id)}><Icon size={16} /> {title}</button>)}
        </nav>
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
        <Kpis plan={result?.[strategy]} budget={result?.budget} />
        <div className="main-grid">
          <CityMap scenario={scenario} plan={result?.[strategy]} strategy={strategy} onStrategy={setStrategy} stale={stale} />
          <ScenarioControls scenario={scenario} draft={draft} onChange={setDraft} busy={busy} pending={stale}
            valid={overrides !== null} onRun={() => { if (overrides) void run(overrides); }} onReset={reset}
            demandTarget={demandTarget} capacityTarget={capacityTarget}
            onDemandTarget={setDemandTarget} onCapacityTarget={setCapacityTarget} />
        </div>
        <Comparison result={result} stale={stale} />
        <Method result={result} stale={stale} />
        </>}
        <NetworkAnalysis key={completed?.input ?? "initial"} view={view} scenario={scenario}
          normal={result?.optimized} overrides={completed?.overrides} pending={stale} />
        <footer className="workspace-footer"><Snowflake size={14} /><span>NightReach</span><span>Fictional demand, facilities, and travel distances</span></footer>
      </main>
    </>
  );
}
