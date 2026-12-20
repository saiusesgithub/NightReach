import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Compass, Layers3, Minus, Plus, RotateCcw } from "lucide-react";
import type { FeatureCollection, LineString } from "geojson";
import type { GeoJSONSource, Map as LibreMap, Marker as LibreMarker, StyleSpecification } from "maplibre-gl";
import contextJson from "@/data/hyderabad-basemap.json";
import type { AffectedZone } from "@/lib/analysis";
import { nameFromId, number, type Coordinates, type Plan, type Scenario } from "@/lib/scenario";

type LngLat = [number, number];
type Selection = { kind: "zone" | "shelter"; id: string };
type Marker = Selection & {
  point: LngLat;
  status: string;
  badge: string;
  description: string;
  size: number;
  unmet?: number;
};

const context = contextJson as FeatureCollection;
const bounds: [LngLat, LngLat] = [[78.435, 17.397], [78.514, 17.456]];
const canvasColor = "#e8e9e0";
const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
const mapWidth = 720;
const mapHeight = 540;
const position = (point: Coordinates): LngLat | null => point.longitude === undefined || point.latitude === undefined
  ? null : [point.longitude, point.latitude];
const selectedPoint = (a: Selection | null, b: Selection) => a?.id === b.id && a.kind === b.kind;
const labels = context.features.flatMap(({ properties, geometry }) => (
  properties?.kind === "label" && geometry.type === "Point"
    ? [{ point: geometry.coordinates as LngLat, name: String(properties.name), water: properties.class === "water" }]
    : []
));

