import type { SolveEvent, SolveResult } from "./scenario";

export async function solveScenario(event: SolveEvent, signal: AbortSignal): Promise<SolveResult> {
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
    throw new Error(payload.error || "Optimization failed. Try again.");
  }
  return payload as SolveResult;
}
