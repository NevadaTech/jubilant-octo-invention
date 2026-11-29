/**
 * Same-origin BFF proxy core.
 *
 * The browser never holds the access token: it calls `/api/proxy/<path>` on
 * this app, and this server-side code reads the HttpOnly cookie and forwards
 * the request to the backend with `Authorization: Bearer <token>`. Frontend and
 * backend can live on different domains because only this server talks to the
 * backend.
 */

import { env } from "@/config/env";
import { bffTrustHeaders } from "@/shared/infrastructure/http/bff-trust-headers";
import {
  isUpstreamTimeout,
  UPSTREAM_TIMEOUT_BODY,
} from "@/shared/infrastructure/http/upstream-timeout";

const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "content-type",
  "x-organization-slug",
  "x-organization-id",
  "x-user-id",
  "x-api-version",
] as const;

const RETURNED_RESPONSE_HEADERS = [
  "content-type",
  "content-disposition",
] as const;

/**
 * Proxied responses carry per-user data: never let a browser or shared cache
 * store them, whatever the backend says.
 */
const PROXY_CACHE_CONTROL = "private, no-store";

/** Redirect statuses; 304 Not Modified is not a redirect and passes through. */
const REDIRECT_STATUSES = new Set([300, 301, 302, 303, 307, 308]);

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const METHODS_WITHOUT_BODY = new Set(["GET", "HEAD"]);

/** Proxy paths under this first segment are report exports (longer timeout). */
const EXPORT_ROOT_SEGMENT = "reports";

export interface ProxyDeps {
  /** Backend base URL, e.g. `https://api.example.com`. */
  apiUrl: string;
  /** Access token read from the HttpOnly cookie, or null when absent. */
  accessToken: string | null;
  /** Server-only BFF_SHARED_SECRET; when set, the client IP is forwarded. */
  bffSecret?: string;
  /** Upstream timeout in ms (default `env.API_PROXY_TIMEOUT_MS`). */
  timeoutMs?: number;
  /** Timeout for `reports/...` paths (default `env.API_PROXY_EXPORT_TIMEOUT_MS`). */
  exportTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function jsonError(status: number, message: string): Response {
  return Response.json(
    { success: false, message },
    { status, headers: { "cache-control": PROXY_CACHE_CONTROL } },
  );
}

function isSafeSegment(segment: string): boolean {
  return (
    segment.length > 0 &&
    segment !== "." &&
    segment !== ".." &&
    !segment.includes("/") &&
    !segment.includes("\\")
  );
}

/**
 * Builds the backend URL, or null when the path could leave the API origin.
 * Segments arrive already decoded from the catch-all route, so each one is
 * re-encoded before it is joined.
 */
function buildTargetUrl(
  apiUrl: string,
  path: string[],
  search: string,
): string | null {
  if (path.length === 0 || !path.every(isSafeSegment)) return null;

  const base = apiUrl.replace(/\/+$/, "");
  const target = `${base}/${path.map(encodeURIComponent).join("/")}${search}`;

  if (new URL(target).origin !== new URL(base).origin) return null;
  return target;
}

/**
 * CSRF guard shared by the proxy and the BFF auth routes: the browser always
 * sends Origin on cross-site POSTs, so a missing or foreign Origin is rejected.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  return origin === new URL(request.url).origin;
}

export async function proxyToBackend(
  request: Request,
  path: string[],
  deps: ProxyDeps,
): Promise<Response> {
  const method = request.method.toUpperCase();

  if (MUTATING_METHODS.has(method) && !isSameOrigin(request)) {
    return jsonError(403, "Cross-origin request rejected");
  }

  const target = buildTargetUrl(deps.apiUrl, path, new URL(request.url).search);
  if (!target) {
    return jsonError(400, "Invalid API path");
  }

  // No cookie means the access token expired: answer 401 so the client
  // refreshes through /api/auth/refresh and replays the request.
  if (!deps.accessToken) {
    return jsonError(401, "Not authenticated");
  }

  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set("authorization", `Bearer ${deps.accessToken}`);
  for (const [name, value] of Object.entries(
    bffTrustHeaders(request, deps.bffSecret),
  )) {
    headers.set(name, value);
  }

  const body = METHODS_WITHOUT_BODY.has(method)
    ? undefined
    : await request.arrayBuffer();

  const timeoutMs =
    path[0] === EXPORT_ROOT_SEGMENT
      ? (deps.exportTimeoutMs ?? env.API_PROXY_EXPORT_TIMEOUT_MS)
      : (deps.timeoutMs ?? env.API_PROXY_TIMEOUT_MS);
  const signal = AbortSignal.timeout(timeoutMs);

  const fetchImpl = deps.fetchImpl ?? fetch;
  let upstream: Response;
  try {
    upstream = await fetchImpl(target, {
      method,
      headers,
      body,
      cache: "no-store",
      redirect: "manual",
      signal,
    });
  } catch (error) {
    if (isUpstreamTimeout(error, signal)) {
      return jsonError(504, UPSTREAM_TIMEOUT_BODY.message);
    }
    return jsonError(502, "Backend unavailable");
  }

  // Never forward a backend redirect (or its Location) to the browser.
  if (
    upstream.type === "opaqueredirect" ||
    REDIRECT_STATUSES.has(upstream.status)
  ) {
    await upstream.body?.cancel().catch(() => undefined);
    return jsonError(502, "Unexpected upstream redirect");
  }

  const responseHeaders = new Headers();
  for (const name of RETURNED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  responseHeaders.set("cache-control", PROXY_CACHE_CONTROL);

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}
