interface EndExpiredSessionOptions {
  /** Clears the local session and the server cookies (BFF logout). */
  forceLogout: () => Promise<void>;
  navigateToLogin: () => void;
  notify: () => void;
  /** Upper bound on waiting for the cookies to be cleared before navigating. */
  maxWaitMs?: number;
}

const DEFAULT_MAX_WAIT_MS = 3000;

/**
 * Ends an expired or idle session. Navigation waits for the BFF logout because
 * the route guard lets requests through while the HttpOnly `nevada_session`
 * marker exists: navigating first would bounce the user from /login back to
 * the dashboard and the next 401 would silently refresh the session.
 */
export async function endExpiredSession({
  forceLogout,
  navigateToLogin,
  notify,
  maxWaitMs = DEFAULT_MAX_WAIT_MS,
}: EndExpiredSessionOptions): Promise<void> {
  notify();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const waitLimit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, maxWaitMs);
  });

  try {
    await Promise.race([forceLogout().catch(() => undefined), waitLimit]);
  } finally {
    clearTimeout(timer);
  }

  navigateToLogin();
}
