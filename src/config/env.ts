import { z } from "zod";
import { logger } from "@/shared/infrastructure/logger";

/** Positive integer milliseconds; an unset or empty variable uses `fallback`. */
function timeoutMs(fallback: number) {
  return z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.coerce.number().int().positive().default(fallback),
  );
}

export const envSchema = z.object({
  // App
  NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
  NEXT_PUBLIC_APP_NAME: z.string().default("Nevada Inventory System"),

  // API
  NEXT_PUBLIC_API_URL: z.url().default("http://localhost:8080"),
  NEXT_PUBLIC_API_TIMEOUT: z.coerce.number().default(30000),

  // BFF proxy and auth routes (server-only): upstream fetch timeouts.
  // Report exports (`/api/proxy/reports/...`) get the longer one; keep it
  // below the proxy route's maxDuration (60 s).
  API_PROXY_TIMEOUT_MS: timeoutMs(30000),
  API_PROXY_EXPORT_TIMEOUT_MS: timeoutMs(55000),

  // Auth
  NEXT_PUBLIC_AUTH_COOKIE_NAME: z.string().default("nevada_auth_token"),
  NEXT_PUBLIC_REFRESH_COOKIE_NAME: z.string().default("nevada_refresh_token"),

  // Feature flags
  NEXT_PUBLIC_ENABLE_MOCK_API: z.coerce.boolean().default(false),
});

type Env = z.infer<typeof envSchema>;

function getEnv(): Env {
  const parsed = envSchema.safeParse({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    NEXT_PUBLIC_API_TIMEOUT: process.env.NEXT_PUBLIC_API_TIMEOUT,
    API_PROXY_TIMEOUT_MS: process.env.API_PROXY_TIMEOUT_MS,
    API_PROXY_EXPORT_TIMEOUT_MS: process.env.API_PROXY_EXPORT_TIMEOUT_MS,
    NEXT_PUBLIC_AUTH_COOKIE_NAME: process.env.NEXT_PUBLIC_AUTH_COOKIE_NAME,
    NEXT_PUBLIC_REFRESH_COOKIE_NAME:
      process.env.NEXT_PUBLIC_REFRESH_COOKIE_NAME,
    NEXT_PUBLIC_ENABLE_MOCK_API: process.env.NEXT_PUBLIC_ENABLE_MOCK_API,
  });

  if (!parsed.success) {
    logger.error(
      "Invalid environment variables:",
      parsed.error.flatten().fieldErrors,
    );
    throw new Error("Invalid environment variables");
  }

  return parsed.data;
}

export const env = getEnv();
export type { Env };
