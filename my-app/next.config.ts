import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // pg / Prisma adapter must run in Node, not be bundled.
  serverExternalPackages: ["pg", "@prisma/adapter-pg", "bcryptjs", "@elevenlabs/elevenlabs-js"],
};

export default nextConfig;
