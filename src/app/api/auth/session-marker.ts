/**
 * Name of the session marker cookie (`nevada_session=1`). It carries no
 * credential: it only tells the route guard (`src/proxy.ts`) that a refresh
 * session exists, because the refresh cookie lives on `/api/auth` and page
 * requests never see it. Set and cleared together with the auth cookies, with
 * the refresh token's lifetime.
 *
 * Kept in its own dependency-free module so the route guard can import it
 * without pulling `next/headers`.
 */
export const SESSION_MARKER_COOKIE = "nevada_session";
