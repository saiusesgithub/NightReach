import scenario from "../../nightreach/hyderabad.json";
import { Workspace } from "@/components/workspace";
import type { Scenario } from "@/lib/scenario";

export default function Home() {
  return <Workspace scenario={scenario as Scenario} scenarioId="hyderabad" />;
}
