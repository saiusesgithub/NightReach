import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Crosshair, GitFork, Map, Type, X } from "lucide-react";
import type { AffectedZone } from "@/lib/analysis";
import { HyderabadMap } from "./hyderabad-map";
import {
  formatDistance, formatPct, nameFromId, number, strategyName,
  type Coordinates, type Flow, type Plan, type Scenario, type Strategy,
} from "@/lib/scenario";

type Selection = { kind: "zone" | "shelter"; id: string };

const width = 940;
const height = 460;
const origin = { x: 470, y: 321 };
const bridgeLevels = [0, 2800];
const projection = ({ x_m, y_m }: Coordinates) => ({
  x: origin.x + x_m * 0.143,
  y: origin.y - y_m * 0.084,
});

const labelSide: Record<string, "left" | "right"> = {
  "alder-ridge": "left", "birch-row": "left", "canal-works": "left", "station-row": "left",
};
const labelOffset: Record<string, number> = { "east-market": -13, "ferry-quarter": -11 };
const zoneRadius = (demand: number) => Math.max(3, Math.min(34, Math.sqrt(demand) * 2.14));

function shelterMarker(shelter: Coordinates, zones: Scenario["zones"], plan?: Plan) {
  const anchor = projection(shelter);
  let nearest: { x: number; y: number; radius: number; distance: number } | undefined;
  for (const zone of zones) {
    const point = projection(zone);
    const distance = Math.hypot(anchor.x - point.x, anchor.y - point.y);
    if (!nearest || distance < nearest.distance) {
      const demand = plan?.zones.find((item) => item.zone_id === zone.id)?.demand ?? zone.demand;
      nearest = { ...point, radius: zoneRadius(demand), distance };
    }
  }
  if (!nearest || nearest.distance >= nearest.radius + 13) return { anchor, marker: anchor };
  const gap = nearest.radius + 13;
  const dx = nearest.distance ? (anchor.x - nearest.x) / nearest.distance : 1;
  const dy = nearest.distance ? (anchor.y - nearest.y) / nearest.distance : 0;
  return { anchor, marker: { x: nearest.x + dx * gap, y: nearest.y + dy * gap } };
}

function flowPath(zone: Coordinates, shelter: Coordinates) {
  const start = projection(zone);
  const end = projection(shelter);
  if ((zone.x_m < 0) !== (shelter.x_m < 0)) {
    const detour = (y: number) => Math.abs(zone.y_m - y) + Math.abs(shelter.y_m - y);
    const bridge = detour(bridgeLevels[0]) <= detour(bridgeLevels[1]) ? bridgeLevels[0] : bridgeLevels[1];
    const { x, y } = projection({ x_m: 0, y_m: bridge });
    const approach = zone.x_m < 0 ? -33 : 33;
    return `M ${start.x} ${start.y} Q ${(start.x + x) / 2} ${y} ${x + approach} ${y} H ${x - approach} Q ${(end.x + x) / 2} ${y} ${end.x} ${end.y}`;
  }
  const bend = Math.min(25, Math.hypot(end.x - start.x, end.y - start.y) * 0.16);
  return `M ${start.x} ${start.y} Q ${(start.x + end.x) / 2 + bend} ${(start.y + end.y) / 2 - bend} ${end.x} ${end.y}`;
}

