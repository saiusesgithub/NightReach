import scenario from "../../../nightreach/winter_city.json";
import { Workspace } from "@/components/workspace";

export default function FrostbridgeFixture() {
  return <Workspace scenario={scenario} scenarioId="frostbridge" />;
}
