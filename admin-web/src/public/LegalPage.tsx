import type { MarketingConfig } from './marketing';
import { MarketingRichText } from './MarketingRichText';

const TITLES = {
  terms: 'الشروط والأحكام',
  privacy: 'سياسة الخصوصية',
  'registration-policy': 'سياسة التسجيل والاسترداد',
  'recording-policy': 'سياسة تسجيل المحاضرات',
  'digital-conduct': 'قواعد السلوك الرقمي',
} as const;

export type LegalKind = keyof typeof TITLES;

export function LegalPage({
  kind,
  config,
}: {
  kind: LegalKind;
  config: MarketingConfig;
}) {
  const title = TITLES[kind];
  const content = kind === 'registration-policy'
    ? config.legal.registrationPolicy
    : kind === 'recording-policy'
      ? config.legal.recordingPolicy
      : kind === 'digital-conduct'
        ? config.legal.digitalConduct
        : config.legal[kind];
  return (
    <article className="mx-auto my-8 max-w-3xl rounded-2xl border border-[#c7d2fe] bg-white px-6 py-10 shadow-sm md:px-10">
      <h1 className="text-3xl font-bold text-[#1e1b4b]">{title}</h1>
      {content ? (
        <MarketingRichText value={content} className="mt-8 text-sm leading-8 text-[#475569]" />
      ) : (
        <p className="mt-8 text-sm leading-8 text-[#475569]">
          لم يُنشر محتوى {title} بعد. للاستفسارات تواصل معنا عبر{' '}
          <a className="font-medium text-[#4f46e5] hover:underline" href={`mailto:${config.footer.contact.email}`}>
            {config.footer.contact.email}
          </a>.
        </p>
      )}
    </article>
  );
}