function CityBackdrop() {
  return (
    <g aria-hidden="true" pointerEvents="none">
      <defs>
        <pattern id="street-blocks" width="110" height="86" patternUnits="userSpaceOnUse" patternTransform="rotate(-9)">
          <path d="M3 4H106V82H3Z M30 4V82 M70 4V82 M3 31H106 M3 62H106" fill="none" stroke="#778d86" strokeOpacity=".32" />
          <path d="M9 10h15v14H9z M36 11h29v14H36z M76 10h23v15H76z M9 37h15v18H9z M36 38h28v16H36z M76 37h23v19H76z M10 68h14v9H10z M36 68h27v9H36z M76 68h22v9H76z" fill="#8fa59a" fillOpacity=".27" />
        </pattern>
        <pattern id="coordinate-grid" x={origin.x} y={origin.y} width="71.5" height="42" patternUnits="userSpaceOnUse">
          <path d="M71.5 0H0V42" fill="none" stroke="#697f77" strokeOpacity=".26" strokeDasharray="2 4" />
        </pattern>
      </defs>
      <rect width={width} height={height} fill="#e4ebe3" />
      <path d="M0 110C130 30 320 19 430 77l25 282C312 451 161 468 0 396ZM512 40C667-15 833 28 940 89v308c-153 67-304 81-430 13Z" fill="url(#street-blocks)" />
      <rect width={width} height={height} fill="url(#coordinate-grid)" />
      <g fill="none" stroke="#879e94" strokeOpacity=".68" strokeWidth="1.4">
        <path d="M0 158 146 98l131 20 171-33M0 296l127-46 125 17 194 54M0 415l152-30 156 19 140-22M132 0l15 98-20 152 25 135-6 75M322 0l-45 118-25 149 56 137 5 56" />
        <path d="m496 85 101-20 151 52 192-24M494 321l161-39 132 45 153-60M501 395l154-1 138 31 147-40M606 0l-9 65 58 217v112l17 66M780 0l-32 117 39 210 6 98-8 35" />
      </g>
      <path d="M454-3c-13 54-1 105 2 145s-21 66-19 101 18 47 17 81-7 91-13 144h55c4-55 12-109 9-148s-19-58-17-80 20-67 17-102-17-92-8-141Z" fill="#a9c7cb" stroke="#84aab0" strokeWidth="2" />
      <path d="M477 0c-10 67 8 105 4 151s-20 66-18 95 20 58 17 83-6 84-11 131" fill="none" stroke="#52828d" strokeOpacity=".55" strokeDasharray="3 7" />
      {bridgeLevels.map((level) => {
        const { y } = projection({ x_m: 0, y_m: level });
        return <g key={level} stroke="#58747b">
          <path d={`M 434 ${y} H 509`} strokeWidth="6" strokeOpacity=".34" />
          <path d={`M 434 ${y} H 509`} strokeWidth="1.5" />
        </g>;
      })}
      <g className="map-geography">
        <text x="75" y="258">WEST BANK</text>
        <text x="808" y="219">EAST BANK</text>
        <text transform="translate(472 262) rotate(-90)">FROST RIVER</text>
      </g>
      <g transform="translate(888 52)" className="map-compass">
        <text x="0" y="-15" textAnchor="middle">N</text>
        <path d="M0-9 5 6 0 3-5 6Z" fill="currentColor" />
      </g>
      <g className="map-coordinates">
        {[-3000, -2000, -1000, 0, 1000, 2000, 3000].map((x_m) => {
          const { x } = projection({ x_m, y_m: 0 });
          return <g key={x_m}><path d={`M${x} 452v8`} /><text x={x} y="448" textAnchor="middle">{x_m / 1000} km</text></g>;
        })}
      </g>
    </g>
  );
}

function matches(flow: Flow, selection: Selection) {
  return selection.kind === "zone" ? flow.zone_id === selection.id : flow.shelter_id === selection.id;
}

