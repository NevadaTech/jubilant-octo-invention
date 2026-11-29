import { describe, it, expect, vi } from "vitest";
import { endExpiredSession } from "@/modules/authentication/presentation/session-expiry";

describe("endExpiredSession (idle timeout / session-expired event)", () => {
  it("Given: the BFF logout is still clearing cookies When: the session expires Then: should navigate to login only after it finishes", async () => {
    const order: string[] = [];
    let finishLogout!: () => void;
    const forceLogout = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishLogout = () => {
            order.push("logout-done");
            resolve();
          };
        }),
    );
    const navigateToLogin = vi.fn(() => order.push("navigate"));
    const notify = vi.fn(() => order.push("notify"));

    const done = endExpiredSession({ forceLogout, navigateToLogin, notify });
    await Promise.resolve();
    expect(navigateToLogin).not.toHaveBeenCalled();

    finishLogout();
    await done;

    expect(forceLogout).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(order.indexOf("navigate")).toBeGreaterThan(
      order.indexOf("logout-done"),
    );
  });

  it("Given: the BFF logout hangs When: the session expires Then: should still navigate to login after the wait limit", async () => {
    vi.useFakeTimers();
    try {
      const forceLogout = vi.fn(() => new Promise<void>(() => {}));
      const navigateToLogin = vi.fn();

      const done = endExpiredSession({
        forceLogout,
        navigateToLogin,
        notify: vi.fn(),
        maxWaitMs: 3000,
      });
      await vi.advanceTimersByTimeAsync(2999);
      expect(navigateToLogin).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await done;

      expect(navigateToLogin).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Given: the BFF logout rejects When: the session expires Then: should still navigate to login", async () => {
    const navigateToLogin = vi.fn();

    await endExpiredSession({
      forceLogout: () => Promise.reject(new Error("offline")),
      navigateToLogin,
      notify: vi.fn(),
    });

    expect(navigateToLogin).toHaveBeenCalledTimes(1);
  });
});
