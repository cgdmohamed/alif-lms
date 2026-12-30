import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { api, apiUpload } from '../api/client';
import { RichTextEditor } from '../components/RichTextEditor';
import { Button, Card, Field, Input, NativeSelect, Tabs, TabsContent, TabsList, TabsTrigger, errorText } from '../components/ui';
import { marketingMediaUrl } from '../public/marketing';
import type { PartnerLogo, ShowcaseSection } from '../public/marketing';

type Cta = { label: string; href: string };
type Feature = { title: string; body: string; imageUrl: string | null };
type Section = {
  eyebrow: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaHref: string;
  secondaryCtaLabel: string;
  secondaryCtaHref: string;
  imageUrl: string | null;
  features: Feature[];
};
type FooterLink = { label: string; href: string };
type FooterLinkGroup = { title: string; links: FooterLink[] };
type LearningStep = { title: string; body: string };
type MarketingConfig = {
  hero: {
    eyebrow: string;
    title: string;
    subtitle: string;
    primaryCta: Cta;
    secondaryCta: Cta;
    imageUrl: string | null;
    videoUrl: string | null;
  };
  partners: { title: string; logos: PartnerLogo[] };
  showcaseSections: ShowcaseSection[];
  whyAlif: { title: string; subtitle: string; items: Feature[] };
  individualsSection: Section;
  schoolsSection: Section;
  learningJourney: { title: string; subtitle: string; steps: LearningStep[]; ctaLabel: string; ctaHref: string };
  appDownload: { eyebrow: string; title: string; subtitle: string; appStoreLabel: string; appStoreHref: string; googlePlayLabel: string; googlePlayHref: string; webLabel: string; webHref: string; imageUrl: string | null };
  finalCta: { title: string; subtitle: string; primaryCta: Cta; secondaryCta: Cta };
  footer: {
    bio: string;
    contact: { phone: string; email: string; address: string };
    linkedinUrl: string;
    xUrl: string;
    instagramUrl: string;
    linkGroups: FooterLinkGroup[];
  };
  legal: { terms: string; privacy: string; refundPolicy?: string; registrationPolicy: string; recordingPolicy: string; digitalConduct: string };
  about: { title: string; body: string; imageUrl: string | null };
  faqTitle: string;
  faqSubtitle: string;
  faq: Array<{ category: string; question: string; answer: string }>;
};

type UploadResult = { url: string; type: 'IMAGE' | 'VIDEO' };

const isVideoUrl = (url: string | null): boolean =>
  Boolean(url && /\.(mp4|m4v|webm|mov|ogv|ogg)$/i.test(url));

const emptyFeature = (): Feature => ({ title: '', body: '', imageUrl: null });
const emptyPartner = (): PartnerLogo => ({ name: '', imageUrl: null, href: '' });
const emptyShowcase = (index: number): ShowcaseSection => ({
  title: '',
  body: '',
  imageUrl: null,
  imageSide: index % 2 === 0 ? 'left' : 'right',
  ctaLabel: '',
  ctaHref: '',
});

/** Owner-only upload; no raw URL inputs in the UI. */
function MediaUploadField({
  label,
  value,
  onChange,
  accept = 'image/*',
  hint = 'تُرفع الصورة كما هي (مع إطار الجهاز المضمّن فيها) وتُعرض مباشرة.',
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  accept?: string;
  hint?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const upload = async (file: File) => {
    setBusy(true);
    setUploadError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const result = await apiUpload<UploadResult>('/settings/marketing/upload', form);
      onChange(result.url);
    } catch (err) {
      setUploadError(errorText(err));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <Field label={label} hint={hint} error={uploadError ?? undefined}>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept={accept}
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => inputRef.current?.click()}>
            {busy ? 'جارٍ الرفع...' : value ? 'تغيير الملف' : 'رفع ملف'}
          </Button>
          {value ? (
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onChange(null)}>
              إزالة
            </Button>
          ) : null}
          <span className="text-xs text-muted-foreground">
            {busy ? 'جارٍ المعالجة...' : value ? (isVideoUrl(value) ? 'فيديو جاهز' : 'صورة جاهزة') : 'لم يُرفع ملف'}
          </span>
        </div>
        {value ? isVideoUrl(value) ? (
          <video src={marketingMediaUrl(value) ?? undefined} controls className="h-36 w-full rounded-md border object-cover" />
        ) : (
          <img
            src={marketingMediaUrl(value) ?? undefined}
            alt="معاينة"
            className="h-36 w-full rounded-md border object-cover"
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
        ) : (
          <div className="flex h-16 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground">
            لا يوجد ملف مرفوع
          </div>
        )}
      </div>
    </Field>
  );
}

