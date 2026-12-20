import { BedDouble, ChevronDown, CircleDollarSign, DoorClosed, LoaderCircle, Play, RotateCcw, Route, SlidersHorizontal, Users, X } from "lucide-react";
import { nameFromId, number, type Scenario, type ScenarioOverrides } from "@/lib/scenario";

export interface Draft {
  budget: string;
  distance: string;
  closed: string[];
  demand: Record<string, number>;
  capacity: Record<string, number>;
}

export function defaultDraft(scenario: Scenario): Draft {
  return {
    budget: String(scenario.budget),
    distance: String(scenario.max_travel_distance_m),
    closed: [],
    demand: {},
    capacity: {},
  };
}

function integer(value: string) {
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value));
}

export function toOverrides(draft: Draft): ScenarioOverrides | null {
  if (!integer(draft.budget) || !integer(draft.distance)) return null;
  const ordered = (changes: Record<string, number>) =>
    Object.fromEntries(Object.entries(changes).sort(([a], [b]) => a.localeCompare(b)));
  return {
    budget: Number(draft.budget),
    max_travel_distance_m: Number(draft.distance),
    closed_shelters: [...draft.closed].sort(),
    demand_increases: ordered(draft.demand),
    capacity_increases: ordered(draft.capacity),
  };
}

interface AdjustmentProps {
  kind: "demand" | "capacity";
  options: { id: string; base: number }[];
  selected: string;
  onSelect: (id: string) => void;
  changes: Record<string, number>;
  onChange: (id: string, value: number) => void;
}

function Adjustment({ kind, options, selected, onSelect, changes, onChange }: AdjustmentProps) {
  const demand = kind === "demand";
  const title = demand ? "Demand increases" : "Capacity expansion";
  const Icon = demand ? Users : BedDouble;
  const option = options.find((item) => item.id === selected);
  return (
    <div className="control-group">
      <label className="control-title" htmlFor={`${kind}-target`}><Icon size={15} />{title}</label>
      <div className="adjustment-fields">
        <div className="select-wrap">
          <select id={`${kind}-target`} value={selected} onChange={(event) => onSelect(event.target.value)}>
            <option value="">{demand ? "Choose zone" : "Choose shelter"}</option>
            {options.map(({ id }) => <option key={id} value={id}>{nameFromId(id)}</option>)}
          </select>
          <ChevronDown size={13} />
        </div>
        <input
          aria-label={demand ? "Additional people" : "Additional beds"}
          className="adjustment-amount"
          type="text"
          inputMode="numeric"
          placeholder={demand ? "+ people" : "+ beds"}
          disabled={!selected}
          value={selected ? (changes[selected] ?? "") : ""}
          onChange={(event) => {
            const value = event.target.value;
            if (value === "" || integer(value)) onChange(selected, Number(value));
          }}
        />
      </div>
      {option && <p className="field-help">Base {demand ? "demand" : "capacity"} {number.format(option.base)} {demand ? "people" : "beds"}</p>}
      <div className="chips">
        {Object.entries(changes).map(([id, amount]) => (
          <button type="button" key={id} onClick={() => onChange(id, 0)} aria-label={`Remove ${kind} adjustment for ${nameFromId(id)}`}>
            {nameFromId(id)} +{number.format(amount)} <X size={12} />
          </button>
        ))}
      </div>
    </div>
  );
}

interface ControlsProps {
  scenario: Scenario;
  draft: Draft;
  onChange: (draft: Draft) => void;
  busy: boolean;
  pending: boolean;
  valid: boolean;
  onRun: () => void;
  onReset: () => void;
  demandTarget: string;
  capacityTarget: string;
  onDemandTarget: (id: string) => void;
  onCapacityTarget: (id: string) => void;
}

export function ScenarioControls({
  scenario, draft, onChange, busy, pending, valid, onRun, onReset,
  demandTarget, capacityTarget, onDemandTarget, onCapacityTarget,
}: ControlsProps) {
  function changeAdjustment(kind: "demand" | "capacity", id: string, value: number) {
    const changes = { ...draft[kind] };
    if (value) changes[id] = value;
    else delete changes[id];
    onChange({ ...draft, [kind]: changes });
  }

  return (
    <aside className="panel scenario-panel" aria-labelledby="controls-title">
      <div className="panel-heading controls-heading">
        <div className="heading-icon"><SlidersHorizontal size={17} /></div>
        <div><h2 id="controls-title">Scenario controls</h2><p>Adjust inputs, then run the solver.</p></div>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); if (valid && !busy) onRun(); }}>
        <fieldset disabled={busy} className="control-fields">
          <div className="control-group">
            <label className="control-title" htmlFor="budget"><CircleDollarSign size={15} />Available budget</label>
            <div className="unit-input">
              <input id="budget" type="text" inputMode="numeric" value={draft.budget}
                aria-invalid={!integer(draft.budget)}
                onChange={(event) => onChange({ ...draft, budget: event.target.value })} />
              <span>cost units</span>
            </div>
          </div>
          <div className="control-group">
            <label className="control-title" htmlFor="max-distance"><Route size={15} />Maximum travel distance</label>
            <div className="unit-input">
              <input id="max-distance" type="text" inputMode="numeric" value={draft.distance}
                aria-invalid={!integer(draft.distance)}
                onChange={(event) => onChange({ ...draft, distance: event.target.value })} />
              <span>meters</span>
            </div>
          </div>
          <details className="control-group closure-control">
            <summary>
              <span className="control-title"><DoorClosed size={15} />Facility closures</span>
              <span className="closure-count">{draft.closed.length || "None"} <ChevronDown size={14} /></span>
            </summary>
            <div className="closure-options">
              {scenario.shelters.map((shelter) => (
                <label key={shelter.id}>
                  <input
                    type="checkbox" disabled={shelter.closed}
                    checked={Boolean(shelter.closed || draft.closed.includes(shelter.id))}
                    onChange={(event) => onChange({
                      ...draft,
                      closed: event.target.checked
                        ? [...draft.closed, shelter.id]
                        : draft.closed.filter((id) => id !== shelter.id),
                    })}
                  />
                  <span>{nameFromId(shelter.id)}</span>
                  <small>{shelter.closed ? "Closed" : shelter.candidate ? "Candidate" : "Existing"}</small>
                </label>
              ))}
            </div>
          </details>
          <Adjustment kind="demand" options={scenario.zones.map(({ id, demand }) => ({ id, base: demand }))}
            selected={demandTarget} onSelect={onDemandTarget} changes={draft.demand}
            onChange={(id, value) => changeAdjustment("demand", id, value)} />
          <Adjustment kind="capacity" options={scenario.shelters.map(({ id, capacity }) => ({ id, base: capacity }))}
            selected={capacityTarget} onSelect={onCapacityTarget} changes={draft.capacity}
            onChange={(id, value) => changeAdjustment("capacity", id, value)} />
        </fieldset>
        <div className="control-actions">
          {!valid && <p className="field-error" role="status">Enter whole, nonnegative numbers for budget and distance.</p>}
          <button type="submit" className="run-button" disabled={busy || !valid}>
            {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Play size={15} fill="currentColor" />}
            {busy ? "Solving scenario…" : "Run optimization"}
          </button>
          <button type="button" className="reset-button" onClick={onReset} disabled={busy}>
            <RotateCcw size={14} /> Reset to defaults
          </button>
          {pending && valid && !busy && <p className="pending-note">Changes pending recalculation</p>}
        </div>
      </form>
    </aside>
  );
}
