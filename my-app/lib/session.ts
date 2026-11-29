import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { userExists } from "@/lib/services/users";

export type SessionUser = { id: string; name: string; email: string };

/**
 * For Server Components / Server Actions: the signed-in user, or redirect to /login.
 * A session whose user was deleted is sent to /api/auth/stale-session, which clears the cookie.
 * Wrapped in React's cache(): the layout and the page share one check per request instead of two.
 */
export const requireSessionUser = cache(async (): Promise<SessionUser> => {
  const session = await auth();
  const user = session?.user;
  if (!user?.id) redirect("/login");
  if (!(await userExists(user.id))) redirect("/api/auth/stale-session");
  return { id: user.id, name: user.name ?? "", email: user.email ?? "" };
});
