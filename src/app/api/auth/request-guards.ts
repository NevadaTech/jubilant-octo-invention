import { NextResponse } from "next/server";
import { z } from "zod";
import { isSameOrigin } from "@/shared/infrastructure/http/api-proxy";

/** Rejects cross-site calls to the BFF auth routes (login/logout CSRF). */
export function rejectCrossOrigin(request: Request): NextResponse | null {
  if (isSameOrigin(request)) return null;
  return NextResponse.json(
    { success: false, message: "Cross-origin request rejected" },
    { status: 403 },
  );
}

/** HTML forms cannot send application/json, so this blocks form-based CSRF. */
export function rejectNonJson(request: Request): NextResponse | null {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.split(";")[0].trim().toLowerCase() === "application/json") {
    return null;
  }
  return NextResponse.json(
    { success: false, message: "Content-Type must be application/json" },
    { status: 415 },
  );
}

export const loginRequestSchema = z.object({
  // Forwarded as a header: no line breaks or control characters.
  organizationSlug: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine(
      (slug) =>
        [...slug].every((ch) => {
          const code = ch.charCodeAt(0);
          return code > 0x1f && code !== 0x7f;
        }),
      { message: "organizationSlug contains control characters" },
    ),
  // Loose shape check only; the backend owns the real email rules.
  email: z
    .string()
    .trim()
    .max(254)
    .regex(/^[^\s@]+@[^\s@]+$/),
  password: z.string().min(1).max(512),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;

export function invalidLoginRequest(): NextResponse {
  return NextResponse.json(
    { success: false, message: "Invalid login request" },
    { status: 400 },
  );
}
