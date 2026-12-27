import type { MarketingConfig } from './marketing';
import { go } from './marketing';
import { MarketingImage } from './MarketingSections';

export function AboutPage({ config }: { config: MarketingConfig }) {
  return (
    <div className="space-y-12 pt-8">
      <section className="grid items-center gap-8 rounded-3xl bg-white p-7 shadow-sm md:grid-cols-2 md:p-12">
        <div>
          <span className="text-sm font-bold text-[#4f46e5]">من نحن</span>
          <h1 className="mt-3 text-3xl font-bold text-[#1e1b4b] md:text-4xl">{config.about.title}</h1>
          <p className="mt-5 whitespace-pre-wrap text-base leading-9 text-[#475569]">{config.about.body}</p>
        </div>
        {config.about.imageUrl ? <MarketingImage url={config.about.imageUrl} alt={config.about.title} /> : (
          <div className="flex min-h-56 items-center justify-center rounded-2xl bg-gradient-to-bl from-[#eef2ff] to-[#f5f3ff] px-8 text-center text-xl font-bold text-[#312e81]">
            تعلّم العربية للأفراد والمدارس
          </div>
        )}
      </section>
      <div className="grid gap-5 md:grid-cols-2">
        {([
          { section: config.individualsSection, href: '/for-individuals', label: 'للأفراد والعائلات' },
          { section: config.schoolsSection, href: '/for-schools', label: 'للمدارس' },
        ]).map(({ section, href, label }) => (
          <article key={href} className="rounded-2xl border border-[#c7d2fe] bg-white p-7">
            <span className="text-sm font-bold text-[#4f46e5]">{label}</span>
            <h2 className="mt-3 text-xl font-bold text-[#1e1b4b]">{section.title}</h2>
            <p className="mt-3 leading-8 text-[#475569]">{section.subtitle}</p>
            <button type="button" onClick={() => go(href)} className="mt-5 font-bold text-[#4f46e5] hover:underline">
              اعرف المزيد ←
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}
