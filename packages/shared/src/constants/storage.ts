/** Private storage buckets. Must match supabase/migrations/003_rls_and_storage.sql. */
export const STORAGE_BUCKETS = {
  attendancePhotos: 'attendance-photos',
  essAttachments: 'ess-attachments',
  recruitmentCvs: 'recruitment-cvs',
} as const;
export type StorageBucket = (typeof STORAGE_BUCKETS)[keyof typeof STORAGE_BUCKETS];
export const STORAGE_BUCKET_IDS = Object.values(STORAGE_BUCKETS) as StorageBucket[];

export const PHOTO_MAX_BYTES = 120 * 1024;
export const ESS_ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;
export const CV_MAX_BYTES = 2 * 1024 * 1024;

export const PHOTO_MIME_TYPES = ['image/webp', 'image/jpeg'] as const;
export const ESS_ATTACHMENT_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export const CV_MIME_TYPES = ['application/pdf', 'image/jpeg'] as const;

/** Folder prefix for anonymous CV uploads (anon may only INSERT here). */
export const RECRUITMENT_PUBLIC_FOLDER = 'public';

/** Build storage object path for an attendance selfie: `<uid>/<yyyy-mm-dd>/<kind>-<ts>.<ext>` */
export const buildAttendancePhotoPath = (
  userId: string,
  localDate: string,
  kind: 'in' | 'out',
  ext: 'webp' | 'jpg' = 'webp',
): string => `${userId}/${localDate}/${kind}-${Date.now()}.${ext}`;

export const buildEssAttachmentPath = (userId: string, fileName: string): string =>
  `${userId}/${Date.now()}-${sanitizeFileName(fileName)}`;

export const buildCvPath = (fileName: string): string =>
  `${RECRUITMENT_PUBLIC_FOLDER}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${sanitizeFileName(fileName)}`;

export function sanitizeFileName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '_')
    .replace(/_+/g, '_')
    .slice(-80);
}
