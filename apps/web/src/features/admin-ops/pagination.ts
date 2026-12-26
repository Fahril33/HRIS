import { APP_CONSTANTS } from '@hris/shared';
import { apiClient } from '@/core/connection/apiClient';

const DEFAULT_MAX_PAGES = 50;

export interface FetchAllPagesOptions {
  signal?: AbortSignal;
  maxPages?: number;
}

export async function fetchAllPages<T extends { id: string }>(
  path: string,
  query: Record<string, string | undefined>,
  options: FetchAllPagesOptions = {},
): Promise<T[]> {
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  const rows: T[] = [];
  let expectedTotal: number | undefined;
  let expectedPages: number | undefined;
  let pages = 1;
  const seen = new Set<string>();

  for (let page = 1; page <= pages; page++) {
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const result = await apiClient.getPaginated<T[]>(path, {
      query: { ...query, page, limit: APP_CONSTANTS.MAX_PAGE_SIZE },
      signal: options.signal,
    });

    if (!result.meta) throw new Error('Jumlah halaman tidak tersedia. Silakan muat ulang.');
    if (!Array.isArray(result.data)) {
      throw new Error('Format daftar data tidak valid. Silakan muat ulang.');
    }

    if (expectedTotal === undefined) expectedTotal = result.meta.total;
    if (result.meta.total !== expectedTotal) {
      throw new Error('Data berubah saat dimuat. Silakan ulangi ekspor.');
    }

    // total === 0 can legally return total_pages === 0 (Wave 4 F-16)
    if (expectedTotal === 0) {
      return [];
    }

    const reportedPages = result.meta.total_pages;
    if (
      !Number.isSafeInteger(reportedPages) ||
      reportedPages < 1 ||
      !Number.isSafeInteger(expectedTotal) ||
      expectedTotal < 0
    ) {
      throw new Error('Informasi jumlah data tidak valid. Silakan muat ulang.');
    }
    if (reportedPages > maxPages) {
      throw new Error(`Jumlah halaman (${reportedPages}) melebihi batas aman (${maxPages}). Persempit filter periode/Satker.`);
    }
    if (expectedPages === undefined) {
      expectedPages = reportedPages;
    } else if (reportedPages !== expectedPages) {
      throw new Error('Jumlah halaman berubah saat dimuat. Silakan ulangi ekspor.');
    }
    pages = expectedPages;

    for (const row of result.data) {
      if (!row || typeof row.id !== 'string') {
        throw new Error('Baris data tidak valid. Silakan muat ulang.');
      }
      if (seen.has(row.id)) throw new Error('Urutan data berubah. Silakan ulangi ekspor.');
      seen.add(row.id);
      rows.push(row);
    }
    if (!result.data.length && page < pages) {
      throw new Error('Data belum lengkap. Silakan muat ulang.');
    }
  }

  if (rows.length !== expectedTotal) {
    throw new Error('Jumlah data belum lengkap. Silakan muat ulang.');
  }
  return rows;
}
