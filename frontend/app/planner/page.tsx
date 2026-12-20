import type { Metadata } from "next";
import scenario from "../../../nightreach/hyderabad.json";
import { Workspace } from "@/components/workspace";
import type { Scenario } from "@/lib/scenario";

export const metadata: Metadata = { title: "Hyderabad planner | NightReach" };

export default function Planner() {
  return <Workspace scenario={scenario as Scenario} scenarioId="hyderabad" />;
}
