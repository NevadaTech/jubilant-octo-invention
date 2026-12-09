import { describe, it, expect } from "vitest";
import { bffTrustHeaders } from "@/shared/infrastructure/http/bff-trust-headers";

function req(headers: Record<string, string>) {
  return new Request("https://app.example.com/api/auth/login", { headers });
}

describe("bffTrustHeaders", () => {
  it("Given: no shared secret When: building headers Then: nothing is added", () => {
    expect(
      bffTrustHeaders(req({ "x-forwarded-for": "203.0.113.7" }), ""),
    ).toEqual({});
    expect(
      bffTrustHeaders(req({ "x-forwarded-for": "203.0.113.7" }), undefined),
    ).toEqual({});
  });

  it("Given: a secret and x-forwarded-for When: building headers Then: sends the first client IP and the secret", () => {
    const headers = bffTrustHeaders(
      req({ "x-forwarded-for": " 203.0.113.7 , 10.0.0.1" }),
      "s3cret",
    );

    expect(headers).toEqual({
      "X-Client-IP": "203.0.113.7",
      "X-BFF-Secret": "s3cret",
    });
  });

  it("Given: a secret and only x-real-ip When: building headers Then: uses x-real-ip", () => {
    expect(
      bffTrustHeaders(req({ "x-real-ip": "2001:db8::1" }), "s3cret"),
    ).toEqual({
      "X-Client-IP": "2001:db8::1",
      "X-BFF-Secret": "s3cret",
    });
  });

  it("Given: a secret and a non-IP forwarded value When: building headers Then: sends only the secret", () => {
    expect(
      bffTrustHeaders(req({ "x-forwarded-for": "evil, 1.2.3.4" }), "s3cret"),
    ).toEqual({
      "X-BFF-Secret": "s3cret",
    });
  });

  it("Given: a browser-supplied X-Client-IP When: building headers Then: it is ignored", () => {
    expect(
      bffTrustHeaders(
        req({ "x-client-ip": "6.6.6.6", "x-real-ip": "203.0.113.7" }),
        "s3cret",
      ),
    ).toEqual({ "X-Client-IP": "203.0.113.7", "X-BFF-Secret": "s3cret" });
  });
});
