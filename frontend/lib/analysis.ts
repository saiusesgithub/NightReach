import type { Plan, SolveEvent, SolveResult } from "./scenario";

export type AnalysisOperation = "resilience" | "expansion";
export type WorkspaceView = "allocation" | AnalysisOperation;
export type ExpansionObjective = "normal" | "resilience";

export interface AffectedZone {
  zone_id: string;
  normal_allocated: number;
  disrupted_allocated: number;
  additional_unmet_demand: number;
}

export interface Closure {
  shelter_id: string;
  shelter_name: string;
  normal_accommodated_demand: number;
  additional_unmet_demand: number;
  coverage_loss_pp: number;
  average_travel_change_m: number | null;
  affected_zones: AffectedZone[];
  disrupted: Plan;
  solver_runtime_ms: number;
}

interface FixedNetworkResult {
  synthetic: true;
  scenario: string;
  normal: Plan;
  solver_runtime_ms: number;
}

export interface ResilienceResult extends FixedNetworkResult {
  operation: "resilience";
  failures: Closure[];
  scenarios_evaluated: number;
  most_consequential_shelter_id: string | null;
  worst_case_accommodated_demand: number | null;
  worst_case_coverage_pct: number | null;
  average_coverage_pct: number | null;
}

export interface ExpansionOption {
  shelter_id: string;
  shelter_name: string;
  additional_accommodated_demand: number;
  coverage_gain_pp: number;
  average_travel_change_m: number | null;
  total_travel_change_person_m: number;
  expanded: Plan;
  failure_accommodated_demand: Record<string, number>;
  worst_case_accommodated_demand: number;
  worst_case_coverage_pct: number;
  worst_case_coverage_gain_pp: number;
  solver_runtime_ms: number;
}

export interface ExpansionResult extends FixedNetworkResult {
  operation: "expansion";
  additional_beds: number;
  failure_shelter_ids: string[];
  normal_failure_accommodated_demand: Record<string, number>;
  normal_worst_case_accommodated_demand: number | null;
  normal_worst_case_coverage_pct: number | null;
  options: ExpansionOption[];
  rankings: Record<ExpansionObjective, string[]>;
  recommended_shelter_ids: Record<ExpansionObjective, string | null>;
}

export type ResilienceEvent = SolveEvent & { operation: "resilience" };
export type ExpansionEvent = SolveEvent & { operation: "expansion"; additional_beds?: number };

export type AnalysisEvent = ResilienceEvent | ExpansionEvent;
export type SolverEvent = (SolveEvent & { operation?: "solve" }) | AnalysisEvent;
export type SolverResult = SolveResult | ResilienceResult | ExpansionResult;
