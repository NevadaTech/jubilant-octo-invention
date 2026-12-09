import { describe, it, expect } from "vitest";
import { loginResponseSchema } from "@/modules/authentication/application/dto/login-response.schema";

/** What the BFF `/api/auth/login` route returns: both tokens stay in cookies. */
function bffLoginResponse(userOverrides: Record<string, unknown> = {}) {
  return {
    success: true,
    message: "Login successful",
    data: {
      user: {
        id: "user-1",
        email: "test@example.com",
        username: "testuser",
        firstName: "Test",
        lastName: "User",
        roles: ["ADMIN"],
        permissions: ["PRODUCTS:READ"],
        orgId: "org-1",
        ...userOverrides,
      },
      sessionId: "session-1",
      accessTokenExpiresAt: "2026-12-31T23:59:59.000Z",
    },
    timestamp: "2026-03-02T00:00:00.000Z",
  };
}

describe("loginResponseSchema", () => {
  it("Given: the BFF login response without tokens When: parsing Then: it succeeds and keeps the expiry and user orgId", () => {
    const parsed = loginResponseSchema.safeParse(bffLoginResponse());

    expect(parsed.success).toBe(true);
    expect(parsed.data?.data.accessTokenExpiresAt).toBe(
      "2026-12-31T23:59:59.000Z",
    );
    expect(parsed.data?.data.user.orgId).toBe("org-1");
  });

  it("Given: a session created before the backend sent orgId When: parsing Then: it still succeeds without orgId", () => {
    const { orgId: _orgId, ...user } = bffLoginResponse().data.user;
    const response = {
      ...bffLoginResponse(),
      data: { ...bffLoginResponse().data, user },
    };

    const parsed = loginResponseSchema.safeParse(response);

    expect(parsed.success).toBe(true);
    expect(parsed.data?.data.user.orgId).toBeUndefined();
  });

  it("Given: the schema When: inspecting the data shape Then: it models no access or refresh token", () => {
    const keys = Object.keys(loginResponseSchema.shape.data.shape);

    expect(keys).not.toContain("accessToken");
    expect(keys).not.toContain("refreshToken");
    expect(keys).not.toContain("refreshTokenExpiresAt");
    expect(keys).toContain("accessTokenExpiresAt");
  });

  it("Given: a response without accessTokenExpiresAt When: parsing Then: it fails on that field", () => {
    const { accessTokenExpiresAt: _expiry, ...data } = bffLoginResponse().data;

    const parsed = loginResponseSchema.safeParse({
      ...bffLoginResponse(),
      data,
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path.join("."))).toEqual([
      "data.accessTokenExpiresAt",
    ]);
  });

  it("Given: a non-string orgId When: parsing Then: it fails on data.user.orgId", () => {
    const parsed = loginResponseSchema.safeParse(
      bffLoginResponse({ orgId: 42 }),
    );

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path.join("."))).toEqual([
      "data.user.orgId",
    ]);
  });
});
