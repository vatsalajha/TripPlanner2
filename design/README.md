Make My Drive Fun plans road trips from real data: distance, fuel, weather, places to stop. It borrows the one visual language every driver already reads, the highway sign. Colour says what kind of thing you are looking at before you read a word.

## Colour carries meaning

These follow the US road-sign convention. Keep them strict; a colour used for looks stops working as a signal.

- **Green (`route`)** is guidance: the route line, distances, the main action on a screen, the focus ring.
- **Blue (`service`)** is a motorist service: fuel, charging, food, lodging, rest areas.
- **Brown (`sight`)** is somewhere worth stopping: parks, viewpoints, museums, landmarks.
- **Yellow (`caution`)** is a warning. Use it as a fill with `on-caution`, never as text, and always next to words that say what is wrong.
- **Red (`danger`)** is for official severe alerts, errors and deleting things.

Everything else is `ink` on `surface`. Dividers use `line`; anything you can type in or press uses `line-strong`.

The road itself is `road` with `lane` for its painted dashes. They stay dark and light in both themes, and the dashes turn `caution` after dark.

A category is never shown by colour alone. Pair it with its icon and a word.

## Type

One family, Overpass, drawn from the lettering on US highway signs. Use `sign` once per screen. Set miles, hours and dollars in `figure` with tabular numerals so columns line up. Reading text is `body`. Nothing goes below `detail`.

Write in sentence case. Do not set labels in capitals.

## Voice

Talk like a good navigator: short, specific, early.

- Say the number and the consequence. "Fill up in Kingman. The next station is 94 miles on."
- Say where a number came from. "US average for regular, fueleconomy.gov."
- Say plainly when something is missing. "No forecast yet. Weather appears one to two weeks before you leave."
- Never present an estimate as a fact, and never fill a gap with a made-up place, price or rating.
- Buttons name what happens: "Plan trip", "Add stop", "Download GPX".
- No exclamation marks, no emoji.

## Layout

The itinerary is a strip map: a single road running down the page, with mile markers on it and stops hanging off it in driving order. The map sits beside it on a wide screen and above it on a phone. The two always point at the same place.

Use `space-4` for padding on a phone and `space-6` on a desktop. Separate rows with space first and a `line` second. Do not put cards inside cards.

## Shape, depth and motion

Corners follow sign corners: `radius-md` on controls, `radius-lg` on panels. Only things floating over the map cast `shadow-float`.

Focus is a solid 3px `route` ring with a 2px gap. On a `route` fill the gap keeps it visible.

Motion only answers an action, takes 200 ms or less, and is off when the reader asks for reduced motion.

## Icons

Icons are Lucide, 2px stroke, 20px inside controls and 16px beside `detail` text. A category icon sits in a square sign with `radius-sm`, filled with its category colour and drawn in the matching `on-` colour.

There is no logo. Set the name in Overpass 800 on a `route` sign with a thin inner border.

## Components

Every component is plain HTML with classes from `components/bundle.css`, so it works in any framework or none. Copy the markup from a component's preview. There is no script to load.

The same classes run the app. In the code they live in `src/styles/app.css`, and their values come from `tokens.json`.
