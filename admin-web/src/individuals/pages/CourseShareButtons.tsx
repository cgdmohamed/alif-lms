import { useState } from 'react';
import { Check, Link2, MessageCircle, Share2 } from 'lucide-react';

const buttonClass = 'inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';

export function CourseShareButtons({ title, url }: { title: string; url: string }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const links = [
    {
      label: 'مشاركة عبر واتساب',
      href: `https://wa.me/?text=${encodeURIComponent(`${title}\n${url}`)}`,
      icon: <MessageCircle className="size-4" aria-hidden />,
    },
    {
      label: 'مشاركة على X',
      href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`,
      icon: <span className="text-sm font-bold" aria-hidden>𝕏</span>,
    },
    {
      label: 'مشاركة على LinkedIn',
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
      icon: <span className="text-sm font-bold" aria-hidden>in</span>,
    },
  ];

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    window.setTimeout(() => setCopyState('idle'), 2500);
  }

  return (
    <div className="flex flex-wrap items-center justify-center gap-1 border-t border-indigo-100 pt-3">
      <span className="me-1 text-xs text-slate-500">شارك الدورة</span>
      {links.map((link) => (
        <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer" aria-label={link.label} title={link.label} className={buttonClass}>
          {link.icon}
        </a>
      ))}
      <button type="button" onClick={() => void copy()} aria-label="نسخ رابط الدورة" title="نسخ رابط الدورة" className={buttonClass}>
        {copyState === 'copied' ? <Check className="size-4" aria-hidden /> : <Link2 className="size-4" aria-hidden />}
      </button>
      {typeof navigator.share === 'function' && (
        <button
          type="button"
          // Closing the system share sheet rejects the promise; that is not an error.
          onClick={() => void navigator.share({ title, url }).catch(() => undefined)}
          aria-label="خيارات مشاركة أخرى"
          title="خيارات مشاركة أخرى"
          className={buttonClass}
        >
          <Share2 className="size-4" aria-hidden />
        </button>
      )}
      <span role="status" className="w-full text-center text-xs text-slate-500 empty:hidden">
        {copyState === 'copied' ? 'تم نسخ الرابط' : copyState === 'failed' ? 'تعذّر النسخ، انسخ الرابط من شريط العنوان' : ''}
      </span>
    </div>
  );
}
