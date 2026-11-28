import { bffTrustHeaders } from "@/shared/infrastructure/http/bff-trust-headers";
import { NextRequest, NextResponse } from "next/server";
import {
  getRefreshTokenFromCookie,
  setAuthCookies,
  clearAuthCookies,
} from "@/app/api/auth/cookies";
import { rejectCrossOrigin } from "@/app/api/auth/request-guards";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";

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

  try {
    const refreshToken = await getRefreshTokenFromCookie();
    if (!refreshToken) {
      return NextResponse.json(
        { success: false, message: "No refresh token" },
        { status: 401 },
      );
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

    const response = await fetch(`${API_URL}/auth/refresh`, {
      method: "POST",
      headers,
      body: JSON.stringify({ refreshToken }),
    });

    if (SESSION_ENDING_STATUSES.has(response.status)) {
      const result = await response.json().catch(() => ({ success: false }));
      await clearAuthCookies();
      return NextResponse.json(result, { status: response.status });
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

    // Update HttpOnly cookies (refresh token stays server-side only).
    // Cookie maxAge is derived from backend-issued expiry timestamps.
    await setAuthCookies(
      data.accessToken,
      data.refreshToken,
      data.accessTokenExpiresAt,
      data.refreshTokenExpiresAt,
    );

    // Return the expiry (the browser schedules refresh with it) but no token:
    // both tokens stay in HttpOnly cookies.
    const { refreshToken: _rt, accessToken: _at, ...rest } = data;
    return NextResponse.json({
      success: true,
      data: rest,
    });
  } catch {
    return refreshUnavailable();
  }
}
