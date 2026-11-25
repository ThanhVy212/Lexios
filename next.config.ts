import type { NextConfig } from "next";
import { buildSecurityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // Local builds go to .build, but Vercel reads the default .next directory.
  distDir: process.env.VERCEL ? ".next" : ".build",
  // Do not advertise the framework version in every response.
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: buildSecurityHeaders({ isDev: process.env.NODE_ENV !== "production" }),
      },
    ];
  },
};

export default nextConfig;
