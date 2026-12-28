import type { NextConfig } from "next";

const PRODUCTION_API_FALLBACK = "https://mijo.semestra.co.ke";
const configuredApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
const isProductionBuild =
  process.env.NEXT_PHASE === "phase-production-build";

if (isProductionBuild && !configuredApiUrl) {
  // Belt and braces: the reliable guard is the `prebuild` script in
  // package.json (Next 16/Turbopack does not consistently set NEXT_PHASE).
  throw new Error(
    "NEXT_PUBLIC_API_URL must be set for production builds. " +
      "For the VPS deploy it is baked in from APP_URL via docker-compose (see server/deploy/.env.example). " +
      "Dev builds default to http://localhost:5000.",
  );
}

const apiUrl = (
  configuredApiUrl ||
  (process.env.NODE_ENV === "production"
    ? PRODUCTION_API_FALLBACK
    : "http://localhost:5000")
).replace(/\/$/, "");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "microphone=(self), camera=(), geolocation=(), payment=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
];

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiUrl}/api/:path*`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
