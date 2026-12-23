// Stands in for every outside service in tests. Load with `node --import` or call install().
// Shapes follow each service's documented responses. The values are invented and must never ship.
const real = globalThis.fetch;

const ROAD = [
  // Interstate 80 and 25, San Francisco to Denver, roughly.
  [-122.42, 37.77], [-122.29, 37.87], [-122.03, 38.25], [-121.5, 38.58], [-121.08, 38.9], [-120.3, 39.32], [-119.81, 39.53], [-119.25, 39.6],
  [-118.47, 40.18], [-117.74, 40.97], [-116.94, 40.64], [-115.76, 40.83], [-114.96, 41.11], [-114.05, 40.74], [-112.9, 40.73], [-111.89, 40.76],
  [-111.4, 40.92], [-110.96, 41.27], [-109.22, 41.59], [-107.24, 41.79], [-106.3, 41.72], [-105.59, 41.31], [-104.82, 41.14], [-105.0, 40.4], [-104.99, 39.74],
];
const M = 111195;
const len = (a, b) => Math.hypot((b[0] - a[0]) * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180), b[1] - a[1]) * M;

function encode(coords) {
  let out = "";
  let py = 0;
  let px = 0;
  const put = (v) => {
    v = v < 0 ? ~(v << 1) : v << 1;
    while (v >= 32) {
      out += String.fromCharCode((32 | (v & 31)) + 63);
      v >>= 5;
    }
    out += String.fromCharCode(v + 63);
  };
  for (const [x, y] of coords) {
    const iy = Math.round(y * 1e6);
    const ix = Math.round(x * 1e6);
    put(iy - py);
    put(ix - px);
    py = iy;
    px = ix;
  }
  return out;
}

function between(a, b) {
  const near = (p) => ROAD.reduce((m, r, i) => (len(r, p) < len(ROAD[m], p) ? i : m), 0);
  const i = near(a);
  const j = near(b);
  const mid = len(ROAD[i], a) < 80000 && len(ROAD[j], b) < 80000 ? (i <= j ? ROAD.slice(i, j + 1) : ROAD.slice(j, i + 1).reverse()) : [];
  const pts = [a, ...mid, b];
  const out = [a];
  for (let k = 1; k < pts.length; k++) {
    const n = Math.max(1, Math.round(len(pts[k - 1], pts[k]) / 4000));
    for (let s = 1; s <= n; s++) {
      const f = s / n;
      const bend = Math.sin(f * Math.PI * 3) * 0.02 * Math.min(1, n / 10);
      out.push([pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f + bend * 0.4, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f + (s === n ? 0 : bend)]);
    }
  }
  return out;
}

