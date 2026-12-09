import { TokenService } from "@/modules/authentication/infrastructure/services/token.service";

/**
 * - refreshed: new tokens are in the HttpOnly cookies.
 * - rotated: another tab refreshed first (backend 409); the cookies already
 *   hold the new tokens, so callers can simply replay their request.
 * - expired: the refresh token is invalid (401/403); the session is over.
 * - unavailable: transient failure (rate limit, 5xx, offline); keep the session.
 */
export type RefreshOutcome =
  | "refreshed"
  | "rotated"
  | "expired"
  | "unavailable";

const LOCK_NAME = "nevada-auth-refresh";

let inFlight: Promise<RefreshOutcome> | null = null;

async function requestRefresh(): Promise<RefreshOutcome> {
  const organizationSlug = TokenService.getOrganizationSlug();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (organizationSlug) {
    headers["X-Organization-Slug"] = organizationSlug;
  }

  try {
    const response = await fetch("/api/auth/refresh", {
      method: "POST",
      headers,
      credentials: "include",
    });

    if (response.ok) {
      const result = await response.json().catch(() => ({}));
      const data = result?.data;
      if (data?.accessTokenExpiresAt) {
        TokenService.setExpiresAt(data.accessTokenExpiresAt);
      }
      // Keep the stored user in sync (e.g. updated organization settings).
      if (data?.user) {
        const currentUser = TokenService.getUser();
        if (currentUser) {
          TokenService.setUser({ ...currentUser, ...data.user });
        }
      }
      return "refreshed";
    }
    if (response.status === 409) return "rotated";
    if (response.status === 401 || response.status === 403) return "expired";
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

/**
 * The single entry point for refreshing the session. Concurrent callers in
 * this tab share one request, and the Web Locks API (when available)
 * serializes refreshes across tabs so two tabs never send the same refresh
 * token, which the backend would treat as reuse.
 */
export function refreshSession(): Promise<RefreshOutcome> {
  if (inFlight) return inFlight;

  const locks =
    typeof navigator !== "undefined"
      ? (navigator as Navigator & { locks?: LockManager }).locks
      : undefined;

  const run = (async (): Promise<RefreshOutcome> => {
    if (!locks?.request) return requestRefresh();
    // The DOM typings model the result as Promise<Promise<T>>; awaiting
    // twice is a no-op at runtime and satisfies the type.
    return await await locks.request(LOCK_NAME, requestRefresh);
  })();

  inFlight = run.finally(() => {
    inFlight = null;
  });
  return inFlight;
}
