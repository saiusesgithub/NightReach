import { copyFile, mkdir } from "node:fs/promises";

const directory = new URL("../public/maps/", import.meta.url);
await mkdir(directory, { recursive: true });
await copyFile(new URL(import.meta.resolve("maplibre-gl/dist/maplibre-gl-worker.mjs")),
  new URL("maplibre-gl-worker.mjs", directory));
