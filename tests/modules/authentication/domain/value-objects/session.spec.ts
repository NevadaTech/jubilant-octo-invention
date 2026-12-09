import { describe, it, expect } from "vitest";
import { Session } from "@/modules/authentication/domain/value-objects/session";
import * as authDomain from "@/modules/authentication/domain";

describe("Session Value Object", () => {
  it("Given: an expiry When: creating a session Then: it only carries that expiry", () => {
    const expiresAt = new Date("2027-01-01T00:00:00.000Z");

    const session = Session.create(expiresAt);

    expect(session.expiresAt).toBe(expiresAt);
    expect(session.toJSON()).toEqual({ expiresAt });
    expect("accessToken" in session).toBe(false);
    expect("refreshToken" in session).toBe(false);
  });

  it("Given: a future expiry When: checking isExpired Then: should return false", () => {
    const session = Session.create(new Date(Date.now() + 3_600_000));

    expect(session.isExpired()).toBe(false);
  });

  it("Given: a past expiry When: checking isExpired Then: should return true", () => {
    const session = Session.create(new Date(Date.now() - 1_000));

    expect(session.isExpired()).toBe(true);
  });

  it("Given: an expiry within the default 60s threshold When: checking isAboutToExpire Then: should return true", () => {
    const session = Session.create(new Date(Date.now() + 30_000));

    expect(session.isAboutToExpire()).toBe(true);
  });

  it("Given: an expiry beyond a custom threshold When: checking isAboutToExpire Then: should return false", () => {
    const session = Session.create(new Date(Date.now() + 120_000));

    expect(session.isAboutToExpire(60_000)).toBe(false);
  });

  it("Given: two sessions with the same expiry When: comparing Then: they are equal", () => {
    const expiresAt = new Date("2027-01-01T00:00:00.000Z");

    expect(Session.create(expiresAt).equals(Session.create(expiresAt))).toBe(
      true,
    );
  });

  it("Given: the authentication domain barrel When: importing Then: it exposes Session and no Tokens placeholder", () => {
    expect(authDomain).toHaveProperty("Session", Session);
    expect(authDomain).not.toHaveProperty("Tokens");
  });
});
