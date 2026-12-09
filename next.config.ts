import type { NextConfig } from "next";
import { buildSecurityHeaders, serviceWorkerContentSecurityPolicy } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // Local builds go to .build, but Vercel reads the default .next directory.
  distDir: process.env.VERCEL ? ".next" : ".build",
  // Pin the workspace root to this app. The parent folder (the Windows user
  // directory) holds a stray package-lock.json, which Next would otherwise
  // report as an ignored lockfile on every dev start.
  outputFileTracingRoot: process.cwd(),
  // Do not advertise the framework version in every response.
  poweredByHeader: false,
  webpack(config) {
    // exceljs reads workbooks through unzipper, whose optional S3 reader has a
    // top-level-free `require("@aws-sdk/client-s3")`. The package is not a
    // dependency here and is never called, but webpack still resolves the
    // import (and fails the build). Point it at an empty module instead.
    config.resolve.alias = {
      ...config.resolve.alias,
      "@aws-sdk/client-s3": false,
    };
    return config;
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: buildSecurityHeaders({ isDev: process.env.NODE_ENV !== "production" }),
      },
      {
        // The worker file itself must never be served from an old HTTP cache,
        // otherwise a new deploy keeps running the previous cache strategy.
        source: "/sw.js",
        headers: [
          // The worker proxies remote images; its own CSP must allow them or
          // each cross-origin photo resolves to the worker's 504 fallback.
          { key: "Content-Security-Policy", value: serviceWorkerContentSecurityPolicy() },
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
