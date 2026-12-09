import createMiddleware from "next-intl/middleware";
import { NextRequest, NextResponse } from "next/server";
import { routing } from "./i18n/routing";
import { SESSION_MARKER_COOKIE } from "./app/api/auth/session-marker";
import {
  buildContentSecurityPolicy,
  generateNonce,
} from "./shared/infrastructure/security/csp";

const handleI18nRouting = createMiddleware(routing);

// Public routes that don't require authentication
const publicRoutes = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/change-password",
  // Visual mock only. startsWith covers this tree and no other route.
  "/preview",
];

function isPublicRoute(pathname: string): boolean {
  // Remove locale prefix to check the actual route
  const pathWithoutLocale = pathname.replace(/^\/(en|es)/, "") || "/";
  return publicRoutes.some((route) => pathWithoutLocale.startsWith(route));
}

/**
 * A session exists when the access cookie is present, or when only the
 * session marker is (the access cookie expired but the refresh session is
 * still valid: the client refreshes on hydrate or on the next 401). Both are
 * HttpOnly cookies set by the BFF auth routes; the refresh cookie itself
 * lives on /api/auth and is never seen here.
 */
function hasSessionCookie(request: NextRequest): boolean {
  const accessToken = request.cookies.get("nevada_access_token")?.value;
  if (accessToken) return true;
  return request.cookies.get(SESSION_MARKER_COOKIE)?.value === "1";
}

const NONCE_HEADER = "x-nonce";
const CSP_HEADER = "content-security-policy";
const OVERRIDE_HEADERS = "x-middleware-override-headers";
const REQUEST_HEADER_PREFIX = "x-middleware-request-";

/**
 * Applies the per-request CSP (NEV-161) to whatever the route guard returned.
 *
 * Every response, redirects included, carries the policy. A let-through
 * response (next or rewrite) also forwards `x-nonce` and the CSP to the page
 * render, where Next.js reads the nonce for its own scripts. This uses the
 * same override protocol as `NextResponse.next({ request: { headers } })`:
 * when next-intl already forwards a copy of the request headers, only the two
 * nonce headers are added; otherwise every request header is listed, because
 * Next drops any request header missing from the override list.
 */
function withContentSecurityPolicy(
  response: NextResponse,
  requestHeaders: Headers,
  csp: string,
): NextResponse {
  response.headers.set(CSP_HEADER, csp);

  const isLetThrough =
    response.headers.has("x-middleware-next") ||
    response.headers.has("x-middleware-rewrite");
  if (!isLetThrough) return response;

  const existing = response.headers.get(OVERRIDE_HEADERS);
  const keys = new Set(
    (existing ?? "")
      .split(",")
      .map((key) => key.trim())
      .filter(Boolean),
  );
  const toForward = existing
    ? [NONCE_HEADER, CSP_HEADER]
    : Array.from(requestHeaders.keys());
  for (const key of toForward) {
    response.headers.set(
      REQUEST_HEADER_PREFIX + key,
      requestHeaders.get(key) ?? "",
    );
    keys.add(key);
  }
  response.headers.set(OVERRIDE_HEADERS, Array.from(keys).join(","));
  return response;
}

export function proxy(request: NextRequest) {
  const nonce = generateNonce();
  const csp = buildContentSecurityPolicy(nonce, {
    isDev: process.env.NODE_ENV === "development",
    apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080",
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(NONCE_HEADER, nonce);
  requestHeaders.set(CSP_HEADER, csp);

  return withContentSecurityPolicy(guard(request), requestHeaders, csp);
}

function guard(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;

  // Handle i18n routing first
  const i18nResponse = handleI18nRouting(request);

  // Check if this is a public route
  if (isPublicRoute(pathname)) {
    // If user is authenticated and trying to access login, redirect to dashboard
    if (hasSessionCookie(request) && pathname.includes("/login")) {
      const locale = pathname.match(/^\/(en|es)/)?.[1] || routing.defaultLocale;
      const dashboardUrl = new URL(`/${locale}/dashboard`, request.url);
      return NextResponse.redirect(dashboardUrl);
    }
    return i18nResponse;
  }

  // For protected routes, check authentication
  if (!hasSessionCookie(request)) {
    // Redirect to login if not authenticated
    const locale = pathname.match(/^\/(en|es)/)?.[1] || routing.defaultLocale;
    const loginUrl = new URL(`/${locale}/login`, request.url);
    // Store the original URL to redirect back after login
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Force password change guard: redirect to /change-password if flag is set
  const mustChangePwd = request.cookies.get("nevada_must_change_pwd");
  if (mustChangePwd?.value === "1") {
    const pathWithoutLocale = pathname.replace(/^\/(en|es)/, "") || "/";
    if (!pathWithoutLocale.startsWith("/change-password")) {
      const locale = pathname.match(/^\/(en|es)/)?.[1] || routing.defaultLocale;
      const changePasswordUrl = new URL(
        `/${locale}/change-password`,
        request.url,
      );
      return NextResponse.redirect(changePasswordUrl);
    }
  }

  return i18nResponse;
}

export const config = {
  matcher: ["/", "/(en|es)/:path*", "/((?!api|_next|_vercel|.*\\..*).*)"],
};
