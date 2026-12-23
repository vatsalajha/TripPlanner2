// Compiles design/tokens.json into the CSS variables the app uses.
// Run with --check in CI to fail when the two have drifted apart.
import { readFileSync, writeFileSync } from "node:fs";

const src = new URL("../design/tokens.json", import.meta.url);
const out = new URL("../src/styles/tokens.css", import.meta.url);
const t = JSON.parse(readFileSync(src, "utf8"));
const [day, night] = t.color.themes.map((x) => x.id);
const at = (v, theme) => (typeof v === "string" ? v : (v[theme] ?? v[day]));
const themed = [...t.color.tokens, ...t.shadow.tokens];
const block = (theme) => themed.map((x) => `  --${x.name}: ${at(x.value, theme)};`).join("\n");
const flat = [...t.spacing.tokens, ...t.radius.tokens].map((x) => `  --${x.name}: ${x.value};`).join("\n");
const type = t.type.groups
  .flatMap((g) => g.styles)
  .map((s) => `.t-${s.name} {\n  font-size: ${s.fontSize};\n  line-height: ${s.lineHeight};\n  font-weight: ${s.fontWeight};${s.letterSpacing ? `\n  letter-spacing: ${s.letterSpacing};` : ""}\n}`)
  .join("\n");

const css = `/* Generated from design/tokens.json by scripts/build-tokens.mjs. Do not edit. */
:root {
  color-scheme: light;
${block(day)}
${flat}
  --font-sans: ${t.type.families.sans};
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="day"]) {
    color-scheme: dark;
${block(night).replace(/^/gm, "  ")}
  }
}
:root[data-theme="night"] {
  color-scheme: dark;
${block(night)}
}
${type}
`;

if (process.argv.includes("--check")) {
  if (readFileSync(out, "utf8") !== css) {
    console.error("src/styles/tokens.css is out of date. Run: npm run tokens");
    process.exit(1);
  }
} else {
  writeFileSync(out, css);
}
