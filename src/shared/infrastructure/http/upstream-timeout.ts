/**
 * Upstream timeouts for the BFF (proxy and auth routes): every backend call
 * carries `AbortSignal.timeout(ms)` so a hung backend cannot keep a function
 * running (and billed) until the platform kills it.
 */

/** Body of the 504 the BFF answers when the backend call times out. */
export const UPSTREAM_TIMEOUT_BODY = {
  success: false,
  message: "Upstream timeout",
} as const;

/**
 * True when a failed backend call (fetch or body read) was aborted by its
 * timeout signal, as opposed to a network error.
 */
export function isUpstreamTimeout(
  error: unknown,
  signal: AbortSignal,
): boolean {
  if (signal.aborted) return true;
  return error instanceof Error && error.name === "TimeoutError";
}
