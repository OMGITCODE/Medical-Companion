import { signOut } from "@/lib/auth";

/**
 * Pages redirect here when the session cookie belongs to a user that no longer exists.
 * Cookies can't be cleared while rendering a Server Component, so a route handler does it.
 */
export async function GET(): Promise<Response> {
  await signOut({ redirectTo: "/login" });
  return new Response(null, { status: 307, headers: { location: "/login" } });
}
