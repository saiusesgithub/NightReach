import scenario from "../../nightreach/winter_city.json";
import { Workspace } from "@/components/workspace";

export default function Home() {
  return <Workspace scenario={scenario} />;
}
