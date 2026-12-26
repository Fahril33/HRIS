import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

export function DownloadNotice() {
  const [file, setFile] = useState<{ blob: Blob; name: string } | null>(null);
  const [url, setUrl] = useState('');
  const { pathname } = useLocation();

  useEffect(() => {
    const ready = (event: Event) => {
      const { blob, name } = (event as CustomEvent<{ blob: Blob; name: string }>).detail;
      setFile({ blob, name });
    };
    window.addEventListener('hris-document-ready', ready);
    return () => window.removeEventListener('hris-document-ready', ready);
  }, []);

  useEffect(() => { setFile(null); }, [pathname]);

  useEffect(() => {
    if (!file) { setUrl(''); return; }
    const objectUrl = URL.createObjectURL(file.blob);
    setUrl(objectUrl);
    const timer = window.setTimeout(() => setFile(null), 120_000);
    return () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  if (!file || !url) return null;
  const isPdf = file.blob.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  return (
    <aside aria-label="Dokumen siap" className="fixed bottom-24 left-4 right-4 sm:left-auto sm:w-96 z-[70] rounded-md border border-border bg-surface-card text-on-surface-card p-4 shadow-lg">
      <p role="status" className="break-words font-label text-label-md">{file.name}</p>
      <p className="text-sm my-2 text-on-surface-muted">
        {isPdf
          ? 'Jika unduhan belum muncul, buka dokumen lalu pilih Simpan atau Cetak.'
          : 'Jika unduhan belum mulai otomatis di perangkat Anda, ketuk tautan di bawah untuk mengunduh ulang.'}
      </p>
      <div className="flex gap-4 text-sm font-label">
        {isPdf ? (
          <a className="underline text-accent" href={url} target="_blank" rel="noopener noreferrer">
            Buka dokumen
          </a>
        ) : (
          <a className="underline text-accent" href={url} download={file.name}>
            Unduh ulang berkas
          </a>
        )}
        <button type="button" className="text-outline hover:text-on-surface" onClick={() => setFile(null)}>
          Tutup
        </button>
      </div>
    </aside>
  );
}
