import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { Badge, Button, Card, Field, Input, Textarea, errorText } from '../components/ui';

type Cta = { label: string; href: string };
type Feature = { title: string; body: string; imageUrl: string | null };
type Section = {
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaHref: string;
  imageUrl: string | null;
  features: Feature[];
};
type MarketingConfig = {
  hero: {
    eyebrow: string;
    title: string;
    subtitle: string;
    primaryCta: Cta;
    secondaryCta: Cta;
    imageUrl: string | null;
  };
  whyAlif: { title: string; subtitle: string; items: Feature[] };
  individualsSection: Section;
  schoolsSection: Section;
};

const emptyFeature = (): Feature => ({ title: '', body: '', imageUrl: null });

function ImageField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  return (
    <Field label={label} hint="تظهر الصورة كما هي (مع إطار الجهاز المضمّن فيها). رفع الصور سيُضاف لاحقاً؛ حالياً أدخل الرابط">
      <div className="space-y-2">
        <Input
          dir="ltr"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value.trim() || null)}
          placeholder="/marketing/... أو https://..."
        />
        {value ? (
          <img
            src={value}
            alt="معاينة"
            className="h-24 w-full rounded-md border object-cover"
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
        ) : (
          <div className="flex h-16 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground">
            لا توجد صورة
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
        <ImageField label="صورة العنصر (اختياري)" value={item.imageUrl} onChange={(imageUrl) => onChange({ ...item, imageUrl })} />
      </div>
      <Field label="الوصف">
        <Textarea rows={2} value={item.body} onChange={(e) => onChange({ ...item, body: e.target.value })} />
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
          <Field label="العنوان">
            <Input value={section.title} onChange={(e) => onChange({ ...section, title: e.target.value })} />
          </Field>
          <Field label="نص تمهيدي">
            <Input value={section.subtitle} onChange={(e) => onChange({ ...section, subtitle: e.target.value })} />
          </Field>
          <Field label="نص الزر">
            <Input value={section.ctaLabel} onChange={(e) => onChange({ ...section, ctaLabel: e.target.value })} />
          </Field>
          <Field label="رابط الزر">
            <Input dir="ltr" value={section.ctaHref} onChange={(e) => onChange({ ...section, ctaHref: e.target.value })} />
          </Field>
        </div>
        <ImageField label="صورة القسم" value={section.imageUrl} onChange={(imageUrl) => onChange({ ...section, imageUrl })} />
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
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api<{ config: MarketingConfig; updatedAt: string | null }>('/settings/marketing');
      setConfig(result.config);
      setUpdatedAt(result.updatedAt);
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
      setUpdatedAt(result.updatedAt);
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
      setUpdatedAt(null);
      setNotice('تمت استعادة الإعدادات الافتراضية.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">الإعدادات العامة</h2>
          <p className="text-sm text-muted-foreground">
            التحكم في أقسام الصفحات العامة (الرئيسية، للأفراد، للمدارس). الصور تظهر كما ترفعها دون إضافة إطار جهاز؛ رفع الصور سيُضاف لاحقاً، وحالياً تُستخدم روابط الصور.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {updatedAt ? <Badge variant="secondary">آخر حفظ: {new Date(updatedAt).toLocaleString('ar-SA')}</Badge> : <Badge variant="outline">الإعدادات الافتراضية</Badge>}
          <Button variant="outline" disabled={busy || !config} onClick={() => void reset()}>استعادة الافتراضي</Button>
          <Button disabled={busy || !config} onClick={() => void save()}>{busy ? 'جارٍ الحفظ...' : 'حفظ التغييرات'}</Button>
        </div>
      </div>

      {error ? <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div> : null}
      {notice ? <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div> : null}

      {!config ? (
        <div className="rounded-lg border p-6 text-sm text-muted-foreground">جارٍ تحميل الإعدادات...</div>
      ) : (
        <>
          <Card title="الواجهة الرئيسية (Hero)" subtitle="العنوان والرسالة وأزرار البداية">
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
                <Textarea rows={2} value={config.hero.subtitle} onChange={(e) => setConfig({ ...config, hero: { ...config.hero, subtitle: e.target.value } })} />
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
              <ImageField label="صورة الواجهة الرئيسية" value={config.hero.imageUrl} onChange={(imageUrl) => setConfig({ ...config, hero: { ...config.hero, imageUrl } })} />
            </div>
          </Card>

          <Card title={config.whyAlif.title || 'لماذا ألف؟'} subtitle="الأسباب التي تظهر للزائر">
            <div className="space-y-3">
              <Field label="عنوان القسم">
                <Input value={config.whyAlif.title} onChange={(e) => setConfig({ ...config, whyAlif: { ...config.whyAlif, title: e.target.value } })} />
              </Field>
              <Field label="نص تمهيدي">
                <Input value={config.whyAlif.subtitle} onChange={(e) => setConfig({ ...config, whyAlif: { ...config.whyAlif, subtitle: e.target.value } })} />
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

          <AudienceSectionEditor
            label="قسم الأفراد"
            section={config.individualsSection}
            onChange={(individualsSection) => setConfig({ ...config, individualsSection })}
          />
          <AudienceSectionEditor
            label="قسم المدارس"
            section={config.schoolsSection}
            onChange={(schoolsSection) => setConfig({ ...config, schoolsSection })}
          />
        </>
      )}
    </div>
  );
}
