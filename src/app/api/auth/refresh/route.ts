import { bffTrustHeaders } from "@/shared/infrastructure/http/bff-trust-headers";
import { NextRequest, NextResponse } from "next/server";
import {
  getRefreshTokenFromCookie,
  setAuthCookies,
  clearAuthCookies,
} from "@/app/api/auth/cookies";
import { env } from "@/config/env";
import { rejectCrossOrigin } from "@/app/api/auth/request-guards";
import {
  isUpstreamTimeout,
  UPSTREAM_TIMEOUT_BODY,
} from "@/shared/infrastructure/http/upstream-timeout";

/** Backend statuses that mean the refresh token itself is no longer valid. */
const SESSION_ENDING_STATUSES = new Set([401, 403]);

/**
 * Any other failure (rate limit, 5xx, network, cold-start HTML) is transient:
 * keep the cookies so the session survives and the client can retry later.
 */
function refreshUnavailable() {
  return NextResponse.json(
    { success: false, message: "Refresh temporarily unavailable" },
    { status: 503 },
  );
}

export async function POST(request: NextRequest) {
  const rejected = rejectCrossOrigin(request);
  if (rejected) return rejected;

  const signal = AbortSignal.timeout(env.API_PROXY_TIMEOUT_MS);

  try {
    const refreshToken = await getRefreshTokenFromCookie();
    if (!refreshToken) {
      // No refresh session: clear the leftovers too, so a stale session
      // marker cannot make the route guard bounce /login back to /dashboard.
      const missing = NextResponse.json(
        { success: false, message: "No refresh token" },
        { status: 401 },
      );
      clearAuthCookies(missing.headers);
      return missing;
    }

    const organizationSlug =
      request.headers.get("X-Organization-Slug") ?? undefined;

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...bffTrustHeaders(request),
    };
    if (organizationSlug) {
      headers["X-Organization-Slug"] = organizationSlug;
    }

    const response = await fetch(`${env.NEXT_PUBLIC_API_URL}/auth/refresh`, {
      method: "POST",
      headers,
      body: JSON.stringify({ refreshToken }),
      signal,
    });

    if (SESSION_ENDING_STATUSES.has(response.status)) {
      const body: Record<string, unknown> = await response
        .json()
        .catch(() => ({}));
      // Same whitelist as login: never forward backend internals (stack, details)
      const result: Record<string, unknown> = { success: false };
      for (const key of ["message", "error", "statusCode"] as const) {
        if (body?.[key] !== undefined) result[key] = body[key];
      }
      const ended = NextResponse.json(result, { status: response.status });
      clearAuthCookies(ended.headers);
      return ended;
    }

    if (response.status === 409) {
      // Another tab already rotated this refresh token (backend grace window):
      // the browser's cookies hold the new tokens, so leave them untouched.
      return NextResponse.json(
        { success: false, message: "Refresh token already rotated" },
        { status: 409 },
      );
    }

    if (!response.ok) {
      return refreshUnavailable();
    }

    const result = await response.json();

    const data = result.data || result;

    // Return the expiry (the browser schedules refresh with it) but no token:
    // both tokens stay in HttpOnly cookies.
    const { refreshToken: _rt, accessToken: _at, ...rest } = data;
    const refreshed = NextResponse.json({
      success: true,
      data: rest,
    });

    // Update HttpOnly cookies (refresh token stays server-side only).
    // Cookie maxAge is derived from backend-issued expiry timestamps.
    setAuthCookies(
      refreshed.headers,
      data.accessToken,
      data.refreshToken,
      data.accessTokenExpiresAt,
      data.refreshTokenExpiresAt,
    );

    return refreshed;
  } catch (error) {
    // A timeout is transient too: answer 504 and keep the cookies (the
    // client treats any status other than 401/403/409 as "unavailable").
    if (isUpstreamTimeout(error, signal)) {
      return NextResponse.json(UPSTREAM_TIMEOUT_BODY, { status: 504 });
    }
    return refreshUnavailable();
  }
}
