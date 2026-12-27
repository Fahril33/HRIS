import { describe, expect, it } from 'vitest';
import { parsePublicHolidayPayload } from '@/features/admin-ops/HolidayCalendarPanel';

describe('HolidayCalendarPanel — parsePublicHolidayPayload', () => {
  it('parses api-harilibur.vercel.app array format and sorts chronologically', () => {
    const res = parsePublicHolidayPayload([
      {
        holiday_date: '2026-12-25',
        holiday_name: 'Hari Raya Natal',
        is_national_holiday: true,
      },
      {
        holiday_date: '2026-1-1',
        holiday_name: 'Tahun Baru 2026',
        is_national_holiday: true,
      },
    ]);

    expect(res).toEqual([
      { date: '2026-01-01', name: 'Tahun Baru 2026', is_national_holiday: true },
      { date: '2026-12-25', name: 'Hari Raya Natal', is_national_holiday: true },
    ]);
  });

  it('parses wrapped { data } format and dayoffapi is_cuti flag with deduplication', () => {
    const res = parsePublicHolidayPayload({
      data: [
        { tanggal: '2026-02-16', keterangan: 'Cuti Bersama Imlek', is_cuti: true },
        { tanggal: '2026-02-16', keterangan: 'cuti bersama imlek', is_cuti: true },
        { date: '2026-08-17', description: 'Hari Kemerdekaan RI' },
      ],
    });

    expect(res).toEqual([
      { date: '2026-02-16', name: 'Cuti Bersama Imlek', is_national_holiday: false },
      { date: '2026-08-17', name: 'Hari Kemerdekaan RI', is_national_holiday: true },
    ]);
  });

  it('ignores malformed records gracefully', () => {
    expect(parsePublicHolidayPayload(null)).toEqual([]);
    expect(parsePublicHolidayPayload([{ foo: 'bar' }, { date: 'invalid', name: 'Test' }])).toEqual([]);
  });
});
