import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";

// The browser talks to this origin, the map tile server and Wikipedia. Everything
// else goes through our own API routes.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob: https://upload.wikimedia.org https://tiles.openfreemap.org",
  "connect-src 'self' https://tiles.openfreemap.org https://en.wikipedia.org https://www.wikidata.org",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  // The Dockerfile asks for a self-contained server. Vercel and `next start` do not need one.
  ...(process.env.STANDALONE ? { output: "standalone" as const } : {}),
  poweredByHeader: false,
  reactStrictMode: true,
  outputFileTracingIncludes: { "/api/**": ["./data/towns.tsv"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=()" },
        ],
      },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
};

export default config;
