import { describe, it, expect } from "vitest";
import { env, envSchema } from "@/config/env";

describe("env", () => {
  describe("defaults", () => {
    it("Given: no NEXT_PUBLIC_APP_URL env var When: accessing env.NEXT_PUBLIC_APP_URL Then: should return default localhost URL", () => {
      // Assert
      expect(env.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
    });

    it("Given: no NEXT_PUBLIC_APP_NAME env var When: accessing env.NEXT_PUBLIC_APP_NAME Then: should return default app name", () => {
      // Assert
      expect(env.NEXT_PUBLIC_APP_NAME).toBe("Nevada Inventory System");
    });

    it("Given: no NEXT_PUBLIC_API_URL env var When: accessing env.NEXT_PUBLIC_API_URL Then: should return default API URL", () => {
      // Assert
      expect(env.NEXT_PUBLIC_API_URL).toBe("http://localhost:8080");
    });

    it("Given: no NEXT_PUBLIC_API_TIMEOUT env var When: accessing env.NEXT_PUBLIC_API_TIMEOUT Then: should return default 30000", () => {
      // Assert
      expect(env.NEXT_PUBLIC_API_TIMEOUT).toBe(30000);
    });

    it("Given: no NEXT_PUBLIC_ENABLE_MOCK_API env var When: accessing env.NEXT_PUBLIC_ENABLE_MOCK_API Then: should return false", () => {
      // Assert
      expect(env.NEXT_PUBLIC_ENABLE_MOCK_API).toBe(false);
    });
  });
});

describe("env auth cookie names", () => {
  it.each(["NEXT_PUBLIC_AUTH_COOKIE_NAME", "NEXT_PUBLIC_REFRESH_COOKIE_NAME"])(
    "Given: the unused %s When: inspecting the schema and parsed env Then: it is not modelled",
    (name) => {
      const parsed = envSchema.safeParse({ [name]: "custom_cookie" });

      expect(Object.keys(envSchema.shape)).not.toContain(name);
      expect(parsed.success).toBe(true);
      expect(parsed.data).not.toHaveProperty(name);
      expect(env).not.toHaveProperty(name);
    },
  );
});

describe("env server-only proxy timeouts", () => {
  it("Given: no API_PROXY_TIMEOUT_MS When: accessing env Then: defaults to 30000", () => {
    expect(env.API_PROXY_TIMEOUT_MS).toBe(30000);
  });

  it("Given: no API_PROXY_EXPORT_TIMEOUT_MS When: accessing env Then: defaults to 55000", () => {
    expect(env.API_PROXY_EXPORT_TIMEOUT_MS).toBe(55000);
  });

  it.each(["API_PROXY_TIMEOUT_MS", "API_PROXY_EXPORT_TIMEOUT_MS"])(
    "Given: %s=\"45000\" When: parsing Then: it becomes the number 45000",
    (name) => {
      const parsed = envSchema.safeParse({ [name]: "45000" });

      expect(parsed.success).toBe(true);
      expect(parsed.data?.[name as keyof typeof parsed.data]).toBe(45000);
    },
  );

  it.each([
    ["API_PROXY_TIMEOUT_MS", "0"],
    ["API_PROXY_TIMEOUT_MS", "-1"],
    ["API_PROXY_TIMEOUT_MS", "1.5"],
    ["API_PROXY_TIMEOUT_MS", "abc"],
    ["API_PROXY_EXPORT_TIMEOUT_MS", "0"],
    ["API_PROXY_EXPORT_TIMEOUT_MS", "-5"],
    ["API_PROXY_EXPORT_TIMEOUT_MS", "2.5"],
    ["API_PROXY_EXPORT_TIMEOUT_MS", "soon"],
  ])(
    "Given: %s=%s When: parsing Then: validation fails on that variable",
    (name, value) => {
      const parsed = envSchema.safeParse({ [name]: value });

      expect(parsed.success).toBe(false);
      expect(Object.keys(parsed.error!.flatten().fieldErrors)).toEqual([name]);
    },
  );

  it("Given: an empty API_PROXY_TIMEOUT_MS When: parsing Then: the default applies", () => {
    const parsed = envSchema.safeParse({ API_PROXY_TIMEOUT_MS: "" });

    expect(parsed.success).toBe(true);
    expect(parsed.data?.API_PROXY_TIMEOUT_MS).toBe(30000);
  });
});
