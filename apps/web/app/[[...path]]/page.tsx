'use client';

import dynamic from 'next/dynamic';

const ExistingApplication = dynamic(() => import('../../src/App').then((mod) => mod.App), {
  ssr: false,
  loading: () => (
    <main className="min-h-screen bg-surface flex flex-col items-center justify-center gap-3 p-6 text-center">
      <span
        aria-hidden="true"
        className="w-9 h-9 rounded-full border-2 border-accent border-t-transparent animate-spin"
      />
      <div className="flex flex-col gap-0.5">
        <p className="font-title text-title-md text-on-surface">Yudha Nusantara HRIS</p>
        <p className="font-body text-body-sm text-outline">Menyiapkan aplikasi...</p>
      </div>
    </main>
  ),
});

export default function Page() {
  return <ExistingApplication />;
}
