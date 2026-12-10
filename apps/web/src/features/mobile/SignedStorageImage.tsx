import { useQuery } from '@tanstack/react-query';
import type { StorageBucket } from '@hris/shared';
import { apiClient } from '@/core/connection/apiClient';

interface SignedUrlResponse {
  signed_url: string;
  expires_in: number;
}

export function useSignedStorageUrl(bucket: StorageBucket, path: string | null | undefined, enabled = true) {
  const isDirectUrl = Boolean(path && (/^https?:\/\//i.test(path) || path.startsWith('/')));

  return useQuery({
    queryKey: ['storage-signed-url', bucket, path],
    queryFn: async () => {
      if (isDirectUrl && path) {
        return { signed_url: path, expires_in: 0 };
      }
      return apiClient.post<SignedUrlResponse>('/storage/signed-url', {
        bucket,
        path,
      });
    },
    enabled: Boolean(enabled && path),
    staleTime: 4 * 60 * 1000,
    retry: 1,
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

  return <img src={data.signed_url} alt={alt} className={className} />;
}
