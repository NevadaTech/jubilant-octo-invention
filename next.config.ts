import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

// The page Content-Security-Policy is not static: src/proxy.ts builds it per
// request with a nonce (NEV-161). API routes are outside the proxy matcher,
// so they get a locked-down static policy below; it only governs a response
// rendered as a document, never a JSON fetch from the app. The same policy
// covers every other path the matcher skips (/_next, /_vercel and file-like
// paths outside a locale), so Next's not-found HTML there is never served
// without a CSP. Those sources must not overlap the proxy matcher: a second
// CSP header would also apply to proxied pages and block their nonce scripts.
const lockedDownCspHeader = "default-src 'none'; frame-ancestors 'none'";

/** Paths src/proxy.ts does not handle, apart from /api. */
export const UNPROXIED_SOURCES = [
  "/_next/(.*)",
  "/_vercel/(.*)",
  "/((?!api/|en/|es/|_next/|_vercel/)[^/]*\\.[^/]*)",
] as const;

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
        headers: [
          { key: "Content-Security-Policy", value: lockedDownCspHeader },
        ],
      },
      ...UNPROXIED_SOURCES.map((source) => ({
        source,
        headers: [
          { key: "Content-Security-Policy", value: lockedDownCspHeader },
        ],
      })),
    ];
  },
};

export default withSentryConfig(withNextIntl(nextConfig), {
  silent: true,
});
