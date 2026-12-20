import { NextResponse } from "next/server";

export async function POST(request: Request) {
  let event: unknown;
  try {
    event = await request.json();
  } catch {
    return NextResponse.json({ error: "Send a JSON scenario event." }, { status: 400 });
  }

  try {
    const upstream = await fetch(
      process.env.NIGHTREACH_SOLVER_URL || "http://127.0.0.1:8000/api/solve",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(event),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      },
    );
    const payload = await upstream.json();
    if (!upstream.ok) {
      const message = typeof payload?.error === "string" ? payload.error : "The solver rejected the request.";
      return NextResponse.json({ error: message }, { status: upstream.status });
    }
    const operation = event && typeof event === "object" && "operation" in event ? event.operation : "solve";
    const matchesOperation = operation === "resilience"
      ? payload?.operation === operation && payload.normal && Array.isArray(payload.failures)
      : operation === "expansion"
        ? payload?.operation === operation && payload.normal && Array.isArray(payload.options)
        : operation === "network"
          ? payload?.operation === operation && payload.plans?.coverage_first && Array.isArray(payload.frontier)
          : payload?.baseline && payload.optimized;
    if (payload?.synthetic !== true || !matchesOperation) {
      return NextResponse.json({ error: "The solver returned an unexpected response." }, { status: 502 });
    }
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json(
      { error: "Could not reach the solver. Check that the Python API is running, then retry." },
      { status: 503 },
    );
  }
}
