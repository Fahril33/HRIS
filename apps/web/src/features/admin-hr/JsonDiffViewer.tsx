import { useMemo, useState } from 'react';
import { Code2, Columns2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Badge } from '@/components/ui';

export interface JsonDiffViewerProps {
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
}

type DiffKind = 'added' | 'removed' | 'changed' | 'unchanged';

interface DiffRow {
  key: string;
  kind: DiffKind;
  oldVal: unknown;
  newVal: unknown;
}

function formatJsonValue(val: unknown): string {
  if (val === undefined) return '—';
  if (val === null) return 'null';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

function isEqualValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

export function JsonDiffViewer({ oldData, newData }: JsonDiffViewerProps) {
  const [viewMode, setViewMode] = useState<'diff' | 'raw'>('diff');

  const rows = useMemo<DiffRow[]>(() => {
    const keys = Array.from(
      new Set([...Object.keys(oldData ?? {}), ...Object.keys(newData ?? {})]),
    ).sort();

    return keys.map((key) => {
      const hasOld = oldData !== null && Object.prototype.hasOwnProperty.call(oldData, key);
      const hasNew = newData !== null && Object.prototype.hasOwnProperty.call(newData, key);
      const oldVal = hasOld ? oldData[key] : undefined;
      const newVal = hasNew ? newData[key] : undefined;

      let kind: DiffKind = 'unchanged';
      if (!hasOld && hasNew) kind = 'added';
      else if (hasOld && !hasNew) kind = 'removed';
      else if (!isEqualValue(oldVal, newVal)) kind = 'changed';

      return { key, kind, oldVal, newVal };
    });
  }, [oldData, newData]);

  const changedCount = rows.filter((r) => r.kind !== 'unchanged').length;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant={changedCount > 0 ? 'accent' : 'muted'}>
            {changedCount} kolom berubah dari {rows.length} field
          </Badge>
        </div>

        <div className="inline-flex bg-surface-muted p-1 rounded border border-border gap-1">
          <button
            type="button"
            onClick={() => setViewMode('diff')}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm font-label text-label-sm transition-colors',
              viewMode === 'diff'
                ? 'bg-surface-card text-on-surface-card shadow-sm'
                : 'text-on-surface-muted hover:text-on-surface',
            )}
          >
            <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Perbandingan Field</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('raw')}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm font-label text-label-sm transition-colors',
              viewMode === 'raw'
                ? 'bg-surface-card text-on-surface-card shadow-sm'
                : 'text-on-surface-muted hover:text-on-surface',
            )}
          >
            <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>JSON Mentah</span>
          </button>
        </div>
      </div>

      {viewMode === 'diff' ? (
        <div className="border border-border rounded-md overflow-hidden">
          <div className="overflow-x-auto max-h-[52vh]">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-muted border-b border-border sticky top-0">
                <tr>
                  <th className="px-3 py-2.5 font-label text-label-md text-on-surface-muted w-44">
                    Field
                  </th>
                  <th className="px-3 py-2.5 font-label text-label-md text-on-surface-muted">
                    Data Lama (old_data)
                  </th>
                  <th className="px-3 py-2.5 font-label text-label-md text-on-surface-muted">
                    Data Baru (new_data)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center font-body text-body-sm text-outline">
                      Tidak ada payload perubahan tercatat pada entri audit ini.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr
                      key={row.key}
                      className={cn(
                        row.kind === 'changed' && 'bg-warning-bg/40',
                        row.kind === 'added' && 'bg-success-bg/40',
                        row.kind === 'removed' && 'bg-error-bg/40',
                      )}
                    >
                      <td className="px-3 py-2.5 align-top">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-mono-sm text-on-surface">{row.key}</span>
                          {row.kind === 'changed' && <Badge variant="warning">Ubah</Badge>}
                          {row.kind === 'added' && <Badge variant="success">Baru</Badge>}
                          {row.kind === 'removed' && <Badge variant="error">Hapus</Badge>}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top font-mono text-mono-sm text-on-surface-muted whitespace-pre-wrap break-all">
                        {formatJsonValue(row.oldVal)}
                      </td>
                      <td className="px-3 py-2.5 align-top font-mono text-mono-sm text-on-surface whitespace-pre-wrap break-all">
                        {formatJsonValue(row.newVal)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-on-surface-muted">old_data</span>
            <pre className="p-3 rounded-md border border-border bg-surface-muted font-mono text-mono-sm text-on-surface overflow-auto max-h-[48vh]">
              {oldData ? JSON.stringify(oldData, null, 2) : 'null'}
            </pre>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-on-surface-muted">new_data</span>
            <pre className="p-3 rounded-md border border-border bg-surface-muted font-mono text-mono-sm text-on-surface overflow-auto max-h-[48vh]">
              {newData ? JSON.stringify(newData, null, 2) : 'null'}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
