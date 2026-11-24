import { cn } from 'cn';
import { resolveMediaUrl } from '../api/client';
import type { CourseCoverType } from '../api/types';

/** Shared catalog cover rendering for cards and the dedicated details page. */
export function CourseCover({
  title,
  coverUrl,
  coverType = 'IMAGE',
  className,
}: {
  title: string;
  coverUrl?: string | null;
  coverType?: CourseCoverType;
  className?: string;
}) {
  const mediaUrl = resolveMediaUrl(coverUrl);

  return (
    <div className={cn('aspect-video overflow-hidden rounded-lg border bg-muted', className)}>
      {mediaUrl ? (
        coverType === 'VIDEO' ? (
          <video src={mediaUrl} controls playsInline className="size-full object-cover" />
        ) : (
          <img src={mediaUrl} alt={`غلاف ${title}`} className="size-full object-cover" />
        )
      ) : (
        <div className="grid size-full place-items-center text-sm text-muted-foreground">
          لا يوجد غلاف
        </div>
      )}
    </div>
  );
}
