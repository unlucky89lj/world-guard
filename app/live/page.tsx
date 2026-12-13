import type { Metadata } from 'next';
import LiveMap from '../../components/LiveMap.tsx';

export const metadata: Metadata = { title: 'World Guard live: vliegtuigen, schepen, webcams en rampen', alternates: { canonical: '/live/' } };

export default function Page() {
  return <LiveMap />;
}
