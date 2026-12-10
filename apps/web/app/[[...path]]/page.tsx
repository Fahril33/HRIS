'use client';

import dynamic from 'next/dynamic';

const ExistingApplication = dynamic(() => import('../../src/App').then((mod) => mod.App), {
  ssr: false,
  loading: () => (
    <main className="min-h-screen bg-surface flex items-center justify-center p-6">
      <span className="w-8 h-8 rounded-full border-2 border-accent border-t-transparent animate-spin" />
    </main>
  ),
});

export default function Page() {
  return <ExistingApplication />;
}
