import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NightReach | Winter Shelter Resilience Engine",
  description: "Explore winter shelter capacity, accessibility, and activation decisions in synthetic Frostbridge.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
