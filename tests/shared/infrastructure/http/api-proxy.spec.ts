import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { proxyToBackend } from "@/shared/infrastructure/http/api-proxy";

const API_URL = "https://api.example.com";
const APP = "https://app.example.com";

function backendJson(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

describe("proxyToBackend", () => {
  let fetchImpl: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchImpl = vi.fn();
  });

  function run(
    request: Request,
    path: string[],
    accessToken: string | null = "cookie-token",
  ) {
    return proxyToBackend(request, path, {
      apiUrl: API_URL,
      accessToken,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
  }

  it("Given: a GET with a cookie token When: proxied Then: forwards path, query, bearer and allow-listed headers only", async () => {
    fetchImpl.mockResolvedValue(backendJson({ data: [1] }));
    const request = new Request(
      `${APP}/api/proxy/inventory/products?page=2&q=a%20b`,
      {
        headers: {
          Accept: "application/json",
          "X-Organization-Slug": "acme",
          "X-Organization-ID": "org-1",
          "X-User-ID": "user-1",
          Cookie: "nevada_access_token=cookie-token; other=1",
          Authorization: "Bearer attacker-token",
          Host: "app.example.com",
        },
      },
    );

    const response = await run(request, ["inventory", "products"]);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API_URL}/inventory/products?page=2&q=a%20b`);
    expect(init.method).toBe("GET");
    const headers = new Headers(init.headers);
    expect(headers.get("authorization")).toBe("Bearer cookie-token");
    expect(headers.get("x-organization-slug")).toBe("acme");
    expect(headers.get("x-organization-id")).toBe("org-1");
    expect(headers.get("x-user-id")).toBe("user-1");
    expect(headers.get("accept")).toBe("application/json");
    expect(headers.get("cookie")).toBeNull();
    expect(headers.get("host")).toBeNull();
    expect(init.body).toBeUndefined();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "application/json; charset=utf-8",
    );
    expect(await response.json()).toEqual({ data: [1] });
  });

  it("Given: no access-token cookie When: proxied Then: returns 401 without calling the backend", async () => {
    const request = new Request(`${APP}/api/proxy/users/me`);

    const response = await run(request, ["users", "me"], null);

    expect(response.status).toBe(401);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("Given: a same-origin POST When: proxied Then: forwards the raw body and content type", async () => {
    fetchImpl.mockResolvedValue(backendJson({ ok: true }, 201));
    const request = new Request(`${APP}/api/proxy/sales`, {
      method: "POST",
      headers: { Origin: APP, "Content-Type": "application/json" },
      body: JSON.stringify({ total: 10 }),
    });

    const response = await run(request, ["sales"]);

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API_URL}/sales`);
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("content-type")).toBe(
      "application/json",
    );
    expect(new TextDecoder().decode(init.body as ArrayBuffer)).toBe(
      '{"total":10}',
    );
    expect(response.status).toBe(201);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])(
    "Given: a %s from another origin When: proxied Then: returns 403 without calling the backend",
    async (method) => {
      const request = new Request(`${APP}/api/proxy/sales/1`, {
        method,
        headers: { Origin: "https://evil.example.com" },
      });

      const response = await run(request, ["sales", "1"]);

      expect(response.status).toBe(403);
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it("Given: a mutating request without Origin When: proxied Then: returns 403 without calling the backend", async () => {
    const request = new Request(`${APP}/api/proxy/sales/1`, {
      method: "DELETE",
    });

    const response = await run(request, ["sales", "1"]);

    expect(response.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    [["..", "admin"]],
    [["inventory", "."]],
    [["a/b"]],
    [["a\\b"]],
    [[]],
  ])(
    "Given: an unsafe path %j When: proxied Then: returns 400 without calling the backend",
    async (path) => {
      const request = new Request(`${APP}/api/proxy/x`);

      const response = await run(request, path as string[]);

      expect(response.status).toBe(400);
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it("Given: a binary download When: proxied Then: keeps bytes, content type and content disposition", async () => {
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff]);
    fetchImpl.mockResolvedValue(
      new Response(bytes, {
        status: 200,
        headers: {
          "content-type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "content-disposition": 'attachment; filename="report.xlsx"',
          "set-cookie": "backend=1",
        },
      }),
    );
    const request = new Request(`${APP}/api/proxy/reports/stock/export`);

    const response = await run(request, ["reports", "stock", "export"]);

    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="report.xlsx"',
    );
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  it("Given: a backend error status When: proxied Then: passes the status and body through", async () => {
    fetchImpl.mockResolvedValue(backendJson({ message: "Not found" }, 404));
    const request = new Request(`${APP}/api/proxy/sales/999`);

    const response = await run(request, ["sales", "999"]);

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ message: "Not found" });
  });

  it.each([
    "https://app.example.com.evil.com",
    "null",
    "http://app.example.com",
  ])(
    "Given: a lookalike Origin %s When: a POST is proxied Then: returns 403 without calling the backend",
    async (origin) => {
      const request = new Request(`${APP}/api/proxy/sales`, {
        method: "POST",
        headers: { Origin: origin },
      });

      const response = await run(request, ["sales"]);

      expect(response.status).toBe(403);
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it("Given: a cross-origin POST without a cookie When: proxied Then: returns 403 before the 401", async () => {
    const request = new Request(`${APP}/api/proxy/sales`, {
      method: "POST",
      headers: { Origin: "https://evil.example.com" },
    });

    const response = await run(request, ["sales"], null);

    expect(response.status).toBe(403);
  });

  it.each([
    [["@evil.com"], `${API_URL}/%40evil.com`],
    [["%2e%2e"], `${API_URL}/%252e%252e`],
    [["evil.com:80"], `${API_URL}/evil.com%3A80`],
  ])(
    "Given: a tricky segment %j When: proxied Then: stays on the API origin",
    async (path, expectedUrl) => {
      fetchImpl.mockResolvedValue(backendJson({}));
      const request = new Request(`${APP}/api/proxy/x`);

      await run(request, path as string[]);

      expect(fetchImpl.mock.calls[0][0]).toBe(expectedUrl);
    },
  );

  it("Given: a multipart upload When: proxied Then: forwards the boundary content type and bytes unchanged", async () => {
    fetchImpl.mockResolvedValue(backendJson({ ok: true }, 201));
    const form = new FormData();
    form.append("file", new Blob(["a,b\n1,2"], { type: "text/csv" }), "x.csv");
    const original = new Request(`${APP}/api/proxy/imports/preview`, {
      method: "POST",
      headers: { Origin: APP },
      body: form,
    });
    const contentType = original.headers.get("content-type")!;
    const expectedBytes = new Uint8Array(await original.clone().arrayBuffer());

    await run(original, ["imports", "preview"]);

    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    expect(contentType).toMatch(/boundary=/);
    expect(new Headers(init.headers).get("content-type")).toBe(contentType);
    expect(new Uint8Array(init.body as ArrayBuffer)).toEqual(expectedBytes);
  });

  it.each([204, 304])(
    "Given: a %i response without body When: proxied Then: passes the status through",
    async (status) => {
      fetchImpl.mockResolvedValue(new Response(null, { status }));
      const request = new Request(`${APP}/api/proxy/sales/1`);

      const response = await run(request, ["sales", "1"]);

      expect(response.status).toBe(status);
    },
  );

  it("Given: a backend response with sensitive headers When: proxied Then: drops set-cookie, location and content-encoding", async () => {
    fetchImpl.mockResolvedValue(
      new Response("{}", {
        status: 200,
        headers: {
          "content-type": "application/json",
          "set-cookie": "session=x",
          location: "https://evil.example.com",
          "content-encoding": "gzip",
        },
      }),
    );
    const request = new Request(`${APP}/api/proxy/sales`);

    const response = await run(request, ["sales"]);

    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("content-encoding")).toBeNull();
  });

  it("Given: the backend is unreachable When: proxied Then: returns 502", async () => {
    fetchImpl.mockRejectedValue(new TypeError("fetch failed"));
    const request = new Request(`${APP}/api/proxy/sales`);

    const response = await run(request, ["sales"]);

    expect(response.status).toBe(502);
  });
});

describe("proxyToBackend client IP forwarding", () => {
  it("Given: a shared secret When: proxied Then: sends the client IP and secret, never the browser's copies", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(backendJson({ ok: true }));
    const request = new Request(`${APP}/api/proxy/products`, {
      headers: {
        "x-forwarded-for": "203.0.113.7",
        "X-Client-IP": "6.6.6.6",
        "X-BFF-Secret": "forged",
      },
    });

    await proxyToBackend(request, ["products"], {
      apiUrl: API_URL,
      accessToken: "cookie-token",
      bffSecret: "s3cret",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const headers = new Headers(
      (fetchImpl.mock.calls[0] as [string, RequestInit])[1].headers,
    );
    expect(headers.get("x-client-ip")).toBe("203.0.113.7");
    expect(headers.get("x-bff-secret")).toBe("s3cret");
  });

  it("Given: no shared secret When: proxied Then: neither header is sent (unchanged)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(backendJson({ ok: true }));
    const request = new Request(`${APP}/api/proxy/products`, {
      headers: { "x-forwarded-for": "203.0.113.7", "X-BFF-Secret": "forged" },
    });

    await proxyToBackend(request, ["products"], {
      apiUrl: API_URL,
      accessToken: "cookie-token",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const headers = new Headers(
      (fetchImpl.mock.calls[0] as [string, RequestInit])[1].headers,
    );
    expect(headers.get("x-client-ip")).toBeNull();
    expect(headers.get("x-bff-secret")).toBeNull();
  });
});

/** A backend that never answers until the request signal aborts. */
function hangingBackend() {
  return vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () =>
          reject(init.signal?.reason),
        );
      }),
  );
}

