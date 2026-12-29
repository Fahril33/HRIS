import type { NextConfig } from 'next';

const apiOrigin = (process.env.API_ORIGIN ?? 'http://localhost:8080')
  .trim()
  .replace(/\/+$/, '')
  .replace(/\/api\/v1$/, '');

const isDev = process.env.NODE_ENV !== 'production';

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  `img-src 'self' data: blob: https:${isDev ? ' http:' : ''}`,
  "media-src 'self' blob:",
  `connect-src 'self' https:${isDev ? ' http: ws: wss:' : ''}`,
  `frame-src 'self' blob: https:${isDev ? ' http:' : ''}`,
  "worker-src 'self' blob:",
].join('; ');

const nextConfig: NextConfig = {
  // Keep false while on React 18 + react-leaflet@4.2.1: MapContainer's ref callback
  // double-initializes the same DOM node under React 18 StrictMode ("Map container is already initialized").
  // Re-enable after upgrading to React 19 + react-leaflet@5.
  reactStrictMode: false,
  devIndicators: false,
  output: 'standalone',
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        ],
      },
      {
        source: '/(login|register)',
        headers: [
          { key: 'Cache-Control', value: 'no-store, private, max-age=0' },
        ],
      },
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: contentSecurityPolicy },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          { key: 'X-DNS-Prefetch-Control', value: 'off' },
          { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
          { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=()' },
          ...(process.env.NODE_ENV === 'production'
            ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
            : []),
        ],
      },
    ];
  },
  async rewrites() {
    return [{ source: '/health', destination: `${apiOrigin}/api/v1/healthz` }];
  },
};

export default nextConfig;
