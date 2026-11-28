import { NextRequest } from "next/server";
import { getAccessTokenFromCookie } from "@/app/api/auth/cookies";
import { env } from "@/config/env";
import { proxyToBackend } from "@/shared/infrastructure/http/api-proxy";

// Report exports can take a while on the backend; API_PROXY_EXPORT_TIMEOUT_MS
// (default 55 s) must stay below this limit.
export const maxDuration = 60;
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ path: string[] }> };

async function handle(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  return proxyToBackend(request, path, {
    apiUrl: env.NEXT_PUBLIC_API_URL,
    accessToken: await getAccessTokenFromCookie(),
    bffSecret: process.env.BFF_SHARED_SECRET,
    timeoutMs: env.API_PROXY_TIMEOUT_MS,
    exportTimeoutMs: env.API_PROXY_EXPORT_TIMEOUT_MS,
  });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
