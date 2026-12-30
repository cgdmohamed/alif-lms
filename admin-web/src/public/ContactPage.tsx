import { useState } from 'react';
import { ArrowLeft, Mail, MapPin, MessageSquareText, Phone, Send } from 'lucide-react';
import { storeApi } from '../individuals/api';
import type { MarketingConfig } from './marketing';
import { PublicLink } from './PublicLink';
import { PublicPageMeta } from './seo';
import { pageMeta } from './pageMeta';

type Audience = 'INDIVIDUAL' | 'SCHOOL';

export function ContactPage({ config }: { config: MarketingConfig }) {
  const [audience, setAudience] = useState<Audience>(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('audience') === 'school'
      ? 'SCHOOL'
      : 'INDIVIDUAL',
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [organization, setOrganization] = useState('');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const inputClass = 'w-full rounded-xl border border-[#c7d2fe] bg-white px-4 py-3 outline-none focus:border-[#4f46e5]';

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !consent) return;
    setBusy(true);
    setError('');
    try {
      await storeApi<{ received: boolean }>('/marketing/inquiries', {
        method: 'POST', auth: false, body: { audience, name, email, phone, organization, message, website },
      });
      setSent(true);
    } catch {
      setError('تعذّر إرسال طلبك الآن. حاول مرة أخرى لاحقاً أو راسلنا بالبريد الإلكتروني.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-10 pt-8">
      <PublicPageMeta {...pageMeta('contact', config)} />
      <section className="rounded-3xl bg-gradient-to-l from-[#4f46e5] to-[#312e81] px-7 py-12 text-white md:px-12">
        <h1 className="text-3xl font-bold md:text-4xl">تواصل مع فريق ألف</h1>
        <p className="mt-3 max-w-2xl leading-8 text-white/85">لديك سؤال عن الدورات، أو ترغب في معرفة حلول ألف لمدرستك؟ أرسل طلبك وسنراجع رسالتك.</p>
      </section>
      <div className="grid gap-7 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className="rounded-2xl border border-[#c7d2fe] bg-white p-6 md:p-8">
          <h2 className="flex items-center gap-2 text-xl font-bold text-[#1e1b4b]">
            <MessageSquareText aria-hidden="true" className="h-5 w-5 text-[#4f46e5]" />أرسل استفسارك
          </h2>
          {sent ? (
            <div role="status" className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-900">
              تم استلام طلبك. سيطلع عليه فريقنا ويتواصل معك عبر البيانات التي أدخلتها.
            </div>
          ) : (
            <form onSubmit={(e) => void submit(e)} className="mt-6 space-y-4">
              <fieldset className="space-y-2">
                <legend className="font-bold text-[#312e81]">نوع الاستفسار</legend>
                <div className="flex flex-wrap gap-3">
                  {([['INDIVIDUAL', 'الأفراد'], ['SCHOOL', 'المدارس / طلب عرض']] as const).map(([value, label]) => (
                    <label key={value} className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#c7d2fe] px-4 py-2">
                      <input type="radio" name="audience" checked={audience === value} onChange={() => setAudience(value)} />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="space-y-1 text-sm font-medium">الاسم الكامل *
                  <input required minLength={2} maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
                </label>
                <label className="space-y-1 text-sm font-medium">البريد الإلكتروني *
                  <input required type="email" maxLength={254} dir="ltr" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
                </label>
                <label className="space-y-1 text-sm font-medium">الجوال (اختياري)
                  <input type="tel" maxLength={40} dir="ltr" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} />
                </label>
                {audience === 'SCHOOL' ? <label className="space-y-1 text-sm font-medium">اسم المدرسة (اختياري)
                  <input maxLength={160} value={organization} onChange={(e) => setOrganization(e.target.value)} className={inputClass} />
                </label> : null}
              </div>
              <label className="block space-y-1 text-sm font-medium">كيف يمكننا مساعدتك؟ *
                <textarea required minLength={10} maxLength={3000} rows={5} value={message} onChange={(e) => setMessage(e.target.value)} className={inputClass} />
              </label>
              <div aria-hidden="true" className="sr-only">
                <label>الموقع الإلكتروني <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
              </div>
              <label className="flex items-start gap-2 text-sm text-[#475569]">
                <input required type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
                أوافق على استخدام بيانات التواصل للرد على استفساري.
              </label>
              {error ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
              <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-[#4f46e5] px-6 py-3 font-bold text-white hover:bg-[#312e81] disabled:opacity-50">
                {busy ? 'جارٍ الإرسال...' : 'إرسال الطلب'} <Send aria-hidden="true" className="h-4 w-4" />
              </button>
            </form>
          )}
        </section>
        <aside className="h-fit rounded-2xl bg-white p-6 md:p-8">
          <h2 className="text-xl font-bold text-[#1e1b4b]">معلومات التواصل</h2>
          <div className="mt-5 space-y-3 text-sm leading-7 text-[#475569]">
            <p className="flex items-center gap-2"><Phone aria-hidden="true" className="h-4 w-4 shrink-0 text-[#4f46e5]" />الجوال: <a dir="ltr" href={`tel:${config.footer.contact.phone.replace(/[^\d+]/g, '')}`} className="text-[#4f46e5]">{config.footer.contact.phone}</a></p>
            <p className="flex items-center gap-2"><Mail aria-hidden="true" className="h-4 w-4 shrink-0 text-[#4f46e5]" />البريد: <a dir="ltr" href={`mailto:${config.footer.contact.email}`} className="break-all text-[#4f46e5]">{config.footer.contact.email}</a></p>
            <p className="flex items-start gap-2"><MapPin aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-[#4f46e5]" />العنوان: {config.footer.contact.address}</p>
          </div>
          <PublicLink href="/faq" className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-[#4f46e5] hover:underline">
            اقرأ الأسئلة الشائعة <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          </PublicLink>
        </aside>
      </div>
    </div>
  );
}
