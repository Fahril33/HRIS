import type { NextConfig } from 'next';

const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:8080';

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
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=()' },
          ...(process.env.NODE_ENV === 'production'
            ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]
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
