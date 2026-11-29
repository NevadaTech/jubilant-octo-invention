import { bffTrustHeaders } from "@/shared/infrastructure/http/bff-trust-headers";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { setAuthCookies } from "@/app/api/auth/cookies";
import { env } from "@/config/env";
import {
  invalidLoginRequest,
  loginRequestSchema,
  rejectCrossOrigin,
  rejectNonJson,
} from "@/app/api/auth/request-guards";
import {
  isUpstreamTimeout,
  UPSTREAM_TIMEOUT_BODY,
} from "@/shared/infrastructure/http/upstream-timeout";

const expiry = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), "invalid date");

/** The backend success payload must carry both tokens and their expiries. */
const backendLoginSchema = z.object({
  data: z.looseObject({
    accessToken: z.string().min(1),
    refreshToken: z.string().min(1),
    accessTokenExpiresAt: expiry,
    refreshTokenExpiresAt: expiry,
  }),
});

/** Only these backend error fields reach the browser. */
const backendErrorSchema = z.object({
  success: z.boolean().optional().catch(undefined),
  message: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .catch(undefined),
  error: z.string().optional().catch(undefined),
  statusCode: z.number().optional().catch(undefined),
});

function loginError(body: unknown, status: number) {
  const parsed = backendErrorSchema.safeParse(body ?? {});
  const fields = parsed.success ? parsed.data : {};
  const whitelisted: Record<string, unknown> = { success: false };
  // success is always false here: a backend error body cannot claim success
  for (const key of ["message", "error", "statusCode"] as const) {
    if (fields[key] !== undefined) whitelisted[key] = fields[key];
  }
  return NextResponse.json(whitelisted, { status });
}

function invalidAuthenticationResponse() {
  return NextResponse.json(
    { success: false, message: "Invalid authentication response" },
    { status: 502 },
  );
}

export async function POST(request: NextRequest) {
  const rejected = rejectCrossOrigin(request) ?? rejectNonJson(request);
  if (rejected) return rejected;

  const parsed = loginRequestSchema.safeParse(
    await request.json().catch(() => undefined),
  );
  if (!parsed.success) return invalidLoginRequest();
  const { organizationSlug, email, password } = parsed.data;

  const signal = AbortSignal.timeout(env.API_PROXY_TIMEOUT_MS);

  try {
    const response = await fetch(`${env.NEXT_PUBLIC_API_URL}/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Organization-Slug": organizationSlug,
        ...bffTrustHeaders(request),
      },
      body: JSON.stringify({ email, password }),
      signal,
    });

    const result: unknown = await response.json().catch((error: unknown) => {
      if (isUpstreamTimeout(error, signal)) throw error;
      return undefined;
    });

    if (!response.ok) {
      return loginError(result, response.status);
    }

    const valid = backendLoginSchema.safeParse(result);
    if (!valid.success) return invalidAuthenticationResponse();

    const {
      refreshToken,
      accessToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    } = valid.data.data;
    const { user, sessionId } = valid.data.data as {
      user?: unknown;
      sessionId?: unknown;
    };
    const message = (result as { message?: unknown }).message;

    // Build the body from validated fields only: the expiry (the browser
    // schedules refresh with it), the user and the session id. Tokens and any
    // other backend field never reach the browser.
    const body = NextResponse.json({
      success: true,
      ...(typeof message === "string" && { message }),
      data: {
        user,
        ...(sessionId !== undefined && { sessionId }),
        accessTokenExpiresAt,
      },
    });

    // Both tokens live only in HttpOnly cookies (protected from JS access).
    // Browser API calls go through the same-origin /api/proxy route, which
    // reads the access-token cookie server-side.
    // Cookie maxAge is derived from the backend-issued expiry timestamps so
    // the browser keeps the cookies alive exactly as long as the JWT is valid.
    setAuthCookies(
      body.headers,
      accessToken,
      refreshToken,
      accessTokenExpiresAt,
      refreshTokenExpiresAt,
    );

    return body;
  } catch (error) {
    if (isUpstreamTimeout(error, signal)) {
      return NextResponse.json(UPSTREAM_TIMEOUT_BODY, { status: 504 });
    }
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 },
    );
  }
}
