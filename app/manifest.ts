import type { MetadataRoute } from 'next';
import { BASE } from '../lib/format.ts';

export const dynamic = 'force-static';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Situation Room',
    short_name: 'Situation',
    description: 'Live rampen, wereldnieuws en tech- en AI-nieuws op één scherm.',
    lang: 'nl',
    start_url: `${BASE}/`,
    scope: `${BASE}/`,
    display: 'standalone',
    orientation: 'any',
    background_color: '#08090B',
    theme_color: '#08090B',
    icons: [
      { src: `${BASE}/icons/icon-192.png`, sizes: '192x192', type: 'image/png' },
      { src: `${BASE}/icons/icon-512.png`, sizes: '512x512', type: 'image/png' },
      { src: `${BASE}/icons/maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
