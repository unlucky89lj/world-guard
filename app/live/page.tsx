import type { Metadata } from 'next';
import LiveMap from '../../components/LiveMap.tsx';

export const metadata: Metadata = { title: 'World Guard: live kaart, rampen en nieuws', alternates: { canonical: '/' } };

export default function Page() {
  return <LiveMap />;
}
