import { useId } from 'react';

/** Decorative brand geometry; never use on tables, charts, or reading surfaces. */
export function BrandArtwork({ className }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={className} viewBox="0 0 320 260" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-sphere`} x1="50" y1="30" x2="175" y2="180" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFFFFF" /><stop offset=".5" stopColor="#807FF9" /><stop offset="1" stopColor="#4338F2" />
        </linearGradient>
        <linearGradient id={`${id}-arch`} x1="210" y1="100" x2="300" y2="235" gradientUnits="userSpaceOnUse">
          <stop stopColor="#807FF9" /><stop offset="1" stopColor="#4338F2" />
        </linearGradient>
      </defs>
      <circle cx="114" cy="99" r="69" fill={`url(#${id}-sphere)`} />
      <circle cx="216" cy="66" r="34" stroke="#807FF9" strokeWidth="19" />
      <path d="M192 234v-63a49 49 0 0 1 98 0v63h-31v-63a18 18 0 0 0-36 0v63z" fill={`url(#${id}-arch)`} />
      <rect x="48" y="177" width="94" height="35" rx="17.5" transform="rotate(-25 48 177)" fill="#E6E5FE" />
      <path d="m144 234 18-31 18 31z" fill="#807FF9" />
    </svg>
  );
}
