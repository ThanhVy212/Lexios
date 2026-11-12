import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Local builds go to .build, but Vercel reads the default .next directory.
  distDir: process.env.VERCEL ? ".next" : ".build",
};

export default nextConfig;
