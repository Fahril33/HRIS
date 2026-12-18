import type { ApprovalStatus, LeaveCategory } from '@hris/shared';
import type { BadgeVariant } from '@/components/ui';
import { apiClient } from '@/core/connection/apiClient';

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

/**
 * Downloads the official PDF leave approval letter from `/leave-requests/{id}/letter.pdf`
 * via authenticated BFF fetch with automatic 401 refresh retry.
 */
export async function downloadLeaveLetterPdf(
  requestId: string,
  letterNumber?: string | null,
): Promise<string> {
  const { blob, filename } = await apiClient.getBlob(`/leave-requests/${requestId}/letter.pdf`);
  const safeFallback = letterNumber
    ? `surat-cuti-${letterNumber.replaceAll('/', '-')}.pdf`
    : `surat-cuti-${requestId}.pdf`;
  const finalName = filename ?? safeFallback;

  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = finalName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
  }

  return finalName;
}
