import type { Metadata } from "next";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "@fontsource-variable/manrope/wght.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import "./editorial.css";

export const metadata: Metadata = {
  title: "NightReach | Winter Shelter Resilience Engine",
  description: "Plan simulated winter shelter capacity, allocation and closure scenarios against real Hyderabad geography.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