export function osrmRoute(stops, speed = 29) {
  const all = [];
  const legs = [];
  for (let i = 1; i < stops.length; i++) {
    const c = between(stops[i - 1], stops[i]);
    const d = c.slice(1).map((p, k) => len(c[k], p));
    const total = d.reduce((x, y) => x + y, 0);
    all.push(...(i > 1 ? c.slice(1) : c));
    legs.push({
      annotation: { distance: d, duration: d.map((x) => x / speed) },
      steps: [
        { distance: total * 0.01, mode: "driving", name: "Market Street" },
        { distance: total * 0.74, mode: "driving", ref: "I 80", name: "Dwight D. Eisenhower Highway" },
        { distance: total * 0.001, mode: "driving", name: "" },
        { distance: total * 0.249, mode: "driving", ref: "I 25; US 87" },
      ],
    });
  }
  const distance = legs.reduce((s, l) => s + l.annotation.distance.reduce((x, y) => x + y, 0), 0);
  return { distance, duration: (distance / speed) * 1.05, geometry: encode(all), legs };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const PLACES = [
  ["San Francisco", "California", -122.4194, 37.7749], ["Denver", "Colorado", -104.9847, 39.7392], ["Salt Lake City", "Utah", -111.891, 40.7608],
  ["Reno", "Nevada", -119.8138, 39.5296], ["Sacramento", "California", -121.4944, 38.5816],
];

function overpass(body) {
  const q = decodeURIComponent(body);
  const [, , lat, lon] = q.match(/around:(\d+),(-?[\d.]+),(-?[\d.]+)/);
  const at = (i) => ({ lat: +lat + 0.012 * (i + 1), lon: +lon + 0.015 * (i % 3) });
  const node = (i, tags) => ({ type: "node", id: 1000 + i, ...at(i), tags });
  if (q.includes('"amenity"="fuel"'))
    return [node(1, { amenity: "fuel", name: "Test Fuel A", brand: "Test Fuel", opening_hours: "24/7", "fuel:diesel": "yes" }), node(2, { amenity: "fuel", "fuel:e85": "yes" })];
  if (q.includes("charging_station")) return [node(3, { amenity: "charging_station", name: "Test Charger", "socket:type1_combo": "4", "socket:type1_combo:output": "150 kW", capacity: "4" })];
  if (q.includes("hotel")) return [node(4, { tourism: "motel", name: "Test Motel", pets: "yes" })];
  if (q.includes("rest_area")) return [node(5, { highway: "rest_area", name: "Test Rest Area", toilets: "yes" })];
  if (q.includes("camp_site")) return [node(6, { tourism: "camp_site", name: "Test Campground" })];
  if (q.includes("restaurant"))
    return [
      node(7, { amenity: "restaurant", name: "Test Diner", cuisine: "american", website: "https://example.com", opening_hours: "Mo-Su 07:00-21:00" }),
      node(8, { amenity: "fast_food", name: "Test Chain", brand: "Test Chain", cuisine: "burger" }),
      node(9, { amenity: "cafe", name: "<b>Test Cafe</b>", website: "javascript:alert(1)" }),
    ];
  const pts = [...q.matchAll(/(-?\d+\.\d{4}),(-?\d+\.\d{4})/g)];
  const uniq = pts.slice(0, Math.max(1, pts.length / 4));
  return ["Bonneville Salt Flats", "Great Salt Lake", "Quiet Marker"].map((name, i) => {
    const p = uniq[Math.floor((uniq.length * (i + 1)) / 4)] ?? uniq[0];
    return { type: "way", id: 50 + i, center: { lat: +p[1] + 0.01, lon: +p[2] }, tags: { tourism: i === 2 ? "viewpoint" : "attraction", name, wikidata: `Q${i + 1}`, ...(i < 2 ? { wikipedia: `en:${name}` } : {}) } };
  });
}

function weather(u) {
  const lats = u.searchParams.get("latitude").split(",");
  const start = Date.parse(`${u.searchParams.get("start_date")}T00:00Z`) / 1000;
  const end = Date.parse(`${u.searchParams.get("end_date")}T00:00Z`) / 1000 + 86400;
  const time = [];
  for (let t = start; t < end; t += 3600) time.push(t);
  const of = (f) => time.map(f);
  return lats.map((_, i) => {
    const snow = i > lats.length * 0.7 && i < lats.length * 0.8;
    return {
      hourly: {
        time, temperature_2m: of((t) => 12 + 9 * Math.sin((((t / 3600) % 24) - 15) * 0.26) - (snow ? 12 : 0)), precipitation_probability: of(() => (snow ? 80 : 5)),
        precipitation: of(() => (snow ? 1.2 : 0)), snowfall: of(() => (snow ? 1.4 : 0)), weather_code: of(() => (snow ? 73 : i % 5 === 0 ? 2 : 0)),
        wind_gusts_10m: of(() => 28), visibility: of(() => 24000),
      },
    };
  });
}

export function answer(url, init) {
  const u = new URL(url);
  const pts = () => u.pathname.split("/").at(-1).split(";").map((p) => p.split(",").map(Number));
  switch (u.host) {
    case "router.project-osrm.org": {
      if (u.pathname.startsWith("/table/")) {
        const p = pts();
        return json({ code: "Ok", durations: p.map((a) => p.map((b) => len(a, b) / 29)) });
      }
      return json({ code: "Ok", routes: [osrmRoute(pts()), ...(pts().length === 2 ? [osrmRoute(pts(), 26)] : [])] });
    }
    case "photon.komoot.io": {
      const q = u.searchParams.get("q").toLowerCase();
      return json({ features: PLACES.filter(([n]) => n.toLowerCase().startsWith(q)).map(([name, state, lon, lat], i) => ({ geometry: { coordinates: [lon, lat] }, properties: { osm_type: "R", osm_id: i + 1, name, state, country: "United States" } })) });
    }
    case "nominatim.openstreetmap.org": return json({ osm_type: "node", osm_id: 5, name: "Tapped Place", address: { town: "Elko", state: "Nevada", country: "United States" } });
    case "overpass-api.de": return json({ elements: overpass(init.body) });
    case "api.open-meteo.com":
      if (u.pathname.endsWith("/elevation")) {
        const n = u.searchParams.get("latitude").split(",").length;
        return json({ elevation: Array.from({ length: n }, (_, i) => 10 + 1500 * Math.min(1, i / (n * 0.25)) + 500 * Math.abs(Math.sin(i / 6))) });
      }
      return json(weather(u));
    case "s3.amazonaws.com": return new Response("", { status: 503 });
    case "api.weather.gov": return json({ features: [] });
    case "www.fueleconomy.gov": {
      if (u.pathname.endsWith("/fuelprices")) return json({ regular: "3.10", midgrade: "3.60", premium: "3.95", diesel: "3.80", e85: "2.60", electric: "0.17" });
      if (u.pathname.endsWith("/menu/year")) return json({ menuItem: [{ text: "2024", value: "2024" }, { text: "2023", value: "2023" }] });
      if (u.pathname.endsWith("/menu/make")) return json({ menuItem: [{ text: "Toyota", value: "Toyota" }, { text: "Tesla", value: "Tesla" }] });
      if (u.pathname.endsWith("/menu/model")) return json({ menuItem: { text: "RAV4 Hybrid AWD", value: "RAV4 Hybrid AWD" } });
      if (u.pathname.endsWith("/menu/options")) return json({ menuItem: { text: "Auto (AV-S6), 4 cyl, 2.5 L", value: "47000" } });
      return json({ year: "2024", make: "Toyota", model: "RAV4 Hybrid AWD", fuelType1: "Regular Gasoline", city08: "41", highway08: "38", co2TailpipeGpm: "222", range: "0" });
    }
    case "en.wikipedia.org": {
      const titles = u.searchParams.get("titles").split("|");
      return json({ query: { pages: titles.map((title, i) => ({ title, extract: `${title} is a place used in tests.`, fullurl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`, pageviews: { a: 1000 * (i + 1) } })) } });
    }
    case "www.wikidata.org": return json({ entities: {} });
    default: return null;
  }
}

export function install(override = () => undefined) {
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : (input.url ?? String(input));
    const r = override(url, init) ?? (/^https?:/.test(url) && !/localhost|127\.0\.0\.1/.test(url) ? answer(url, init) : null);
    return r ?? real(input, init);
  };
}
if (process.env.FAKE_SERVICES === "1") install();
