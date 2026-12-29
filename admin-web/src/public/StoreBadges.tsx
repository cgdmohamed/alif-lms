import { PublicLink } from './PublicLink';

type StoreBadgesProps = {
  appStoreLabel: string;
  appStoreHref: string;
  googlePlayLabel: string;
  googlePlayHref: string;
};

export function StoreBadges({ appStoreLabel, appStoreHref, googlePlayLabel, googlePlayHref }: StoreBadgesProps) {
  const badges = [
    { label: appStoreLabel, href: appStoreHref, src: '/brand/app-store-badge.svg' },
    { label: googlePlayLabel, href: googlePlayHref, src: '/brand/google-play-badge.svg' },
  ].filter((item) => item.label);

  return (
    <div className="flex flex-wrap items-center gap-3">
      {badges.map((item) => (
        <PublicLink
          key={item.src}
          href={item.href || '#'}
          target={/^https?:\/\//i.test(item.href) ? '_blank' : undefined}
          rel={/^https?:\/\//i.test(item.href) ? 'noopener noreferrer' : undefined}
          className="inline-flex rounded-md transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4f46e5]"
        >
          <img src={item.src} alt={item.label} width="135" height="40" loading="lazy" className="block h-10 w-auto" />
        </PublicLink>
      ))}
    </div>
  );
}
