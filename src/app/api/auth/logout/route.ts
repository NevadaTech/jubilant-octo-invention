import { bffTrustHeaders } from "@/shared/infrastructure/http/bff-trust-headers";
import { NextRequest, NextResponse } from "next/server";
import {
  getAccessTokenFromCookie,
  clearAuthCookies,
} from "@/app/api/auth/cookies";
import { env } from "@/config/env";
import { rejectCrossOrigin } from "@/app/api/auth/request-guards";
import {
  isUpstreamTimeout,
  UPSTREAM_TIMEOUT_BODY,
} from "@/shared/infrastructure/http/upstream-timeout";

/** The cookies are cleared whatever the backend answers. */
function loggedOut(body: object = { success: true }, status = 200) {
  const response = NextResponse.json(body, { status });
  clearAuthCookies(response.headers);
  return response;
}

export async function POST(request: NextRequest) {
  const rejected = rejectCrossOrigin(request);
  if (rejected) return rejected;

  const signal = AbortSignal.timeout(env.API_PROXY_TIMEOUT_MS);

  try {
    const accessToken = await getAccessTokenFromCookie();
    const organizationSlug =
      request.headers.get("X-Organization-Slug") ?? undefined;

    if (accessToken) {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...bffTrustHeaders(request),
        Authorization: `Bearer ${accessToken}`,
      };
      if (organizationSlug) {
        headers["X-Organization-Slug"] = organizationSlug;
      }

      try {
        await fetch(`${env.NEXT_PUBLIC_API_URL}/auth/logout`, {
          method: "POST",
          headers,
          signal,
        });
      } catch (error) {
        // Best effort: the cookies are cleared regardless.
        if (isUpstreamTimeout(error, signal)) {
          return loggedOut(UPSTREAM_TIMEOUT_BODY, 504);
        }
      }
    }

    return loggedOut();
  } catch {
    return loggedOut();
  }
}
