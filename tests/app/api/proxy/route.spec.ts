import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const { mockEnv, mockGetAccessToken } = vi.hoisted(() => ({
  mockEnv: {
    NEXT_PUBLIC_API_URL: "https://api.validated.example",
    API_PROXY_TIMEOUT_MS: 1234,
    API_PROXY_EXPORT_TIMEOUT_MS: 5678,
  },
  mockGetAccessToken: vi.fn(),
}));

vi.mock("@/config/env", () => ({ env: mockEnv }));
vi.mock("@/app/api/auth/cookies", () => ({
  getAccessTokenFromCookie: mockGetAccessToken,
}));

import { GET, POST } from "@/app/api/proxy/[...path]/route";

const APP = "https://app.example.com";

function context(path: string[]) {
  return { params: Promise.resolve({ path }) };
}

describe("BFF proxy route uses the validated env", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://raw-process-env.example");
    mockGetAccessToken.mockResolvedValue("cookie-token");
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("Given: a GET When: proxied Then: the backend URL comes from env.NEXT_PUBLIC_API_URL with the default timeout", async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");

    const response = await GET(
      new NextRequest(`${APP}/api/proxy/products?page=1`),
      context(["products"]),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.validated.example/products?page=1");
    expect(new Headers(init.headers).get("authorization")).toBe(
      "Bearer cookie-token",
    );
    expect(timeoutSpy).toHaveBeenCalledWith(1234);
  });

  it("Given: a report export When: proxied Then: env.API_PROXY_EXPORT_TIMEOUT_MS applies", async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");

    await GET(
      new NextRequest(`${APP}/api/proxy/reports/stock/export`),
      context(["reports", "stock", "export"]),
    );

    expect(timeoutSpy).toHaveBeenCalledWith(5678);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.validated.example/reports/stock/export",
    );
  });

  it("Given: a same-origin POST When: proxied Then: the body is forwarded (unchanged)", async () => {
    await POST(
      new NextRequest(`${APP}/api/proxy/sales`, {
        method: "POST",
        headers: { origin: APP, "content-type": "application/json" },
        body: JSON.stringify({ total: 1 }),
      }),
      context(["sales"]),
    );

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.validated.example/sales");
    expect(new TextDecoder().decode(init.body as ArrayBuffer)).toBe(
      '{"total":1}',
    );
  });
});
