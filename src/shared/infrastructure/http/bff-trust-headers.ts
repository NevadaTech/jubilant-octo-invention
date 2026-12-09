import { isIP } from "node:net";

/**
 * Headers that let the backend rate-limit by the real user IP instead of the
 * Vercel egress IP. The backend only trusts `X-Client-IP` when `X-BFF-Secret`
 * matches its own `BFF_SHARED_SECRET`, so the secret must stay server-side.
 *
 * The IP comes from the platform's `x-forwarded-for` (first hop, set by
 * Vercel) or `x-real-ip`; a browser-supplied `X-Client-IP` is never used.
 *
 * Vercel overwrites `x-forwarded-for`, so the first entry is the real client.
 * Behind another proxy that appends instead of overwriting, a client could
 * choose its rate-limit IP: make that proxy overwrite the header first.
 */
export function bffTrustHeaders(
  request: Request,
  secret: string | undefined = process.env.BFF_SHARED_SECRET,
): Record<string, string> {
  if (!secret) return {};

  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0];
  const candidate = (
    forwarded ??
    request.headers.get("x-real-ip") ??
    ""
  ).trim();

  return isIP(candidate)
    ? { "X-Client-IP": candidate, "X-BFF-Secret": secret }
    : { "X-BFF-Secret": secret };
}