function FeatureEditor({
  item,
  onChange,
  onRemove,
  titleLabel = 'العنوان',
}: {
  item: Feature;
  onChange: (next: Feature) => void;
  onRemove: () => void;
  titleLabel?: string;
}) {
  return (
    <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">عنصر</span>
        <Button type="button" size="sm" variant="ghost" onClick={onRemove}>حذف</Button>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Field label={titleLabel}>
          <Input value={item.title} onChange={(e) => onChange({ ...item, title: e.target.value })} />
        </Field>
        <MediaUploadField label="صورة العنصر (اختياري)" value={item.imageUrl} onChange={(imageUrl) => onChange({ ...item, imageUrl })} />
      </div>
      <Field label="الوصف">
        <RichTextEditor value={item.body} onChange={(body) => onChange({ ...item, body })} placeholder="وصف العنصر..." />
      </Field>
    </div>
  );
}

function AudienceSectionEditor({
  label,
  section,
  onChange,
}: {
  label: string;
  section: Section;
  onChange: (next: Section) => void;
}) {
  return (
    <Card title={label} subtitle="محتوى القسم وصورته وأزراره في الصفحة العامة">
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="الشارة العلوية (Eyebrow)">
            <Input value={section.eyebrow} onChange={(e) => onChange({ ...section, eyebrow: e.target.value })} />
          </Field>
          <Field label="العنوان">
            <Input value={section.title} onChange={(e) => onChange({ ...section, title: e.target.value })} />
          </Field>
        </div>
        <Field label="نص تمهيدي">
          <RichTextEditor value={section.subtitle} onChange={(subtitle) => onChange({ ...section, subtitle })} placeholder="وصف القسم..." />
        </Field>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="نص الزر الأساسي">
            <Input value={section.ctaLabel} onChange={(e) => onChange({ ...section, ctaLabel: e.target.value })} />
          </Field>
          <Field label="رابط الزر الأساسي">
            <Input dir="ltr" value={section.ctaHref} onChange={(e) => onChange({ ...section, ctaHref: e.target.value })} />
          </Field>
          <Field label="نص الزر الثانوي (اختياري)">
            <Input value={section.secondaryCtaLabel} onChange={(e) => onChange({ ...section, secondaryCtaLabel: e.target.value })} />
          </Field>
          <Field label="رابط الزر الثانوي">
            <Input dir="ltr" value={section.secondaryCtaHref} onChange={(e) => onChange({ ...section, secondaryCtaHref: e.target.value })} />
          </Field>
        </div>
        <MediaUploadField label="صورة القسم" value={section.imageUrl} onChange={(imageUrl) => onChange({ ...section, imageUrl })} />
        <div className="space-y-2 border-t pt-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">المميزات ({section.features.length})</span>
            <Button type="button" size="sm" variant="outline" onClick={() => onChange({ ...section, features: [...section.features, emptyFeature()] })}>
              إضافة ميزة
            </Button>
          </div>
          {section.features.map((feature, index) => (
            <FeatureEditor
              key={index}
              item={feature}
              onChange={(next) => onChange({ ...section, features: section.features.map((f, i) => (i === index ? next : f)) })}
              onRemove={() => onChange({ ...section, features: section.features.filter((_, i) => i !== index) })}
            />
          ))}
        </div>
      </div>
    </Card>
  );
}

