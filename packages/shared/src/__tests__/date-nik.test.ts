import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAttendancePhotoPath,
  buildCvPath,
  buildEssAttachmentPath,
  sanitizeFileName,
} from '../constants/storage';
import {
  calcOvertimeHours,
  daysBetweenInclusive,
  daysUntil,
  timeToMinutes,
  toLocalDateString,
} from '../utils/date';
import {
  buildInternalEmail,
  detectLoginIdentifier,
  isEmail,
  isNik,
  normalizeNik,
} from '../utils/nik';

describe('Shared Date, NIK & Storage Path Helpers', () => {
  it('calcOvertimeHours handles same-day and overnight shifts', () => {
    assert.equal(timeToMinutes('08:30'), 510);
    assert.equal(calcOvertimeHours('18:00', '21:30'), 3.5);
    assert.equal(calcOvertimeHours('22:00', '01:30'), 3.5);
  });

  it('daysBetweenInclusive, daysUntil, and toLocalDateString compute calendar spans accurately', () => {
    assert.equal(daysBetweenInclusive('2026-11-01', '2026-11-03'), 3);
    assert.equal(daysUntil('2026-12-12', '2026-11-30'), 12);

    const utcLate = new Date('2026-11-30T22:00:00Z');
    assert.equal(toLocalDateString(utcLate, 'Asia/Jakarta'), '2026-12-01');
  });

  it('NIK normalization, login identifier detection, and synthetic email generation work', () => {
    assert.equal(normalizeNik(' jkt001 '), 'JKT001');
    assert.equal(isNik('JKT-001_A'), true);
    assert.equal(isNik('ab'), false);
    assert.equal(isEmail('admin@absensipro.id'), true);
    assert.equal(detectLoginIdentifier('admin@absensipro.id'), 'email');
    assert.equal(detectLoginIdentifier('JKT001'), 'nik');
    assert.equal(
      buildInternalEmail(' JKT-001 ', 'Karyawan.HRIS.Local'),
      'jkt-001@karyawan.hris.local',
    );
  });

  it('storage path builders sanitize filenames and enforce folder conventions', () => {
    assert.equal(sanitizeFileName('Surat Dokter (1)!!.pdf'), 'Surat_Dokter_1_.pdf');
    assert.match(
      buildAttendancePhotoPath('uid-123', '2026-11-30', 'in', 'webp'),
      /^uid-123\/2026-11-30\/in-\d+\.webp$/,
    );
    assert.match(
      buildEssAttachmentPath('uid-123', 'sakit.pdf'),
      /^uid-123\/\d+-sakit\.pdf$/,
    );
    assert.match(buildCvPath('CV Budi.pdf'), /^public\/\d+-[a-z0-9]+-CV_Budi\.pdf$/);
  });
});
