import { ArrowLeft, CircleHelp } from 'lucide-react';
import type { MarketingConfig } from './marketing';
import { MarketingRichText } from './MarketingRichText';
import { PublicLink } from './PublicLink';
import { PublicPageMeta } from './seo';
import { pageMeta } from './pageMeta';

export function FaqPage({ config }: { config: MarketingConfig }) {
  const groups = [...new Set(config.faq.map((item) => item.category || 'عام'))];
  return (
    <div className="mx-auto max-w-4xl space-y-10 pt-10">
      <PublicPageMeta {...pageMeta('faq', config)} />
      <div className="text-center">
        <CircleHelp aria-hidden="true" className="mx-auto mb-4 h-9 w-9 text-[#4f46e5]" />
        <h1 className="text-3xl font-bold text-[#1e1b4b] md:text-4xl">{config.faqTitle || 'الأسئلة الشائعة'}</h1>
        {config.faqSubtitle ? <MarketingRichText value={config.faqSubtitle} className="mt-3 text-[#475569]" /> : <p className="mt-3 text-[#475569]">إجابات عن البرامج التعليمية وخيارات التسجيل والمدارس.</p>}
      </div>
      {groups.length ? groups.map((group) => (
        <section key={group} className="space-y-3">
          <h2 className="text-xl font-bold text-[#312e81]">{group}</h2>
          {config.faq.filter((item) => (item.category || 'عام') === group).map((item, index) => (
            <details key={`${item.question}-${index}`} className="group rounded-xl border border-[#c7d2fe] bg-white p-5">
              <summary className="cursor-pointer font-bold text-[#1e1b4b] marker:text-[#4f46e5]">{item.question}</summary>
              <MarketingRichText value={item.answer} className="mt-4 text-sm leading-8 text-[#475569]" />
            </details>
          ))}
        </section>
      )) : <p className="rounded-xl bg-white p-8 text-center text-[#475569]">لم تُنشر الأسئلة الشائعة بعد.</p>}
      <div className="rounded-2xl bg-[#e8eaff] p-7 text-center">
        <h2 className="font-bold text-[#1e1b4b]">لم تجد إجابة لسؤالك؟</h2>
        <PublicLink href="/contact" className="mt-3 inline-flex items-center gap-2 font-bold text-[#4f46e5] hover:underline">
          تواصل معنا <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        </PublicLink>
      </div>
    </div>
  );
}
