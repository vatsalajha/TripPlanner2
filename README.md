# Make My Drive Fun

Plan a road trip from real data. Say where you are going and what you drive, and get the miles, the fuel bill, where to stop, and the weather at the hour you get there.

![The planner showing a trip through Utah](docs/planner.png)

<sub>A live plan. The fuel price in this picture was typed in.</sub>

## What it does

- **Routes** between up to 25 stops, with alternatives, the quickest stop order, and tolls, highways or ferries avoided.
- **A day-by-day plan** that keeps to your driving limit, breaks where you want them, refills before the tank runs low, and spends each night in an actual town. Times follow the clocks across time zones.
- **Fuel cost for your car**, using its EPA rating. City and highway miles are counted separately. Works for electric cars too.
- **Weather where you will be, when you will be there**, with snow, ice, wind and fog called out, plus official US alerts.
- **Night driving**, worked out from the sun along the route, with a better start time when one helps.
- **Places on the way**: food, fuel, chargers, lodging, campgrounds, rest areas, and sights ranked by how many people read about them.
- **Take it along**: a link that holds the whole trip, GPX, calendar, Google Maps, print, and the last trip offline.

No account, no tracking, no database. Trips live in the link and in your browser.

## Run it

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000. No keys are needed. [`.env.example`](.env.example) lists the optional ones.

## Where the data comes from

| What | Service | If it is down |
| --- | --- | --- |
| Routes, stop order | [OSRM](https://project-osrm.org) | [Valhalla](https://valhalla.github.io/valhalla/) |
| Avoiding tolls, highways, ferries | Valhalla | OSRM, and the page says nothing was avoided |
| Address search | [Photon](https://photon.komoot.io) | Towns bundled with the app |
| Food, fuel, lodging, sights | [Overpass](https://overpass-api.de) | Photon, without hours or websites |
| About a sight | Wikipedia, Wikidata | The sight is listed without a write-up |
| Weather | [Open-Meteo](https://open-meteo.com) | [MET Norway](https://api.met.no) |
| Weather alerts | [US National Weather Service](https://www.weather.gov) | The page says alerts were not checked |
| Elevation | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) | Open-Meteo |
| Car ratings, average fuel price | [fueleconomy.gov](https://www.fueleconomy.gov/feg/ws/) | Type in your own |
| Fuel price by state | [EIA](https://www.eia.gov/opendata/), with a free key | US average |
| Map | [OpenFreeMap](https://openfreemap.org) | State outlines bundled with the app |
| Towns, states, time zones | GeoNames, US Census | Bundled |

Nothing is made up to fill a gap. When a number is missing the page says so.

## Before you open it to the public

The routing, search and places servers are run by volunteers for light use. The app caches, queues and backs off, but that does not make them yours.

1. Set `APP_CONTACT`, so operators can reach you instead of blocking you.
2. Read the terms for Open-Meteo. The free tier is for non-commercial use.
3. When traffic grows, point `OSRM_URL`, `PHOTON_URL` and `OVERPASS_URLS` at your own or paid servers. No code changes.
4. Rate limits and caches are kept in memory by each server. With several servers, put a shared limit in front.

**Vercel:** import the repository and deploy. **Anything else:**

```bash
docker build -t drive-fun . && docker run -p 3000:3000 --env-file .env drive-fun
```

## How it is put together

```
src/lib         Pure trip logic: geometry, the day planner, fuel, sun times, exports. No network, fully tested.
src/server      One file per kind of data. Each talks to its services, checks the answer and falls back.
src/app/api     Thin routes: validate, rate limit, call src/server.
src/components  The page.
design          Design tokens and brand book. tokens.json is the source of src/styles/tokens.css.
data            Towns, from GeoNames (CC BY 4.0).
```

The planner is the interesting part. [`src/lib/plan.ts`](src/lib/plan.ts) drives the route from start to end, and at each step takes whichever comes first: the next stop, a break, the bottom of the tank or the end of the day. It then moves that stop to a nearby town.

## Checks

```bash
npm run check
```

```bash
npm run build && npm run e2e
```

Tests replace every outside service with [a fake one](tests/fake-services.mjs), so they are repeatable and never load donated servers.

## Known limits

- Drive times come from road types and speed limits, not live traffic.
- OpenStreetMap has no star ratings. Each place links to its Google reviews instead.
- Car ratings, automatic fuel prices and alerts cover the US. Routes, weather and places work worldwide.
- The EPA does not publish tank sizes, so range is a guess until you enter yours.

## Credits

Map data © OpenStreetMap contributors, ODbL. Towns from GeoNames, CC BY 4.0. Weather from Open-Meteo and MET Norway, CC BY 4.0. Lettering is Overpass, by Delve Fonts, OFL.
