export interface Coordinates {
  x_m: number;
  y_m: number;
  latitude?: number;
  longitude?: number;
}

export interface Zone extends Coordinates {
  id: string;
  demand: number;
}

export interface Shelter extends Coordinates {
  id: string;
  capacity: number;
  candidate?: boolean;
  activation_cost?: number;
  closed?: boolean;
}

export interface Scenario {
  name: string;
  synthetic: boolean;
  budget: number;
  max_travel_distance_m: number;
  zones: Zone[];
  shelters: Shelter[];
  distances_m: Record<string, Record<string, number | null>>;
  distance_model?: "provided" | "great_circle";
}

export type ScenarioId = "hyderabad" | "frostbridge";

export interface ScenarioOverrides {
  budget?: number;
  max_travel_distance_m?: number;
  closed_shelters?: string[];
  demand_increases?: Record<string, number>;
  capacity_increases?: Record<string, number>;
}

export interface SolveEvent {
  scenario?: Scenario;
  scenario_id?: ScenarioId;
  overrides?: ScenarioOverrides;
}

export type Strategy = "baseline" | "optimized";
export const strategyName = { baseline: "Nearest-first", optimized: "Optimized" } as const;

export interface ZoneAllocation {
  zone_id: string;
  demand: number;
  allocated: number;
  unmet_demand: number;
}

export interface ShelterUtilization {
  shelter_id: string;
  capacity: number;
  allocated: number;
  utilization_pct: number;
  candidate: boolean;
  closed: boolean;
  active: boolean;
}

export interface Flow {
  zone_id: string;
  shelter_id: string;
  people: number;
  distance_m: number;
}

export interface Plan {
  total_demand: number;
  accommodated_demand: number;
  unmet_demand: number;
  coverage_pct: number;
  spending: number;
  remaining_budget: number;
  activated_shelters: string[];
  active_shelters: string[];
  shelter_utilization: ShelterUtilization[];
  zones: ZoneAllocation[];
  flows: Flow[];
  total_travel_person_m: number;
  average_travel_m: number | null;
  max_travel_m: number | null;
  worst_served_zone: ZoneAllocation | null;
}

export interface SolveResult {
  synthetic: true;
  scenario: string;
  budget: number;
  max_travel_distance_m: number;
  baseline: Plan;
  optimized: Plan;
  solver_runtime_ms: Record<Strategy, number>;
}

export const number = new Intl.NumberFormat("en-US");
const decimals = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const milliseconds = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
export const formatPct = (value: number) => `${decimals.format(value)}%`;
export const formatDistance = (value: number | null) =>
  value === null ? "—" : `${decimals.format(value)} m`;
export const formatRuntime = (value: number) => `${milliseconds.format(value)} ms`;
export const nameFromId = (id: string) => id.split("-").map(
  (part, index, parts) => part === "demo" ? "DEMO"
    : parts[0] === "demo" && index === 2 && /^[a-z]$/.test(part) ? part.toUpperCase()
      : part.charAt(0).toUpperCase() + part.slice(1),
).join(" ");
