import { useQuery } from '@tanstack/react-query';
import type { StorageBucket } from '@hris/shared';

interface SignedUrlResponse {
  signed_url: string;
  expires_in: number;
}

export function useSignedStorageUrl(bucket: StorageBucket, path: string | null | undefined, enabled = true) {
  const trimmed = path?.trim() ?? '';
  const isDirectUrl = Boolean(
    trimmed &&
      !trimmed.startsWith('//') &&
      /^(https?:\/\/|data:image\/(png|jpeg|jpg|webp|gif|avif);base64,|\/)/i.test(trimmed),
  );

  return useQuery({
    queryKey: ['storage-signed-url', bucket, path],
    queryFn: async (): Promise<SignedUrlResponse | null> => {
      if (isDirectUrl && trimmed) {
        return { signed_url: trimmed, expires_in: 0 };
      }
      // Backend returns presigned URLs directly on attendance/report payloads and does not expose /storage/signed-url.
      return null;
    },
    enabled: Boolean(enabled && path && isDirectUrl),
    staleTime: 4 * 60 * 1000,
    retry: false,
  });
}

export function SignedAttendanceThumb({
  path,
  alt,
  className,
}: {
  path: string;
  alt: string;
  className?: string;
}) {
  const { data, isLoading, isError } = useSignedStorageUrl('attendance-photos', path);

  if (isLoading) {
    return <div className={`bg-surface-muted animate-pulse ${className ?? ''}`} aria-hidden="true" />;
  }

  if (isError || !data?.signed_url) {
    return (
      <div
        className={`bg-surface-muted text-outline flex items-center justify-center text-label-sm ${className ?? ''}`}
        aria-label={alt}
      >
        Foto
      </div>
    );
  }

  return <img src={data.signed_url} alt={alt} loading="lazy" decoding="async" className={className} />;
}
