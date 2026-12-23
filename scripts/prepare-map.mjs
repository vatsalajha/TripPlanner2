// MapLibre runs its tile parser in a module worker that must be served as a plain file.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { feature } from "topojson-client";

const from = new URL("../node_modules/maplibre-gl/dist/", import.meta.url);
const to = new URL("../public/vendor/maplibre/", import.meta.url);
mkdirSync(to, { recursive: true });
for (const f of ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"]) copyFileSync(new URL(f, from), new URL(f, to));

// State outlines for when map tiles cannot load. Two decimals is about a kilometre, plenty at that zoom.
const atlas = JSON.parse(readFileSync(new URL("../node_modules/us-atlas/states-10m.json", import.meta.url), "utf8"));
const round = (c) => (typeof c[0] === "number" ? c.map((v) => +v.toFixed(2)) : c.map(round));
const thin = (c) => (typeof c[0][0] === "number" ? c.filter((p, i) => !i || p[0] !== c[i - 1][0] || p[1] !== c[i - 1][1]) : c.map(thin));
const shapes = feature(atlas, atlas.objects.states).features.map((f) => ({ type: "Feature", properties: {}, geometry: { type: f.geometry.type, coordinates: thin(round(f.geometry.coordinates)) } }));
writeFileSync(new URL("../public/vendor/states.json", import.meta.url), JSON.stringify({ type: "FeatureCollection", features: shapes }));
