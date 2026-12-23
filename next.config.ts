import type { NextConfig } from "next";

// React's dev tooling needs eval; production doesn't
const scriptSrc = process.env.NODE_ENV === 'production'
  ? "script-src 'self' 'unsafe-inline'"
  : "script-src 'self' 'unsafe-inline' 'unsafe-eval'"

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The app uses plain <img>, so turn /_next/image off: it is a public endpoint
  // that decodes images on the server and a recurring source of Next.js CVEs.
  images: { unoptimized: true },
  experimental: {
    optimizePackageImports: [
      'framer-motion',
      '@anthropic-ai/sdk',
      'openai',
      '@google/generative-ai',
    ],
  },
  async headers() {
    return [
      {
        // Names carry no hash, so cache for a week and refresh in the background
        source: '/:dir(images|sounds|music|videos)/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }],
      },
      {
        // Apply security headers to all routes
        source: '/(.*)',
        headers: [
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              scriptSrc,
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https:",
              "font-src 'self' data:",
              "connect-src 'self' ws: wss:",
              "object-src 'none'",
              "base-uri 'self'",
              "frame-ancestors 'none'",
            ].join('; '),
          },
        ],
      },
    ]
  },
};

export default nextConfig;
