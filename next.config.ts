import type { NextConfig } from 'next';

// Statische site voor GitHub Pages; de feeds komen uit public/data/feeds.json (gemaakt door scripts/fetch-feeds.ts)
const nextConfig: NextConfig = {
  output: 'export',
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
  trailingSlash: true,
  poweredByHeader: false,
};

export default nextConfig;
