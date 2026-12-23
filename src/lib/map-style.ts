import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";

const DAY = {
  land: "#f4f4ef", urban: "#e9e9e4", wood: "#dfe8d4", park: "#d3e3c6", ice: "#ffffff", sand: "#f2ecd6", water: "#b3d1e2", waterText: "#3d6d87",
  major: "#ffffff", majorEdge: "#b9bbb4", minor: "#ffffff", minorEdge: "#d9dad4", border: "#8b9088", text: "#262c2e", soft: "#5f6768", halo: "#f8f8f5", parkText: "#4d6b3c",
};
const NIGHT: typeof DAY = {
  land: "#161b1d", urban: "#1c2224", wood: "#182320", park: "#1a2a22", ice: "#2b3437", sand: "#24241d", water: "#0b2230", waterText: "#6f9db5",
  major: "#4a5558", majorEdge: "#0f1315", minor: "#2e3639", minorEdge: "#14191b", border: "#667074", text: "#e3e8e4", soft: "#a3adae", halo: "#111618", parkText: "#8db17a",
};

/** A quiet road atlas on OpenMapTiles data, so the route and its signs carry the colour. */
export function mapStyle(night: boolean): StyleSpecification {
  const c = night ? NIGHT : DAY;
  const src = { source: "osm" } as const;
  const w = (...stops: number[]): ExpressionSpecification => ["interpolate", ["exponential", 1.4], ["zoom"], ...stops] as unknown as ExpressionSpecification;
  const cls = (...v: string[]): ExpressionSpecification => ["match", ["get", "class"], v, true, false];
  const name: ExpressionSpecification = ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]];
  const road = (id: string, classes: string[], min: number, widths: number[], major: boolean): LayerSpecification[] => [
    { id: `${id}-edge`, type: "line", ...src, "source-layer": "transportation", minzoom: min, filter: cls(...classes), layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": major ? c.majorEdge : c.minorEdge, "line-width": w(...widths.map((v, i) => (i % 2 ? v + (major ? 1.6 : 1.2) : v))) } },
    { id, type: "line", ...src, "source-layer": "transportation", minzoom: min, filter: cls(...classes), layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": major ? c.major : c.minor, "line-width": w(...widths) } },
  ];
  const label = (id: string, classes: string[], min: number, max: number, size: number[], bold: boolean, color = c.text): LayerSpecification => ({
    id, type: "symbol", ...src, "source-layer": "place", minzoom: min, maxzoom: max, filter: cls(...classes),
    layout: { "text-field": name, "text-font": [bold ? "Noto Sans Bold" : "Noto Sans Regular"], "text-size": w(...size), "text-max-width": 8, "symbol-sort-key": ["coalesce", ["get", "rank"], 99] },
    paint: { "text-color": color, "text-halo-color": c.halo, "text-halo-width": 1.6 },
  });
  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: { osm: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
    layers: [
      { id: "land", type: "background", paint: { "background-color": c.land } },
      { id: "cover", type: "fill", ...src, "source-layer": "landcover", paint: { "fill-color": ["match", ["get", "class"], ["wood"], c.wood, ["ice"], c.ice, ["sand"], c.sand, ["grass", "wetland"], c.wood, c.land], "fill-opacity": 0.7, "fill-antialias": false } },
      { id: "urban", type: "fill", ...src, "source-layer": "landuse", filter: cls("residential", "commercial", "industrial", "retail", "suburb"), paint: { "fill-color": c.urban } },
      { id: "park", type: "fill", ...src, "source-layer": "park", paint: { "fill-color": c.park, "fill-opacity": 0.75 } },
      { id: "water", type: "fill", ...src, "source-layer": "water", paint: { "fill-color": c.water } },
      { id: "river", type: "line", ...src, "source-layer": "waterway", minzoom: 7, filter: cls("river", "canal"), paint: { "line-color": c.water, "line-width": w(7, 0.6, 14, 3) } },
      ...road("lane", ["minor", "service", "track"], 12, [12, 0.4, 16, 6, 19, 18], false),
      ...road("street", ["secondary", "tertiary"], 9, [9, 0.4, 13, 2.4, 18, 18], false),
      ...road("highway", ["primary", "trunk"], 6, [6, 0.4, 10, 1.6, 14, 5, 18, 22], true),
      ...road("motorway", ["motorway"], 4, [4, 0.4, 7, 1.4, 11, 3.2, 14, 7, 18, 26], true),
      { id: "states", type: "line", ...src, "source-layer": "boundary", filter: ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]], paint: { "line-color": c.border, "line-width": w(3, 0.5, 8, 1.4), "line-dasharray": [4, 2], "line-opacity": 0.8 } },
      { id: "countries", type: "line", ...src, "source-layer": "boundary", filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]], paint: { "line-color": c.border, "line-width": w(2, 0.8, 8, 2.4) } },
      { id: "road-name", type: "symbol", ...src, "source-layer": "transportation_name", minzoom: 12, layout: { "symbol-placement": "line", "text-field": name, "text-font": ["Noto Sans Regular"], "text-size": 12 }, paint: { "text-color": c.soft, "text-halo-color": c.halo, "text-halo-width": 1.5 } },
      { id: "road-ref", type: "symbol", ...src, "source-layer": "transportation_name", minzoom: 6, filter: ["all", ["has", "ref"], cls("motorway", "trunk", "primary"), ["<=", ["coalesce", ["get", "ref_length"], 9], 6]], layout: { "symbol-placement": "point", "symbol-spacing": 320, "text-field": ["get", "ref"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-padding": 30 }, paint: { "text-color": c.soft, "text-halo-color": c.halo, "text-halo-width": 3 } },
      { id: "water-name", type: "symbol", ...src, "source-layer": "water_name", layout: { "text-field": name, "text-font": ["Noto Sans Italic"], "text-size": 13, "text-max-width": 7 }, paint: { "text-color": c.waterText, "text-halo-color": c.water, "text-halo-width": 1 } },
      { id: "park-name", type: "symbol", ...src, "source-layer": "park", minzoom: 6, filter: ["all", ["has", "name"], ["<=", ["coalesce", ["get", "rank"], 99], 3]], layout: { "text-field": name, "text-font": ["Noto Sans Regular"], "text-size": 12, "text-max-width": 8, "text-padding": 12 }, paint: { "text-color": c.parkText, "text-halo-color": c.halo, "text-halo-width": 1.4 } },
      label("village", ["village", "hamlet", "suburb"], 10, 16, [10, 11, 14, 14], false, c.soft),
      label("town", ["town"], 7, 16, [7, 11, 14, 17], false),
      label("city", ["city"], 4, 15, [4, 11, 7, 14, 13, 22], true),
      label("state", ["state", "province"], 3.4, 7, [3, 10, 6, 15], false, c.soft),
      label("country", ["country"], 1, 5, [1, 11, 5, 18], true, c.soft),
    ],
  };
}
