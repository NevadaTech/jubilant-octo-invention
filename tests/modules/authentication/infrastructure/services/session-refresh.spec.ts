import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { mockTokenService } = vi.hoisted(() => ({
  mockTokenService: {
    getOrganizationSlug: vi.fn(),
    setExpiresAt: vi.fn(),
    getUser: vi.fn(),
    setUser: vi.fn(),
  },
}));

vi.mock(
  "@/modules/authentication/infrastructure/services/token.service",
  () => ({ TokenService: mockTokenService }),
);

import { refreshSession } from "@/modules/authentication/infrastructure/services/session-refresh";

function bff(status: number, body: unknown = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  };
}

describe("refreshSession", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    mockTokenService.getOrganizationSlug.mockReturnValue("acme");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("Given: the BFF refreshes When: refreshing Then: 'refreshed' and only the expiry is stored", async () => {
    fetchMock.mockResolvedValue(
      bff(200, { data: { accessTokenExpiresAt: "2030-01-01T00:00:00.000Z" } }),
    );

    await expect(refreshSession()).resolves.toBe("refreshed");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/refresh",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: expect.objectContaining({ "X-Organization-Slug": "acme" }),
      }),
    );
    expect(mockTokenService.setExpiresAt).toHaveBeenCalledWith(
      "2030-01-01T00:00:00.000Z",
    );
  });

  it("Given: a stored user with orgId and a refresh user without it When: refreshing Then: the merged user keeps orgId and takes the new settings", async () => {
    mockTokenService.getUser.mockReturnValue({
      id: "user-1",
      orgId: "org-1",
      orgSettings: { multiCompanyEnabled: false },
    });
    fetchMock.mockResolvedValue(
      bff(200, {
        data: { user: { orgSettings: { multiCompanyEnabled: true } } },
      }),
    );

    await expect(refreshSession()).resolves.toBe("refreshed");

    expect(mockTokenService.setUser).toHaveBeenCalledWith({
      id: "user-1",
      orgId: "org-1",
      orgSettings: { multiCompanyEnabled: true },
    });
  });

  it("Given: a stored user without orgId (pre-deploy session) and a refresh user with it When: refreshing Then: the merged user gets orgId", async () => {
    mockTokenService.getUser.mockReturnValue({ id: "user-1" });
    fetchMock.mockResolvedValue(
      bff(200, { data: { user: { orgId: "org-1" } } }),
    );

    await expect(refreshSession()).resolves.toBe("refreshed");

    expect(mockTokenService.setUser).toHaveBeenCalledWith({
      id: "user-1",
      orgId: "org-1",
    });
  });

  it.each([
    [409, "rotated"],
    [401, "expired"],
    [403, "expired"],
    [503, "unavailable"],
    [500, "unavailable"],
  ])(
    "Given: the BFF answers %i When: refreshing Then: '%s'",
    async (status, outcome) => {
      fetchMock.mockResolvedValue(bff(status));

      await expect(refreshSession()).resolves.toBe(outcome);
      expect(mockTokenService.setExpiresAt).not.toHaveBeenCalled();
    },
  );

  it("Given: the network fails When: refreshing Then: 'unavailable'", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));

    await expect(refreshSession()).resolves.toBe("unavailable");
  });

  it("Given: two concurrent callers When: refreshing Then: one request is shared", async () => {
    let resolve!: (value: unknown) => void;
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)));

    const first = refreshSession();
    const second = refreshSession();
    resolve(bff(200, { data: {} }));

    await expect(Promise.all([first, second])).resolves.toEqual([
      "refreshed",
      "refreshed",
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("Given: a settled refresh When: refreshing again Then: a new request is made", async () => {
    fetchMock.mockResolvedValue(bff(503));

    await refreshSession();
    await refreshSession();

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("Given: the Web Locks API When: refreshing Then: the request runs inside the shared cross-tab lock", async () => {
    const request = vi.fn((_name: string, callback: () => Promise<unknown>) =>
      callback(),
    );
    vi.stubGlobal("navigator", { locks: { request } });
    fetchMock.mockResolvedValue(bff(200, { data: {} }));

    await expect(refreshSession()).resolves.toBe("refreshed");

    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toBe("nevada-auth-refresh");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
