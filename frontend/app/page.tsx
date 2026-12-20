import Link from "next/link";
import Image from "next/image";
import { ArrowDown, ArrowRight, ArrowUpRight } from "lucide-react";

const capabilities = [
  ["Allocate limited capacity", "Assign people to reachable beds within your budget and straight-line distance limit."],
  ["Compare two objectives", "See what you gain in normal coverage and what you keep when one shelter closes."],
  ["Test closures and extra beds", "Find the most consequential single closure and compare where additional beds could help."],
];

export default function Home() {
  return (
    <div className="editorial-home">
      <header className="editorial-header">
        <nav aria-label="Main navigation">
          <Link href="/" className="editorial-wordmark" aria-label="NightReach home">Night<i>Reach.</i></Link>
          <a className="editorial-overview" href="#overview">How it works</a>
          <Link href="/planner" className="editorial-pill editorial-nav-cta">Open the planner <ArrowUpRight size={16} aria-hidden="true" /></Link>
        </nav>
      </header>

      <main>
        <section className="editorial-hero" aria-labelledby="hero-title">
          <div className="editorial-gradient" aria-hidden="true" />
          <div className="editorial-hero-content">
            <h1 id="hero-title" aria-label="NightReach">Night<br /><em>Reach.</em></h1>
          </div>
          <div className="editorial-hill">
            <div className="editorial-intro">
              <p className="editorial-tagline">Make every additional <em>bed count.</em></p>
              <p className="editorial-description">Plan shelter capacity, explore trade-offs, and see what happens when a shelter closes.</p>
              <Link href="/planner" className="editorial-pill editorial-primary">Open the planner <ArrowRight size={17} aria-hidden="true" /></Link>
              <a className="editorial-down" href="#overview" aria-label="Explore how the planner works"><ArrowDown size={19} /></a>
            </div>
          </div>
        </section>

        <section id="overview" className="editorial-preview" aria-labelledby="preview-title">
          <div className="editorial-preview-heading">
            <h2 id="preview-title">A shelter plan <em>you can test.</em></h2>
            <p>Hyderabad geography. Demand, shelter locations and capacities are simulated.</p>
          </div>
          <figure>
            <Link href="/planner" className="editorial-map-link" aria-label="Open the interactive Hyderabad map">
              <Image src="/preview/hyderabad-allocation.jpg" alt="Simulated shelter assignments around Hussain Sagar in the real Hyderabad planner" width={1000} height={508} unoptimized />
              <span className="editorial-pill">Explore the map <ArrowUpRight size={16} aria-hidden="true" /></span>
            </Link>
            <figcaption><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> ·{" "}
              <a href="https://openmaptiles.org/">© OpenMapTiles</a> · <a href="https://openfreemap.org/">OpenFreeMap</a></figcaption>
          </figure>
          <div className="editorial-capabilities">
            {capabilities.map(([title, description]) => (
              <article key={title}><h3>{title}</h3><p>{description}</p></article>
            ))}
          </div>
        </section>
      </main>

      <footer className="editorial-footer">
        <Link href="/" className="editorial-wordmark" aria-label="NightReach home">Night<i>Reach.</i></Link>
        <p>Planning prototype. Simulated costs and straight-line distances.</p>
        <Link href="/frostbridge">Frostbridge test scenario <ArrowUpRight size={14} aria-hidden="true" /></Link>
      </footer>
    </div>
  );
}
