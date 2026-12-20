import type { SolveEvent, SolveResult } from "./scenario";
import type { ExpansionEvent, ExpansionResult, NetworkEvent, NetworkResult, ResilienceEvent, ResilienceResult, SolverEvent, SolverResult } from "./analysis";

export function solveScenario(event: ResilienceEvent, signal: AbortSignal): Promise<ResilienceResult>;
export function solveScenario(event: ExpansionEvent, signal: AbortSignal): Promise<ExpansionResult>;
export function solveScenario(event: NetworkEvent, signal: AbortSignal): Promise<NetworkResult>;
export function solveScenario(event: SolveEvent & { operation?: "solve" }, signal: AbortSignal): Promise<SolveResult>;
export async function solveScenario(event: SolverEvent, signal: AbortSignal): Promise<SolverResult> {
  let response: Response;
  try {
    response = await fetch("/api/solve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error("The workspace could not reach the solver gateway. Check your connection and retry.");
  }
  if (!response.headers.get("Content-Type")?.includes("application/json")) {
    throw new Error("The solver gateway did not return JSON. Reload the workspace and try again.");
  }
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || "The solver request failed. Try again.");
  }
  if ((event.scenario_id === "hyderabad" && payload.scenario !== "Hyderabad")
      || (event.scenario_id === "frostbridge" && payload.scenario !== "Frostbridge")) {
    throw new Error("The solver returned a different scenario. Reload or retry the study.");
  }
  return payload as SolverResult;
}