export function SettingsPage() {
  const [config, setConfig] = useState<MarketingConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expandedFaqIndex, setExpandedFaqIndex] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api<{ config: MarketingConfig; updatedAt: string | null }>('/settings/marketing');
      setConfig(result.config);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!config || busy) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await api<{ config: MarketingConfig; updatedAt: string | null }>('/settings/marketing', {
        method: 'PUT',
        body: config,
      });
      setConfig(result.config);
      setNotice('تم حفظ إعدادات الصفحات العامة.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (busy) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await api<{ config: MarketingConfig; updatedAt: string | null }>('/settings/marketing/reset', {
        method: 'POST',
      });
      setConfig(result.config);
      setNotice('تمت استعادة الإعدادات الافتراضية.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const updatePartner = (index: number, patch: Partial<PartnerLogo>) => setConfig((current) => current && ({
    ...current,
    partners: {
      ...current.partners,
      logos: current.partners.logos.map((logo, i) => i === index ? { ...logo, ...patch } : logo),
    },
  }));
  const updateShowcase = (index: number, patch: Partial<ShowcaseSection>) => setConfig((current) => current && ({
    ...current,
    showcaseSections: current.showcaseSections.map((section, i) => i === index ? { ...section, ...patch } : section),
  }));
  const moveShowcase = (index: number, next: number) => setConfig((current) => {
    if (!current) return current;
    const sections = [...current.showcaseSections];
    [sections[index], sections[next]] = [sections[next], sections[index]];
    return { ...current, showcaseSections: sections };
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">الإعدادات العامة</h2>
          <p className="text-sm text-muted-foreground">
            عدّل محتوى الصفحات العامة من التبويبات أدناه، ثم احفظ التغييرات لجميع الأقسام دفعة واحدة.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button disabled={busy || !config} onClick={() => void save()}>
            <Save aria-hidden="true" className="h-4 w-4" />
            {busy ? 'جارٍ الحفظ...' : 'حفظ التغييرات'}
          </Button>
          <Button variant="outline" disabled={busy || !config} onClick={() => void reset()}>
            <RotateCcw aria-hidden="true" className="h-4 w-4" />
            استعادة الإعدادات الافتراضية
          </Button>
        </div>
      </div>

      {error ? <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div> : null}
      {notice ? <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div> : null}

      {!config ? (
        <div className="rounded-lg border p-6 text-sm text-muted-foreground">جارٍ تحميل الإعدادات...</div>
      ) : (
        <Tabs defaultValue="home" dir="rtl">
          <TabsList className="w-full flex-wrap">
            <TabsTrigger value="home">الرئيسية</TabsTrigger>
            <TabsTrigger value="partners">الشركاء</TabsTrigger>
            <TabsTrigger value="showcase">أقسام العرض</TabsTrigger>
            <TabsTrigger value="journey">رحلة التعلّم</TabsTrigger>
            <TabsTrigger value="individuals">الأفراد</TabsTrigger>
            <TabsTrigger value="schools">المدارس</TabsTrigger>
            <TabsTrigger value="apps">التطبيقات</TabsTrigger>
            <TabsTrigger value="finalCta">أزرار نهاية الصفحة</TabsTrigger>
            <TabsTrigger value="about">من نحن</TabsTrigger>
            <TabsTrigger value="faq">الأسئلة الشائعة</TabsTrigger>
            <TabsTrigger value="footer">أسفل الموقع</TabsTrigger>
            <TabsTrigger value="legal">الصفحات القانونية</TabsTrigger>
          </TabsList>

          <TabsContent value="home" className="space-y-5">
          <Card title="أعلى الصفحة الرئيسية" subtitle="الخلفية والعنوان والأزرار التي تظهر أولاً">
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Field label="العنوان العلوي (اختياري)">
                  <Input value={config.hero.eyebrow} onChange={(e) => setConfig({ ...config, hero: { ...config.hero, eyebrow: e.target.value } })} />
                </Field>
                <Field label="العنوان الرئيسي">
                  <Input value={config.hero.title} onChange={(e) => setConfig({ ...config, hero: { ...config.hero, title: e.target.value } })} />
                </Field>
              </div>
              <Field label="الوصف">
                <RichTextEditor value={config.hero.subtitle} onChange={(subtitle) => setConfig({ ...config, hero: { ...config.hero, subtitle } })} placeholder="وصف الواجهة الرئيسية..." />
              </Field>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Field label="نص الزر الأساسي">
                  <Input value={config.hero.primaryCta.label} onChange={(e) => setConfig({ ...config, hero: { ...config.hero, primaryCta: { ...config.hero.primaryCta, label: e.target.value } } })} />
                </Field>
                <Field label="رابط الزر الأساسي">
                  <Input dir="ltr" value={config.hero.primaryCta.href} onChange={(e) => setConfig({ ...config, hero: { ...config.hero, primaryCta: { ...config.hero.primaryCta, href: e.target.value } } })} />
                </Field>
                <Field label="نص الزر الثانوي">
                  <Input value={config.hero.secondaryCta.label} onChange={(e) => setConfig({ ...config, hero: { ...config.hero, secondaryCta: { ...config.hero.secondaryCta, label: e.target.value } } })} />
                </Field>
                <Field label="رابط الزر الثانوي">
                  <Input dir="ltr" value={config.hero.secondaryCta.href} onChange={(e) => setConfig({ ...config, hero: { ...config.hero, secondaryCta: { ...config.hero.secondaryCta, href: e.target.value } } })} />
                </Field>
              </div>
              <MediaUploadField
                label="خلفية الواجهة الرئيسية (صورة أو فيديو)"
                accept="image/*,video/*"
                value={config.hero.videoUrl ?? config.hero.imageUrl}
                hint="تظهر الخلفية خلف العنوان. يُشغّل الفيديو تلقائياً دون صوت ويتكرر."
                onChange={(url) => {
                  const isVideo = isVideoUrl(url);
                  setConfig({
                    ...config,
                    hero: {
                      ...config.hero,
                      imageUrl: url && !isVideo ? url : null,
                      videoUrl: url && isVideo ? url : null,
                    },
                  });
                }}
              />
              {config.hero.videoUrl ? (
                <MediaUploadField
                  label="صورة بديلة للفيديو (Poster، اختياري)"
                  accept="image/*"
                  value={config.hero.imageUrl}
                  hint="تظهر قبل تحميل الفيديو أو إذا تعذّر تشغيله."
                  onChange={(imageUrl) => setConfig({ ...config, hero: { ...config.hero, imageUrl } })}
                />
              ) : null}
            </div>
          </Card>

          <Card title={config.whyAlif.title || 'لماذا ألف؟'} subtitle="الأسباب التي تظهر للزائر">
            <div className="space-y-3">
              <Field label="عنوان القسم">
                <Input value={config.whyAlif.title} onChange={(e) => setConfig({ ...config, whyAlif: { ...config.whyAlif, title: e.target.value } })} />
              </Field>
              <Field label="نص تمهيدي">
                <RichTextEditor value={config.whyAlif.subtitle} onChange={(subtitle) => setConfig({ ...config, whyAlif: { ...config.whyAlif, subtitle } })} placeholder="وصف أسباب اختيار ألف..." />
              </Field>
              <div className="flex items-center justify-between border-t pt-3">
                <span className="text-sm font-medium">الأسباب ({config.whyAlif.items.length})</span>
                <Button type="button" size="sm" variant="outline" onClick={() => setConfig({ ...config, whyAlif: { ...config.whyAlif, items: [...config.whyAlif.items, emptyFeature()] } })}>
                  إضافة سبب
                </Button>
              </div>
              {config.whyAlif.items.map((item, index) => (
                <FeatureEditor
                  key={index}
                  item={item}
                  onChange={(next) => setConfig({ ...config, whyAlif: { ...config.whyAlif, items: config.whyAlif.items.map((f, i) => (i === index ? next : f)) } })}
                  onRemove={() => setConfig({ ...config, whyAlif: { ...config.whyAlif, items: config.whyAlif.items.filter((_, i) => i !== index) } })}
                />
              ))}
            </div>
          </Card>

          </TabsContent>
          <TabsContent value="partners">
            <Card title="شعارات الشركاء" subtitle="تظهر الشعارات أسفل مقدمة الصفحة. يختفي القسم إذا لم تضف شعارات.">
              <div className="space-y-5">
                <Field label="عنوان القسم">
                  <Input value={config.partners.title} onChange={(event) => setConfig((current) => current && ({
                    ...current, partners: { ...current.partners, title: event.target.value },
                  }))} />
                </Field>
                {config.partners.logos.map((logo, index) => (
                  <div key={index} className="space-y-3 rounded-xl border p-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-bold">{logo.name || `شعار ${index + 1}`}</span>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setConfig((current) => current && ({
                        ...current, partners: { ...current.partners, logos: current.partners.logos.filter((_, i) => i !== index) },
                      }))}>
                        <Trash2 aria-hidden="true" className="h-4 w-4" />حذف
                      </Button>
                    </div>
                    <div className="grid gap-3 md:grid-cols-2">
                      <Field label="اسم الشريك (وصف الشعار)">
                        <Input value={logo.name} onChange={(event) => updatePartner(index, { name: event.target.value })} />
                      </Field>
                      <Field label="رابط الشريك (اختياري)">
                        <Input dir="ltr" placeholder="https://..." value={logo.href} onChange={(event) => updatePartner(index, { href: event.target.value })} />
                      </Field>
                    </div>
                    <MediaUploadField
                      label="ملف الشعار"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      hint="استخدم PNG أو WebP بخلفية شفافة عند الإمكان. لا تُعرض العناصر دون اسم وصورة."
                      value={logo.imageUrl}
                      onChange={(imageUrl) => updatePartner(index, { imageUrl })}
                    />
                  </div>
                ))}
                <Button type="button" variant="outline" disabled={config.partners.logos.length >= 30} onClick={() => setConfig((current) => current && ({
                  ...current, partners: { ...current.partners, logos: [...current.partners.logos, emptyPartner()] },
                }))}>
                  <Plus aria-hidden="true" className="h-4 w-4" />إضافة شعار
                </Button>
              </div>
            </Card>
          </TabsContent>
          <TabsContent value="showcase">
            <Card title="أقسام العرض" subtitle="أضف نصاً وصورة لكل قسم، ثم اختر موضع الصورة وترتيب الأقسام.">
              <div className="space-y-5">
                {config.showcaseSections.map((section, index) => (
                  <div key={index} className="space-y-4 rounded-xl border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">{section.title || `قسم ${index + 1}`}</span>
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" variant="outline" disabled={index === 0} onClick={() => moveShowcase(index, index - 1)} aria-label={`تقديم القسم ${index + 1}`}>
                          <ArrowUp aria-hidden="true" className="h-4 w-4" />
                        </Button>
                        <Button type="button" size="sm" variant="outline" disabled={index === config.showcaseSections.length - 1} onClick={() => moveShowcase(index, index + 1)} aria-label={`تأخير القسم ${index + 1}`}>
                          <ArrowDown aria-hidden="true" className="h-4 w-4" />
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setConfig((current) => current && ({
                          ...current, showcaseSections: current.showcaseSections.filter((_, i) => i !== index),
                        }))}>
                          <Trash2 aria-hidden="true" className="h-4 w-4" />حذف
                        </Button>
                      </div>
                    </div>
                    <Field label="عنوان القسم">
                      <Input value={section.title} onChange={(event) => updateShowcase(index, { title: event.target.value })} />
                    </Field>
                    <Field label="الوصف">
                      <RichTextEditor value={section.body} onChange={(body) => updateShowcase(index, { body })} placeholder="وصف القسم..." />
                    </Field>
                    <div className="grid gap-3 md:grid-cols-3">
                      <Field label="جهة الصورة">
                        <NativeSelect
                          value={section.imageSide}
                          onChange={(event) => updateShowcase(index, { imageSide: event.target.value as ShowcaseSection['imageSide'] })}
                        >
                          <option value="left">يسار النص</option>
                          <option value="right">يمين النص</option>
                        </NativeSelect>
                      </Field>
                      <Field label="نص الزر (اختياري)">
                        <Input value={section.ctaLabel} onChange={(event) => updateShowcase(index, { ctaLabel: event.target.value })} />
                      </Field>
                      <Field label="رابط الزر (اختياري)">
                        <Input dir="ltr" value={section.ctaHref} onChange={(event) => updateShowcase(index, { ctaHref: event.target.value })} />
                      </Field>
                    </div>
                    <MediaUploadField
                      label="صورة الجهاز أو لقطة الشاشة"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      hint="الصورة تشغل نصف عرض القسم على الشاشات الواسعة. لا يظهر القسم حتى تضيف عنواناً وصورة."
                      value={section.imageUrl}
                      onChange={(imageUrl) => updateShowcase(index, { imageUrl })}
                    />
                  </div>
                ))}
                <Button type="button" variant="outline" disabled={config.showcaseSections.length >= 12} onClick={() => setConfig((current) => current && ({
                  ...current, showcaseSections: [...current.showcaseSections, emptyShowcase(current.showcaseSections.length)],
                }))}>
                  <Plus aria-hidden="true" className="h-4 w-4" />إضافة قسم
                </Button>
              </div>
            </Card>
          </TabsContent>
          <TabsContent value="individuals">
          <AudienceSectionEditor
            label="قسم الأفراد"
            section={config.individualsSection}
            onChange={(individualsSection) => setConfig({ ...config, individualsSection })}
          />
          </TabsContent>
          <TabsContent value="schools">
          <AudienceSectionEditor
            label="قسم المدارس"
            section={config.schoolsSection}
            onChange={(schoolsSection) => setConfig({ ...config, schoolsSection })}
          />
          </TabsContent>

          <TabsContent value="journey">
          <Card title="رحلة التعلّم" subtitle="مسار بصري من خطوات يوضح كيف يتعلّم الطالب داخل ألف المستقبل">
            <div className="space-y-4">
              <Field label="العنوان"><Input value={config.learningJourney.title} onChange={(e) => setConfig({ ...config, learningJourney: { ...config.learningJourney, title: e.target.value } })} /></Field>
              <Field label="الوصف"><RichTextEditor value={config.learningJourney.subtitle} onChange={(subtitle) => setConfig({ ...config, learningJourney: { ...config.learningJourney, subtitle } })} placeholder="وصف رحلة التعلّم..." /></Field>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Field label="نص زر الإجراء"><Input value={config.learningJourney.ctaLabel} onChange={(e) => setConfig({ ...config, learningJourney: { ...config.learningJourney, ctaLabel: e.target.value } })} /></Field>
                <Field label="رابط الزر"><Input dir="ltr" value={config.learningJourney.ctaHref} onChange={(e) => setConfig({ ...config, learningJourney: { ...config.learningJourney, ctaHref: e.target.value } })} /></Field>
              </div>
              <div className="space-y-3 border-t pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">المراحل ({config.learningJourney.steps.length})</span>
                  <Button type="button" size="sm" variant="outline" disabled={config.learningJourney.steps.length >= 8} onClick={() => setConfig({ ...config, learningJourney: { ...config.learningJourney, steps: [...config.learningJourney.steps, { title: '', body: '' }] } })}>إضافة مرحلة</Button>
                </div>
                {config.learningJourney.steps.map((step, index) => (
                  <div key={index} className="space-y-3 rounded-lg border bg-muted/20 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">مرحلة {String(index + 1).padStart(2, '0')}</span>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setConfig({ ...config, learningJourney: { ...config.learningJourney, steps: config.learningJourney.steps.filter((_, i) => i !== index) } })}>حذف</Button>
                    </div>
                    <Field label="عنوان المرحلة"><Input value={step.title} onChange={(e) => setConfig({ ...config, learningJourney: { ...config.learningJourney, steps: config.learningJourney.steps.map((s, i) => i === index ? { ...s, title: e.target.value } : s) } })} /></Field>
                    <Field label="الوصف"><RichTextEditor value={step.body} onChange={(body) => setConfig({ ...config, learningJourney: { ...config.learningJourney, steps: config.learningJourney.steps.map((s, i) => i === index ? { ...s, body } : s) } })} placeholder="وصف المرحلة..." /></Field>
                  </div>
                ))}
              </div>
            </div>
          </Card>
          </TabsContent>

          <TabsContent value="apps">
          <Card title="قسم تحميل التطبيقات" subtitle="روابط متاجر التطبيقات والدخول إلى المنصة">
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Field label="العنوان العلوي (اختياري)"><Input value={config.appDownload.eyebrow} onChange={(e) => setConfig({ ...config, appDownload: { ...config.appDownload, eyebrow: e.target.value } })} /></Field>
                <Field label="العنوان"><Input value={config.appDownload.title} onChange={(e) => setConfig({ ...config, appDownload: { ...config.appDownload, title: e.target.value } })} /></Field>
              </div>
              <Field label="الوصف"><RichTextEditor value={config.appDownload.subtitle} onChange={(subtitle) => setConfig({ ...config, appDownload: { ...config.appDownload, subtitle } })} placeholder="وصف قسم التطبيقات..." /></Field>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Field label="نص زر App Store"><Input value={config.appDownload.appStoreLabel} onChange={(e) => setConfig({ ...config, appDownload: { ...config.appDownload, appStoreLabel: e.target.value } })} /></Field>
                <Field label="رابط App Store"><Input dir="ltr" value={config.appDownload.appStoreHref} onChange={(e) => setConfig({ ...config, appDownload: { ...config.appDownload, appStoreHref: e.target.value } })} placeholder="https://..." /></Field>
                <Field label="نص زر Google Play"><Input value={config.appDownload.googlePlayLabel} onChange={(e) => setConfig({ ...config, appDownload: { ...config.appDownload, googlePlayLabel: e.target.value } })} /></Field>
                <Field label="رابط Google Play"><Input dir="ltr" value={config.appDownload.googlePlayHref} onChange={(e) => setConfig({ ...config, appDownload: { ...config.appDownload, googlePlayHref: e.target.value } })} placeholder="https://..." /></Field>
                <Field label="نص زر المنصة"><Input value={config.appDownload.webLabel} onChange={(e) => setConfig({ ...config, appDownload: { ...config.appDownload, webLabel: e.target.value } })} /></Field>
                <Field label="رابط المنصة"><Input dir="ltr" value={config.appDownload.webHref} onChange={(e) => setConfig({ ...config, appDownload: { ...config.appDownload, webHref: e.target.value } })} /></Field>
              </div>
              <MediaUploadField label="صورة القسم (اختياري)" value={config.appDownload.imageUrl} onChange={(imageUrl) => setConfig({ ...config, appDownload: { ...config.appDownload, imageUrl } })} hint="صورة واجهات التطبيق أو رمز QR للتحميل." />
            </div>
          </Card>
          </TabsContent>

          <TabsContent value="finalCta">
          <Card title="أزرار نهاية الصفحة" subtitle="العنوان والنص والأزرار في نهاية الصفحة الرئيسية">
            <div className="space-y-4">
              <Field label="العنوان"><Input value={config.finalCta.title} onChange={(e) => setConfig({ ...config, finalCta: { ...config.finalCta, title: e.target.value } })} /></Field>
              <Field label="الوصف"><RichTextEditor value={config.finalCta.subtitle} onChange={(subtitle) => setConfig({ ...config, finalCta: { ...config.finalCta, subtitle } })} placeholder="نص يظهر فوق الأزرار" /></Field>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Field label="نص الزر الأساسي"><Input value={config.finalCta.primaryCta.label} onChange={(e) => setConfig({ ...config, finalCta: { ...config.finalCta, primaryCta: { ...config.finalCta.primaryCta, label: e.target.value } } })} /></Field>
                <Field label="رابط الزر الأساسي"><Input dir="ltr" value={config.finalCta.primaryCta.href} onChange={(e) => setConfig({ ...config, finalCta: { ...config.finalCta, primaryCta: { ...config.finalCta.primaryCta, href: e.target.value } } })} /></Field>
                <Field label="نص الزر الثانوي"><Input value={config.finalCta.secondaryCta.label} onChange={(e) => setConfig({ ...config, finalCta: { ...config.finalCta, secondaryCta: { ...config.finalCta.secondaryCta, label: e.target.value } } })} /></Field>
                <Field label="رابط الزر الثانوي"><Input dir="ltr" value={config.finalCta.secondaryCta.href} onChange={(e) => setConfig({ ...config, finalCta: { ...config.finalCta, secondaryCta: { ...config.finalCta.secondaryCta, href: e.target.value } } })} /></Field>
              </div>
            </div>
          </Card>
          </TabsContent>

          <TabsContent value="footer">
          <Card title="أسفل الموقع" subtitle="نبذة المنصة وروابطها في جميع الصفحات العامة">
            <div className="space-y-4">
              <Field label="نبذة أسفل الشعار">
                <RichTextEditor
                  value={config.footer.bio}
                  onChange={(bio) => setConfig({ ...config, footer: { ...config.footer, bio } })}
                  placeholder="نبذة قصيرة عن ألف..."
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Field label="الجوال">
                  <Input dir="ltr" type="tel" value={config.footer.contact.phone} onChange={(e) => setConfig({ ...config, footer: { ...config.footer, contact: { ...config.footer.contact, phone: e.target.value } } })} />
                </Field>
                <Field label="البريد الإلكتروني">
                  <Input dir="ltr" type="email" value={config.footer.contact.email} onChange={(e) => setConfig({ ...config, footer: { ...config.footer, contact: { ...config.footer.contact, email: e.target.value } } })} />
                </Field>
              </div>
              <Field label="العنوان">
                <Input value={config.footer.contact.address} onChange={(e) => setConfig({ ...config, footer: { ...config.footer, contact: { ...config.footer.contact, address: e.target.value } } })} />
              </Field>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {([
                  ['linkedinUrl', 'رابط LinkedIn'],
                  ['xUrl', 'رابط X'],
                  ['instagramUrl', 'رابط Instagram'],
                ] as const).map(([key, label]) => (
                  <Field key={key} label={label}>
                    <Input dir="ltr" value={config.footer[key]} placeholder="https://..." onChange={(e) => setConfig({ ...config, footer: { ...config.footer, [key]: e.target.value } })} />
                  </Field>
                ))}
              </div>
              <div className="space-y-3 border-t pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">مجموعات الروابط ({config.footer.linkGroups.length})</span>
                  <Button type="button" size="sm" variant="outline" disabled={config.footer.linkGroups.length >= 6} onClick={() => setConfig({ ...config, footer: { ...config.footer, linkGroups: [...config.footer.linkGroups, { title: '', links: [] }] } })}>إضافة مجموعة</Button>
                </div>
                {config.footer.linkGroups.map((group, gi) => (
                  <div key={gi} className="space-y-3 rounded-lg border bg-muted/20 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <Field label="عنوان المجموعة"><Input value={group.title} onChange={(e) => setConfig({ ...config, footer: { ...config.footer, linkGroups: config.footer.linkGroups.map((g, i) => i === gi ? { ...g, title: e.target.value } : g) } })} /></Field>
                      <Button type="button" size="sm" variant="ghost" className="mt-6" onClick={() => setConfig({ ...config, footer: { ...config.footer, linkGroups: config.footer.linkGroups.filter((_, i) => i !== gi) } })}>حذف المجموعة</Button>
                    </div>
                    {group.links.map((link, li) => (
                      <div key={li} className="grid grid-cols-1 gap-2 md:grid-cols-[1fr_1fr_auto]">
                        <Input placeholder="النص" value={link.label} onChange={(e) => setConfig({ ...config, footer: { ...config.footer, linkGroups: config.footer.linkGroups.map((g, i) => i === gi ? { ...g, links: g.links.map((l, j) => j === li ? { ...l, label: e.target.value } : l) } : g) } })} />
                        <Input dir="ltr" placeholder="/path أو https://..." value={link.href} onChange={(e) => setConfig({ ...config, footer: { ...config.footer, linkGroups: config.footer.linkGroups.map((g, i) => i === gi ? { ...g, links: g.links.map((l, j) => j === li ? { ...l, href: e.target.value } : l) } : g) } })} />
                        <Button type="button" size="sm" variant="ghost" onClick={() => setConfig({ ...config, footer: { ...config.footer, linkGroups: config.footer.linkGroups.map((g, i) => i === gi ? { ...g, links: g.links.filter((_, j) => j !== li) } : g) } })}>حذف</Button>
                      </div>
                    ))}
                    <Button type="button" size="sm" variant="outline" disabled={group.links.length >= 12} onClick={() => setConfig({ ...config, footer: { ...config.footer, linkGroups: config.footer.linkGroups.map((g, i) => i === gi ? { ...g, links: [...g.links, { label: '', href: '' }] } : g) } })}>إضافة رابط</Button>
                  </div>
                ))}
              </div>
            </div>
          </Card>
          </TabsContent>

          <TabsContent value="legal">
          <Card title="الصفحات القانونية" subtitle="الشروط والأحكام وسياسة الخصوصية">
            <div className="space-y-4">
              <Field label="الشروط والأحكام" hint="اترك الحقل فارغاً حتى يُعتمد النص.">
                <RichTextEditor
                  value={config.legal.terms}
                  onChange={(terms) => setConfig({ ...config, legal: { ...config.legal, terms } })}
                  placeholder="نص الشروط والأحكام المعتمد..."
                />
              </Field>
              <Field label="سياسة الخصوصية" hint="اترك الحقل فارغاً حتى يُعتمد النص.">
                <RichTextEditor
                  value={config.legal.privacy}
                  onChange={(privacy) => setConfig({ ...config, legal: { ...config.legal, privacy } })}
                  placeholder="نص سياسة الخصوصية المعتمد..."
                />
              </Field>
              <Field label="سياسة الاسترداد" hint="اتركه فارغاً لعرض رسالة طلب النص.">
                <RichTextEditor
                  value={config.legal.refundPolicy ?? ''}
                  onChange={(refundPolicy) => setConfig({ ...config, legal: { ...config.legal, refundPolicy } })}
                  placeholder="نص سياسة الاسترداد المعتمد..."
                />
              </Field>
            </div>
          </Card>
          </TabsContent>

          <TabsContent value="about">
          <Card title="صفحة من نحن" subtitle="معلومات معتمدة عن المنصة دون إضافة ادعاءات غير موثقة">
            <div className="space-y-4">
              <Field label="العنوان"><Input value={config.about.title} onChange={(e) => setConfig({
                ...config, about: { ...config.about, title: e.target.value },
              })} /></Field>
              <Field label="نبذة عن ألف"><RichTextEditor value={config.about.body} onChange={(body) => setConfig({
                ...config, about: { ...config.about, body },
              })} placeholder="نبذة عن ألف..." /></Field>
              <MediaUploadField label="صورة الصفحة (اختياري)" value={config.about.imageUrl} onChange={(imageUrl) => setConfig({
                ...config, about: { ...config.about, imageUrl },
              })} />
            </div>
          </Card>
          </TabsContent>

          <TabsContent value="faq">
          <Card title="الأسئلة الشائعة" subtitle="تظهر الأسئلة مرتّبة حسب المجموعة.">
            <div className="space-y-4">
              <Field label="عنوان صفحة الأسئلة"><Input value={config.faqTitle} onChange={(e) => setConfig({ ...config, faqTitle: e.target.value })} /></Field>
              <Field label="وصف تمهيدي (اختياري)"><RichTextEditor value={config.faqSubtitle} onChange={(faqSubtitle) => setConfig({ ...config, faqSubtitle })} placeholder="وصف قصير تحت العنوان..." /></Field>
              <div className="border-t pt-1" />
              {config.faq.map((item, index) => (
                <div key={index} className="rounded-xl border bg-card">
                  <div className="flex items-center gap-2 p-3">
                    <button
                      type="button"
                      aria-expanded={expandedFaqIndex === index}
                      aria-controls={`faq-editor-${index}`}
                      onClick={() => setExpandedFaqIndex(expandedFaqIndex === index ? null : index)}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-right font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 transition-transform ${expandedFaqIndex === index ? 'rotate-180' : ''}`} />
                      <span className="shrink-0">سؤال {index + 1}</span>
                      <span className="truncate text-muted-foreground">{item.question || 'سؤال جديد'}</span>
                    </button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => {
                      setConfig({ ...config, faq: config.faq.filter((_, i) => i !== index) });
                      setExpandedFaqIndex((current) => current === index ? null : current !== null && current > index ? current - 1 : current);
                    }}>حذف</Button>
                  </div>
                  <div id={`faq-editor-${index}`} hidden={expandedFaqIndex !== index} className="space-y-3 border-t p-4">
                  {expandedFaqIndex === index ? (
                  <>
                  <div className="grid gap-3 md:grid-cols-2">
                    <Field label="المجموعة"><Input value={item.category} onChange={(e) => setConfig({
                      ...config, faq: config.faq.map((entry, i) => i === index ? { ...entry, category: e.target.value } : entry),
                    })} /></Field>
                    <Field label="السؤال"><Input value={item.question} onChange={(e) => setConfig({
                      ...config, faq: config.faq.map((entry, i) => i === index ? { ...entry, question: e.target.value } : entry),
                    })} /></Field>
                  </div>
                  <Field label="الإجابة"><RichTextEditor value={item.answer} onChange={(answer) => setConfig({
                    ...config, faq: config.faq.map((entry, i) => i === index ? { ...entry, answer } : entry),
                  })} placeholder="الإجابة..." /></Field>
                  </>
                  ) : null}
                  </div>
                </div>
              ))}
              <Button type="button" variant="outline" disabled={config.faq.length >= 60} onClick={() => {
                setExpandedFaqIndex(config.faq.length);
                setConfig({ ...config, faq: [...config.faq, { category: '', question: '', answer: '' }] });
              }}>إضافة سؤال</Button>
            </div>
          </Card>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
