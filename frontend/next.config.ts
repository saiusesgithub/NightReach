import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

const config: NextConfig = {
  devIndicators: false,
  turbopack: { root: fileURLToPath(new URL("..", import.meta.url)) },
  output: process.env.NIGHTREACH_STANDALONE === "1" ? "standalone" : undefined,
};

export default config;
