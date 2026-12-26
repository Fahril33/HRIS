import { APP_CONSTANTS } from '@hris/shared';
import { apiClient } from '@/core/connection/apiClient';

export async function fetchAllPages<T extends { id: string }>(
  path: string,
  query: Record<string, string | undefined>,
): Promise<T[]> {
  const rows: T[] = [];
  let expectedTotal: number | undefined;
  let pages = 1;
  const seen = new Set<string>();
  for (let page = 1; page <= pages; page++) {
    const result = await apiClient.getPaginated<T[]>(path, {
      query: { ...query, page, limit: APP_CONSTANTS.MAX_PAGE_SIZE },
    });
    if (!result.meta) throw new Error('Jumlah halaman tidak tersedia. Silakan muat ulang.');
    if (expectedTotal === undefined) expectedTotal = result.meta.total;
    if (result.meta.total !== expectedTotal) throw new Error('Data berubah saat dimuat. Silakan ulangi ekspor.');
    pages = result.meta.total_pages;
    if (!Number.isSafeInteger(pages) || pages < 1 || !Number.isSafeInteger(expectedTotal) || expectedTotal < 0) {
      throw new Error('Informasi jumlah data tidak valid. Silakan muat ulang.');
    }
    for (const row of result.data) {
      if (seen.has(row.id)) throw new Error('Urutan data berubah. Silakan ulangi ekspor.');
      seen.add(row.id);
      rows.push(row);
    }
    if (!result.data.length && page < pages) throw new Error('Data belum lengkap. Silakan muat ulang.');
  }
  if (rows.length !== expectedTotal) throw new Error('Jumlah data belum lengkap. Silakan ulangi ekspor.');
  return rows;
}
