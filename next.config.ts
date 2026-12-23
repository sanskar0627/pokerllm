import type { NextConfig } from "next";

const scriptSrc = process.env.NODE_ENV === 'production'
  ? "script-src 'self' 'unsafe-inline'"
  : "script-src 'self' 'unsafe-inline' 'unsafe-eval'"

const sentryDsn = process.env.NEXT_PUBLIC_SENTRY_DSN
const sentryOrigin = sentryDsn && URL.canParse(sentryDsn) ? ` ${new URL(sentryDsn).origin}` : ''

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ['@prisma/client'],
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
        source: '/:dir(images|sounds|music|videos)/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }],
      },
      {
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
              `connect-src 'self' ws: wss:${sentryOrigin}`,
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self' https://accounts.google.com",
              "frame-ancestors 'none'",
            ].join('; '),
          },
        ],
      },
    ]
  },
};

export default nextConfig;
