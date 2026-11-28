import NextAuth from "next-auth";
import { authConfig } from "@/lib/auth.config";

// Page protection only. API routes authenticate themselves (cookie OR Bearer JWT).
export default NextAuth(authConfig).auth;

export const config = {
  matcher: ["/dashboard/:path*", "/profiles/:path*", "/login", "/signup"],
};
