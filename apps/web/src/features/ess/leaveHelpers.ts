import { apiClient } from '@/core/connection/apiClient';
import type { ApprovalStatus, LeaveCategory } from '@hris/shared';
import type { BadgeVariant } from '@/components/ui';
import { downloadBlob } from '@/features/admin-ops/format';

export const APPROVAL_STATUS_BADGE_VARIANT: Record<ApprovalStatus, BadgeVariant> = {
  PENDING_HRD: 'warning',
  PENDING_SUPERADMIN: 'accent',
  APPROVED: 'success',
  REJECTED: 'error',
  CANCELLED: 'muted',
};

export const LEAVE_CATEGORY_BADGE_VARIANT: Record<LeaveCategory, BadgeVariant> = {
  LEAVE: 'accent',
  SICK: 'error',
};

export function extractAttachmentName(url: string | null | undefined): string {
  if (!url) return 'Lampiran';
  const clean = url.split('?')[0] ?? url;
  const last = clean.split('/').pop();
  return last && last.trim() ? last : 'Lampiran';
}

export function isPdfAttachment(url: string | null | undefined): boolean {
  if (!url) return false;
  return /\.pdf(\?|$)/i.test(url);
}

export async function downloadLeaveLetterPdf(requestId: string, letterNumber?: string | null): Promise<string> {
  const { blob, filename: serverFilename } = await apiClient.getBlob(`/leave-requests/${requestId}/letter.pdf`);
  const filename = serverFilename ?? `surat-cuti-${(letterNumber || requestId).replace(/[^a-zA-Z0-9_-]/g, '-')}.pdf`;
  downloadBlob(blob, filename);
  return filename;
}
