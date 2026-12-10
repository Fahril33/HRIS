/** Application-wide business constants. Mirrored in SQL where enforced server-side. */
export const APP_CONSTANTS = {
  /** Max GPS accuracy (meters) accepted by submit_clock_in / submit_clock_out. */
  MAX_GPS_ACCURACY_M: 100,
  /** Geofence radius bounds (meters). */
  MIN_RADIUS_M: 10,
  MAX_RADIUS_M: 5000,
  DEFAULT_RADIUS_M: 100,
  /** Hours after shift end before an open attendance is flagged no_clock_out. */
  NO_CLOCK_OUT_GRACE_HOURS: 4,
  DEFAULT_ANNUAL_LEAVE_QUOTA: 12,
  /** ISO weekdays (1=Mon..7=Sun). Default work week: Monday–Saturday. */
  DEFAULT_WORK_DAYS: [1, 2, 3, 4, 5, 6] as readonly number[],
  CONTRACT_EXPIRY_ALERT_DAYS: 30,
  BULK_IMPORT_MAX_ROWS: 1000,
  DEFAULT_PAGE_SIZE: 20,
  MAX_PAGE_SIZE: 200,
  HEALTHCHECK_INTERVAL_MS: 30_000,
  HEALTHCHECK_TIMEOUT_MS: 5_000,
  API_GET_MAX_RETRIES: 2,
  SIGNED_URL_DEFAULT_EXPIRES_S: 300,
  DEFAULT_EMPLOYEE_EMAIL_DOMAIN: 'karyawan.hris.local',
} as const;

/** Stable error codes raised by PostgreSQL RPCs (RAISE EXCEPTION ... MESSAGE = code). */
export const RPC_ERROR_CODES = [
  'NOT_AUTHENTICATED',
  'PROFILE_NOT_FOUND',
  'PROFILE_INACTIVE',
  'NO_WORK_LOCATION',
  'WORK_LOCATION_INACTIVE',
  'GPS_ACCURACY_TOO_LOW',
  'OUTSIDE_RADIUS',
  'NOTES_REQUIRED_OUTSIDE_RADIUS',
  'INVALID_PHOTO_PATH',
  'ALREADY_CLOCKED_IN',
  'ON_APPROVED_LEAVE',
  'NO_OPEN_ATTENDANCE',
  'ALREADY_CLOCKED_OUT',
  'INVALID_COORDINATES',
  'WORK_LOCATION_REGION_MISMATCH',
  'SHIFT_REGION_MISMATCH',
  'LEAVE_QUOTA_EXCEEDED',
  'OVERLAPPING_REQUEST',
  'NO_WORKING_DAYS',
  'INVALID_STATUS_TRANSITION',
  'PERIOD_FINALIZED',
  'FORBIDDEN_FIELD_UPDATE',
  'CORRECTION_NOTE_REQUIRED',
  'JOB_POSTING_NOT_OPEN',
] as const;
export type RpcErrorCode = (typeof RPC_ERROR_CODES)[number];

export const RPC_ERROR_MESSAGES: Record<RpcErrorCode, string> = {
  NOT_AUTHENTICATED: 'Sesi Anda telah berakhir. Silakan login kembali.',
  PROFILE_NOT_FOUND: 'Profil karyawan tidak ditemukan.',
  PROFILE_INACTIVE: 'Akun Anda tidak aktif. Hubungi admin wilayah.',
  NO_WORK_LOCATION: 'Anda belum ditempatkan di titik kerja mana pun.',
  WORK_LOCATION_INACTIVE: 'Titik penempatan Anda sedang tidak aktif.',
  GPS_ACCURACY_TOO_LOW: 'Akurasi GPS terlalu rendah. Pindah ke area terbuka lalu coba lagi.',
  OUTSIDE_RADIUS: 'Anda berada di luar radius titik penempatan.',
  NOTES_REQUIRED_OUTSIDE_RADIUS: 'Catatan wajib diisi saat absen di luar radius.',
  INVALID_PHOTO_PATH: 'Foto selfie tidak valid. Ulangi pengambilan foto.',
  ALREADY_CLOCKED_IN: 'Anda sudah absen masuk hari ini.',
  ON_APPROVED_LEAVE: 'Anda tercatat cuti/izin/sakit pada tanggal ini.',
  NO_OPEN_ATTENDANCE: 'Tidak ditemukan absen masuk yang belum ditutup.',
  ALREADY_CLOCKED_OUT: 'Anda sudah absen pulang.',
  INVALID_COORDINATES: 'Koordinat GPS tidak valid.',
  WORK_LOCATION_REGION_MISMATCH: 'Titik penempatan harus berada di wilayah yang sama dengan karyawan.',
  SHIFT_REGION_MISMATCH: 'Shift harus berasal dari wilayah karyawan.',
  LEAVE_QUOTA_EXCEEDED: 'Sisa kuota cuti tidak mencukupi.',
  OVERLAPPING_REQUEST: 'Sudah ada pengajuan lain pada rentang tanggal tersebut.',
  NO_WORKING_DAYS: 'Rentang tanggal tidak mengandung hari kerja.',
  INVALID_STATUS_TRANSITION: 'Perubahan status pengajuan tidak diizinkan.',
  PERIOD_FINALIZED: 'Periode potongan sudah dikunci (finalized).',
  FORBIDDEN_FIELD_UPDATE: 'Anda tidak berhak mengubah data tersebut.',
  CORRECTION_NOTE_REQUIRED: 'Catatan koreksi wajib diisi (minimal 5 karakter).',
  JOB_POSTING_NOT_OPEN: 'Lowongan sudah ditutup atau tidak ditemukan.',
};
