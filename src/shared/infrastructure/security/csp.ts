/**
 * Content Security Policy built per request by the proxy (NEV-161).
 *
 * Scripts are allowed by a per-request nonce plus `'strict-dynamic'`, so no
 * `'unsafe-inline'` is needed: Next.js reads the nonce from the request
 * `content-security-policy` header and stamps it on its own scripts, and
 * scripts those load inherit trust through `'strict-dynamic'`.
 *
 * Edge-safe: uses only Web Crypto and `btoa`.
 */

export interface ContentSecurityPolicyOptions {
  isDev: boolean;
  apiUrl: string;
}

/** Dev-only allowance so impeccable live mode can load. */
const IMPECCABLE_LIVE_DEV_ORIGIN = "http://localhost:8400";

export function generateNonce(): string {
  return btoa(crypto.randomUUID());
}

export function buildContentSecurityPolicy(
  nonce: string,
  { isDev, apiUrl }: ContentSecurityPolicyOptions,
): string {
  const devScript = isDev ? ["'unsafe-eval'", IMPECCABLE_LIVE_DEV_ORIGIN] : [];
  const devConnect = isDev ? [IMPECCABLE_LIVE_DEV_ORIGIN] : [];

  const directives: Array<[string, ...string[]]> = [
    ["default-src", "'self'"],
    [
      "script-src",
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...devScript,
    ],
    ["style-src", "'self'", "'unsafe-inline'"],
    ["img-src", "'self'", "data:", "blob:", "https://ik.imagekit.io"],
    ["font-src", "'self'", "data:"],
    ["connect-src", "'self'", apiUrl, "*.sentry.io", ...devConnect],
    ["worker-src", "'self'", "blob:"],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
    ["upgrade-insecure-requests"],
  ];

  return directives.map((parts) => parts.join(" ")).join("; ");
}
