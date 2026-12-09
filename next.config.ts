import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

// The page Content-Security-Policy is not static: src/proxy.ts builds it per
// request with a nonce (NEV-161). API routes are outside the proxy matcher,
// so they get a locked-down static policy below; it only governs a response
// rendered as a document, never a JSON fetch from the app.
const apiCspHeader = "default-src 'none'; frame-ancestors 'none'";

const nextConfig: NextConfig = {
  // The parent folder has another lockfile, so Turbopack otherwise
  // treats inventorySystem/ as the root and cannot resolve tailwindcss.
  turbopack: {
    root: path.dirname(fileURLToPath(import.meta.url)),
  },
  productionBrowserSourceMaps: false,
  typedRoutes: true,
  ...(process.env.STANDALONE === "true"
    ? { output: "standalone" as const }
    : {}),
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(), geolocation=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
        ],
      },
      {
        source: "/api/(.*)",
        headers: [{ key: "Content-Security-Policy", value: apiCspHeader }],
      },
    ];
  },
};

export default withSentryConfig(withNextIntl(nextConfig), {
  silent: true,
});
