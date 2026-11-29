import { cookies } from "next/headers";
import { SESSION_MARKER_COOKIE } from "@/app/api/auth/session-marker";

const ACCESS_TOKEN_COOKIE = "nevada_access_token";
const REFRESH_TOKEN_COOKIE = "nevada_refresh_token";

/** The access token is read by the API proxy, server-fetch and page routes. */
const ACCESS_TOKEN_PATH = "/";
/** The refresh token is only ever sent to the BFF auth routes. */
const REFRESH_TOKEN_PATH = "/api/auth";
/** Older sessions stored the refresh token on `/`; it is cleared on sight. */
const LEGACY_REFRESH_TOKEN_PATH = "/";
/** The session marker is read by the route guard on every page request. */
const SESSION_MARKER_PATH = "/";

const isProduction = process.env.NODE_ENV === "production";

/**
 * Serializes one Set-Cookie line. The writers append raw headers instead of
 * using `cookies().set()` because Next keeps one cookie per name, and the
 * refresh cookie needs two lines (new path + legacy `/` path cleared).
 */
function serializeCookie(
  name: string,
  value: string,
  path: string,
  maxAge: number,
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${path}`,
    `Max-Age=${maxAge}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (isProduction) parts.push("Secure");
  return parts.join("; ");
}

/**
 * Converts an ISO date string (or Date) into a cookie `maxAge` value (in seconds)
 * relative to `now`. Guarantees a minimum of 1 second so the browser never
 * interprets the cookie as a "session cookie" due to a negative maxAge.
 */
function computeMaxAgeSeconds(
  expiresAt: string | Date | undefined | null,
): number | null {
  if (!expiresAt) return null;
  const expiryDate =
    expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  const expiryMs = expiryDate.getTime();
  if (Number.isNaN(expiryMs)) return null;
  const deltaSeconds = Math.floor((expiryMs - Date.now()) / 1000);
  return deltaSeconds > 0 ? deltaSeconds : 1;
}

/**
 * Appends the auth cookies to `headers` (the route's response headers).
 * Throws, writing nothing, when an expiry is missing or invalid.
 */
export function setAuthCookies(
  headers: Headers,
  accessToken: string,
  refreshToken: string,
  accessTokenExpiresAt: string | Date,
  refreshTokenExpiresAt: string | Date,
): void {
  const accessMaxAge = computeMaxAgeSeconds(accessTokenExpiresAt);
  const refreshMaxAge = computeMaxAgeSeconds(refreshTokenExpiresAt);

  if (accessMaxAge === null || refreshMaxAge === null) {
    throw new Error(
      "setAuthCookies: invalid or missing token expiry dates from backend",
    );
  }

  headers.append(
    "set-cookie",
    serializeCookie(
      ACCESS_TOKEN_COOKIE,
      accessToken,
      ACCESS_TOKEN_PATH,
      accessMaxAge,
    ),
  );
  headers.append(
    "set-cookie",
    serializeCookie(
      REFRESH_TOKEN_COOKIE,
      refreshToken,
      REFRESH_TOKEN_PATH,
      refreshMaxAge,
    ),
  );
  // A legacy `/` copy would shadow the new cookie on /api/auth requests.
  headers.append(
    "set-cookie",
    serializeCookie(REFRESH_TOKEN_COOKIE, "", LEGACY_REFRESH_TOKEN_PATH, 0),
  );
  // No credential: lets the route guard know a refresh session exists while
  // the access cookie has expired (the refresh cookie is not sent to pages).
  headers.append(
    "set-cookie",
    serializeCookie(
      SESSION_MARKER_COOKIE,
      "1",
      SESSION_MARKER_PATH,
      refreshMaxAge,
    ),
  );
}

/**
 * Appends Set-Cookie lines that expire every auth cookie, legacy included,
 * and the session marker.
 */
export function clearAuthCookies(headers: Headers): void {
  headers.append(
    "set-cookie",
    serializeCookie(ACCESS_TOKEN_COOKIE, "", ACCESS_TOKEN_PATH, 0),
  );
  headers.append(
    "set-cookie",
    serializeCookie(REFRESH_TOKEN_COOKIE, "", REFRESH_TOKEN_PATH, 0),
  );
  headers.append(
    "set-cookie",
    serializeCookie(REFRESH_TOKEN_COOKIE, "", LEGACY_REFRESH_TOKEN_PATH, 0),
  );
  headers.append(
    "set-cookie",
    serializeCookie(SESSION_MARKER_COOKIE, "", SESSION_MARKER_PATH, 0),
  );
}

export async function getAccessTokenFromCookie(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(ACCESS_TOKEN_COOKIE)?.value ?? null;
}

export async function getRefreshTokenFromCookie(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(REFRESH_TOKEN_COOKIE)?.value ?? null;
}