function MapInspector({ selection, plan, scenario, travelLimit, onClear }: {
  selection: Selection;
  plan: Plan;
  scenario: Scenario;
  travelLimit: number;
  onClear: () => void;
}) {
  const isZone = selection.kind === "zone";
  const zone = plan.zones.find((item) => item.zone_id === selection.id);
  const use = plan.shelter_utilization.find((item) => item.shelter_id === selection.id);
  const shelter = scenario.shelters.find((item) => item.id === selection.id);
  const flows = plan.flows.filter((flow) => matches(flow, selection)).sort((a, b) => b.people - a.people);
  const status = use?.closed ? "Closed" : use?.active ? (use.candidate ? "Activated candidate" : "Open existing shelter") : "Inactive candidate";
  const connections = zone && isZone && zone.unmet_demand > 0 ? plan.shelter_utilization.map((site) => ({
    ...site, distance: scenario.distances_m[zone.zone_id]?.[site.shelter_id] ?? null,
  })) : [];
  const reachable = connections.filter((site) => site.distance !== null && site.distance <= travelLimit);
  const open = reachable.filter((site) => site.active);
  const inactive = reachable.filter((site) => site.candidate && !site.active && !site.closed);
  const inaccessible = connections.filter((site) => site.distance === null || site.distance > travelLimit);

  return (
    <section className="map-inspector" aria-label={`${nameFromId(selection.id)} details`}>
      <div className="inspector-heading">
        <strong>{nameFromId(selection.id)}</strong>
        <span>{isZone ? "Demand zone" : status}</span>
        <button className="icon-button" type="button" aria-label="Clear map selection" onClick={onClear}><X size={15} /></button>
      </div>
      {isZone && zone ? (
        <div className="inspector-metrics">
          <span>Demand <b>{number.format(zone.demand)}</b></span>
          <span>Allocated <b>{number.format(zone.allocated)}</b></span>
          <span>Unmet <b>{number.format(zone.unmet_demand)}</b></span>
        </div>
      ) : use && shelter && (
        <div className="inspector-metrics">
          <span>Capacity <b>{number.format(use.capacity)} beds</b></span>
          <span>Utilization <b>{number.format(use.allocated)} · {formatPct(use.utilization_pct)}</b></span>
          <span>Activation cost <b>{number.format(shelter.activation_cost ?? 0)} units</b></span>
        </div>
      )}
      <p className="assignment-title">{isZone ? "Assigned shelters" : "Assigned zones"}</p>
      {flows.length ? (
        <ul className="assignments">
          {flows.map((flow) => (
            <li key={`${flow.zone_id}-${flow.shelter_id}`}>
              {nameFromId(isZone ? flow.shelter_id : flow.zone_id)} <ArrowUpRight size={11} />
              <b>{number.format(flow.people)} people</b>
              <span>{formatDistance(scenario.distances_m[flow.zone_id]?.[flow.shelter_id] ?? flow.distance_m)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="field-help">No assignments in this plan.</p>}
      {connections.length > 0 && <details className="zone-evidence">
        <summary>Model evidence <span>{open.length} accessible operating sites · {inaccessible.length} inaccessible links</span></summary>
        <div>
          {open.length > 0 ? <ul>{open.map((site) => <li key={site.shelter_id}>
            {nameFromId(site.shelter_id)} <span>{formatDistance(site.distance)} · {number.format(site.allocated)} of {number.format(site.capacity)} beds assigned · {number.format(site.capacity - site.allocated)} unused</span>
          </li>)}</ul> : <p>No operating shelters within {formatDistance(travelLimit)}.</p>}
          <p><strong>Reachable inactive candidates</strong> · {inactive.length ? inactive.map((site) => nameFromId(site.shelter_id)).join(", ") : "None"}</p>
          <p><strong>Inaccessible links</strong> · {inaccessible.length ? inaccessible.map((site) => `${nameFromId(site.shelter_id)} (${site.distance === null ? "no link" : formatDistance(site.distance)})`).join(", ") : "None"}</p>
          <p>Bed figures describe the displayed network across all zones.</p>
        </div>
      </details>}
    </section>
  );
}

interface StudyMap {
  title: string;
  description: string;
  afterLabel: string;
  ready: boolean;
  shelterId?: string;
  shelterKind: "closure" | "expansion";
  affectedZones?: AffectedZone[];
}

export function CityMap({ scenario, plan, strategy, onStrategy, stale, study, maxTravelDistance, inspectorTarget }: {
  scenario: Scenario;
  plan?: Plan;
  strategy: Strategy;
  onStrategy: (strategy: Strategy) => void;
  stale: boolean;
  study?: StudyMap;
  maxTravelDistance?: number;
  inspectorTarget?: HTMLElement | null;
}) {
  const [selected, setSelected] = useState<Selection | null>(null);
  const [hovered, setHovered] = useState<Selection | null>(null);
  const [showFlows, setShowFlows] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const viewport = useRef<HTMLDivElement | null>(null);
  const studyShelterId = study?.shelterId;
  useEffect(() => {
    const canvas = viewport.current;
    if (!canvas || !studyShelterId || canvas.scrollWidth <= canvas.clientWidth) return;
    const shelter = scenario.shelters.find((site) => site.id === studyShelterId);
    if (shelter) {
      canvas.scrollLeft = projection(shelter).x / width * canvas.scrollWidth - canvas.clientWidth / 2;
    }
  }, [scenario.shelters, studyShelterId]);
  const geographic = scenario.distance_model === "great_circle";
  const focused = geographic ? selected ?? hovered : hovered ?? selected;
  const mapLabel = study ? (strategy === "baseline" || !study.ready ? "Normal" : study.afterLabel) : strategyName[strategy];
  const inspect = (point: Selection) => {
    setHovered(null);
    setSelected((previous) => previous?.kind === point.kind && previous.id === point.id ? null : point);
  };
  function keyInspect(event: KeyboardEvent<SVGGElement>, point: Selection) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      inspect(point);
    }
    if (event.key === "Escape") {
      setHovered(null);
      setSelected(null);
    }
  }
  const inspector = focused && plan ? (
    <MapInspector selection={focused} plan={plan} scenario={scenario}
      travelLimit={maxTravelDistance ?? scenario.max_travel_distance_m}
      onClear={() => { setHovered(null); setSelected(null); }} />
  ) : (
    <div className="map-instruction"><Crosshair size={14} /> Select a zone or shelter to inspect its assignments.</div>
  );

  return (
    <section className="panel map-panel" aria-labelledby="map-title">
      <div className="panel-heading map-heading">
        <div className="heading-icon"><Map size={17} /></div>
        <div><h2 id="map-title">{study?.title ?? "Allocation map"}</h2>
          <p>{study?.description ?? (geographic ? (stale ? "Straight-line estimates · Last completed run" : "Hyderabad basemap · Straight-line estimates")
            : (stale ? "Fictional city grid · Last completed run" : "Fictional city grid · Local coordinates"))}</p></div>
        <div className="strategy-switch" role="group" aria-label={study ? "Map comparison" : "Map strategy"}>
          {(["baseline", "optimized"] as const).map((mode) => (
            <button type="button" key={mode} aria-pressed={mode === (study && !study.ready ? "baseline" : strategy)}
              disabled={Boolean(study && !study.ready && mode === "optimized")} onClick={() => onStrategy(mode)}>
              {mode === "baseline" ? (study ? "Normal" : "Baseline") : (study?.afterLabel ?? strategyName[mode])}
            </button>
          ))}
        </div>
      </div>
      <div className={`map-frame${geographic ? " geographic-frame" : ""}`}>
        {geographic ? <HyderabadMap scenario={scenario} plan={plan} focused={focused} selected={selected}
          onSelect={inspect} onHover={setHovered} showFlows={showFlows} showLabels={showLabels}
          highlightId={studyShelterId} affectedZones={study?.affectedZones} /> :
        <div className="map-canvas" ref={viewport} tabIndex={0} role="region" aria-label="Scrollable city map">
          <svg viewBox={`0 0 ${width} ${height}`} className="city-svg" aria-label={`${scenario.name} ${mapLabel} allocation map`}>
            <CityBackdrop />
            {showFlows && plan && (
              <g aria-hidden="true" data-layer="flows" pointerEvents="none">
                {plan.flows.map((flow) => {
                  const zone = scenario.zones.find((item) => item.id === flow.zone_id);
                  const shelter = scenario.shelters.find((item) => item.id === flow.shelter_id);
                  if (!zone || !shelter) return null;
                  return <path key={`${flow.zone_id}-${flow.shelter_id}`} data-flow={`${flow.zone_id}/${flow.shelter_id}/${flow.people}`}
                    d={flowPath(zone, shelter)} fill="none" stroke="#1c776f"
                    strokeWidth={1 + Math.sqrt(flow.people) * 0.52}
                    strokeOpacity={focused ? (matches(flow, focused) ? 0.9 : 0.12) : 0.56}
                    strokeLinecap="round" />;
                })}
              </g>
            )}
            {scenario.zones.map((zone) => {
              const point: Selection = { kind: "zone", id: zone.id };
              const allocation = plan?.zones.find((item) => item.zone_id === zone.id);
              const demand = allocation?.demand ?? zone.demand;
              const unmet = allocation && demand ? allocation.unmet_demand / demand : 0;
              const radius = zoneRadius(demand);
              const circumference = 2 * Math.PI * radius;
              const { x, y } = projection(zone);
              const active = focused?.kind === "zone" && focused.id === zone.id;
              const left = labelSide[zone.id] === "left";
              const zoneName = nameFromId(zone.id);
              const labelY = labelOffset[zone.id] ?? 0;
              const impact = study?.affectedZones?.find((item) => item.zone_id === zone.id);
              const impactColor = impact && (impact.additional_unmet_demand > 0 ? "#ac373b"
                : impact.additional_unmet_demand < 0 ? "#13766a" : "#9a5e18");
              return (
                <g key={zone.id} className="map-point" transform={`translate(${x} ${y})`} tabIndex={0}
                  role="button" aria-label={`${zoneName} demand zone`}
                  aria-pressed={selected?.kind === "zone" && selected.id === zone.id}
                  onPointerEnter={() => setHovered(point)} onPointerLeave={() => setHovered(null)}
                  onFocus={() => setHovered(point)} onBlur={() => setHovered(null)} onClick={() => inspect(point)}
                  onKeyDown={(event) => keyInspect(event, point)}>
                  {impact && <circle data-affected-zone={zone.id} r={radius + 6} fill="none" stroke={impactColor}
                    strokeOpacity=".88" strokeWidth="1.7" strokeDasharray="3 2" />}
                  <circle r={radius + 5} fill={unmet ? "#ac373b" : "#456883"} fillOpacity={active ? 0.24 : unmet * 0.13} />
                  <circle className="zone-body" r={radius} fill={unmet > 0.5 ? "#713942" : "#224a59"}
                    stroke={active ? "#183036" : "#f2f7ed"} strokeWidth={active ? 2 : 1.5} />
                  {unmet > 0 && <circle r={radius} fill="none" stroke="#f29c90" strokeWidth="3"
                    strokeDasharray={`${unmet * circumference} ${circumference}`} transform="rotate(-90)" />}
                  <text className="zone-number" textAnchor="middle" dy=".35em">{number.format(demand)}</text>
                  {(showLabels || active) && (
                    <>
                      <rect x={left ? -radius - 12 : radius - 6} y={labelY - 8} width="18" height="16" fill="transparent" />
                      <text className="zone-label" x={left ? -radius - 9 : radius + 9} y={labelY}
                        dy=".35em" textAnchor={left ? "end" : "start"}>{zoneName}</text>
                    </>
                  )}
                </g>
              );
            })}
            {scenario.shelters.map((shelter) => {
              const point: Selection = { kind: "shelter", id: shelter.id };
              const use = plan?.shelter_utilization.find((item) => item.shelter_id === shelter.id);
              const closed = use?.closed ?? shelter.closed;
              const activated = shelter.candidate && use?.active;
              const status = closed ? "closed" : activated ? "activated" : shelter.candidate ? "candidate" : "existing";
              const { anchor, marker: { x, y } } = shelterMarker(shelter, scenario.zones, plan);
              const active = focused?.kind === "shelter" && focused.id === shelter.id;
              const highlighted = study?.shelterId === shelter.id;
              return (
                <g key={shelter.id} className={`map-point shelter-marker ${status}`} transform={`translate(${x} ${y})`}
                  tabIndex={0} role="button" aria-label={`${nameFromId(shelter.id)} shelter, ${status}`}
                  aria-pressed={selected?.kind === "shelter" && selected.id === shelter.id}
                  onPointerEnter={() => setHovered(point)} onPointerLeave={() => setHovered(null)}
                  onFocus={() => setHovered(point)} onBlur={() => setHovered(null)} onClick={() => inspect(point)}
                  onKeyDown={(event) => keyInspect(event, point)}>
                  {(anchor.x !== x || anchor.y !== y) &&
                    <path d={`M0 0 ${anchor.x - x} ${anchor.y - y}`} stroke="currentColor" strokeOpacity=".48" pointerEvents="none" />}
                  <circle r="12" fill="transparent" />
                  {highlighted && <circle data-study-shelter={shelter.id} r="17" fill="none"
                    stroke={study.shelterKind === "closure" ? "#ac373b" : "#175f57"}
                    strokeWidth="2" strokeDasharray="4 2" />}
                  {active && <circle r="15" fill="none" stroke="currentColor" opacity=".45" />}
                  {shelter.candidate && !closed ?
                    <path className="marker-shape" d="M0-10 10 0 0 10-10 0Z" /> :
                    <rect className="marker-shape" x="-8" y="-8" width="16" height="16" rx="2.5" />}
                  {closed ? <path d="m-3-3 6 6m0-6-6 6" stroke="currentColor" strokeWidth="1.5" /> :
                  <path d="M-3.5 0h7M0-3.5v7" stroke={activated ? "#fff" : "currentColor"} strokeWidth="1.4" />}
                </g>
              );
            })}
          </svg>
        </div>}
        <div className="map-tools" aria-label="Map layers">
          <button className="icon-button" title="Allocation flows" aria-label="Allocation flows" aria-pressed={showFlows}
            type="button" onClick={() => setShowFlows(!showFlows)}><GitFork size={16} /></button>
          <button className="icon-button" title={geographic ? "Place labels" : "Zone labels"}
            aria-label={geographic ? "Place labels" : "Zone labels"} aria-pressed={showLabels}
            type="button" onClick={() => setShowLabels(!showLabels)}><Type size={16} /></button>
        </div>
      </div>
      <div className="map-legend" aria-label="Map legend">
        <span><i className="legend-zone" /> Demand zone</span>
        <span><i className="legend-unmet" /> Unmet share</span>
        <span><i className="legend-existing" /> Existing shelter</span>
        <span><i className="legend-candidate" /> Candidate</span>
        <span><i className="legend-activated" /> Activated</span>
        <span><i className="legend-closed" /> Closed</span>
        <span><i className="legend-flow" /> {geographic ? "Straight-line allocation" : "Allocation flow"}</span>
        {study?.affectedZones?.some((zone) => zone.additional_unmet_demand > 0) &&
          <span><i className="legend-impact loss" /> More unmet</span>}
        {study?.affectedZones?.some((zone) => zone.additional_unmet_demand < 0) &&
          <span><i className="legend-impact gain" /> Fewer unmet</span>}
        {study?.affectedZones?.some((zone) => zone.additional_unmet_demand === 0) &&
          <span><i className="legend-impact reassigned" /> Reassigned</span>}
        {study?.shelterId && <span><i className={`legend-impact ${study.shelterKind === "closure" ? "loss" : "gain"}`} />
          {study.shelterKind === "closure" ? "Tested shelter" : "Placement site"}</span>}
      </div>
      {inspectorTarget ? createPortal(inspector, inspectorTarget) : inspector}
    </section>
  );
}
