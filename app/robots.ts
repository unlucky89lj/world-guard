import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

// Persoonlijk dashboard: niet in zoekmachines
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: '*', disallow: '/' }] };
}