describe("proxyToBackend upstream timeout (NEV-158)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Given: a backend slower than the timeout When: proxied Then: 504 Upstream timeout with no-store", async () => {
    const fetchImpl = hangingBackend();
    const request = new Request(`${APP}/api/proxy/sales`);

    const response = await proxyToBackend(request, ["sales"], {
      apiUrl: API_URL,
      accessToken: "cookie-token",
      timeoutMs: 20,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(504);
    expect(await response.json()).toEqual({
      success: false,
      message: "Upstream timeout",
    });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("Given: a slow report export When: proxied Then: the export timeout applies, not the default one", async () => {
    const fetchImpl = hangingBackend();
    const request = new Request(`${APP}/api/proxy/reports/stock/export`);
    const started = Date.now();

    const response = await proxyToBackend(
      request,
      ["reports", "stock", "export"],
      {
        apiUrl: API_URL,
        accessToken: "cookie-token",
        timeoutMs: 5,
        exportTimeoutMs: 80,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      },
    );

    expect(response.status).toBe(504);
    expect(Date.now() - started).toBeGreaterThanOrEqual(70);
  });

  it.each([
    [["sales"], 30000],
    [["inventory", "reports"], 30000],
    [["reports", "stock", "export"], 55000],
    [["reports"], 55000],
  ])(
    "Given: no explicit timeouts and path %j When: proxied Then: the env default %i ms is used",
    async (path, expected) => {
      const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
      const fetchImpl = vi.fn().mockResolvedValue(backendJson({ ok: true }));
      const request = new Request(`${APP}/api/proxy/${path.join("/")}`);

      await proxyToBackend(request, path, {
        apiUrl: API_URL,
        accessToken: "cookie-token",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });

      expect(timeoutSpy).toHaveBeenCalledWith(expected);
      const init = fetchImpl.mock.calls[0][1] as RequestInit;
      expect(init.signal).toBe(timeoutSpy.mock.results[0].value);
    },
  );

  it("Given: the backend is unreachable (not a timeout) When: proxied Then: still 502 Backend unavailable", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    const request = new Request(`${APP}/api/proxy/sales`);

    const response = await proxyToBackend(request, ["sales"], {
      apiUrl: API_URL,
      accessToken: "cookie-token",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      success: false,
      message: "Backend unavailable",
    });
  });
});

describe("proxyToBackend upstream redirects (NEV-166)", () => {
  it.each([300, 301, 302, 303, 307, 308])(
    "Given: the backend answers %i with a Location When: proxied Then: 502 Unexpected upstream redirect without Location",
    async (status) => {
      const fetchImpl = vi.fn().mockResolvedValue(
        new Response(null, {
          status,
          headers: { location: "https://evil.example.com/steal" },
        }),
      );
      const request = new Request(`${APP}/api/proxy/sales`);

      const response = await proxyToBackend(request, ["sales"], {
        apiUrl: API_URL,
        accessToken: "cookie-token",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });

      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({
        success: false,
        message: "Unexpected upstream redirect",
      });
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const init = fetchImpl.mock.calls[0][1] as RequestInit;
      expect(init.redirect).toBe("manual");
    },
  );
});

describe("proxyToBackend Cache-Control (NEV-173)", () => {
  it("Given: the backend sends a public cache header When: proxied Then: the response is private, no-store", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response("{}", {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "public, max-age=31536000, immutable",
        },
      }),
    );
    const request = new Request(`${APP}/api/proxy/products`);

    const response = await proxyToBackend(request, ["products"], {
      apiUrl: API_URL,
      accessToken: "cookie-token",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("Given: a binary report download without cache header When: proxied Then: private, no-store is added", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "application/pdf" },
      }),
    );
    const request = new Request(`${APP}/api/proxy/reports/sales/export`);

    const response = await proxyToBackend(
      request,
      ["reports", "sales", "export"],
      {
        apiUrl: API_URL,
        accessToken: "cookie-token",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      },
    );

    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array([1, 2]),
    );
  });

  it.each([
    [
      "401 without cookie",
      new Request(`${APP}/api/proxy/users/me`),
      ["users", "me"],
      null,
      401,
    ],
    [
      "403 cross-origin",
      new Request(`${APP}/api/proxy/sales`, {
        method: "POST",
        headers: { Origin: "https://evil.example.com" },
      }),
      ["sales"],
      "cookie-token",
      403,
    ],
    [
      "400 unsafe path",
      new Request(`${APP}/api/proxy/x`),
      [".."],
      "cookie-token",
      400,
    ],
  ])(
    "Given: a proxy-generated %s When: answered Then: it is private, no-store too",
    async (_label, request, path, accessToken, status) => {
      const fetchImpl = vi.fn();

      const response = await proxyToBackend(request, path as string[], {
        apiUrl: API_URL,
        accessToken: accessToken as string | null,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });

      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );
});