const style: StyleSpecification = {
  version: 8,
  sources: {
    city: { type: "geojson", data: context },
    links: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
  },
  layers: [
    { id: "ground", type: "background", paint: { "background-color": canvasColor } },
    { id: "parks", type: "fill", source: "city", filter: ["==", ["get", "kind"], "green"],
      paint: { "fill-color": "#c1d4b1", "fill-opacity": 0.62 } },
    { id: "water", type: "fill", source: "city", filter: ["==", ["get", "kind"], "water"],
      paint: { "fill-color": "#95c7ce", "fill-outline-color": "#72a8b2" } },
    { id: "road-casing", type: "line", source: "city", filter: ["==", ["get", "kind"], "road"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#bcc4ba", "line-width": ["match", ["get", "class"], "minor", 0.9, "tertiary", 2, 3.4] } },
    { id: "roads", type: "line", source: "city", filter: ["==", ["get", "kind"], "road"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": ["match", ["get", "class"], ["motorway", "trunk", "primary"], "#faf1d8", "#fafaf3"],
        "line-width": ["match", ["get", "class"], "minor", 0.6, "tertiary", 1.3, 2.6] } },
    { id: "rail", type: "line", source: "city", filter: ["==", ["get", "kind"], "rail"],
      paint: { "line-color": "#858b91", "line-width": 1.3, "line-dasharray": [3, 2] } },
    { id: "allocations", type: "line", source: "links",
      layout: { "line-cap": "round" },
      paint: { "line-color": "#11665d", "line-opacity": ["case", ["get", "strong"], 0.86, 0.26],
        "line-width": ["interpolate", ["linear"], ["get", "people"], 1, 1.5, 100, 5.5] } },
  ],
};

function mapPoints(scenario: Scenario, plan?: Plan): Marker[] {
  const zones = new Map(plan?.zones.map((zone) => [zone.zone_id, zone]));
  const shelters = new Map(plan?.shelter_utilization.map((site) => [site.shelter_id, site]));
  const markers: Marker[] = [];
  for (const zone of scenario.zones) {
    const point = position(zone);
    if (!point) continue;
    const result = zones.get(zone.id);
    const demand = result?.demand ?? zone.demand;
    const unmet = result && demand ? result.unmet_demand / demand : 0;
    markers.push({ point, kind: "zone", id: zone.id, status: unmet > 0.49 ? "unmet" : "zone",
      badge: number.format(demand), unmet, size: Math.max(25, Math.min(43, 18 + Math.sqrt(demand) * 1.75)),
      description: result ? `${nameFromId(zone.id)} · ${number.format(result.unmet_demand)} simulated demand unmet` : nameFromId(zone.id) });
  }
  for (const site of scenario.shelters) {
    const point = position(site);
    if (!point) continue;
    const result = shelters.get(site.id);
    const status = result?.closed || site.closed ? "closed" : result?.active ? (site.candidate ? "activated" : "existing")
      : site.candidate ? "candidate" : "existing";
    markers.push({ point, kind: "shelter", id: site.id, status, size: 24,
      badge: status === "closed" ? "×" : site.id.split("-").at(-1)?.toUpperCase() ?? "+",
      description: `${nameFromId(site.id)} · ${status} · ${number.format(result?.capacity ?? site.capacity)} simulated beds` });
  }
  return markers;
}

const markerLabel = (item: Marker) => item.kind === "zone"
  ? `${nameFromId(item.id)} demand zone`
  : `${nameFromId(item.id)} shelter, ${item.status}`;

function xy([lon, lat]: LngLat) {
  return [
    Number(((lon - bounds[0][0]) / (bounds[1][0] - bounds[0][0]) * mapWidth).toFixed(2)),
    Number(((mercator(bounds[1][1]) - mercator(lat)) / (mercator(bounds[1][1]) - mercator(bounds[0][1])) * mapHeight).toFixed(2)),
  ];
}

function pathForLine(line: number[][]) {
  return line.map(([lon, lat], index) => `${index ? "L" : "M"}${xy([lon, lat]).join(" ")}`).join("");
}

const fallbackShapes = context.features.flatMap(({ properties, geometry }) => {
  if (!properties || properties.class === "minor") return [];
  const rings = geometry.type === "Polygon" ? geometry.coordinates
    : geometry.type === "MultiPolygon" ? geometry.coordinates.flat()
      : geometry.type === "LineString" ? [geometry.coordinates]
        : geometry.type === "MultiLineString" ? geometry.coordinates : [];
  return rings.length ? [{ d: rings.map((ring) => pathForLine(ring) +
    (geometry.type.endsWith("Polygon") ? "Z" : "")).join(" "), kind: String(properties.kind) }] : [];
}).sort((a, b) => ["green", "water", "road", "rail"].indexOf(a.kind) - ["green", "water", "road", "rail"].indexOf(b.kind));

function StaticMap({ points, flows, selected, onSelect, onHover, showLabels, viewport, onPan, highlightId, impacts }: {
  points: Marker[];
  flows: FeatureCollection<LineString>;
  selected: Selection | null;
  onSelect: (point: Selection) => void;
  onHover: (point: Selection | null) => void;
  showLabels: boolean;
  viewport: { x: number; y: number; zoom: number };
  onPan: (dx: number, dy: number) => void;
  highlightId?: string;
  impacts: Map<string, string>;
}) {
  const drag = useRef<{ x: number; y: number } | null>(null);
  function move(event: PointerEvent<SVGSVGElement>) {
    if (!drag.current) return;
    const scale = mapWidth / event.currentTarget.getBoundingClientRect().width / viewport.zoom;
    onPan((drag.current.x - event.clientX) * scale, (drag.current.y - event.clientY) * scale);
    drag.current = { x: event.clientX, y: event.clientY };
  }
  function key(event: KeyboardEvent<SVGSVGElement>) {
    if (event.target !== event.currentTarget) return;
    const movement: Record<string, [number, number]> = {
      ArrowUp: [0, -30], ArrowDown: [0, 30], ArrowLeft: [-30, 0], ArrowRight: [30, 0],
    };
    const direction = movement[event.key];
    if (direction) {
      event.preventDefault();
      onPan(...direction);
    }
  }
  return (
    <svg className="geo-static" role="group" aria-label="Hyderabad two-dimensional map" tabIndex={0}
      viewBox={`${viewport.x} ${viewport.y} ${mapWidth / viewport.zoom} ${mapHeight / viewport.zoom}`}
      onKeyDown={key}
      onPointerDown={(event) => {
        if (event.button !== 0 || (event.target as Element).closest("[role=button]")) return;
        drag.current = { x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={move} onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}>
      <g aria-hidden="true">
        {fallbackShapes.map((shape, i) => <path key={i} d={shape.d} className={`geo-shape ${shape.kind}`} fillRule="evenodd" />)}
        {flows.features.map(({ geometry, properties }, i) => (
          <path key={i} d={pathForLine(geometry.coordinates)} fill="none" stroke="#11665d" strokeLinecap="round"
            strokeWidth={1.3 + Math.sqrt(Number(properties?.people)) / 3} opacity={properties?.strong ? 0.86 : 0.26} />
        ))}
        {showLabels && labels.map(({ point, name, water }) => {
          const [x, y] = xy(point);
          return <text key={name} x={x} y={y} textAnchor="middle" className={`geo-label ${water ? "water" : ""}`}>{name}</text>;
        })}
      </g>
      {points.map((item) => {
        const [x, y] = xy(item.point);
        const zone = item.kind === "zone";
        return <g key={item.id} role="button" tabIndex={0} aria-label={markerLabel(item)}
          aria-pressed={selectedPoint(selected, item)} className={`geo-static-point ${item.status}`} transform={`translate(${x} ${y})`}
          onClick={() => onSelect(item)} onPointerEnter={() => onHover(item)} onPointerLeave={() => onHover(null)}
          onKeyDown={(event) => {
            if (["Enter", " "].includes(event.key)) { event.preventDefault(); onSelect(item); }
          }}>
          <title>{item.description}</title>
          {(item.id === highlightId || impacts.has(item.id)) && <circle r={item.size / 2 + 5}
            className={`geo-static-outline ${impacts.get(item.id) ?? "highlight"}`} />}
          {zone ? <circle r={item.size / 2 - 1} /> : <rect width="20" height="20" x="-10" y="-10" rx="3" />}
          {zone && Boolean(item.unmet) && <circle className="geo-static-unmet" r={item.size / 2 - 1}
            pathLength={100} strokeDasharray={`${100 * (item.unmet ?? 0)} 100`} transform="rotate(-90)" />}
          <text textAnchor="middle" dy=".35em">{item.badge}</text>
        </g>;
      })}
    </svg>
  );
}

export function HyderabadMap({ scenario, plan, focused, selected, onSelect, onHover, showFlows, showLabels, highlightId, affectedZones }: {
  scenario: Scenario;
  plan?: Plan;
  focused: Selection | null;
  selected: Selection | null;
  onSelect: (point: Selection) => void;
  onHover: (point: Selection | null) => void;
  showFlows: boolean;
  showLabels: boolean;
  highlightId?: string;
  affectedZones?: AffectedZone[];
}) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap | null>(null);
  const libraries = useRef<typeof import("maplibre-gl") | null>(null);
  const markers = useRef(new Map<string, LibreMarker>());
  const labelMarkers = useRef<LibreMarker[]>([]);
  const callbacks = useRef({ onSelect, onHover });
  useEffect(() => { callbacks.current = { onSelect, onHover }; }, [onSelect, onHover]);
  const [mode, setMode] = useState<"loading" | "ready" | "fallback">("loading");
  const [buildings, setBuildings] = useState(false);
  const [tilted, setTilted] = useState(false);
  const [staticView, setStaticView] = useState({ x: 0, y: 0, zoom: 1 });
  const points = useMemo(() => mapPoints(scenario, plan), [scenario, plan]);
  const impacts = useMemo(() => new Map(affectedZones?.map(({ zone_id, additional_unmet_demand }) => [
    zone_id, additional_unmet_demand > 0 ? "loss" : additional_unmet_demand < 0 ? "gain" : "reassigned",
  ])), [affectedZones]);
  const flows = useMemo<FeatureCollection<LineString>>(() => {
    const coordinates = new Map(points.map((item) => [item.id, item.point]));
    return { type: "FeatureCollection", features: !showFlows ? [] : (plan?.flows ?? []).flatMap((flow) => {
      const from = coordinates.get(flow.zone_id);
      const to = coordinates.get(flow.shelter_id);
      if (!from || !to) return [];
      const strong = !focused || focused.id === flow.zone_id || focused.id === flow.shelter_id;
      return [{ type: "Feature", geometry: { type: "LineString", coordinates: [from, to] },
        properties: { people: flow.people, strong } }];
    }) };
  }, [plan, points, showFlows, focused]);

  function centerView(instance: LibreMap, pitch: number, animated: boolean) {
    const mobile = instance.getContainer().clientWidth < 560;
    const viewPitch = pitch && mobile ? 26 : pitch;
    const bearing = pitch ? -8 : 0;
    const camera = instance.cameraForBounds(bounds, { padding: 24, bearing });
    if (!camera || !camera.center || camera.zoom === undefined) return;
    const view = { center: camera.center, zoom: camera.zoom - (pitch && mobile ? 0.15 : 0), bearing, pitch: viewPitch };
    if (animated && !matchMedia("(prefers-reduced-motion: reduce)").matches) instance.easeTo({ ...view, duration: 440 });
    else instance.jumpTo(view);
  }

  useEffect(() => {
    const controller = new AbortController();
    let instance: LibreMap | undefined;
    let active = true;
    const fail = () => { if (active) setMode("fallback"); };
    const timer = window.setTimeout(fail, 7500);
    async function start() {
      try {
        const lib = await import("maplibre-gl");
        if (!active || !element.current) return;
        libraries.current = lib;
        lib.setWorkerUrl("/maps/maplibre-gl-worker.mjs");
        instance = new lib.Map({
          container: element.current, style, bounds, fitBoundsOptions: { padding: 24 },
          maxBounds: [[78.406, 17.375], [78.545, 17.477]], minZoom: 10.5, maxZoom: 17,
          renderWorldCopies: false, attributionControl: false, dragRotate: true, scrollZoom: false,
        });
        map.current = instance;
        const thisMap = instance;
        thisMap.getCanvas().setAttribute("aria-label", "Hyderabad map. Use arrow keys to pan and plus or minus to zoom.");
        thisMap.on("webglcontextlost", fail);
        thisMap.once("load", async () => {
          if (!active) return;
          clearTimeout(timer);
          setMode("ready");
          centerView(thisMap, 0, false);
          try {
            const response = await fetch("/maps/hyderabad-buildings.geojson", { signal: controller.signal });
            if (!response.ok) return;
            const data = await response.json() as FeatureCollection;
            if (!active || !data.features.some((feature) => Number(feature.properties?.height) > 0)) return;
            thisMap.addSource("buildings", { type: "geojson", data });
            thisMap.addLayer({ id: "footprints", type: "fill", source: "buildings",
              paint: { "fill-color": "#bfc4bd", "fill-opacity": 0.75 } }, "allocations");
            thisMap.addLayer({ id: "building-masses", type: "fill-extrusion", source: "buildings",
              paint: { "fill-extrusion-color": "#b3bab9", "fill-extrusion-base": ["get", "base"],
                "fill-extrusion-height": ["get", "height"], "fill-extrusion-opacity": 0.83 } }, "allocations");
            setBuildings(true);
            if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
              setTilted(true);
              centerView(thisMap, 36, true);
            } else {
              thisMap.setLayoutProperty("building-masses", "visibility", "none");
            }
          } catch {
            // The local two-dimensional context is usable if the optional buildings fail.
          }
        });
      } catch {
        clearTimeout(timer);
        fail();
      }
    }
    void start();
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
      markers.current.forEach((marker) => marker.remove());
      markers.current.clear();
      labelMarkers.current.forEach((marker) => marker.remove());
      labelMarkers.current = [];
      instance?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (mode !== "ready" || !map.current || !libraries.current) return;
    const instance = map.current;
    const lib = libraries.current;
    for (const item of points) {
      let marker = markers.current.get(item.id);
      if (!marker) {
        const node = document.createElement("button");
        node.type = "button";
        node.addEventListener("click", () => callbacks.current.onSelect(item));
        node.addEventListener("pointerenter", () => callbacks.current.onHover(item));
        node.addEventListener("pointerleave", () => callbacks.current.onHover(null));
        marker = new lib.Marker({ element: node }).setLngLat(item.point).addTo(instance);
        markers.current.set(item.id, marker);
      }
      const node = marker.getElement();
      node.className = `maplibregl-marker maplibregl-marker-anchor-center geo-marker ${item.status} ${item.kind}`;
      node.dataset.highlight = String(item.id === highlightId);
      node.dataset.impact = impacts.get(item.id) ?? "";
      node.style.setProperty("--diameter", `${item.size}px`);
      node.style.setProperty("--unmet", `${100 * (item.unmet ?? 0)}%`);
      if (node.textContent !== item.badge) node.textContent = item.badge;
      node.setAttribute("aria-label", markerLabel(item));
      node.setAttribute("aria-pressed", String(selectedPoint(selected, item)));
      node.title = item.description;
    }
  }, [points, selected, mode, highlightId, impacts]);

  useEffect(() => {
    labelMarkers.current.forEach((marker) => marker.remove());
    labelMarkers.current = [];
    const instance = map.current;
    const lib = libraries.current;
    if (mode !== "ready" || !showLabels || !instance || !lib) return;
    for (const { name, point, water } of labels) {
      const node = document.createElement("span");
      node.className = `geo-dom-label ${water ? "water" : ""}`;
      node.textContent = name;
      node.setAttribute("aria-hidden", "true");
      labelMarkers.current.push(new lib.Marker({ element: node }).setLngLat(point).addTo(instance));
    }
  }, [mode, showLabels]);

  useEffect(() => {
    if (mode === "ready") (map.current?.getSource("links") as GeoJSONSource | undefined)?.setData(flows);
  }, [mode, flows]);

  function changeZoom(amount: number) {
    if (mode === "ready" && map.current) {
      map.current.zoomTo(map.current.getZoom() + amount, { duration: 180 });
    } else {
      setStaticView((view) => {
        const zoom = Math.max(1, Math.min(4, view.zoom * (amount > 0 ? 1.35 : 1 / 1.35)));
        if (zoom === 1) return { x: 0, y: 0, zoom };
        return { x: view.x + mapWidth / 2 * (1 / view.zoom - 1 / zoom),
          y: view.y + mapHeight / 2 * (1 / view.zoom - 1 / zoom), zoom };
      });
    }
  }

  function togglePitch() {
    if (mode !== "ready" || !map.current || !buildings) return;
    setTilted(!tilted);
    map.current.setLayoutProperty("building-masses", "visibility", tilted ? "none" : "visible");
    centerView(map.current, tilted ? 0 : 36, true);
  }

  return (
    <div className="geo-stage" data-map-mode={mode} data-buildings={buildings} data-geo-flow-count={flows.features.length}
      aria-label="Hyderabad geographic planning view">
      <div className="geo-webgl" ref={element} aria-hidden={mode !== "ready"} />
      {mode !== "ready" && <StaticMap points={points} flows={flows} selected={selected} onSelect={onSelect} onHover={onHover}
        viewport={staticView} showLabels={showLabels} highlightId={highlightId} impacts={impacts}
        onPan={(dx, dy) => setStaticView((view) => ({ ...view,
          x: Math.max(0, Math.min(mapWidth * (1 - 1 / view.zoom), view.x + dx)),
          y: Math.max(0, Math.min(mapHeight * (1 - 1 / view.zoom), view.y + dy)),
        }))} />}
      <div className="geo-controls" role="group" aria-label="Map camera">
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => changeZoom(0.6)}><Plus size={17} /></button>
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => changeZoom(-0.6)}><Minus size={17} /></button>
        <button type="button" aria-label="Toggle 3D buildings" aria-pressed={tilted && mode === "ready"} title="Toggle 3D buildings"
          disabled={!buildings || mode !== "ready"} onClick={togglePitch}><Layers3 size={17} /></button>
        <button type="button" aria-label="Reset map view" title="Reset map view" onClick={() => {
          if (mode === "ready" && map.current) centerView(map.current, tilted ? 36 : 0, true);
          else setStaticView({ x: 0, y: 0, zoom: 1 });
        }}><RotateCcw size={16} /></button>
      </div>
      <div className="geo-mode" role="status"><Compass size={14} /> {mode === "fallback" ? "Offline 2D map"
        : mode === "ready" && tilted ? "3D · estimated heights" : "2D overview"}</div>
      <div className="geo-credit">
        <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
        <span> · </span><a href="https://openmaptiles.org/">© OpenMapTiles</a>
        <span> · </span><a href="https://openfreemap.org/">OpenFreeMap</a>
      </div>
    </div>
  );
}
